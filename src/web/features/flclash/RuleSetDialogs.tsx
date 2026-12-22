import { Button } from "@freewind-ui/primitives/button"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Input } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import type {
  FlClashRoutingResponse,
  FlClashRuleSet,
} from "@shared/api-contract"
import { fetchHosts, getActiveHostId } from "@shared/client-api"
import {
  type ExportProviderSource,
  isValidRuleSetSlug,
  normalizeRuleSetSlug,
  type RuleSetMountTarget,
  renderFlClashOverrideScript,
  renderRuleProviderYamlSnippet,
} from "@shared/flclash-rules"
import { describeError } from "@shared/format"
import { useQuery } from "@tanstack/react-query"
import { ActionButton } from "@web/components/custom/ActionButton"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { Copy } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { useImportFlClashRuleSet } from "./queries"
import { PlainYaml } from "./yaml-highlight"

const BUILTIN_TARGETS = [
  { value: "__PRIMARY__", label: "自动匹配订阅主组" },
  { value: "DIRECT", label: "DIRECT（直连）" },
  { value: "REJECT", label: "REJECT（拒绝）" },
]

export const ExportReuseDialog = (props: {
  open: boolean
  onClose: () => void
  ruleSets: readonly FlClashRuleSet[]
  groupNames: readonly string[]
  flclashEnabled?: boolean
}) => {
  const allowFlClashScript = props.flclashEnabled !== false
  const [format, setFormat] = useState<"script" | "yaml">(
    allowFlClashScript ? "script" : "yaml"
  )
  const effectiveFormat: "script" | "yaml" = allowFlClashScript
    ? format
    : "yaml"
  const [source, setSource] = useState<ExportProviderSource>("file")
  const [customHttpBaseUrl, setCustomHttpBaseUrl] = useState<string | null>(
    null
  )
  const activeHostId = getActiveHostId()
  const hostsQuery = useQuery({
    queryKey: ["hosts", "overview", "export-base-url"],
    queryFn: ({ signal }) => fetchHosts({ signal }),
    enabled: props.open && activeHostId !== "local",
    staleTime: 60_000,
  })
  const defaultHttpBaseUrl = useMemo(() => {
    if (activeHostId !== "local") {
      const target = hostsQuery.data?.hosts.find(
        (item) => item.id === activeHostId
      )
      if (target) return `http://${target.host}:${target.port}`
    }
    return typeof window !== "undefined"
      ? window.location.origin
      : "http://127.0.0.1:51510"
  }, [activeHostId, hostsQuery.data])
  const httpBaseUrl = customHttpBaseUrl ?? defaultHttpBaseUrl
  const [selectedSlugs, setSelectedSlugs] = useState<string[] | null>(null)
  const [targetOverrides, setTargetOverrides] = useState<
    Record<string, string>
  >({})

  const activeSlugs = useMemo(
    () => selectedSlugs ?? props.ruleSets.map((item) => item.slug),
    [selectedSlugs, props.ruleSets]
  )

  const setsBySlug = useMemo(
    () =>
      new Map(
        props.ruleSets.map((set) => [
          set.slug,
          { slug: set.slug, localFilePath: set.localFilePath },
        ])
      ),
    [props.ruleSets]
  )

  const mounts = useMemo<RuleSetMountTarget[]>(
    () =>
      props.ruleSets
        .filter((set) => activeSlugs.includes(set.slug))
        .map((set) => ({
          slug: set.slug,
          target: targetOverrides[set.slug] ?? set.defaultTarget ?? "DIRECT",
        })),
    [props.ruleSets, activeSlugs, targetOverrides]
  )

  const output = useMemo(() => {
    const common = { mounts, setsBySlug, source, httpBaseUrl }
    return effectiveFormat === "script"
      ? renderFlClashOverrideScript(common)
      : renderRuleProviderYamlSnippet(common)
  }, [effectiveFormat, mounts, setsBySlug, source, httpBaseUrl])

  const toggleSlug = (slug: string, checked: boolean) => {
    const base = activeSlugs
    setSelectedSlugs(
      checked
        ? [...base.filter((item) => item !== slug), slug]
        : base.filter((item) => item !== slug)
    )
  }

  const copyOutput = async () => {
    try {
      await navigator.clipboard.writeText(output)
      toast.success(
        effectiveFormat === "script"
          ? "已复制 FlClash 覆写脚本：贴入 FlClash「脚本」页即可挂到任意订阅"
          : "已复制 rule-providers YAML 片段"
      )
    } catch {
      toast.error("复制失败：浏览器拒绝了剪贴板访问")
    }
  }

  const presetTargets = [
    ...BUILTIN_TARGETS,
    ...props.groupNames
      .filter((name) => !BUILTIN_TARGETS.some((item) => item.value === name))
      .map((name) => ({ value: name, label: name })),
  ]

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent className="w-[min(96vw,960px)] sm:max-w-[960px]">
        <DialogHeader>
          <DialogTitle>
            {allowFlClashScript
              ? "导出与跨订阅复用"
              : "导出 rule-providers YAML"}
          </DialogTitle>
          <DialogDescription>
            {allowFlClashScript
              ? "勾选要挂载的规则集并指定出口组：生成 FlClash 覆写脚本可挂到任意机场订阅，生成 YAML 片段可贴入自定义配置、手机 FlClash 或路由器 Mihomo。"
              : "勾选要挂载的规则集并指定出口组：生成标准 Mihomo rule-providers 与 RULE-SET YAML 片段，可直接贴入路由器或本机 config.yaml。"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            {allowFlClashScript ? (
              <div className="space-y-1">
                <span className="block text-xs text-muted-foreground">
                  复用方式
                </span>
                <ToggleGroup
                  variant="outline"
                  size="sm"
                  value={[effectiveFormat]}
                  onValueChange={(values) => {
                    const next = values[0] as "script" | "yaml" | undefined
                    if (next) setFormat(next)
                  }}
                >
                  <ToggleGroupItem value="script">
                    FlClash 覆写脚本（合并进任意订阅）
                  </ToggleGroupItem>
                  <ToggleGroupItem value="yaml">
                    rule-providers YAML 片段
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            ) : null}

            <div className="space-y-1">
              <span className="block text-xs text-muted-foreground">
                规则集来源
              </span>
              <ToggleGroup
                variant="outline"
                size="sm"
                value={[source]}
                onValueChange={(values) => {
                  const next = values[0] as ExportProviderSource | undefined
                  if (next) setSource(next)
                }}
              >
                <ToggleGroupItem value="file">
                  本机文件（离线可用）
                </ToggleGroupItem>
                <ToggleGroupItem value="http">
                  局域网 HTTP（跨设备）
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          {source === "http" ? (
            <label
              htmlFor="flclash-export-base-url"
              className="block space-y-1"
            >
              <span className="block text-xs text-muted-foreground">
                服务访问地址（手机或路由器请改为本机局域网 IP）
              </span>
              <Input
                id="flclash-export-base-url"
                value={httpBaseUrl}
                onChange={(event) => setCustomHttpBaseUrl(event.target.value)}
                placeholder="http://192.168.1.10:51510"
              />
            </label>
          ) : null}

          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              选择规则集并绑定出口（解耦维护：改规则集内容后无需重改脚本）
            </p>
            <div className="max-h-48 space-y-2 overflow-auto rounded-md border p-2">
              {props.ruleSets.map((set) => {
                const checked = activeSlugs.includes(set.slug)
                const target =
                  targetOverrides[set.slug] ?? set.defaultTarget ?? "DIRECT"
                return (
                  <div
                    key={set.slug}
                    className="flex flex-wrap items-center gap-2 text-xs"
                  >
                    <Checkbox
                      checked={checked}
                      aria-label={`选择规则集：${set.name}`}
                      onCheckedChange={(value) => toggleSlug(set.slug, value)}
                    />
                    <span className="min-w-28 font-medium">{set.name}</span>
                    <Badge
                      variant="secondary"
                      className="font-mono font-normal"
                    >
                      {set.slug}
                    </Badge>
                    <span className="text-muted-foreground tabular-nums">
                      {`${set.rules.length} 条`}
                    </span>
                    <div className="ml-auto flex items-center gap-1.5">
                      <span className="text-muted-foreground">出口</span>
                      <Select
                        value={
                          presetTargets.some((item) => item.value === target)
                            ? target
                            : "__CUSTOM__"
                        }
                        onValueChange={(next) => {
                          if (!next || next === "__CUSTOM__") return
                          setTargetOverrides((current) => ({
                            ...current,
                            [set.slug]: next,
                          }))
                        }}
                      >
                        <SelectTrigger className="w-44">
                          <SelectValue>
                            {presetTargets.find((item) => item.value === target)
                              ?.label ?? target}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {presetTargets.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        value={target === "__PRIMARY__" ? "" : target}
                        placeholder="或自定义组名"
                        aria-label={`${set.name} 自定义出口组名`}
                        className="w-32"
                        onChange={(event) =>
                          setTargetOverrides((current) => ({
                            ...current,
                            [set.slug]: event.target.value || "__PRIMARY__",
                          }))
                        }
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {effectiveFormat === "script"
                  ? "复制到 FlClash →「脚本」新建并启用，即可对任意订阅注入上述规则集"
                  : "复制到 Mihomo config.yaml 或手机/路由器配置的对应位置"}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void copyOutput()}
              >
                <Copy aria-hidden="true" />
                复制内容
              </Button>
            </div>
            <PlainYaml content={output || "# 请至少勾选一个规则集"} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export const ImportRulesDialog = (props: {
  open: boolean
  onClose: () => void
  onImported: (slug: string | undefined) => void
  routing: FlClashRoutingResponse | undefined
  hasLegacyMergeConfig: boolean
  legacyCustomRuleCount: number
  flclashEnabled?: boolean
}) => {
  const showLegacyTab =
    props.flclashEnabled !== false || props.hasLegacyMergeConfig
  const importMutation = useImportFlClashRuleSet()
  const targets = useMemo(
    () =>
      (props.routing?.targetCounts ?? []).filter(
        (item) => item.target !== "" && item.count > 0
      ),
    [props.routing]
  )
  const [source, setSource] = useState<"runtimeConfig" | "legacyMerge">(
    "runtimeConfig"
  )
  const [selectedTarget, setSelectedTarget] = useState("")
  const effectiveTarget = selectedTarget || targets[0]?.target || ""
  const [slugInput, setSlugInput] = useState("")
  const [nameInput, setNameInput] = useState("")
  const [mergeExisting, setMergeExisting] = useState(true)

  const derivedName =
    nameInput.trim() || `${effectiveTarget || "自定义"} 规则集`
  const derivedSlug =
    normalizeRuleSetSlug(slugInput) ||
    normalizeRuleSetSlug(effectiveTarget) ||
    "imported-rules"

  const runImport = async () => {
    try {
      if (source === "legacyMerge") {
        const result = await importMutation.mutateAsync({
          source: "legacyMerge",
          mergeExisting,
        })
        toast.success(result.message)
        props.onImported(result.importedSlugs[0])
        props.onClose()
        return
      }
      if (!effectiveTarget) {
        toast.error("请选择要从 config.yaml 提取的出口目标")
        return
      }
      if (!isValidRuleSetSlug(derivedSlug)) {
        toast.error("规则集标识仅支持小写字母、数字和连字符")
        return
      }
      const result = await importMutation.mutateAsync({
        source: "runtimeConfig",
        targetFilter: effectiveTarget,
        slug: derivedSlug,
        name: derivedName,
        description: `从 FlClash config.yaml（${effectiveTarget}）抽离`,
        defaultTarget: effectiveTarget,
        mergeExisting,
      })
      toast.success(result.message)
      props.onImported(result.importedSlugs[0])
      props.onClose()
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open && !importMutation.isPending) props.onClose()
      }}
    >
      <DialogContent className="w-[min(96vw,560px)]">
        <DialogHeader>
          <DialogTitle>一键导入到可复用规则集</DialogTitle>
          <DialogDescription>
            {showLegacyTab
              ? "把写死在当前 config.yaml（如 test）或旧版 Clash Verge 里的规则抽离出来，变成独立可复用的规则集。"
              : "把写死在当前 Mihomo config.yaml 里的规则抽离出来，变成独立可复用的规则集。"}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={showLegacyTab ? source : "runtimeConfig"}
          onValueChange={(next) =>
            setSource(next as "runtimeConfig" | "legacyMerge")
          }
        >
          {showLegacyTab ? (
            <TabsList className="w-full">
              <TabsTrigger value="runtimeConfig">
                从当前 config.yaml 抽离
              </TabsTrigger>
              <TabsTrigger value="legacyMerge">
                从历史 Clash Verge 规则迁移
                {props.legacyCustomRuleCount > 0
                  ? `（${props.legacyCustomRuleCount}）`
                  : ""}
              </TabsTrigger>
            </TabsList>
          ) : null}

          <TabsContent value="runtimeConfig" className="space-y-3 pt-3">
            {targets.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                未在当前 config.yaml 中读取到可抽离的规则。
              </p>
            ) : (
              <>
                <div className="space-y-1">
                  <span className="block text-xs text-muted-foreground">
                    选择要抽离的出口目标（如 AI美国 / DIRECT / REJECT）
                  </span>
                  <Select
                    value={effectiveTarget}
                    onValueChange={(next) => {
                      if (next) setSelectedTarget(next)
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue>{effectiveTarget}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {targets.map((item) => (
                        <SelectItem key={item.target} value={item.target}>
                          {`${item.target}（${item.count} 条）`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <label
                  htmlFor="import-ruleset-name"
                  className="block space-y-1"
                >
                  <span className="block text-xs text-muted-foreground">
                    目标规则集名称
                  </span>
                  <Input
                    id="import-ruleset-name"
                    value={nameInput}
                    placeholder={derivedName}
                    onChange={(event) => setNameInput(event.target.value)}
                  />
                </label>

                <label
                  htmlFor="import-ruleset-slug"
                  className="block space-y-1"
                >
                  <span className="block text-xs text-muted-foreground">
                    规则集标识（英文 slug，用作导出文件名）
                  </span>
                  <Input
                    id="import-ruleset-slug"
                    value={slugInput}
                    placeholder={derivedSlug}
                    onChange={(event) => setSlugInput(event.target.value)}
                  />
                </label>
              </>
            )}
          </TabsContent>

          <TabsContent value="legacyMerge" className="space-y-2 pt-3">
            {props.hasLegacyMergeConfig ? (
              <p className="text-xs text-muted-foreground">
                检测到历史 Clash Verge 合并设置中有{" "}
                {props.legacyCustomRuleCount}{" "}
                条自定义域名规则；导入后会按原出口（直连 / 拒绝 / 代理 /
                具体分组）自动拆分成对应的可复用规则集，原历史表保留不删。
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                历史表 `clash_merge_config` 中没有可迁移的自定义规则。
              </p>
            )}
          </TabsContent>
        </Tabs>

        <div className="flex items-center gap-2 text-xs">
          <Checkbox
            id="import-merge-existing"
            checked={mergeExisting}
            onCheckedChange={(checked) => setMergeExisting(checked)}
          />
          <label htmlFor="import-merge-existing">
            若目标规则集已存在，保留原规则并自动去重合并
          </label>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            disabled={importMutation.isPending}
            onClick={props.onClose}
          >
            取消
          </Button>
          <ActionButton
            busy={importMutation.isPending}
            busyLabel="导入中…"
            disabled={
              source === "runtimeConfig"
                ? targets.length === 0
                : !props.hasLegacyMergeConfig
            }
            onClick={() => void runImport()}
          >
            确认导入
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
