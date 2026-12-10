// 官方的 icon-placeholder.tsx 读 URL 参数（nuqs + next/navigation + registry/config），
// 在 Vite 项目里跑不起来，这里重写成只依赖 localStorage 的版本。
//
// 与官方保持一致的几点：五个图标库存成并排的 prop；按当前库取对应名字；
// 名字不存在返回 null；Suspense fallback 用 SquareIcon。
// 多出的一步是把五个库名 prop 从传给 SVG 的属性里剥掉，否则它们会落到 <svg> 上。

import { SquareIcon } from "lucide-react"
import { Suspense } from "react"
import type { IconLibraryName } from "./icons/create-icon-loader"
import { IconHugeicons } from "./icons/icon-hugeicons"
import { IconLucide } from "./icons/icon-lucide"
import { IconPhosphor } from "./icons/icon-phosphor"
import { IconRemixicon } from "./icons/icon-remixicon"
import { IconTabler } from "./icons/icon-tabler"
import { useIconLibrary } from "./use-icon-library"

type Props = { [K in IconLibraryName]: string } & React.ComponentProps<"svg">

export function IconPlaceholder({
  lucide,
  tabler,
  hugeicons,
  phosphor,
  remixicon,
  ...props
}: Props) {
  const iconLibrary = useIconLibrary()
  const iconName = { lucide, tabler, hugeicons, phosphor, remixicon }[iconLibrary]

  if (!iconName) return null

  return (
    <Suspense fallback={<SquareIcon {...props} />}>
      {iconLibrary === "lucide" && <IconLucide name={iconName} {...props} />}
      {iconLibrary === "tabler" && <IconTabler name={iconName} {...props} />}
      {iconLibrary === "hugeicons" && <IconHugeicons name={iconName} {...props} />}
      {iconLibrary === "phosphor" && <IconPhosphor name={iconName} {...props} />}
      {iconLibrary === "remixicon" && <IconRemixicon name={iconName} {...props} />}
    </Suspense>
  )
}
