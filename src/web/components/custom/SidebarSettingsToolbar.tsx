import { InputModeToggle } from "@freewind-ui/components/input-mode-toggle"
import { RestartButton } from "@freewind-ui/components/restart-button"
import { ThemeToggle } from "@freewind-ui/components/theme-toggle"
import { Button } from "@freewind-ui/primitives/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Separator } from "@freewind-ui/primitives/separator"
import {
  setInputModePreference,
  useInputModePreference,
} from "@web/hooks/use-input-mode-preference"
import {
  setThemePreference,
  useThemePreference,
} from "@web/hooks/use-theme-preference"
import { Settings, SquareDashed } from "lucide-react"

export type ComponentOverlayKind = "self" | "ui" | "vendor"

export const COMPONENT_OVERLAY_OPTIONS: readonly {
  kind: ComponentOverlayKind
  label: string
  dotClassName: string
}[] = [
  { kind: "self", label: "自建组件", dotClassName: "bg-destructive" },
  { kind: "ui", label: "UI库组件", dotClassName: "bg-success" },
  { kind: "vendor", label: "第三方组件", dotClassName: "bg-info" },
]

type SidebarSettingsToolbarProps = {
  overlayKinds: ComponentOverlayKind[]
  onOverlayKindsChange: (kinds: ComponentOverlayKind[]) => void
  onRestartService: () => Promise<void>
}

/**
 * 左侧栏底部设置工具条：点击齿轮弹出精简菜单，直接复用 UI Library 的
 * ThemeToggle / InputModeToggle / RestartButton 与多选组件标注菜单。
 */
export const SidebarSettingsToolbar = ({
  overlayKinds,
  onOverlayKindsChange,
  onRestartService,
}: SidebarSettingsToolbarProps) => {
  const themePref = useThemePreference()
  const inputModePref = useInputModePreference()

  const toggleKind = (kind: ComponentOverlayKind, checked: boolean) => {
    if (checked) {
      if (overlayKinds.includes(kind)) return
      onOverlayKindsChange([...overlayKinds, kind])
      return
    }
    onOverlayKindsChange(overlayKinds.filter((item) => item !== kind))
  }

  const allSelected = overlayKinds.length === COMPONENT_OVERLAY_OPTIONS.length
  const overlaySummary =
    overlayKinds.length === 0
      ? "组件标注"
      : `组件标注 (${overlayKinds.length}/${COMPONENT_OVERLAY_OPTIONS.length})`

  return (
    <div className="shrink-0 border-t px-2.5 py-2">
      <div className="flex items-center">
        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant={overlayKinds.length > 0 ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="设置"
                title="设置"
              >
                <Settings className="size-4" />
              </Button>
            }
          />
          <PopoverContent
            side="top"
            align="start"
            className="flex w-44 flex-col gap-0.5 p-1"
          >
            <ThemeToggle
              syncProvider={false}
              showLabel
              size="sm"
              variant="ghost"
              menuSide="right"
              menuAlign="end"
              value={themePref}
              onValueChange={setThemePreference}
              className="w-full justify-start"
            />

            <InputModeToggle
              syncProvider={false}
              showLabel
              size="sm"
              variant="ghost"
              menuSide="right"
              menuAlign="end"
              value={inputModePref}
              onValueChange={setInputModePreference}
              className="w-full justify-start"
            />

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    size="sm"
                    variant={overlayKinds.length > 0 ? "secondary" : "ghost"}
                    className="w-full justify-start"
                  >
                    <SquareDashed aria-hidden="true" />
                    <span>{overlaySummary}</span>
                  </Button>
                }
              />
              <DropdownMenuContent
                side="right"
                align="end"
                className="min-w-40"
              >
                {COMPONENT_OVERLAY_OPTIONS.map((opt) => (
                  <DropdownMenuCheckboxItem
                    key={opt.kind}
                    checked={overlayKinds.includes(opt.kind)}
                    onCheckedChange={(checked) =>
                      toggleKind(opt.kind, Boolean(checked))
                    }
                  >
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${opt.dotClassName}`}
                    />
                    <span>{opt.label}</span>
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() =>
                    onOverlayKindsChange(
                      allSelected
                        ? []
                        : COMPONENT_OVERLAY_OPTIONS.map((opt) => opt.kind)
                    )
                  }
                >
                  {allSelected ? "全部关闭" : "全部显示"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Separator className="my-0.5" />

            <RestartButton
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              popoverSide="right"
              label="重启本机服务"
              confirmTitle="确认重启本机服务？"
              confirmActionLabel="重启"
              probeUrl="/api/health"
              initialDelayMs={5000}
              afterRecover="reload"
              aria-label="重启本机服务"
              title="重启本机服务"
              onRestart={onRestartService}
            />
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}
