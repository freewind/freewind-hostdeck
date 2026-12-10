import { useUrlTab } from "@web/hooks/use-url-tab"

/** Caddy 页的两个主体分区：规则编辑与直接编辑 Caddyfile 配置文件。 */
export const CADDY_TABS = [
  { key: "rules", label: "规则" },
  { key: "config", label: "配置文件" },
] as const

export type CaddyTab = (typeof CADDY_TABS)[number]["key"]

const DEFAULT_CADDY_TAB: CaddyTab = "rules"

const TAB_KEYS: readonly CaddyTab[] = CADDY_TABS.map((item) => item.key)

export const useCaddyTab = (): {
  tab: CaddyTab
  selectTab: (tab: CaddyTab) => void
} => useUrlTab("caddyTab", TAB_KEYS, DEFAULT_CADDY_TAB)
