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
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import type {
  FlClashProfile,
  FlClashProfilePreview,
  FlClashProfileRuleBinding,
  FlClashProxyGroup,
  FlClashProxyGroupType,
  FlClashRuleSet,
  FlClashSubscription,
} from "@shared/api-contract"
import { normalizeRuleSetSlug } from "@shared/flclash-rules"
import { describeError } from "@shared/format"
import { ActionButton } from "@web/components/custom/ActionButton"
import { ArrowDown, ArrowUp, Copy } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import {
  useUpsertFlClashProfile,
  useUpsertFlClashProxyGroup,
  useUpsertFlClashSubscription,
} from "./queries"
import { PlainYaml } from "./yaml-highlight"

const GROUP_TYPES: readonly {
  value: FlClashProxyGroupType
  label: string
}[] = [
  { value: "url-test", label: "url-test（自动最低延迟）" },
  { value: "select", label: "select（手动切换）" },
  { value: "fallback", label: "fallback（按序故障转移）" },
  { value: "load-balance", label: "load-balance（负载均衡）" },
]

const moveItem = <T,>(
  items: readonly T[],
  index: number,
  delta: -1 | 1
): T[] => {
  const nextIndex = index + delta
  if (nextIndex < 0 || nextIndex >= items.length) return [...items]
  const copy = [...items]
  const [picked] = copy.splice(index, 1)
  copy.splice(nextIndex, 0, picked)
  return copy
}

export const SubscriptionFormDialog = (props: {
  open: boolean
  initial: FlClashSubscription | null
  onOpenChange: (open: boolean) => void
}) => (
  <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="sm:max-w-lg">
      <SubscriptionFormInner
        key={props.initial?.id ?? "__new_sub__"}
        initial={props.initial}
        onClose={() => props.onOpenChange(false)}
      />
    </DialogContent>
  </Dialog>
)

