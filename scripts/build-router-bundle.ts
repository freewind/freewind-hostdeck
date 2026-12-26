import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { gzipSync } from "node:zlib"
import pkg from "../package.json" with { type: "json" }

const root = path.resolve(import.meta.dirname, "..")
const distDir = path.join(root, "dist")
const generatedDir = path.join(root, "generated", "router-bundle")

const gitSha = (() => {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root })
      .toString()
      .trim()
  } catch {
    return "nogit"
  }
})()
const version = `${pkg.version}+${gitSha}`
const builtAt = Date.now()

if (!fs.existsSync(path.join(distDir, "index.html"))) {
  throw new Error("缺少前端构建产物 dist/index.html，请先执行 pnpm build")
}

const collectFiles = (dir: string, prefix = ""): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory()
      ? collectFiles(path.join(dir, entry.name), rel)
      : [rel]
  })

const files = collectFiles(distDir).sort()
fs.mkdirSync(generatedDir, { recursive: true })

const entries = files.map((rel) => {
  const compressed = gzipSync(fs.readFileSync(path.join(distDir, rel)))
  return `  ${JSON.stringify(rel)}: ${JSON.stringify(compressed.toString("base64"))},`
})

fs.writeFileSync(
  path.join(generatedDir, "embed-assets.ts"),
  `// 由 scripts/build-router-bundle.ts 自动生成，请勿手改。\nexport const EMBEDDED_WEB_ASSETS: Record<string, string> = {\n${entries.join("\n")}\n}\n`
)

fs.writeFileSync(
  path.join(generatedDir, "entry.ts"),
  `// 由 scripts/build-router-bundle.ts 自动生成，请勿手改。
import { main as runValidationWorker } from "@server/database/backups/validation-worker"
import { main as runMutationWorker } from "@server/database/mutation-worker"
import { main as runQueryWorker } from "@server/database/query-worker"
import { startServer } from "@server/main"
import { main as runTaskWorker } from "@server/task-worker"
import { EMBEDDED_WEB_ASSETS } from "./embed-assets"

const workerFlag = process.argv.indexOf("--worker")
const role = workerFlag >= 0 ? process.argv[workerFlag + 1] : undefined

if (role === "task") {
  await runTaskWorker()
} else if (role === "query") {
  await runQueryWorker()
} else if (role === "mutation") {
  await runMutationWorker()
} else if (role === "validation") {
  await runValidationWorker()
} else {
  await startServer({ embeddedAssets: EMBEDDED_WEB_ASSETS })
}
`
)

execFileSync(
  "pnpm",
  [
    "exec",
    "vite",
    "build",
    "--config",
    "vite.router-bundle.config.ts",
    "--ssr",
    "generated/router-bundle/entry.ts",
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, HOSTDECK_BUILT_AT: String(builtAt) },
  }
)

const bundleFile = path.join(root, "dist-router", "hostdeck.mjs")
const bundleBytes = fs.readFileSync(bundleFile)
const sha256 = createHash("sha256").update(bundleBytes).digest("hex")
const metaFile = path.join(root, "dist-router", "hostdeck.meta.json")
fs.writeFileSync(
  metaFile,
  `${JSON.stringify(
    {
      version,
      builtAt,
      size: bundleBytes.byteLength,
      sha256,
    },
    null,
    2
  )}\n`
)
const sizeMb = (bundleBytes.byteLength / 1024 / 1024).toFixed(1)
console.log(
  `已生成 ${path.relative(root, bundleFile)}（${sizeMb} MB，${version}，sha256:${sha256.slice(0, 8)}）`
)
