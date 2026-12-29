import {
  type ChildProcessWithoutNullStreams,
  execFile,
  spawn,
} from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import type { OcrTextItem } from "@shared/api-contract"

const execFileAsync = promisify(execFile)

/**
 * 跨平台 RapidOCR (ONNX) 常驻 JSON-line worker：
 * 模型只加载一次，后续单张 1080p 手机截图仅需 ~150-600ms（CPU）。
 */
const RAPIDOCR_WORKER_SCRIPT = `
import json
import sys

try:
    from rapidocr_onnxruntime import RapidOCR
except Exception as exc:
    sys.stdout.write(json.dumps({"ready": False, "error": str(exc)}) + "\\n")
    sys.stdout.flush()
    sys.exit(1)

try:
    from PIL import Image
except Exception:
    Image = None

engine = RapidOCR()
sys.stdout.write(json.dumps({"ready": True}) + "\\n")
sys.stdout.flush()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req_id = None
    try:
        req = json.loads(line)
        req_id = req.get("id")
        img_path = req.get("path")
        width = 0
        height = 0
        if Image is not None:
            with Image.open(img_path) as im:
                width, height = im.size
        result, _ = engine(img_path)
        items = []
        for entry in (result or []):
            box, text, score = entry
            xs = [float(p[0]) for p in box]
            ys = [float(p[1]) for p in box]
            left = int(round(min(xs)))
            right = int(round(max(xs)))
            top = int(round(min(ys)))
            bottom = int(round(max(ys)))
            width = max(width, right)
            height = max(height, bottom)
            items.append({
                "text": str(text),
                "score": float(score),
                "bounds": {
                    "left": left,
                    "top": top,
                    "right": right,
                    "bottom": bottom,
                    "cx": (left + right) // 2,
                    "cy": (top + bottom) // 2,
                },
            })
        items.sort(key=lambda it: (it["bounds"]["cy"] // 12, it["bounds"]["left"]))
        sys.stdout.write(json.dumps({
            "id": req_id,
            "ok": True,
            "width": width,
            "height": height,
            "items": items,
        }, ensure_ascii=False) + "\\n")
        sys.stdout.flush()
    except Exception as exc:
        sys.stdout.write(json.dumps({
            "id": req_id,
            "ok": False,
            "error": str(exc),
        }, ensure_ascii=False) + "\\n")
        sys.stdout.flush()
`

type WorkerResponse = {
  id?: string
  ok?: boolean
  ready?: boolean
  width?: number
  height?: number
  items?: OcrTextItem[]
  error?: string
}

type PendingCall = {
  resolve: (val: {
    width: number
    height: number
    items: OcrTextItem[]
  }) => void
  reject: (err: Error) => void
  timer: NodeJS.Timeout
}

const getOcrDir = () => path.join(DATA_DIR, "ocr")
const getWorkerScriptPath = () => path.join(getOcrDir(), "rapidocr_worker.py")

const candidatePythons = (): string[] => {
  const candidates: string[] = []
  const envPy = process.env.HOSTDECK_OCR_PYTHON?.trim()
  if (envPy) candidates.push(envPy)
  const venvPy = path.join(getOcrDir(), "venv", "bin", "python")
  if (existsSync(venvPy)) candidates.push(venvPy)
  candidates.push("python3")
  return candidates
}

let cachedPython: { path: string; checkedAt: number } | null = null
let workerProc: ChildProcessWithoutNullStreams | null = null
let workerReadyPromise: Promise<ChildProcessWithoutNullStreams> | null = null
let callSeq = 0
const pendingCalls = new Map<string, PendingCall>()

const resolveRapidOcrPython = async (): Promise<string | null> => {
  if (cachedPython && Date.now() - cachedPython.checkedAt < 60_000) {
    return cachedPython.path
  }
  for (const py of candidatePythons()) {
    try {
      await execFileAsync(py, ["-c", "import rapidocr_onnxruntime"], {
        timeout: 8_000,
      })
      cachedPython = { path: py, checkedAt: Date.now() }
      return py
    } catch {
      // 继续探测下一个候选 Python
    }
  }
  return null
}

const teardownWorker = (reason: string): void => {
  const err = new Error(reason)
  for (const pending of pendingCalls.values()) {
    clearTimeout(pending.timer)
    pending.reject(err)
  }
  pendingCalls.clear()
  if (workerProc && !workerProc.killed) {
    workerProc.kill("SIGTERM")
  }
  workerProc = null
  workerReadyPromise = null
}