const SubscriptionFormInner = (props: {
  initial: FlClashSubscription | null
  onClose: () => void
}) => {
  const upsert = useUpsertFlClashSubscription()
  const [id, setId] = useState(props.initial?.id ?? "")
  const [url, setUrl] = useState(props.initial?.url ?? "")
  const [interval, setInterval] = useState(
    String(props.initial?.interval ?? 3600)
  )
  const [filter, setFilter] = useState(props.initial?.filter ?? "")
  const [excludeFilter, setExcludeFilter] = useState(
    props.initial?.excludeFilter ??
      "(剩余流量|到期|套餐|官网|重置|公告|流量已|请购买|请去)"
  )
  const [hcEnabled, setHcEnabled] = useState(
    props.initial?.healthCheckEnabled ?? true
  )
  const [hcUrl, setHcUrl] = useState(
    props.initial?.healthCheckUrl ?? "https://www.gstatic.com/generate_204"
  )
  const [hcInterval, setHcInterval] = useState(
    String(props.initial?.healthCheckInterval ?? 600)
  )
  const [filePath, setFilePath] = useState(props.initial?.filePath ?? "")

  const submit = async () => {
    const cleanId = id.trim()
    const cleanUrl = url.trim()
    if (!cleanId || !cleanUrl) {
      toast.error("请填写订阅名称和订阅链接")
      return
    }
    const parsedInterval = Number.parseInt(interval, 10)
    const parsedHcInterval = Number.parseInt(hcInterval, 10)
    try {
      await upsert.mutateAsync({
        ...(props.initial ? { originalId: props.initial.id } : {}),
        id: cleanId,
        url: cleanUrl,
        interval: Number.isFinite(parsedInterval) ? parsedInterval : 3600,
        filter: filter.trim(),
        excludeFilter: excludeFilter.trim(),
        healthCheckEnabled: hcEnabled,
        healthCheckUrl: hcUrl.trim() || "https://www.gstatic.com/generate_204",
        healthCheckInterval: Number.isFinite(parsedHcInterval)
          ? parsedHcInterval
          : 600,
        filePath: filePath.trim(),
      })
      toast.success(
        props.initial ? `已保存订阅「${cleanId}」` : `已添加订阅「${cleanId}」`
      )
      props.onClose()
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{props.initial ? "编辑订阅源" : "新增订阅源"}</DialogTitle>
        <DialogDescription>
          独立维护机场 HTTP 订阅，可被多个自定义代理组与组装方案按需引用。
        </DialogDescription>
      </DialogHeader>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
        <div className="space-y-1.5">
          <Label htmlFor="builder-sub-id">订阅名称（Config Key）</Label>
          <Input
            id="builder-sub-id"
            value={id}
            placeholder="例如：Kitty Network"
            onChange={(event) => setId(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="builder-sub-url">订阅链接（URL）</Label>
          <Input
            id="builder-sub-url"
            value={url}
            placeholder="https://example.com/subscribe?token=..."
            onChange={(event) => setUrl(event.target.value)}
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="builder-sub-interval">自动拉取间隔（秒）</Label>
            <Input
              id="builder-sub-interval"
              type="number"
              min={60}
              max={604800}
              value={interval}
              onChange={(event) => setInterval(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="builder-sub-hc-interval">健康检查间隔（秒）</Label>
            <Input
              id="builder-sub-hc-interval"
              type="number"
              min={30}
              max={86400}
              value={hcInterval}
              disabled={!hcEnabled}
              onChange={(event) => setHcInterval(event.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="builder-sub-exclude">
            排除节点正则（exclude-filter）
          </Label>
          <Input
            id="builder-sub-exclude"
            value={excludeFilter}
            placeholder="(剩余流量|到期|官网)"
            onChange={(event) => setExcludeFilter(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="builder-sub-filter">
            保留节点正则（filter，可选）
          </Label>
          <Input
            id="builder-sub-filter"
            value={filter}
            placeholder="留空表示保留全部非排除节点"
            onChange={(event) => setFilter(event.target.value)}
          />
        </div>
        <div className="flex items-center gap-2 pt-1">
          <Checkbox
            id="builder-sub-hc-enabled"
            checked={hcEnabled}
            onCheckedChange={(checked) => setHcEnabled(checked === true)}
          />
          <Label htmlFor="builder-sub-hc-enabled">
            启用健康检查（health-check）
          </Label>
        </div>
        {hcEnabled ? (
          <div className="space-y-1.5">
            <Label htmlFor="builder-sub-hc-url">健康检查地址</Label>
            <Input
              id="builder-sub-hc-url"
              value={hcUrl}
              onChange={(event) => setHcUrl(event.target.value)}
            />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="builder-sub-path">
            缓存文件路径（可选，留空自动分配）
          </Label>
          <Input
            id="builder-sub-path"
            value={filePath}
            placeholder="例如：/home/freewind/.config/mihomo/subscriptions/kitty.yaml"
            onChange={(event) => setFilePath(event.target.value)}
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={props.onClose}>
          取消
        </Button>
        <ActionButton
          busy={upsert.isPending}
          busyLabel="保存中…"
          onClick={submit}
        >
          保存订阅
        </ActionButton>
      </DialogFooter>
    </>
  )
}

export const ProxyGroupFormDialog = (props: {
  open: boolean
  initial: FlClashProxyGroup | null
  subscriptions: readonly FlClashSubscription[]
  otherGroupNames: readonly string[]
  onOpenChange: (open: boolean) => void
}) => (
  <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="sm:max-w-lg">
      <ProxyGroupFormInner
        key={props.initial?.name ?? "__new_group__"}
        initial={props.initial}
        subscriptions={props.subscriptions}
        otherGroupNames={props.otherGroupNames}
        onClose={() => props.onOpenChange(false)}
      />
    </DialogContent>
  </Dialog>
)

const ProxyGroupFormInner = (props: {
  initial: FlClashProxyGroup | null
  subscriptions: readonly FlClashSubscription[]
  otherGroupNames: readonly string[]
  onClose: () => void
}) => {
  const upsert = useUpsertFlClashProxyGroup()
  const [name, setName] = useState(props.initial?.name ?? "")
  const [type, setType] = useState<FlClashProxyGroupType>(
    props.initial?.type ?? "url-test"
  )
  const [useSubs, setUseSubs] = useState<string[]>(props.initial?.use ?? [])
  const [proxies, setProxies] = useState<string[]>(props.initial?.proxies ?? [])
  const [filter, setFilter] = useState(props.initial?.filter ?? "")
  const [excludeFilter, setExcludeFilter] = useState(
    props.initial?.excludeFilter ?? ""
  )
  const [testUrl, setTestUrl] = useState(
    props.initial?.url ?? "https://www.gstatic.com/generate_204"
  )
  const [interval, setInterval] = useState(
    String(props.initial?.interval ?? 300)
  )
  const [tolerance, setTolerance] = useState(
    props.initial?.tolerance === null || props.initial?.tolerance === undefined
      ? "50"
      : String(props.initial.tolerance)
  )
  const [lazy, setLazy] = useState(props.initial?.lazy ?? false)

  const toggleSub = (subId: string, checked: boolean) => {
    setUseSubs((prev) =>
      checked
        ? prev.includes(subId)
          ? prev
          : [...prev, subId]
        : prev.filter((item) => item !== subId)
    )
  }

  const toggleStaticMember = (member: string, checked: boolean) => {
    setProxies((prev) =>
      checked
        ? prev.includes(member)
          ? prev
          : [...prev, member]
        : prev.filter((item) => item !== member)
    )
  }

  const staticCandidates = Array.from(
    new Set([
      ...props.otherGroupNames.filter((item) => item !== name.trim()),
      "DIRECT",
      "REJECT",
    ])
  )

  const submit = async () => {
    const cleanName = name.trim()
    if (!cleanName) {
      toast.error("请填写代理组名称")
      return
    }
    if (useSubs.length === 0 && proxies.length === 0) {
      toast.error("请至少勾选一个订阅源（use）或静态成员（proxies）")
      return
    }
    const parsedInterval = Number.parseInt(interval, 10)
    const parsedTol = Number.parseInt(tolerance, 10)
    try {
      await upsert.mutateAsync({
        ...(props.initial ? { originalName: props.initial.name } : {}),
        name: cleanName,
        type,
        use: useSubs,
        proxies,
        filter: filter.trim(),
        excludeFilter: excludeFilter.trim(),
        url: testUrl.trim() || "https://www.gstatic.com/generate_204",
        interval: Number.isFinite(parsedInterval) ? parsedInterval : 300,
        tolerance:
          type === "url-test" && Number.isFinite(parsedTol) ? parsedTol : null,
        lazy,
      })
      toast.success(
        props.initial
          ? `已保存代理组「${cleanName}」`
          : `已添加代理组「${cleanName}」`
      )
      props.onClose()
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {props.initial ? "编辑自定义代理组" : "新增自定义代理组"}
        </DialogTitle>
        <DialogDescription>
          按订阅源（use）与正则筛选节点，供规则集作为分流出口目标使用。
        </DialogDescription>
      </DialogHeader>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="builder-group-name">代理组名称</Label>
            <Input
              id="builder-group-name"
              value={name}
              placeholder="例如：AI美国"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="builder-group-type">调度模式</Label>
            <Select
              value={type}
              onValueChange={(next) => {
                if (next) setType(next as FlClashProxyGroupType)
              }}
            >
              <SelectTrigger id="builder-group-type">
                <SelectValue>{type}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {GROUP_TYPES.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>引用订阅源（use）</Label>
          {props.subscriptions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              暂无托管订阅，请先在「托管订阅」中添加或从运行配置导入。
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 rounded-md border p-2.5 sm:grid-cols-2">
              {props.subscriptions.map((sub, idx) => {
                const cid = `grp-sub-${idx}`
                return (
                  <label
                    key={sub.id}
                    htmlFor={cid}
                    className="flex cursor-pointer items-center gap-2 text-xs"
                  >
                    <Checkbox
                      id={cid}
                      checked={useSubs.includes(sub.id)}
                      onCheckedChange={(checked) =>
                        toggleSub(sub.id, checked === true)
                      }
                    />
                    <span className="truncate">{sub.id}</span>
                  </label>
                )
              })}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label>包含静态成员（proxies，可选，常用于 select 组）</Label>
          <div className="flex flex-wrap gap-3 rounded-md border p-2.5">
            {staticCandidates.map((member, idx) => {
              const cid = `grp-static-${idx}`
              return (
                <label
                  key={member}
                  htmlFor={cid}
                  className="flex cursor-pointer items-center gap-1.5 text-xs"
                >
                  <Checkbox
                    id={cid}
                    checked={proxies.includes(member)}
                    onCheckedChange={(checked) =>
                      toggleStaticMember(member, checked === true)
                    }
                  />
                  <span>{member}</span>
                </label>
              )
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="builder-group-filter">
            节点匹配正则（filter，可选）
          </Label>
          <Input
            id="builder-group-filter"
            value={filter}
            placeholder="(?i)🇺🇸|美国|洛杉矶|\bus\b"
            onChange={(event) => setFilter(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="builder-group-exclude">
            排除节点正则（exclude-filter，可选）
          </Label>
          <Input
            id="builder-group-exclude"
            value={excludeFilter}
            placeholder="(?i)hk|香港|倍率"
            onChange={(event) => setExcludeFilter(event.target.value)}
          />
        </div>

        {type !== "select" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="builder-group-url">测速地址（url）</Label>
              <Input
                id="builder-group-url"
                value={testUrl}
                onChange={(event) => setTestUrl(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="builder-group-interval">测速间隔（秒）</Label>
              <Input
                id="builder-group-interval"
                type="number"
                min={30}
                max={86400}
                value={interval}
                onChange={(event) => setInterval(event.target.value)}
              />
            </div>
            {type === "url-test" ? (
              <div className="space-y-1.5">
                <Label htmlFor="builder-group-tolerance">容差（ms）</Label>
                <Input
                  id="builder-group-tolerance"
                  type="number"
                  min={0}
                  max={5000}
                  value={tolerance}
                  onChange={(event) => setTolerance(event.target.value)}
                />
              </div>
            ) : null}
            <div className="flex items-center gap-2 pt-5">
              <Checkbox
                id="builder-group-lazy"
                checked={lazy}
                onCheckedChange={(checked) => setLazy(checked === true)}
              />
              <Label htmlFor="builder-group-lazy">lazy（懒测速）</Label>
            </div>
          </div>
        ) : null}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={props.onClose}>
          取消
        </Button>
        <ActionButton
          busy={upsert.isPending}
          busyLabel="保存中…"
          onClick={submit}
        >
          保存代理组
        </ActionButton>
      </DialogFooter>
    </>
  )
}

export const ProfileFormDialog = (props: {
  open: boolean
  initial: FlClashProfile | null
  subscriptions: readonly FlClashSubscription[]
  proxyGroups: readonly FlClashProxyGroup[]
  ruleSets: readonly FlClashRuleSet[]
  onOpenChange: (open: boolean) => void
}) => (
  <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="sm:max-w-2xl">
      <ProfileFormInner
        key={props.initial?.id ?? "__new_profile__"}
        initial={props.initial}
        subscriptions={props.subscriptions}
        proxyGroups={props.proxyGroups}
        ruleSets={props.ruleSets}
        onClose={() => props.onOpenChange(false)}
      />
    </DialogContent>
  </Dialog>
)

const ProfileFormInner = (props: {
  initial: FlClashProfile | null
  subscriptions: readonly FlClashSubscription[]
  proxyGroups: readonly FlClashProxyGroup[]
  ruleSets: readonly FlClashRuleSet[]
  onClose: () => void
}) => {
  const upsert = useUpsertFlClashProfile()
  const isEditing = props.initial !== null
  const [name, setName] = useState(props.initial?.name ?? "")
  const [id, setId] = useState(props.initial?.id ?? "")
  const [idTouched, setIdTouched] = useState(isEditing)
  const [description, setDescription] = useState(
    props.initial?.description ?? ""
  )
  const [selectedSubs, setSelectedSubs] = useState<string[]>(
    props.initial?.subscriptionIds ?? props.subscriptions.map((item) => item.id)
  )
  const [selectedGroups, setSelectedGroups] = useState<string[]>(
    props.initial?.proxyGroupNames ?? props.proxyGroups.map((item) => item.name)
  )
  const [ruleBindings, setRuleBindings] = useState<FlClashProfileRuleBinding[]>(
    props.initial?.ruleSetBindings ?? []
  )
  const [matchTarget, setMatchTarget] = useState(
    props.initial?.matchTarget ?? props.proxyGroups[0]?.name ?? "DIRECT"
  )

  const toggleSub = (subId: string, checked: boolean) => {
    setSelectedSubs((prev) =>
      checked
        ? prev.includes(subId)
          ? prev
          : [...prev, subId]
        : prev.filter((item) => item !== subId)
    )
  }

  const toggleGroup = (gName: string, checked: boolean) => {
    setSelectedGroups((prev) =>
      checked
        ? prev.includes(gName)
          ? prev
          : [...prev, gName]
        : prev.filter((item) => item !== gName)
    )
  }

  const toggleRuleSet = (slug: string, checked: boolean) => {
    setRuleBindings((prev) => {
      if (checked) {
        return prev.some((item) => item.slug === slug)
          ? prev
          : [...prev, { slug, target: null }]
      }
      return prev.filter((item) => item.slug !== slug)
    })
  }

  const availableTargets = Array.from(
    new Set([...selectedGroups, "DIRECT", "REJECT"])
  )

  const submit = async () => {
    const cleanId = id.trim()
    const cleanName = name.trim()
    if (!cleanId || !cleanName) {
      toast.error("请填写方案名称与英文标识")
      return
    }
    try {
      await upsert.mutateAsync({
        id: cleanId,
        body: {
          name: cleanName,
          description: description.trim(),
          subscriptionIds: selectedSubs,
          proxyGroupNames: selectedGroups,
          ruleSetBindings: ruleBindings.map((item) => ({
            slug: item.slug,
            target: item.target,
          })),
          matchTarget: matchTarget.trim() || "DIRECT",
        },
      })
      toast.success(`已保存方案「${cleanName}」`)
      props.onClose()
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const ruleSetBySlug = new Map(props.ruleSets.map((item) => [item.slug, item]))
  const unselectedRuleSets = props.ruleSets.filter(
    (rs) => !ruleBindings.some((b) => b.slug === rs.slug)
  )

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {isEditing ? "编辑组装方案" : "新建可插拔组装方案"}
        </DialogTitle>
        <DialogDescription>
          勾选要包含的订阅、代理组和规则集，决定路由器最终生成的 config.yaml。
        </DialogDescription>
      </DialogHeader>
      <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="builder-profile-name">方案名称</Label>
            <Input
              id="builder-profile-name"
              value={name}
              placeholder="例如：日常办公"
              onChange={(event) => {
                const next = event.target.value
                setName(next)
                if (!idTouched) {
                  setId(normalizeRuleSetSlug(next) || "profile")
                }
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="builder-profile-id">方案标识（slug）</Label>
            <Input
              id="builder-profile-id"
              value={id}
              disabled={isEditing}
              placeholder="例如：daily-office"
              onChange={(event) => {
                setIdTouched(true)
                setId(event.target.value)
              }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="builder-profile-desc">备注说明（可选）</Label>
          <Input
            id="builder-profile-desc"
            value={description}
            placeholder="简述此方案适用场景"
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label>1. 启用的订阅源（proxy-providers）</Label>
          {props.subscriptions.length === 0 ? (
            <p className="text-xs text-muted-foreground">暂无可选订阅源</p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 rounded-md border p-2.5 sm:grid-cols-2">
              {props.subscriptions.map((sub, idx) => {
                const cid = `prof-sub-${idx}`
                return (
                  <label
                    key={sub.id}
                    htmlFor={cid}
                    className="flex cursor-pointer items-center gap-2 text-xs"
                  >
                    <Checkbox
                      id={cid}
                      checked={selectedSubs.includes(sub.id)}
                      onCheckedChange={(checked) =>
                        toggleSub(sub.id, checked === true)
                      }
                    />
                    <span className="truncate">{sub.id}</span>
                  </label>
                )
              })}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label>2. 启用的代理组（可调整在 config.yaml 中的顺序）</Label>
          {selectedGroups.length > 0 ? (
            <div className="space-y-1.5 rounded-md border p-2.5">
              {selectedGroups.map((gName, index) => {
                const cid = `prof-grp-${index}`
                return (
                  <div
                    key={gName}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <label
                      htmlFor={cid}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2"
                    >
                      <Checkbox
                        id={cid}
                        checked
                        onCheckedChange={(checked) =>
                          toggleGroup(gName, checked === true)
                        }
                      />
                      <span className="truncate font-medium">{gName}</span>
                    </label>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`上移代理组 ${gName}`}
                        disabled={index === 0}
                        onClick={() =>
                          setSelectedGroups((prev) => moveItem(prev, index, -1))
                        }
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`下移代理组 ${gName}`}
                        disabled={index === selectedGroups.length - 1}
                        onClick={() =>
                          setSelectedGroups((prev) => moveItem(prev, index, 1))
                        }
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : null}
          {props.proxyGroups.some((g) => !selectedGroups.includes(g.name)) ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {props.proxyGroups
                .filter((g) => !selectedGroups.includes(g.name))
                .map((g) => (
                  <Button
                    key={g.name}
                    variant="outline"
                    size="sm"
                    onClick={() => toggleGroup(g.name, true)}
                  >
                    + {g.name}
                  </Button>
                ))}
            </div>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label>3. 挂载的规则集（按列表顺序自上而下匹配）</Label>
          {ruleBindings.length > 0 ? (
            <div className="space-y-2 rounded-md border p-2.5">
              {ruleBindings.map((binding, index) => {
                const rs = ruleSetBySlug.get(binding.slug)
                const cid = `prof-rs-${index}`
                const effectiveTarget =
                  binding.target ?? rs?.defaultTarget ?? "DIRECT"
                return (
                  <div
                    key={binding.slug}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <label
                      htmlFor={cid}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2"
                    >
                      <Checkbox
                        id={cid}
                        checked
                        onCheckedChange={(checked) =>
                          toggleRuleSet(binding.slug, checked === true)
                        }
                      />
                      <span className="truncate font-medium">
                        {rs ? rs.name : binding.slug}
                      </span>
                      {rs ? (
                        <span className="shrink-0 text-muted-foreground">
                          {`${rs.rules.length} 条`}
                        </span>
                      ) : null}
                    </label>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Select
                        value={binding.target ?? "__DEFAULT__"}
                        onValueChange={(next) => {
                          setRuleBindings((prev) =>
                            prev.map((item) =>
                              item.slug === binding.slug
                                ? {
                                    ...item,
                                    target:
                                      next === "__DEFAULT__" || !next
                                        ? null
                                        : next,
                                  }
                                : item
                            )
                          )
                        }}
                      >
                        <SelectTrigger
                          aria-label={`规则集 ${binding.slug} 出口目标`}
                        >
                          <SelectValue>
                            {binding.target
                              ? `覆盖：${binding.target}`
                              : `默认（${effectiveTarget}）`}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__DEFAULT__">
                            {`随规则集默认（${rs?.defaultTarget ?? "DIRECT"}）`}
                          </SelectItem>
                          {availableTargets.map((target) => (
                            <SelectItem key={target} value={target}>
                              {`覆盖为：${target}`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`上移规则集 ${binding.slug}`}
                        disabled={index === 0}
                        onClick={() =>
                          setRuleBindings((prev) => moveItem(prev, index, -1))
                        }
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`下移规则集 ${binding.slug}`}
                        disabled={index === ruleBindings.length - 1}
                        onClick={() =>
                          setRuleBindings((prev) => moveItem(prev, index, 1))
                        }
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              未挂载规则集（仅保留最终兜底规则 MATCH）。
            </p>
          )}
          {unselectedRuleSets.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {unselectedRuleSets.map((rs) => (
                <Button
                  key={rs.slug}
                  variant="outline"
                  size="sm"
                  onClick={() => toggleRuleSet(rs.slug, true)}
                >
                  {`+ ${rs.name}（${rs.rules.length}）`}
                </Button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="builder-profile-match">
            4. 兜底规则（MATCH，未命中上述规则时的默认出口）
          </Label>
          <Select
            value={matchTarget}
            onValueChange={(next) => {
              if (next) setMatchTarget(next)
            }}
          >
            <SelectTrigger id="builder-profile-match">
              <SelectValue>{matchTarget}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {availableTargets.map((target) => (
                <SelectItem key={target} value={target}>
                  {target}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={props.onClose}>
          取消
        </Button>
        <ActionButton
          busy={upsert.isPending}
          busyLabel="保存中…"
          onClick={submit}
        >
          保存方案
        </ActionButton>
      </DialogFooter>
    </>
  )
}

export const ProfilePreviewDialog = (props: {
  preview: FlClashProfilePreview | null
  onClose: () => void
}) => {
  const copyYaml = async () => {
    if (!props.preview) return
    try {
      await navigator.clipboard.writeText(props.preview.previewYaml)
      toast.success("已复制组装后的 YAML 预览（secret 已脱敏）")
    } catch {
      toast.error("复制失败：浏览器拒绝了剪贴板访问")
    }
  }

  return (
    <Dialog
      open={props.preview !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {props.preview
              ? `组装配置预览 · ${props.preview.profileName}`
              : "组装配置预览"}
          </DialogTitle>
          <DialogDescription>
            {props.preview
              ? `${props.preview.providerCount} 个订阅 · ${props.preview.groupCount} 个代理组 · ${props.preview.ruleCount} 条规则（含 MATCH；密钥字段已脱敏）`
              : ""}
          </DialogDescription>
        </DialogHeader>
        {props.preview ? (
          <div className="min-w-0 space-y-3">
            {props.preview.warnings.length > 0 ? (
              <Alert>
                <AlertTitle>组装提示</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc space-y-1 pl-4 text-xs">
                    {props.preview.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="flex items-center justify-end">
              <Button variant="outline" size="sm" onClick={copyYaml}>
                <Copy aria-hidden="true" />
                复制 YAML
              </Button>
            </div>
            <PlainYaml content={props.preview.previewYaml} />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
