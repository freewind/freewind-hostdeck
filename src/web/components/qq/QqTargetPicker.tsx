import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@freewind-ui/primitives/combobox"
import { Loader2, RefreshCw, Search } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { QqAvatar } from "./QqAvatar"
import type { QqTarget } from "./types"

const buildTargetLabel = (target: QqTarget): string => {
  if (target.label) return target.label
  const prefix =
    target.kind === "private" ? "好友" : target.kind === "group" ? "群" : "会话"
  return target.meta
    ? `${prefix} · ${target.name} (${target.meta})`
    : `${prefix} · ${target.name}`
}

const buildTargetMeta = (target: QqTarget): string => {
  const prefix =
    target.kind === "private"
      ? "好友"
      : target.kind === "group"
        ? "群聊"
        : "会话"
  return target.meta ? `${prefix} · ${target.meta}` : prefix
}

export type QqTargetPickerProps = {
  /** `combobox` 用于竖栏紧凑下拉；`list` 用于分栏左侧「顶部下拉 + 下方列表」。 */
  mode: "combobox" | "list"
  ariaLabel: string
  /** 下拉选项全集（通常是好友 + 群聊，也可包含最近会话）。 */
  options: QqTarget[]
  /** 仅 `mode="list"` 使用：下方展示的会话/联系人列表。 */
  listItems?: QqTarget[]
  selectedKey?: string | null
  onSelect: (target: QqTarget | null) => void
  disabled?: boolean
  loading?: boolean
  placeholder?: string
  emptyText?: string
  listEmptyText?: string
  /** 可选：手动刷新联系人/群列表。 */
  onRefresh?: () => void
  refreshing?: boolean
  refreshAriaLabel?: string
  /** 可选：当本地过滤不够时触发远端搜索（如 Linux QQ / 手机 QQ 的关键词检索）。 */
  onRemoteSearch?: (query: string) => void | Promise<void>
  remoteSearching?: boolean
  /** 可选：右侧附加按钮（如 NapCat 的手动输入 QQ 号 Popover）。 */
  trailingSlot?: ReactNode
  /** 可选：下拉区下方额外提示（如加载中或错误提示）。 */
  belowPickerSlot?: ReactNode
  /** 是否在 `mode="list"` 顶部隐藏下拉框（如离线归档只读浏览）。 */
  hidePicker?: boolean
}

/**
 * 统一的 QQ 联系人 / 群聊选择器。
 * 同一套 Combobox + 过滤 + 刷新 + 可选远端搜索逻辑同时服务独立分栏页和群聊编排竖栏。
 */
