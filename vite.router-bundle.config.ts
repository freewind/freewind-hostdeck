import { defineConfig, mergeConfig } from "vite"
import base from "./vite.config.ts"

/**
 * Router 端单文件部署包：前后端与依赖全部打进一个 hostdeck.mjs，
 * 不读取仓库结构、package.json 或 node_modules。
 */
export default defineConfig((env) =>
  mergeConfig(base(env), {
    publicDir: false,
    define: { __HOSTDECK_BUNDLE__: "true" },
    ssr: { noExternal: true, target: "node" },
    build: {
      outDir: "dist-router",
      emptyOutDir: true,
      rolldownOptions: {
        // sharp 含平台原生二进制，由目标机器的 node_modules 提供，不内联进跨平台单文件。
        external: ["sharp"],
        output: { codeSplitting: false, entryFileNames: "hostdeck.mjs" },
      },
    },
  })
)
