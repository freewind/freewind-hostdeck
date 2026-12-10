import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import type { FsIndexSettings } from "@shared/api-contract"

const execFileAsync = promisify(execFile)

export type FsEventsCursor = {
  volumeUuid: string
  lastEventId: string
  updatedAt: number
}

export type FsEventsQueryResult = {
  supported: boolean
  volumeUuid: string
  currentEventId: string
  mustFullRebuild: boolean
  reason: string | null
  changedDirs: string[]
}

const FSEVENTS_SWIFT_SOURCE = `import Foundation
import CoreServices

func getRootVolumeUuid() -> String {
    var st = stat()
    guard stat("/", &st) == 0,
          let uuid = FSEventsCopyUUIDForDevice(st.st_dev),
          let cfStr = CFUUIDCreateString(nil, uuid) else {
        return ""
    }
    return cfStr as String
}

func emitJson(_ obj: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
       let text = String(data: data, encoding: .utf8) {
        print(text)
    }
}

let args = CommandLine.arguments
let mode = args.count > 1 ? args[1] : "snapshot"
let volumeUuid = getRootVolumeUuid()
let currentId = FSEventsGetCurrentEventId()

if mode == "snapshot" {
    emitJson([
        "supported": !volumeUuid.isEmpty,
        "volumeUuid": volumeUuid,
        "currentEventId": String(currentId),
        "mustFullRebuild": false,
        "reason": volumeUuid.isEmpty ? "无法获取根目录磁盘卷 UUID" : NSNull(),
        "changedDirs": []
    ])
    exit(0)
}

if mode == "since" {
    let expectedUuid = args.count > 2 ? args[2] : ""
    let sinceStr = args.count > 3 ? args[3] : "0"
    guard let sinceId = UInt64(sinceStr) else {
        emitJson([
            "supported": true,
            "volumeUuid": volumeUuid,
            "currentEventId": String(currentId),
            "mustFullRebuild": true,
            "reason": "无效的 FSEvents 事件游标",
            "changedDirs": []
        ])
        exit(0)
    }
    if !expectedUuid.isEmpty && !volumeUuid.isEmpty && expectedUuid != volumeUuid {
        emitJson([
            "supported": true,
            "volumeUuid": volumeUuid,
            "currentEventId": String(currentId),
            "mustFullRebuild": true,
            "reason": "磁盘卷标识已变更，需要执行全量重建",
            "changedDirs": []
        ])
        exit(0)
    }
    if sinceId >= currentId {
        emitJson([
            "supported": true,
            "volumeUuid": volumeUuid,
            "currentEventId": String(currentId),
            "mustFullRebuild": false,
            "reason": NSNull(),
            "changedDirs": []
        ])
        exit(0)
    }

    final class Collector {
        var dirs = Set<String>()
        var mustFullRebuild = false
        var reason: String? = nil
        var done = false
        let sem = DispatchSemaphore(value: 0)
    }

    let collector = Collector()
    var ctx = FSEventStreamContext(
        version: 0,
        info: Unmanaged.passUnretained(collector).toOpaque(),
        retain: nil,
        release: nil,
        copyDescription: nil
    )
    let cb: FSEventStreamCallback = { _, info, numEvents, eventPaths, eventFlags, _ in
        guard let info = info else { return }
        let col = Unmanaged<Collector>.fromOpaque(info).takeUnretainedValue()
        let paths = unsafeBitCast(eventPaths, to: NSArray.self)
        for i in 0..<numEvents {
            let flag = eventFlags[i]
            if (flag & UInt32(kFSEventStreamEventFlagHistoryDone)) != 0 {
                col.done = true
                col.sem.signal()
                return
            }
            if (flag & UInt32(kFSEventStreamEventFlagMustScanSubDirs)) != 0 ||
               (flag & UInt32(kFSEventStreamEventFlagKernelDropped)) != 0 ||
               (flag & UInt32(kFSEventStreamEventFlagUserDropped)) != 0 ||
               (flag & UInt32(kFSEventStreamEventFlagRootChanged)) != 0 ||
               (flag & UInt32(kFSEventStreamEventFlagEventIdsWrapped)) != 0 {
                col.mustFullRebuild = true
                col.reason = "系统 FSEvents 事件历史已被截断或丢失，需要执行全量重建"
            }
            if let p = paths[i] as? String {
                col.dirs.insert(p)
            }
        }
    }

    let flags = UInt32(kFSEventStreamCreateFlagUseCFTypes | kFSEventStreamCreateFlagNoDefer)
    guard let stream = FSEventStreamCreate(nil, cb, &ctx, ["/" as CFString] as CFArray, sinceId, 0, flags) else {
        emitJson([
            "supported": false,
            "volumeUuid": volumeUuid,
            "currentEventId": String(currentId),
            "mustFullRebuild": true,
            "reason": "无法创建 FSEvents 事件流",
            "changedDirs": []
        ])
        exit(0)
    }

    let q = DispatchQueue(label: "hostdeck.fsevents.query")
    FSEventStreamSetDispatchQueue(stream, q)
    FSEventStreamStart(stream)
    let waitRes = collector.sem.wait(timeout: .now() + 10)
    FSEventStreamStop(stream)
    FSEventStreamInvalidate(stream)
    FSEventStreamRelease(stream)

    if waitRes == .timedOut && !collector.done {
        emitJson([
            "supported": true,
            "volumeUuid": volumeUuid,
            "currentEventId": String(currentId),
            "mustFullRebuild": true,
            "reason": "读取 FSEvents 历史事件超时，建议执行全量重建",
            "changedDirs": []
        ])
        exit(0)
    }

    emitJson([
        "supported": true,
        "volumeUuid": volumeUuid,
        "currentEventId": String(currentId),
        "mustFullRebuild": collector.mustFullRebuild,
        "reason": collector.reason ?? NSNull(),
        "changedDirs": Array(collector.dirs)
    ])
    exit(0)
}
`

