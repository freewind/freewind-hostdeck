import type { CaddyExternalRule, CaddyRule } from "@shared/api-contract"
import { ActionButton } from "@web/components/custom/ActionButton"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Button } from "@web/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@web/components/ui/collapsible"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Input } from "@web/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@web/components/ui/tooltip"
import { useDialogSubmit } from "@web/hooks/use-dialog-submit"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { Pause, Pencil, Play, Search, Trash2 } from "lucide-react"
import { useState } from "react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { matchConditionOf, matchKindLabel } from "../format"

type RuleListProps = {
  rules: CaddyRule[]
  busy: boolean
  /** 非空表示写操作目前不可用（离线或读取失败）。 */
  disabledReason: string | null
  hasUnappliedChanges: boolean
  /** 搜索词由页面持有：切到别的分区卸载列表时筛选不会丢。 */
  search: string
  onSearchChange: (value: string) => void
  onEdit: (rule: CaddyRule) => void
  onSetEnabled: (rule: CaddyRule, enabled: boolean) => Promise<boolean>
  onDelete: (rule: CaddyRule) => Promise<boolean>
}

/** 一行里的动作按钮：图标按钮都有可访问名称，触控目标不小于 44px。 */
const RuleActions = (props: {
  rule: CaddyRule
  busy: boolean
  disabledReason: string | null
  onEdit: (rule: CaddyRule) => void
  onToggle: (rule: CaddyRule) => void
  onDelete: (rule: CaddyRule) => void
}) => {
  const disabled = props.busy || props.disabledReason !== null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        variant="outline"
        size="icon"
        className="size-11"
        aria-label={`编辑规则「${props.rule.name}」`}
        title="编辑"
        disabled={disabled}
        onClick={() => props.onEdit(props.rule)}
      >
        <Pencil aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="size-11"
        aria-label={
          props.rule.enabled
            ? `停用规则「${props.rule.name}」`
            : `启用规则「${props.rule.name}」`
        }
        title={props.rule.enabled ? "停用" : "启用"}
        disabled={disabled}
        onClick={() => props.onToggle(props.rule)}
      >
        {props.rule.enabled ? (
          <Pause aria-hidden="true" />
        ) : (
          <Play aria-hidden="true" />
        )}
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="size-11 text-destructive"
        aria-label={`删除规则「${props.rule.name}」`}
        title="删除"
        disabled={disabled}
        onClick={() => props.onDelete(props.rule)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  )
}

const ruleSummary = (rule: CaddyRule): string =>
  `${rule.name}（${matchConditionOf(rule)} → ${rule.upstream}）`

const StripeNote = (props: { rule: CaddyRule }) =>
  props.rule.matchKind === "path" ? (
    <span className="text-xs text-muted-foreground">
      {props.rule.stripPrefix ? "剥离前缀" : "保留前缀"}
    </span>
  ) : (
    <span className="text-xs text-muted-foreground">—</span>
  )

/**
 * 受管规则列表。
 *
 * 手机用卡片、桌面用表格，数据、搜索与动作只有一份：差异只在渲染上，
 * 不给同一份数据建第二套查询或校验。
 */
