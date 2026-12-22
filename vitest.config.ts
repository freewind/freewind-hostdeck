import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"
import pkg from "./package.json" with { type: "json" }

const root = fileURLToPath(new URL(".", import.meta.url))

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

export default defineConfig({
  define: { __HOSTDECK_VERSION__: JSON.stringify(`${pkg.version}+${gitSha}`) },
  resolve: {
    alias: {
      "@/registry/bases/base/ui": `${root}src/web/components/vendor/shadcn/_template`,
      "@/registry/bases/base/hooks": `${root}src/web/hooks`,
      "@/app/(create)/components": `${root}src/web/components/vendor/shadcn/_local`,
      "@/registry-reui/bases/base/reui": `${root}src/web/components/vendor/reui/_template`,
      "@/registry-reui/bases/base/hooks": `${root}src/web/components/vendor/reui/hooks`,
      "@/components/freewind": `${root}src/web/components/vendor/freewind/_template`,
      "@freewind-ui": `${root}../freewind-ui-library/src/ui`,
      "@/hooks": `${root}src/web/hooks`,
      "@/lib": `${root}src/web/lib`,
      "@web/components/ui": `${root}src/web/components/vendor/shadcn/_template`,
      "@web": `${root}src/web`,
      "@server": `${root}src/server`,
      "@shared": `${root}src/shared`,
      // 与 vite.config.ts 保持一致：官方组件里的 next/dynamic 指向本地等价实现。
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
  server: {
    fs: {
      allow: [root, `${root}../freewind-ui-library`],
    },
  },
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}", "spec/**/*.{test,spec}.ts"],
  },
})
