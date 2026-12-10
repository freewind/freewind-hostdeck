import type {
  CaddyApplyStatus,
  CaddyRule,
  CaddyRuleChanges,
  CaddyRuleInput,
} from "@shared/api-contract"
import { caddyRulesSignature } from "@shared/caddy-format"

export const matchKindLabel = (kind: CaddyRule["matchKind"]): string =>
  kind === "host" ? "域名" : "路径前缀"

export const matchConditionOf = (rule: {
  matchKind: CaddyRule["matchKind"]
  host: string | null
  pathPrefix: string | null
}): string =>
  rule.matchKind === "host" ? (rule.host ?? "") : (rule.pathPrefix ?? "")

export const toCaddyRuleInput = (
  rule: CaddyRule,
  overrides: Partial<CaddyRuleInput> = {}
): CaddyRuleInput => ({
  id: rule.id,
  name: rule.name,
  note: rule.note,
  matchKind: rule.matchKind,
  host: rule.host,
  pathPrefix: rule.pathPrefix,
  stripPrefix: rule.stripPrefix,
  upstream: rule.upstream,
  enabled: rule.enabled,
  ...overrides,
})

export const CADDY_APPLY_STATUS_LABELS: Record<CaddyApplyStatus, string> = {
  success: "已生效",
  failed: "失败",
  unknown: "结果未知",
}

export const caddyApplyStatusVariant = (
  status: CaddyApplyStatus
): "secondary" | "destructive" | "outline" => {
  if (status === "failed") return "destructive"
  if (status === "unknown") return "outline"
  return "secondary"
}

const forwardingChanged = (before: CaddyRule, after: CaddyRule): boolean =>
  caddyRulesSignature([{ ...before, enabled: true }]) !==
  caddyRulesSignature([{ ...after, enabled: true }])

/** 对比文件里的规则与当前编辑草稿，生成应用确认清单。 */
export const buildDraftChanges = (
  baseline: CaddyRule[],
  draft: CaddyRule[]
): CaddyRuleChanges => {
  const baseById = new Map(baseline.map((rule) => [rule.id, rule]))
  const draftIds = new Set(draft.map((rule) => rule.id))
  const added: CaddyRule[] = []
  const updated: { before: CaddyRule; after: CaddyRule }[] = []
  const enabled: CaddyRule[] = []
  const disabled: CaddyRule[] = []

  for (const rule of draft) {
    const before = baseById.get(rule.id)
    if (before === undefined) {
      added.push(rule)
      continue
    }
    if (forwardingChanged(before, rule)) updated.push({ before, after: rule })
    if (!before.enabled && rule.enabled) enabled.push(rule)
    if (before.enabled && !rule.enabled) disabled.push(rule)
  }

  return {
    added,
    updated,
    removed: baseline.filter((rule) => !draftIds.has(rule.id)),
    enabled,
    disabled,
  }
}

export const describeRuleDiff = (
  before: CaddyRule,
  after: CaddyRule
): string => {
  const parts: string[] = []
  if (before.name !== after.name) {
    parts.push(`名称「${before.name}」→「${after.name}」`)
  }
  if (before.upstream !== after.upstream) {
    parts.push(`上游 ${before.upstream} → ${after.upstream}`)
  }
  if (
    before.matchKind !== after.matchKind ||
    before.host !== after.host ||
    before.pathPrefix !== after.pathPrefix
  ) {
    parts.push(`匹配 ${matchConditionOf(before)} → ${matchConditionOf(after)}`)
  }
  if (before.stripPrefix !== after.stripPrefix) {
    parts.push(
      `剥离前缀 ${before.stripPrefix ? "是" : "否"} → ${
        after.stripPrefix ? "是" : "否"
      }`
    )
  }
  if (before.note !== after.note) parts.push("备注有改动")
  return parts.length === 0 ? "顺序或注释信息变化" : parts.join("；")
}

export type CaddyChangeGroup = {
  key: string
  label: string
  items: string[]
}

const describeRule = (rule: CaddyRule): string =>
  `${rule.name}（${matchConditionOf(rule)} → ${rule.upstream}）`

export const describeChanges = (
  changes: CaddyRuleChanges
): CaddyChangeGroup[] => {
  const groups: CaddyChangeGroup[] = []
  if (changes.added.length > 0) {
    groups.push({
      key: "added",
      label: "新增",
      items: changes.added.map(describeRule),
    })
  }
  if (changes.updated.length > 0) {
    groups.push({
      key: "updated",
      label: "修改",
      items: changes.updated.map(
        (item) =>
          `${item.after.name}：${describeRuleDiff(item.before, item.after)}`
      ),
    })
  }
  if (changes.removed.length > 0) {
    groups.push({
      key: "removed",
      label: "删除",
      items: changes.removed.map(describeRule),
    })
  }
  if (changes.enabled.length > 0) {
    groups.push({
      key: "enabled",
      label: "启用",
      items: changes.enabled.map(describeRule),
    })
  }
  if (changes.disabled.length > 0) {
    groups.push({
      key: "disabled",
      label: "停用",
      items: changes.disabled.map(describeRule),
    })
  }
  return groups
}

export const changeSummaryOf = (
  changes: CaddyRuleChanges
): { total: number; text: string } => {
  const parts: string[] = []
  if (changes.added.length > 0) parts.push(`新增 ${changes.added.length} 条`)
  if (changes.updated.length > 0) {
    parts.push(`修改 ${changes.updated.length} 条`)
  }
  if (changes.removed.length > 0) {
    parts.push(`删除 ${changes.removed.length} 条`)
  }
  if (changes.enabled.length > 0) {
    parts.push(`启用 ${changes.enabled.length} 条`)
  }
  if (changes.disabled.length > 0) {
    parts.push(`停用 ${changes.disabled.length} 条`)
  }
  const total =
    changes.added.length +
    changes.updated.length +
    changes.removed.length +
    changes.enabled.length +
    changes.disabled.length
  return { total, text: parts.join("、") }
}