export const QqTargetPicker = ({
  mode,
  ariaLabel,
  options,
  listItems,
  selectedKey = null,
  onSelect,
  disabled = false,
  loading = false,
  placeholder,
  emptyText,
  listEmptyText = "暂无会话，可从上方下拉选择联系人或群",
  onRefresh,
  refreshing = false,
  refreshAriaLabel = "刷新联系人与群列表",
  onRemoteSearch,
  remoteSearching = false,
  trailingSlot,
  belowPickerSlot,
  hidePicker = false,
}: QqTargetPickerProps) => {
  const [inputQuery, setInputQuery] = useState("")

  const friendCount = useMemo(
    () => options.filter((o) => o.kind === "private").length,
    [options]
  )
  const groupCount = useMemo(
    () => options.filter((o) => o.kind === "group").length,
    [options]
  )

  const selectedOption = useMemo(
    () =>
      selectedKey
        ? (options.find((item) => item.key === selectedKey) ?? null)
        : null,
    [options, selectedKey]
  )

  const resolvedPlaceholder =
    placeholder ??
    (loading
      ? "正在加载联系人…"
      : friendCount > 0 || groupCount > 0
        ? `选择好友 (${friendCount}) 或群聊 (${groupCount})…`
        : "选择联系人或群…")

  const pickerRow = (
    <div className="flex min-w-0 shrink-0 items-center gap-1.5">
      <div className="min-w-0 flex-1">
        <Combobox
          value={selectedOption}
          onValueChange={(next) => {
            onSelect(next ?? null)
          }}
          onInputValueChange={(next) => setInputQuery(next)}
          items={options}
          itemToStringLabel={(opt) => (opt ? buildTargetLabel(opt) : "")}
          isItemEqualToValue={(a, b) => a.key === b.key}
          disabled={disabled}
        >
          <ComboboxInput
            size="sm"
            aria-label={ariaLabel}
            placeholder={resolvedPlaceholder}
            showClear={Boolean(selectedOption)}
            disabled={disabled}
          />
          <ComboboxContent>
            <ComboboxEmpty>
              <div className="flex flex-col items-center gap-1.5 py-1">
                <span>
                  {loading ? "正在加载…" : (emptyText ?? "无匹配好友或群聊")}
                </span>
                {onRemoteSearch && inputQuery.trim() ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled || remoteSearching}
                    onClick={() => void onRemoteSearch(inputQuery.trim())}
                  >
                    {remoteSearching ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Search />
                    )}
                    在 QQ 中搜索「{inputQuery.trim()}」
                  </Button>
                ) : null}
              </div>
            </ComboboxEmpty>
            <ComboboxList>
              {(opt: QqTarget) => (
                <ComboboxItem key={opt.key} value={opt}>
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <QqAvatar
                      src={opt.avatarUrl}
                      name={opt.name}
                      fallbackText={opt.meta ?? undefined}
                      size="md"
                    />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-medium">{opt.name}</span>
                        {opt.idLabel ? (
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {opt.idLabel}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          {buildTargetMeta(opt)}
                        </span>
                        {opt.badge ? (
                          <Badge
                            variant={opt.badgeVariant ?? "outline"}
                            size="sm"
                            className="shrink-0"
                          >
                            {opt.badge}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>

      {onRefresh ? (
        <Button
          size="icon-sm"
          variant="outline"
          aria-label={refreshAriaLabel}
          title={refreshAriaLabel}
          disabled={disabled || refreshing}
          onClick={onRefresh}
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} />
        </Button>
      ) : null}
      {trailingSlot}
    </div>
  )

  if (mode === "combobox") {
    return (
      <div className="flex min-w-0 shrink-0 flex-col gap-1.5">
        {pickerRow}
        {belowPickerSlot}
      </div>
    )
  }

  const resolvedList = listItems ?? options

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!hidePicker ? (
        <div className="flex shrink-0 flex-col gap-2 border-b p-2.5">
          {pickerRow}
          {belowPickerSlot}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {resolvedList.length === 0 ? (
          <p className="px-3 py-4 text-center text-xs text-muted-foreground">
            {loading ? "正在加载…" : listEmptyText}
          </p>
        ) : (
          <ul className="flex flex-col">
            {resolvedList.map((item) => {
              const isSelected = item.key === selectedKey
              return (
                <li key={item.key} className="shrink-0">
                  <button
                    type="button"
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? "bg-primary/10 text-foreground"
                        : "hover:bg-accent"
                    }`}
                    onClick={() => onSelect(item)}
                  >
                    <QqAvatar
                      src={item.avatarUrl}
                      name={item.name}
                      fallbackText={item.meta ?? undefined}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium">
                          {item.name}
                        </span>
                        {item.idLabel ? (
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {item.idLabel}
                          </span>
                        ) : null}
                        {item.badge ? (
                          <Badge
                            variant={item.badgeVariant ?? "outline"}
                            size="sm"
                            className="shrink-0"
                          >
                            {item.badge}
                          </Badge>
                        ) : null}
                        {item.lastTime ? (
                          <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">
                            {item.lastTime}
                          </span>
                        ) : null}
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.preview ||
                          item.meta ||
                          (item.kind === "group"
                            ? "群聊"
                            : item.kind === "private"
                              ? "好友"
                              : "会话")}
                      </p>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
