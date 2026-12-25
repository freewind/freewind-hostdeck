import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { devApiPlugin } from "./api-middleware.ts"
import pkg from "./package.json" with { type: "json" }
import { componentSourcePlugin } from "./scripts/component-source-plugin.ts"
import { resolveServerPort } from "./src/server/env.ts"

const root = fileURLToPath(new URL(".", import.meta.url))
const workspaceRoot = path.resolve(root, "..")

/** 版本号 = package.json 版本 + git short sha；构建时注入，日志与心跳据此区分版本基线。 */
const gitSha = (() => {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: root,
    })
      .toString()
      .trim()
  } catch {
    return "nogit"
  }
})()
const appVersion = `${pkg.version}+${gitSha}`
const builtAtRaw = Number(process.env.HOSTDECK_BUILT_AT)
const appBuiltAt =
  Number.isFinite(builtAtRaw) && builtAtRaw > 0
    ? Math.floor(builtAtRaw)
    : Date.now()

export default defineConfig(({ command }) => ({
  define: {
    __HOSTDECK_VERSION__: JSON.stringify(appVersion),
    __HOSTDECK_BUILT_AT__: JSON.stringify(appBuiltAt),
  },
  plugins: [
    devApiPlugin(),
    react(),
    tailwindcss(),
    componentSourcePlugin({
      include: [
        path.join(root, "src/web"),
        path.join(workspaceRoot, "freewind-ui-library/src/ui"),
      ],
      normalizeSource: (absPath) => {
        const uiMarker = "/freewind-ui-library/src/ui/"
        const uiIdx = absPath.indexOf(uiMarker)
        if (uiIdx >= 0) {
          return `freewind-ui-library/src/ui/${absPath.slice(uiIdx + uiMarker.length)}`
        }
        const appMarker = "/src/web/"
        const appIdx = absPath.indexOf(appMarker)
        if (appIdx >= 0) {
          return `src/web/${absPath.slice(appIdx + appMarker.length)}`
        }
        return null
      },
    }),
  ],
  resolve: {
    alias: {
      "@/components/freewind": `${root}src/web/components/vendor/freewind/_template`,
      "@freewind-ui": `${root}../freewind-ui-library/src/ui`,
      "@/hooks": `${root}src/web/hooks`,
      "@/lib": `${root}src/web/lib`,
      "@web": `${root}src/web`,
      "@server": `${root}src/server`,
      "@shared": `${root}src/shared`,
      // 官方 agent-elements 里用到 next/dynamic；本项目是 Vite，用本地等价实现替掉。
      "next/dynamic": `${root}src/web/lib/next-dynamic.tsx`,
    },
    dedupe: [
      "react",
      "react-dom",
      "lucide-react",
      "@base-ui/react",
      "sonner",
      "cn",
      "class-variance-authority",
      "react-resizable-panels",
      "@tanstack/react-virtual",
    ],
  },
  // 端口取 package.json 的 ports.dev 且 strict：被占用时直接启动失败，不自动换端口。
  // host 用 0.0.0.0：手机在同一局域网可直接访问；安全边界靠访问密码，不靠回环绑定。
  server:
    command === "serve"
      ? {
          port: resolveServerPort("dev"),
          strictPort: true,
          host: "0.0.0.0",
          fs: { allow: [root, `${root}../freewind-ui-library`] },
        }
      : { fs: { allow: [root, `${root}../freewind-ui-library`] } },
  build: {
    outDir: "dist",
    // 服务端要产出两个入口（主进程与任务执行子进程），第二次构建不能清空第一次的产物。
    emptyOutDir: process.env.VITE_KEEP_OUT_DIR === "1" ? false : undefined,
  },
}))
