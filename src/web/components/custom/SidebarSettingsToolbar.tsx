import { RestartButton } from "@freewind-ui/components/restart-button"
import { useUiConfig } from "@freewind-ui/input-mode"
import { Button } from "@freewind-ui/primitives/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Separator } from "@freewind-ui/primitives/separator"
import { Switch } from "@freewind-ui/primitives/switch"
import { ToggleGroup, ToggleGroupItem } from "@freewind-ui/primitives/toggle"
import {
  Monitor,
  Moon,
  Settings,
  Smartphone,
  SquareDashed,
  Sun,
} from "lucide-react"

type SidebarSettingsToolbarProps = {
  componentOverlayOpen: boolean
  onComponentOverlayChange: (open: boolean) => void
  onRestartService: () => Promise<void>
}

/**
 * 左侧栏底部设置工具条：统一收纳主题（浅色/深色）、交互模式（桌面/移动）、
 * 组件标注开关与重启服务按钮。
 */
export const SidebarSettingsToolbar = ({
  componentOverlayOpen,
  onComponentOverlayChange,
  onRestartService,
}: SidebarSettingsToolbarProps) => {
  const { theme, setTheme, inputMode, setInputMode } = useUiConfig()

  return (
    <div className="shrink-0 border-t px-2.5 py-2">
      <div className="flex items-center">
        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant={componentOverlayOpen ? "secondary" : "ghost"}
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
            className="w-64 space-y-3 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">主题</span>
              <ToggleGroup
                size="sm"
                value={[theme]}
                onValueChange={(values) => {
                  const next = values[0]
                  if (next === "light" || next === "dark") {
                    setTheme(next)
                  }
                }}
              >
                <ToggleGroupItem value="light" aria-label="浅色主题">
                  <Sun className="size-3.5" aria-hidden="true" />
                  浅色
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" aria-label="深色主题">
                  <Moon className="size-3.5" aria-hidden="true" />
                  深色
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">交互</span>
              <ToggleGroup
                size="sm"
                value={[inputMode]}
                onValueChange={(values) => {
                  const next = values[0]
                  if (next === "pointer" || next === "touch") {
                    setInputMode(next)
                  }
                }}
              >
                <ToggleGroupItem value="pointer" aria-label="桌面端模式">
                  <Monitor className="size-3.5" aria-hidden="true" />
                  桌面
                </ToggleGroupItem>
                <ToggleGroupItem value="touch" aria-label="移动端模式">
                  <Smartphone className="size-3.5" aria-hidden="true" />
                  移动
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <SquareDashed
                  className="size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                组件标注
              </span>
              <Switch
                aria-label="组件标注（红：自建 / 绿：UI库与第三方）"
                checked={componentOverlayOpen}
                onCheckedChange={(checked) => onComponentOverlayChange(checked)}
              />
            </div>

            <Separator />

            <RestartButton
              variant="outline"
              size="sm"
              className="w-full justify-center"
              popoverSide="top"
              label="重启当前服务"
              confirmTitle="确认重启当前服务？"
              confirmActionLabel="重启"
              probeUrl="/api/health"
              initialDelayMs={5000}
              afterRecover="reload"
              aria-label="重启当前服务"
              title="重启当前服务"
              onRestart={onRestartService}
            />
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}
