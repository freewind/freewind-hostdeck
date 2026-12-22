import { ErrorBoundary } from "@freewind-ui/components/error-boundary"
import { logduck } from "@web/lib/logduck"
import type { ReactNode } from "react"

/**
 * 根级渲染兜底边界：单个功能页由内部的 HostFeatureErrorBoundary 接管，
 * 这里只兜住外壳或根组件崩溃，避免白屏并把 componentStack 上报出去。
 */
export const AppErrorBoundary = ({ children }: { children: ReactNode }) => (
  <ErrorBoundary
    title="界面渲染失败"
    resetLabel="重新加载"
    onError={(error, info) =>
      logduck.reportErrorBoundary(error, info.componentStack)
    }
    onReset={() => window.location.reload()}
  >
    {children}
  </ErrorBoundary>
)
