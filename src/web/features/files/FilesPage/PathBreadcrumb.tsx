import type { PathCrumb } from "@web/features/files/domain"
import { FilePath } from "@/components/freewind/file-path"
import { FitPath } from "@/components/freewind/fit-path"

type PathBreadcrumbProps = {
  crumbs: PathCrumb[]
  onNavigate: (path: string) => void
}

/**
 * 当前路径面包屑：使用 freewind FitPath，空间不足时自动从最外层收进下拉菜单，
 * 末端当前目录始终保持可见。
 */
export const PathBreadcrumb = ({ crumbs, onNavigate }: PathBreadcrumbProps) => {
  if (crumbs.length === 0) return null
  if (crumbs.length === 1) {
    const only = crumbs[0]
    return <FilePath path={only.path}>{only.name}</FilePath>
  }

  const first = crumbs[0]
  const current = crumbs[crumbs.length - 1]
  const ancestors = crumbs.slice(1, -1).map((crumb) => ({
    key: crumb.path,
    label: crumb.name,
    onSelect: () => onNavigate(crumb.path),
  }))

  return (
    <FitPath
      start={{
        key: first.path,
        label: first.name,
        onSelect: () => onNavigate(first.path),
      }}
      ancestors={ancestors}
      current={current.name}
    />
  )
}
