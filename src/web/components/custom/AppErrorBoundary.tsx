import { Button } from "@web/components/ui/button"
import { logduck } from "@web/lib/logduck"
import { AlertTriangle, RefreshCw } from "lucide-react"
import { Component, type ErrorInfo, type ReactNode } from "react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"

type Props = { children: ReactNode }
type State = { error: Error | null }

/**
 * 根级渲染兜底边界：单个功能页由内部的 HostFeatureErrorBoundary 接管，
 * 这里只兜住外壳或根组件崩溃，避免白屏并把 componentStack 上报出去。
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logduck.reportErrorBoundary(error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto flex min-h-svh w-full max-w-xl flex-col justify-center gap-4 p-4 sm:p-6">
        <Alert variant="destructive" role="alert">
          <AlertTriangle aria-hidden="true" />
          <AlertTitle>界面渲染失败</AlertTitle>
          <AlertDescription className="mt-1 space-y-1">
            <p>{this.state.error.message || "渲染异常"}</p>
          </AlertDescription>
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => window.location.reload()}>
            <RefreshCw aria-hidden="true" />
            重新加载
          </Button>
        </div>
      </div>
    )
  }
}
