/**
 * 开发机发布 CLI：一行命令把构建产物上传到 router 上的 HostDeck 应用商店，或登记 Web 入口。
 *
 * 示例：
 *   tsx scripts/fwstore-publish.ts \
 *     --server http://192.168.1.2:51510 \
 *     --id freewind-launcher --name "Freewind Launcher" \
 *     --kind macos-app --platform darwin --arch arm64 \
 *     --version 0.3.0+abc1234 --build 2026122701 \
 *     --bundle-id com.freewind.launcher \
 *     --file ./FreewindLauncher.app.zip --notes "优化搜索"
 */
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"

const parseArgs = (argv: string[]): Record<string, string> => {
  const out: Record<string, string> = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token?.startsWith("--")) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith("--")) {
      out[key] = next
      i += 1
    } else {
      out[key] = "true"
    }
  }
  return out
}

const computeFileSha256 = async (filePath: string): Promise<string> => {
  const hash = createHash("sha256")
  for await (const chunk of fs.createReadStream(filePath)) {
    hash.update(chunk as Buffer)
  }
  return hash.digest("hex")
}

const main = async (): Promise<void> => {
  const args = parseArgs(process.argv.slice(2))
  const server = (args.server ?? process.env.FWSTORE_SERVER ?? "").replace(
    /\/+$/,
    ""
  )
  const id = args.id ?? ""
  const kind = args.kind ?? ""
  if (!server || !id || !kind) {
    console.error(
      "用法: tsx scripts/fwstore-publish.ts --server http://192.168.1.2:51510 --id <id> --kind <macos-app|android-apk|cli|web> [选项]"
    )
    process.exit(1)
  }

  // Web 入口不需要上传制品文件，直接写入应用元数据即可
  if (kind === "web") {
    const url = `${server}/api/store/apps/${encodeURIComponent(id)}`
    const response = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id,
        name: args.name ?? id,
        kind: "web",
        description: args.description ?? "",
        bundleId: null,
        packageName: null,
        cliName: null,
        webUrl: args.url ?? null,
        appName: null,
      }),
    })
    const text = await response.text()
    if (!response.ok) {
      throw new Error(`登记 Web 应用失败（HTTP ${response.status}）：${text}`)
    }
    console.log(`已登记 Web 入口：${id}`)
    return
  }

  const filePath = args.file ? path.resolve(args.file) : ""
  const platform = args.platform ?? ""
  const version = args.version ?? ""
  if (!filePath || !fs.existsSync(filePath) || !platform || !version) {
    throw new Error("缺少必要参数：--file（需存在）、--platform、--version")
  }

  const stat = fs.statSync(filePath)
  const sha256 = await computeFileSha256(filePath)
  const params = new URLSearchParams({
    platform,
    arch: args.arch ?? "any",
    version,
    buildCode: args.build ?? String(Math.floor(Date.now() / 1000)),
    filename: args.filename ?? path.basename(filePath),
    sha256,
    notes: args.notes ?? "",
    kind,
    name: args.name ?? id,
    description: args.description ?? "",
  })
  if (args["bundle-id"]) params.set("bundleId", args["bundle-id"])
  if (args["package-name"]) params.set("packageName", args["package-name"])
  if (args["cli-name"]) params.set("cliName", args["cli-name"])
  if (args["app-name"]) params.set("appName", args["app-name"])

  const uploadUrl = `${server}/api/store/apps/${encodeURIComponent(id)}/artifacts?${params.toString()}`
  console.log(
    `正在上传 ${path.basename(filePath)} (${(stat.size / 1024 / 1024).toFixed(2)} MB) → ${server}`
  )
  const bodyStream = Readable.toWeb(
    fs.createReadStream(filePath)
  ) as ReadableStream<Uint8Array>
  const requestInit: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(stat.size),
    },
    body: bodyStream,
    duplex: "half",
  }
  const response = await fetch(uploadUrl, requestInit)
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`上传失败（HTTP ${response.status}）：${text}`)
  }
  console.log(`发布成功：${text}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