const ensureWorker = async (): Promise<ChildProcessWithoutNullStreams> => {
  if (workerProc && !workerProc.killed && workerReadyPromise) {
    return workerReadyPromise
  }
  const pyPath = await resolveRapidOcrPython()
  if (!pyPath) {
    throw new PublicOperationError(
      409,
      "当前 Linux 主机未安装 rapidocr-onnxruntime，请先在数据目录 venv 或系统 python3 中安装（pip install rapidocr-onnxruntime pillow）"
    )
  }
  const dir = getOcrDir()
  mkdirSync(dir, { recursive: true })
  const scriptPath = getWorkerScriptPath()
  writeFileSync(scriptPath, RAPIDOCR_WORKER_SCRIPT, "utf8")

  const proc = spawn(pyPath, ["-u", scriptPath], {
    stdio: ["pipe", "pipe", "pipe"],
  })
  workerProc = proc

  workerReadyPromise = new Promise<ChildProcessWithoutNullStreams>(
    (resolve, reject) => {
      let settled = false
      const rl = createInterface({ input: proc.stdout })
      const startTimer = setTimeout(() => {
        if (!settled) {
          settled = true
          teardownWorker("RapidOCR 启动超时")
          reject(new PublicOperationError(500, "RapidOCR worker 启动超时"))
        }
      }, 30_000)

      proc.stderr.on("data", () => {
        // 避免 stderr 缓冲区塞满导致子进程阻塞
      })

      proc.on("exit", (code) => {
        clearTimeout(startTimer)
        if (!settled) {
          settled = true
          workerProc = null
          workerReadyPromise = null
          reject(
            new PublicOperationError(
              500,
              `RapidOCR worker 退出（code=${code ?? "null"}）`
            )
          )
        } else {
          teardownWorker(`RapidOCR worker 已退出（code=${code ?? "null"}）`)
        }
      })

      rl.on("line", (line) => {
        let msg: WorkerResponse
        try {
          msg = JSON.parse(line) as WorkerResponse
        } catch {
          return
        }
        if (!settled && typeof msg.ready === "boolean") {
          clearTimeout(startTimer)
          settled = true
          if (msg.ready) {
            resolve(proc)
          } else {
            teardownWorker(msg.error ?? "RapidOCR 初始化失败")
            reject(
              new PublicOperationError(
                500,
                `RapidOCR 初始化失败：${msg.error ?? "未知错误"}`
              )
            )
          }
          return
        }
        if (!msg.id) return
        const pending = pendingCalls.get(msg.id)
        if (!pending) return
        pendingCalls.delete(msg.id)
        clearTimeout(pending.timer)
        if (msg.ok) {
          pending.resolve({
            width: msg.width ?? 0,
            height: msg.height ?? 0,
            items: msg.items ?? [],
          })
        } else {
          pending.reject(
            new PublicOperationError(
              500,
              `RapidOCR 识图失败：${msg.error ?? "未知错误"}`
            )
          )
        }
      })
    }
  )

  return workerReadyPromise
}

export const getRapidOcrStatus = async (): Promise<{
  ready: boolean
  detail: string
  pythonPath: string | null
}> => {
  const pyPath = await resolveRapidOcrPython()
  if (!pyPath) {
    return {
      ready: false,
      detail:
        "未检测到 rapidocr-onnxruntime（可执行 python3 -m venv .data/ocr/venv && .data/ocr/venv/bin/pip install rapidocr-onnxruntime pillow 安装）",
      pythonPath: null,
    }
  }
  return {
    ready: true,
    detail: workerProc
      ? "RapidOCR (ONNX) 常驻 worker 运行中"
      : "RapidOCR (ONNX) 已就绪，首次识图时自动启动常驻 worker",
    pythonPath: pyPath,
  }
}

export const runRapidOcr = async (
  imagePath: string
): Promise<{ width: number; height: number; items: OcrTextItem[] }> => {
  const proc = await ensureWorker()
  const id = String(++callSeq)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingCalls.delete(id)
      reject(new PublicOperationError(500, "RapidOCR 识别超时（20s）"))
    }, 20_000)
    pendingCalls.set(id, { resolve, reject, timer })
    proc.stdin.write(`${JSON.stringify({ id, path: imagePath })}\n`)
  })
}