const SOURCE_HASH = createHash("sha256")
  .update(FSEVENTS_SWIFT_SOURCE)
  .digest("hex")
  .slice(0, 12)

const ensureHelperBinary = async (indexDir: string): Promise<string | null> => {
  if (process.platform !== "darwin") return null
  const binDir = path.join(indexDir, "bin")
  const binPath = path.join(binDir, "fsevents-query")
  const hashPath = path.join(binDir, "fsevents-query.sha")
  const srcPath = path.join(binDir, "fsevents-query.swift")
  if (
    existsSync(binPath) &&
    existsSync(hashPath) &&
    readFileSync(hashPath, "utf8").trim() === SOURCE_HASH
  ) {
    return binPath
  }
  try {
    mkdirSync(binDir, { recursive: true })
    writeFileSync(srcPath, FSEVENTS_SWIFT_SOURCE, "utf8")
    await execFileAsync("swiftc", ["-O", srcPath, "-o", binPath], {
      timeout: 60_000,
    })
    writeFileSync(hashPath, SOURCE_HASH, "utf8")
    return binPath
  } catch {
    return null
  }
}

const runHelper = async (
  indexDir: string,
  args: string[]
): Promise<FsEventsQueryResult> => {
  const bin = await ensureHelperBinary(indexDir)
  if (!bin) {
    return {
      supported: false,
      volumeUuid: "",
      currentEventId: "0",
      mustFullRebuild: true,
      reason: "当前系统不支持 macOS FSEvents 增量追踪",
      changedDirs: [],
    }
  }
  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout: 15_000,
      maxBuffer: 16 * 1024 * 1024,
    })
    return JSON.parse(stdout.trim()) as FsEventsQueryResult
  } catch (error) {
    return {
      supported: false,
      volumeUuid: "",
      currentEventId: "0",
      mustFullRebuild: true,
      reason: `FSEvents 查询失败：${error instanceof Error ? error.message : String(error)}`,
      changedDirs: [],
    }
  }
}

export const getCurrentFsEventsCursor = async (
  indexDir: string
): Promise<FsEventsCursor | null> => {
  const res = await runHelper(indexDir, ["snapshot"])
  if (!res.supported || !res.volumeUuid || !res.currentEventId) return null
  return {
    volumeUuid: res.volumeUuid,
    lastEventId: res.currentEventId,
    updatedAt: Date.now() / 1000,
  }
}

export const queryFsEventsSince = async (
  volumeUuid: string,
  sinceEventId: string,
  indexDir: string
): Promise<FsEventsQueryResult> =>
  runHelper(indexDir, ["since", volumeUuid, sinceEventId])

const normalizeDir = (raw: string): string => {
  if (!raw || raw === "/") return "/"
  let trimmed = raw
  while (trimmed.length > 1 && trimmed.endsWith("/")) {
    trimmed = trimmed.slice(0, -1)
  }
  return trimmed || "/"
}

const isUnder = (target: string, prefix: string): boolean =>
  prefix === "/" || target === prefix || target.startsWith(`${prefix}/`)

/**
 * 把 FSEvents 返回的变动目录去重、过滤排除路径、折叠进 foldedNames 目录，
 * 并合并父子包含关系，避免重复扫描。
 */
export const collapseChangedDirs = (
  rawDirs: readonly string[],
  settings: Pick<FsIndexSettings, "prunePaths" | "foldedNames">
): string[] => {
  const prunePaths = settings.prunePaths.map(normalizeDir)
  const foldedNames = new Set(settings.foldedNames)
  const normalized = new Set<string>()

  for (const raw of rawDirs) {
    let dir = normalizeDir(raw)
    if (prunePaths.some((p) => p !== "/" && isUnder(dir, p))) continue

    // 若变动发生在折叠目录内部，只需刷新折叠目录本身
    if (dir !== "/") {
      const parts = dir.split("/").filter(Boolean)
      const foldedIdx = parts.findIndex((seg) => foldedNames.has(seg))
      if (foldedIdx !== -1) {
        dir = `/${parts.slice(0, foldedIdx + 1).join("/")}`
      }
    }
    normalized.add(dir)
  }

  const sorted = [...normalized].sort((a, b) => a.length - b.length)
  const collapsed: string[] = []
  for (const dir of sorted) {
    if (collapsed.some((parent) => isUnder(dir, parent))) continue
    collapsed.push(dir)
  }
  return collapsed
}
