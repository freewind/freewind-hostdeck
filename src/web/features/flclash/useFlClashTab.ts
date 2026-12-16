import { useUrlTab } from "@web/hooks/use-url-tab"

/** FlClash / Mihomo 页的顶级分区。 */
export const FLCLASH_TABS = [
  { key: "status", label: "状态" },
  { key: "lanSubscription", label: "统一出口" },
  { key: "builder", label: "配置组装" },
  { key: "providers", label: "订阅源" },
  { key: "proxyGroups", label: "代理组" },
  { key: "ruleSets", label: "规则集" },
  { key: "routing", label: "生效分流" },
  { key: "resources", label: "规则库与配置" },
  { key: "traffic", label: "流量分析" },
] as const

export type FlClashTab = (typeof FLCLASH_TABS)[number]["key"]

const DEFAULT_TAB: FlClashTab = "status"
const TAB_KEYS: readonly FlClashTab[] = FLCLASH_TABS.map((item) => item.key)

export const useFlClashTab = (): {
  tab: FlClashTab
  selectTab: (tab: FlClashTab) => void
} => useUrlTab("flclashTab", TAB_KEYS, DEFAULT_TAB)
