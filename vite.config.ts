import fs from "node:fs"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { devApiPlugin } from "./api-middleware.ts"
import { openApiDocsPlugin } from "./vite-openapi-docs-plugin.ts"

const root = fileURLToPath(new URL(".", import.meta.url))

const resolveDevPort = (): number => {
  const envRaw = process.env.APP_PORT
  if (envRaw !== undefined) {
    const envPort = Number(envRaw)
    if (!Number.isInteger(envPort) || envPort < 0) {
      throw new Error(`[hostdeck] APP_PORT 非法：${envRaw}`)
    }
    return envPort
  }
  const pkg = JSON.parse(fs.readFileSync(`${root}package.json`, "utf8")) as {
    ports?: { dev?: number }
  }
  const port = Number(pkg.ports?.dev)
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error("[hostdeck] package.json 缺少合法的 ports.dev")
  }
  return port
}

export default defineConfig(({ command }) => ({
  plugins: [openApiDocsPlugin(), devApiPlugin(), react(), tailwindcss()],
  resolve: {
    alias: {
      "@/registry/bases/base/ui": `${root}src/web/components/vendor/shadcn/_template`,
      "@/registry/bases/base/hooks": `${root}src/web/hooks`,
      "@/app/(create)/components": `${root}src/web/components/vendor/shadcn/_local`,
      "@/registry-reui/bases/base/reui": `${root}src/web/components/vendor/reui/_template`,
      "@/registry-reui/bases/base/hooks": `${root}src/web/components/vendor/reui/hooks`,
      "@/components/freewind": `${root}src/web/components/vendor/freewind/_template`,
      "@/hooks": `${root}src/web/hooks`,
      "@/lib": `${root}src/web/lib`,
      "@web/components/ui": `${root}src/web/components/vendor/shadcn/_template`,
      "@web": `${root}src/web`,
      "@shared": `${root}src/shared`,
      // 官方 agent-elements 里用到 next/dynamic；本项目是 Vite，用本地等价实现替掉。
      "next/dynamic": `${root}src/web/lib/next-dynamic.tsx`,
    },
  },
  // 端口取 package.json 的 ports.dev 且 strict：被占用时直接启动失败，不自动换端口。
  // host 用 0.0.0.0：手机在同一局域网可直接访问；安全边界靠访问密码，不靠回环绑定。
  server:
    command === "serve"
      ? { port: resolveDevPort(), strictPort: true, host: "0.0.0.0" }
      : undefined,
  build: {
    outDir: "dist",
    // 服务端要产出两个入口（主进程与任务执行子进程），第二次构建不能清空第一次的产物。
    emptyOutDir: process.env.VITE_KEEP_OUT_DIR === "1" ? false : undefined,
  },
}))
