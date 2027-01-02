import { Button } from "@freewind-ui/primitives/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { CircleHelp } from "lucide-react"
import type { ReactNode } from "react"

export const bytesText = (bytes: number): string =>
  bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`

export const GeoIntro = (props: { children: ReactNode }) => (
  <div className="space-y-1 rounded-md border bg-subtle/40 px-3 py-2 text-xs leading-5 text-muted-foreground">
    {props.children}
  </div>
)

export const HeaderHelp = (props: { label: string; children: ReactNode }) => (
  <span className="flex items-center gap-1">
    {props.label}
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`说明：${props.label}`}
          >
            <CircleHelp aria-hidden="true" />
          </Button>
        }
      />
      <PopoverContent className="w-[min(92vw,360px)] text-xs">
        {props.children}
      </PopoverContent>
    </Popover>
  </span>
)
