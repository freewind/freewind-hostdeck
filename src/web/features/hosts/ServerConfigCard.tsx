import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Spinner } from "@freewind-ui/primitives/spinner"
import type {
  ServerConfigResponse,
  ServerConfigSettings,
} from "@shared/api-contract"
import { ALWAYS_ENABLED_FEATURES, type FeatureKey } from "@shared/features"
import { describeError } from "@shared/format"
import { Save, SlidersHorizontal } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/registry-reui/bases/base/reui/alert"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import {
  useServerConfigQuery,
  useUpdateServerConfig,
} from "./server-config-queries"

type TriState = "auto" | "enabled" | "disabled"

const toTriState = (value: boolean | null): TriState =>
  value === true ? "enabled" : value === false ? "disabled" : "auto"

const fromTriState = (value: string): boolean | null =>
  value === "enabled" ? true : value === "disabled" ? false : null

const triStateLabel = (value: TriState): string => {
  switch (value) {
    case "auto":
      return "自动探测"
    case "enabled":
      return "强制开启"
    case "disabled":
      return "强制关闭"
  }
}

type ServerConfigCardProps = {
  hostLabel: string
}

export const ServerConfigCard = ({ hostLabel }: ServerConfigCardProps) => {
  const query = useServerConfigQuery(true)
  const update = useUpdateServerConfig()
  const [draft, setDraft] = useState<ServerConfigSettings | null>(null)

  const data: ServerConfigResponse | undefined = query.data
  const current = draft ?? data?.config ?? null

  const toggleFeatureDisabled = (key: FeatureKey, checked: boolean): void => {
    if (!current) return
    const nextDisabled = checked
      ? current.disabledFeatures.filter((item) => item !== key)
      : [...new Set([...current.disabledFeatures, key])]
    setDraft({
      ...current,
      disabledFeatures: nextDisabled,
    })
  }

  const handleSave = async (): Promise<void> => {
    if (!current) return
    try {
      await update.mutateAsync(current)
      setDraft(null)
      toast.success(`已保存「${hostLabel}」的功能配置`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const alwaysEnabled = new Set<FeatureKey>(ALWAYS_ENABLED_FEATURES)

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <SlidersHorizontal aria-hidden="true" className="size-4" />
              当前主机功能与路径配置：{hostLabel}
            </CardTitle>
            <CardDescription>
              每个服务器独立保存自己的功能开关与服务路径（切换左侧顶部主机标签可配置对应机器）。
            </CardDescription>
          </div>
          {data ? (
            <Badge variant="outline" className="font-mono text-xs">
              {data.osLabel} · {data.platform}
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {query.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : query.isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              读取主机配置失败：{describeError(query.error)}
            </AlertDescription>
          </Alert>
        ) : data && current ? (
          <>
            <div className="space-y-2">
              <Label className="text-sm font-medium">侧边栏功能启用状态</Label>
              <p className="text-xs text-muted-foreground">
                不支持或未检测到运行环境的页面会自动隐藏；也可以在此按主机单独关闭不需要的页面。
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {data.features.map((item) => {
                  const locked = alwaysEnabled.has(item.key)
                  const userDisabled = current.disabledFeatures.includes(
                    item.key
                  )
                  const checked = locked ? true : !userDisabled
                  const checkboxId = `feature-toggle-${item.key}`
                  return (
                    <div
                      key={item.key}
                      className="flex items-start gap-2.5 rounded-lg border p-2.5 text-sm"
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={checked}
                        disabled={locked || !item.available}
                        onCheckedChange={(next) =>
                          toggleFeatureDisabled(item.key, Boolean(next))
                        }
                        aria-label={`启用 ${item.label}`}
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Label
                            htmlFor={checkboxId}
                            className="cursor-pointer font-medium"
                          >
                            {item.label}
                          </Label>
                          {!item.available ? (
                            <Badge variant="secondary" className="text-[11px]">
                              不可用
                            </Badge>
                          ) : item.enabled ? (
                            <Badge variant="outline" className="text-[11px]">
                              已启用
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="text-[11px]">
                              已关闭
                            </Badge>
                          )}
                        </div>
                        {item.reason ? (
                          <p className="text-xs text-muted-foreground">
                            {item.reason}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">
                    Mihomo/FLClash 代理配置
                  </span>
                  <Select
                    value={toTriState(current.flclash.enabled)}
                    onValueChange={(value) =>
                      setDraft({
                        ...current,
                        flclash: {
                          ...current.flclash,
                          enabled: fromTriState(value ?? "auto"),
                        },
                      })
                    }
                  >
                    <SelectTrigger
                      className="w-32"
                      aria-label="FlClash 启用模式"
                    >
                      <SelectValue>
                        {triStateLabel(toTriState(current.flclash.enabled))}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">自动探测</SelectItem>
                      <SelectItem value="enabled">强制开启</SelectItem>
                      <SelectItem value="disabled">强制关闭</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-flclash-dir">
                    配置目录（含 config.yaml）
                  </Label>
                  <Input
                    id="cfg-flclash-dir"
                    placeholder="留空自动探测（Linux 如 ~/.config/mihomo）"
                    value={current.flclash.dataDir}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        flclash: {
                          ...current.flclash,
                          dataDir: event.target.value,
                        },
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-flclash-url">Controller URL</Label>
                  <Input
                    id="cfg-flclash-url"
                    placeholder="留空从 config.yaml 读取（如 http://127.0.0.1:9090）"
                    value={current.flclash.controllerUrl}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        flclash: {
                          ...current.flclash,
                          controllerUrl: event.target.value,
                        },
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-flclash-secret">Secret</Label>
                  <Input
                    id="cfg-flclash-secret"
                    type="password"
                    placeholder="留空从 config.yaml 自动提取"
                    value={current.flclash.secret}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        flclash: {
                          ...current.flclash,
                          secret: event.target.value,
                        },
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">
                    Mihomo 流量分析服务
                  </span>
                  <Select
                    value={toTriState(current.mihomoTraffic.enabled)}
                    onValueChange={(value) =>
                      setDraft({
                        ...current,
                        mihomoTraffic: {
                          ...current.mihomoTraffic,
                          enabled: fromTriState(value ?? "auto"),
                        },
                      })
                    }
                  >
                    <SelectTrigger
                      className="w-32"
                      aria-label="Mihomo 流量分析启用模式"
                    >
                      <SelectValue>
                        {triStateLabel(
                          toTriState(current.mihomoTraffic.enabled)
                        )}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">自动探测</SelectItem>
                      <SelectItem value="enabled">强制开启</SelectItem>
                      <SelectItem value="disabled">强制关闭</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-mihomo-traffic-url">服务地址</Label>
                  <Input
                    id="cfg-mihomo-traffic-url"
                    placeholder="留空默认 http://127.0.0.1:9091"
                    value={current.mihomoTraffic.serviceUrl}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        mihomoTraffic: {
                          ...current.mihomoTraffic,
                          serviceUrl: event.target.value,
                        },
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">FRP 内网穿透配置</span>
                  <Select
                    value={toTriState(current.frp.enabled)}
                    onValueChange={(value) =>
                      setDraft({
                        ...current,
                        frp: {
                          ...current.frp,
                          enabled: fromTriState(value ?? "auto"),
                        },
                      })
                    }
                  >
                    <SelectTrigger className="w-32" aria-label="FRP 启用模式">
                      <SelectValue>
                        {triStateLabel(toTriState(current.frp.enabled))}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">自动探测</SelectItem>
                      <SelectItem value="enabled">强制开启</SelectItem>
                      <SelectItem value="disabled">强制关闭</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-frp-service">
                    服务名（launchd label / systemd unit）
                  </Label>
                  <Input
                    id="cfg-frp-service"
                    placeholder="留空用默认值（Mac: com.pengli.frpc-xianyu / Linux: frpc）"
                    value={current.frp.serviceName}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        frp: {
                          ...current.frp,
                          serviceName: event.target.value,
                        },
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-frp-config">frpc.toml 路径</Label>
                  <Input
                    id="cfg-frp-config"
                    placeholder="如 /etc/frp/frpc.toml"
                    value={current.frp.configPath}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        frp: { ...current.frp, configPath: event.target.value },
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-frp-bin">frpc 可执行文件路径</Label>
                  <Input
                    id="cfg-frp-bin"
                    placeholder="留空自动查找 frpc"
                    value={current.frp.binaryPath}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        frp: { ...current.frp, binaryPath: event.target.value },
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">Caddy 网关配置</span>
                  <Select
                    value={toTriState(current.caddy.enabled)}
                    onValueChange={(value) =>
                      setDraft({
                        ...current,
                        caddy: {
                          ...current.caddy,
                          enabled: fromTriState(value ?? "auto"),
                        },
                      })
                    }
                  >
                    <SelectTrigger className="w-32" aria-label="Caddy 启用模式">
                      <SelectValue>
                        {triStateLabel(toTriState(current.caddy.enabled))}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">自动探测</SelectItem>
                      <SelectItem value="enabled">强制开启</SelectItem>
                      <SelectItem value="disabled">强制关闭</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-caddy-file">Caddyfile 路径</Label>
                  <Input
                    id="cfg-caddy-file"
                    placeholder="如 ~/.config/caddy/Caddyfile 或 /etc/caddy/Caddyfile"
                    value={current.caddy.configFile}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        caddy: {
                          ...current.caddy,
                          configFile: event.target.value,
                        },
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-caddy-bin">Caddy 可执行文件路径</Label>
                  <Input
                    id="cfg-caddy-bin"
                    placeholder="留空自动查找 caddy"
                    value={current.caddy.binaryPath}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        caddy: {
                          ...current.caddy,
                          binaryPath: event.target.value,
                        },
                      })
                    }
                  />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="cfg-caddy-service">服务名</Label>
                    <Input
                      id="cfg-caddy-service"
                      placeholder="caddy / com.freewind.caddy"
                      value={current.caddy.serviceName}
                      onChange={(event) =>
                        setDraft({
                          ...current,
                          caddy: {
                            ...current.caddy,
                            serviceName: event.target.value,
                          },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cfg-caddy-admin">Admin URL</Label>
                    <Input
                      id="cfg-caddy-admin"
                      placeholder="http://127.0.0.1:2019"
                      value={current.caddy.adminUrl}
                      onChange={(event) =>
                        setDraft({
                          ...current,
                          caddy: {
                            ...current.caddy,
                            adminUrl: event.target.value,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border p-3">
                <span className="block text-sm font-medium">
                  文件管理与 Pi Agent 路径
                </span>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-files-root">文件管理允许根目录</Label>
                  <Input
                    id="cfg-files-root"
                    placeholder="默认 /（可收窄到如 /home/freewind）"
                    value={current.files.rootPath}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        files: {
                          ...current.files,
                          rootPath: event.target.value,
                        },
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-files-default">文件管理默认目录</Label>
                  <Input
                    id="cfg-files-default"
                    placeholder={`留空使用根目录（当前用户主目录：${data.homeDir}）`}
                    value={current.files.defaultPath}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        files: {
                          ...current.files,
                          defaultPath: event.target.value,
                        },
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-pi-dir">Pi Agent 配置目录</Label>
                  <Input
                    id="cfg-pi-dir"
                    placeholder="默认 ~/.pi/agent"
                    value={current.pi.agentDir}
                    onChange={(event) =>
                      setDraft({
                        ...current,
                        pi: {
                          ...current.pi,
                          agentDir: event.target.value,
                        },
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              {draft ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={update.isPending}
                  onClick={() => setDraft(null)}
                >
                  还原未保存改动
                </Button>
              ) : null}
              <Button
                type="button"
                disabled={!draft || update.isPending}
                onClick={() => void handleSave()}
              >
                {update.isPending ? (
                  <Spinner aria-hidden="true" />
                ) : (
                  <Save aria-hidden="true" />
                )}
                保存当前主机配置
              </Button>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}
