import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import { reportErrorBoundary } from "@web/lib/logduck"
import { AlertTriangle, RefreshCw, Server } from "lucide-react"
import { Component, type ErrorInfo, type ReactNode } from "react"

type Props = {
  hostLabel: string
  featureLabel: string
  onOpenHostSettings: () => void
  children: ReactNode
}

type State = {
  error: Error | null
}

/**
 * 功能区错误兜底边界：
 * 不同电脑的系统环境、配置文件或命令可用性可能不一致；单个功能渲染出错时
 * 仅在当前页面展示错误信息，绝不拖垮顶部主机标签栏与其它功能切换。
 */
export class HostFeatureErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportErrorBoundary(error, info.componentStack, {
      host: this.props.hostLabel,
      feature: this.props.featureLabel,
    })
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4 sm:p-6">
        <Alert variant="destructive" role="alert">
          <AlertTriangle aria-hidden="true" />
          <AlertTitle>
            「{this.props.hostLabel}」上的「{this.props.featureLabel}」出现错误
          </AlertTitle>
          <AlertDescription className="mt-1 space-y-1">
            <p>{this.state.error.message || "页面渲染失败"}</p>
            <p className="text-xs opacity-80">
              可能是该电脑暂不支持此功能、配置文件路径不同或服务返回了异常数据。
            </p>
          </AlertDescription>
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => this.setState({ error: null })}
          >
            <RefreshCw aria-hidden="true" />
            重试
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={this.props.onOpenHostSettings}
          >
            <Server aria-hidden="true" />
            主机设置
          </Button>
        </div>
      </div>
    )
  }
}