export const RuleList = (props: RuleListProps) => {
  const isDesktop = useIsDesktop()
  const [pendingDelete, setPendingDelete] = useState<CaddyRule | null>(null)
  const deleting = useDialogSubmit(() => setPendingDelete(null), props.busy)

  useHistoryOverlay(pendingDelete !== null, () => setPendingDelete(null))

  const keyword = props.search.trim().toLowerCase()
  const visible =
    keyword === ""
      ? props.rules
      : props.rules.filter((rule) =>
          [
            rule.name,
            rule.host ?? "",
            rule.pathPrefix ?? "",
            rule.upstream,
          ].some((text) => text.toLowerCase().includes(keyword))
        )

  const confirmDelete = (): void => {
    const rule = pendingDelete
    if (rule === null) return
    void deleting.submit(() => props.onDelete(rule))
  }

  const toggle = (rule: CaddyRule): void => {
    void props.onSetEnabled(rule, !rule.enabled)
  }

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium">转发规则</h2>
        <p className="text-xs text-muted-foreground">
          共 {props.rules.length} 条；
          {props.hasUnappliedChanges
            ? "当前有未应用的修改，点击「应用」后写入 Caddyfile"
            : "已与 Caddyfile 受管区域同步"}
        </p>
      </div>

      {props.rules.length > 0 ? (
        <div className="flex items-center gap-2">
          <Input
            id="caddy-rule-search"
            aria-label="搜索规则"
            placeholder="按名称、域名或上游搜索"
            autoComplete="off"
            value={props.search}
            onChange={(event) => props.onSearchChange(event.target.value)}
          />
          <Search
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
      ) : null}

      {props.rules.length === 0 ? (
        <Empty className="py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Pencil />
            </EmptyMedia>
            <EmptyTitle>当前没有转发规则</EmptyTitle>
            <EmptyDescription>
              点击上方「新增规则」添加一条转发，然后点击「应用」写入 Caddyfile。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          没有匹配「{props.search.trim()}」的规则。
        </p>
      ) : isDesktop ? (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>匹配</TableHead>
                <TableHead>上游</TableHead>
                <TableHead className="w-[1%] whitespace-nowrap">前缀</TableHead>
                <TableHead className="w-[1%] whitespace-nowrap">状态</TableHead>
                <TableHead className="w-[1%] whitespace-nowrap">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((rule) => (
                <TableRow key={rule.id}>
                  <TableCell className="max-w-0 font-medium">
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span className="block truncate">{rule.name}</span>
                        }
                      />
                      <TooltipContent className="max-w-lg break-all">
                        {rule.name}
                      </TooltipContent>
                    </Tooltip>
                  </TableCell>
                  <TableCell className="max-w-0">
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span className="block truncate text-xs text-muted-foreground">
                            {matchKindLabel(rule.matchKind)}{" "}
                            {matchConditionOf(rule)}
                          </span>
                        }
                      />
                      <TooltipContent className="max-w-lg break-all">
                        {matchKindLabel(rule.matchKind)}{" "}
                        {matchConditionOf(rule)}
                      </TooltipContent>
                    </Tooltip>
                  </TableCell>
                  <TableCell className="max-w-0 font-mono text-xs">
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span className="block truncate">
                            {rule.upstream}
                          </span>
                        }
                      />
                      <TooltipContent className="max-w-lg break-all">
                        {rule.upstream}
                      </TooltipContent>
                    </Tooltip>
                  </TableCell>
                  <TableCell className="w-[1%] whitespace-nowrap">
                    <StripeNote rule={rule} />
                  </TableCell>
                  <TableCell className="w-[1%] whitespace-nowrap">
                    <Badge variant={rule.enabled ? "secondary" : "outline"}>
                      {rule.enabled ? "启用" : "停用"}
                    </Badge>
                  </TableCell>
                  <TableCell className="w-[1%] whitespace-nowrap">
                    {/* 操作按钮不换行：列宽按整排按钮计算，避免被挤成一列。 */}
                    <div className="min-w-max">
                      <RuleActions
                        rule={rule}
                        busy={props.busy}
                        disabledReason={props.disabledReason}
                        onEdit={props.onEdit}
                        onToggle={toggle}
                        onDelete={setPendingDelete}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((rule) => (
            <li
              key={rule.id}
              className="flex min-w-0 flex-col gap-2 rounded-lg border p-3"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">
                  {rule.name}
                </span>
                <Badge variant={rule.enabled ? "secondary" : "outline"}>
                  {rule.enabled ? "启用" : "停用"}
                </Badge>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-xs text-muted-foreground">
                  {matchKindLabel(rule.matchKind)}：{matchConditionOf(rule)}
                </span>
                <span className="truncate font-mono text-xs">
                  → {rule.upstream}
                </span>
                <StripeNote rule={rule} />
                {rule.note ? (
                  <span className="text-xs text-muted-foreground">
                    {rule.note}
                  </span>
                ) : null}
              </div>
              <RuleActions
                rule={rule}
                busy={props.busy}
                disabledReason={props.disabledReason}
                onEdit={props.onEdit}
                onToggle={toggle}
                onDelete={setPendingDelete}
              />
            </li>
          ))}
        </ul>
      )}

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              删除规则「{pendingDelete?.name ?? ""}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete ? `${ruleSummary(pendingDelete)}。` : ""}
              规则会从当前编辑列表中删除；点击「应用」后将从 Caddyfile
              中移除，域名或路径将不再指向原来的上游。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting.busy}>取消</AlertDialogCancel>
            <ActionButton
              variant="destructive"
              busy={deleting.busy}
              busyLabel="删除中"
              onClick={confirmDelete}
            >
              删除规则「{pendingDelete?.name ?? ""}」
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

type ExternalRulesSectionProps = {
  externalRules: CaddyExternalRule[]
  unsupportedLines: number
  unsupportedSamples: string[]
}

/**
 * 受管区域外的冲突规则与 Caddyfile 语法错误：只读提示。
 */
export const ExternalRulesSection = (props: ExternalRulesSectionProps) => {
  const [open, setOpen] = useState(false)

  if (props.externalRules.length === 0 && props.unsupportedLines === 0) {
    return null
  }

  const summary = [
    props.unsupportedLines > 0 ? `${props.unsupportedLines} 条解析错误` : null,
    props.externalRules.length > 0
      ? `${props.externalRules.length} 条受管区域外规则`
      : null,
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <section className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-medium">外部配置提示</h2>
          <p className="text-xs text-muted-foreground">{summary}</p>
          <CollapsibleTrigger
            render={
              <Button variant="outline" className="ml-auto shrink-0 px-3">
                {open ? "收起详情" : "展开详情"}
              </Button>
            }
          />
        </div>
        <CollapsibleContent className="flex min-w-0 flex-col gap-2">
          {props.unsupportedLines > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>配置文件未能通过 Caddy 解析</AlertTitle>
              <AlertDescription>
                <p>
                  请先修正下方语法或环境问题后再应用，避免配置处于异常状态。
                </p>
                <div className="mt-2 max-w-full overflow-x-auto rounded-md border bg-muted/40">
                  <ul className="w-max min-w-full p-2 font-mono text-xs">
                    {props.unsupportedSamples.map((sample) => (
                      <li key={sample} className="whitespace-pre">
                        {sample}
                      </li>
                    ))}
                  </ul>
                </div>
              </AlertDescription>
            </Alert>
          ) : null}

          {props.externalRules.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-lg border p-3">
              <h3 className="text-sm font-medium">
                受管区域外的 host / path 规则（{props.externalRules.length} 条）
              </h3>
              <p className="text-xs text-muted-foreground">
                这些规则写在受管标记外部，为避免规则重复冲突，请先手工清理或移入{" "}
                <code className="font-mono"># hostdeck:rules:start</code> 区域。
              </p>
              <ul className="flex flex-col gap-1">
                {props.externalRules.map((rule) => (
                  <li
                    key={rule.id}
                    className="flex min-w-0 flex-col gap-0.5 border-t pt-1 text-xs first:border-t-0 first:pt-0"
                  >
                    <span className="truncate">
                      第 {rule.line} 行：{matchConditionOf(rule)}
                      {rule.matchKind === "path" && rule.stripPrefix
                        ? "（剥离前缀）"
                        : ""}
                    </span>
                    <span className="truncate font-mono">
                      → {rule.upstream}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}
