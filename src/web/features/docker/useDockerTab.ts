import {
  useHostNavigate,
  useHostSearch,
} from "@web/features/hosts/host-view-context"
import { useUrlTab } from "@web/hooks/use-url-tab"

/** 虚拟机页的分区：首屏展示本机虚拟机（Colima / Lima / QEMU）与 Docker 汇总，其余按资源划分。 */
export const DOCKER_TABS = [
  { key: "overview", label: "虚拟机" },
  { key: "containers", label: "容器" },
  { key: "images", label: "镜像" },
  { key: "volumes", label: "卷" },
  { key: "networks", label: "网络" },
] as const

export type DockerTab = (typeof DOCKER_TABS)[number]["key"]

/** 默认停在虚拟机总览：打开页面即可看到全部 QEMU / Colima / Lima 实例。 */
const DEFAULT_DOCKER_TAB: DockerTab = "overview"

const TAB_KEYS: readonly DockerTab[] = DOCKER_TABS.map((item) => item.key)
const PROFILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

/**
 * 分区状态放 URL，而不是全局 store：
 * 刷新、分享链接与浏览器返回都能恢复到原分区。
 */
export const useDockerTab = (): {
  tab: DockerTab
  selectTab: (tab: DockerTab) => void
} => useUrlTab("tab", TAB_KEYS, DEFAULT_DOCKER_TAB)

/** 当前选中的 Colima profile（放 URL `?profile=blood`，刷新与分享均可恢复）。 */
export const useDockerProfile = (): {
  profile: string | undefined
  selectProfile: (next: string | undefined) => void
} => {
  const search = useHostSearch()
  const navigate = useHostNavigate()
  const raw = search.profile
  const profile =
    typeof raw === "string" && PROFILE_PATTERN.test(raw) ? raw : undefined

  return {
    profile,
    selectProfile: (next: string | undefined): void => {
      if (next === profile) return
      void navigate({
        to: ".",
        search: (prev: Record<string, string | undefined>) => ({
          ...prev,
          profile: next && PROFILE_PATTERN.test(next) ? next : undefined,
        }),
      })
    },
  }
}
