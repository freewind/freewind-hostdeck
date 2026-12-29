import { ErrorBoundary } from "@freewind-ui/components/error-boundary"
import { PwaStatus } from "@freewind-ui/components/pwa-status"
import { FreewindUiProvider } from "@freewind-ui/input-mode"
import { Toaster } from "@freewind-ui/primitives/sonner"
import { TooltipProvider } from "@freewind-ui/primitives/tooltip"
import { activeWriteCount, subscribeWrites } from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import {
  QueryClient,
  QueryClientProvider,
  useIsMutating,
} from "@tanstack/react-query"
import { createRouter, RouterProvider } from "@tanstack/react-router"
import { rootRoute } from "@web/App"
import { usePendingRequests } from "@web/features/tasks/pending-requests"
import { useActiveTasks } from "@web/features/tasks/queries"
import { useHasProtectedEdits } from "@web/hooks/use-edit-protection"
import {
  useInputModePreference,
  useResolvedInputMode,
} from "@web/hooks/use-input-mode-preference"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import {
  useResolvedTheme,
  useThemePreference,
} from "@web/hooks/use-theme-preference"
import { logduck } from "@web/lib/logduck"
import { StrictMode, useSyncExternalStore } from "react"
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

const useHostDeckPwaStatus = () => {
  const pending = usePendingRequests()
  const editing = useHasProtectedEdits()
  const { online, registrationFailed } = usePwaStatus()
  const mutations = useIsMutating()
  const writes = useSyncExternalStore(
    subscribeWrites,
    activeWriteCount,
    () => 0
  )
  // 未登录时不能发起这个请求：它的 401 会在登录成功后被派发；且固定查询本机任务，避免在全局/远程视图下打错主机。
  const tasks = useActiveTasks(online, LOCAL_HOST_ID)
  const updateBlocked =
    editing ||
    pending.length > 0 ||
    mutations > 0 ||
    writes > 0 ||
    tasks.isLoading ||
    tasks.isError ||
    (tasks.data?.tasks.length ?? 0) > 0
  const { updateAvailable, applyUpdate } = usePwaStatus(updateBlocked)

  return {
    online,
    registrationFailed,
    updateAvailable,
    updateBlocked,
    onApplyUpdate: applyUpdate,
  }
}

const AppContent = () => {
  const pwaStatus = useHostDeckPwaStatus()
  return (
    <>
      <RouterProvider router={router} />
      <PwaStatus {...pwaStatus} />
      <Toaster position="top-center" closeButton richColors />
    </>
  )
}

const Root = () => {
  const themePreference = useThemePreference()
  const resolvedTheme = useResolvedTheme(themePreference)
  const inputModePreference = useInputModePreference()
  const resolvedInputMode = useResolvedInputMode(inputModePreference)

  return (
    <StrictMode>
      <FreewindUiProvider theme={resolvedTheme} inputMode={resolvedInputMode}>
        <ErrorBoundary
          title="界面渲染失败"
          resetLabel="重新加载"
          onError={(error, info) =>
            logduck.reportErrorBoundary(error, info.componentStack)
          }
          onReset={() => window.location.reload()}
        >
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <AppContent />
            </TooltipProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </FreewindUiProvider>
    </StrictMode>
  )
}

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
