import { createElement } from "react"
import { vi } from "vitest"

vi.mock("@/app/(create)/components/icon-placeholder", () => ({
  IconPlaceholder: ({
    lucide: _lucide,
    tabler: _tabler,
    hugeicons: _hugeicons,
    phosphor: _phosphor,
    remixicon: _remixicon,
    ...svgProps
  }: Record<string, unknown>) =>
    createElement("svg", { "data-slot": "icon-placeholder", ...svgProps }),
}))
