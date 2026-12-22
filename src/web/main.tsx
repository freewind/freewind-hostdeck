import { FreewindUiProvider } from "@freewind-ui/input-mode"
import { Toaster } from "@freewind-ui/primitives/sonner"
import { TooltipProvider } from "@freewind-ui/primitives/tooltip"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createRouter, RouterProvider } from "@tanstack/react-router"
import { rootRoute } from "@web/App"
import { AppErrorBoundary } from "@web/components/custom/AppErrorBoundary"
import { PwaStatus } from "@web/components/custom/PwaStatus"
import { logduck } from "@web/lib/logduck"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@web/index.css"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      staleTime: 1000,
    },
    mutations: {
      retry: false,
      networkMode: "always",
    },
  },
})

// 路由树只有根路由：URL 状态（?feature= 等）由 router 管理，页面分发仍在 App 内。
const router = createRouter({ routeTree: rootRoute })

const Root = () => (
  <StrictMode>
    <FreewindUiProvider>
      <AppErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <RouterProvider router={router} />
            <PwaStatus />
            <Toaster position="top-center" closeButton richColors />
          </TooltipProvider>
        </QueryClientProvider>
      </AppErrorBoundary>
    </FreewindUiProvider>
  </StrictMode>
)

logduck.installGlobalErrorHooks()
logduck.info("web_started", {
  tag: "lifecycle",
  extra: {
    standalone:
      typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches,
  },
})

const container = document.getElementById("root")
if (!container) {
  throw new Error("[hostdeck] 找不到 #root 挂载点")
}

createRoot(container).render(<Root />)
