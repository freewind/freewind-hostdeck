import { SquareIcon } from "lucide-react"
import { Suspense } from "react"
import type { IconLibraryName } from "./icons/create-icon-loader"
import { IconLucide } from "./icons/icon-lucide"

type Props = { [K in IconLibraryName]?: string } & React.ComponentProps<"svg">

export function IconPlaceholder({
  lucide,
  tabler: _tabler,
  hugeicons: _hugeicons,
  phosphor: _phosphor,
  remixicon: _remixicon,
  ...props
}: Props) {
  if (!lucide) return null

  return (
    <Suspense fallback={<SquareIcon {...props} />}>
      <IconLucide name={lucide} {...props} />
    </Suspense>
  )
}
