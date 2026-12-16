import { Spinner } from "@web/components/ui/spinner"
import type { ReactNode } from "react"
import { Flex } from "@/components/freewind/flex"

type PageHeaderProps = {
  /** 页面标题文本。 */
  title: string
  /** 页面主查询首屏加载中：标题旁显示加载指示，读取完成后消失。 */
  loading?: boolean
  /** 标题字号等样式；个别页面现状与默认不同时按现状传入。 */
  titleClassName?: string
  /** 标题右侧的其它内容与操作区。 */
  children?: ReactNode
}

/**
 * 页面顶部标题区。
 *
 * 首屏主查询读取期间在标题旁显示加载指示，让用户先看到页面已经在读数据；局部刷新
 * 与轮询不要传 loading，避免标题反复闪动。
 */
export const PageHeader = ({
  title,
  loading = false,
  titleClassName,
  children,
}: PageHeaderProps) => (
  <>
    <Flex align="center" gap={8}>
      <h1
        className={
          titleClassName
            ? `text-lg font-semibold tracking-tight ${titleClassName}`
            : "text-lg font-semibold tracking-tight"
        }
      >
        {title}
      </h1>
      {loading ? <Spinner aria-label={`${title} 加载中`} /> : null}
    </Flex>
    {children}
  </>
)
