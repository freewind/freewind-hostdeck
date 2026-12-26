import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@freewind-ui/primitives/collapsible"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@freewind-ui/primitives/combobox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Label } from "@freewind-ui/primitives/label"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import { ToggleGroup, ToggleGroupItem } from "@freewind-ui/primitives/toggle"
import type { DatabaseScope, DatabaseTable } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { useEditProtection } from "@web/hooks/use-edit-protection"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { Plus } from "lucide-react"
import { useState } from "react"
import { BackupsPanel } from "./backups/BackupsPanel"
import { DeleteRecordsDialog } from "./DeleteRecordsDialog"
import { formatReadAt, formatRecordKey } from "./format"
import { RecordDetails } from "./RecordDetails"
import { RecordFormDialog } from "./RecordFormDialog"
import { RecordList, type RecordListProps } from "./RecordList"
import { TableStructure } from "./TableStructure"
import { useDatabaseEditing } from "./use-database-editing"
import { useDatabase } from "./useDatabase"
import {
  DATABASE_TABS,
  type DatabaseTab,
  useDatabaseTab,
} from "./useDatabaseTab"

/** 记录列表需要的数据与动作；表本身由外层按当前选中表传入。 */
type ListModel = Omit<RecordListProps, "table">

/**
 * 数据库浏览与编辑页：选表、看结构、筛选排序分页、看记录详情，以及新增/修改/删除。
 *
 * 编辑会话（勾选、草稿、弹窗、提交拦截）由 useDatabaseEditing 编排；
 * 这里负责布局：桌面主从两列、手机列表加详情 Sheet。
 */
export const DatabasePage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const model = useDatabase()
  const isDesktop = useIsDesktop()
  const { tab, selectTab } = useDatabaseTab()
  const editing = useDatabaseEditing(model)
  const { dialog, draft, dirty, pageNotice } = editing
  const tableDetail = model.tableDetail
  // 表结构默认收起：记录列表才是主体，展开后也不超过固定高度
  const [structureOpen, setStructureOpen] = useState(false)

  // 有未保存草稿时阻止 PWA 更新刷新页面（复用公共 hook，不改它）
  useEditProtection(dirty)

  const detailsOpen = model.selectedKey !== null
  // 窄屏用 Sheet 展示详情，返回键先关浮层（统一走 useHistoryOverlay）；
  // 桌面详情常驻右列，不占历史栈，否则按返回会莫名清掉选中。
  useHistoryOverlay(!isDesktop && detailsOpen, () => model.selectRecord(null))
  useHistoryOverlay(dialog !== null, editing.closeDialog)

  /** 切表前先处理未保存草稿，不默默丢弃。 */
  const selectTable = (next: string | null): void => {
    if (dirty) {
      editing.setPageNotice("有未保存的草稿：请先保存或取消，再切换表")
      return
    }
    editing.resetEditState()
    model.selectTable(next)
  }

  /** 换库同样先处理未保存草稿：两个库的同名表不是同一个对象。 */
  const selectDatabase = (next: DatabaseScope): void => {
    if (dirty) {
      editing.setPageNotice("有未保存的草稿：请先保存或取消，再切换库")
      return
    }
    editing.resetEditState()
    model.selectDatabase(next)
  }

  const detailsFor = (table: DatabaseTable) => (
    <RecordDetails
      table={table}
      record={model.recordDetail}
      pending={model.recordPending}
      error={model.recordError}
      canEdit={model.online && editing.capabilityHint("update") === null}
      canDelete={model.online && editing.capabilityHint("delete") === null}
      busy={model.busy}
      // 切换记录时重建字段滚动容器，滚动位置回到顶部
      resetKey={
        model.selectedKey === null
          ? "none"
          : `${model.table ?? ""}:${formatRecordKey(model.selectedKey)}`
      }
      onEdit={() => {
        if (model.recordDetail !== null) editing.openEdit(model.recordDetail)
      }}
      onDelete={() => {
        if (model.recordDetail !== null) {
          editing.openDelete([
            {
              key: model.recordDetail.key,
              expectedSignature: model.recordDetail.signature,
            },
          ])
        }
      }}
    />
  )

  const list: ListModel = {
    records: model.records,
    total: model.total,
    pending: model.recordsPending,
    error: model.recordsError,
    page: model.page,
    pageSize: model.pageSize,
    filters: model.filters,
    sorts: model.sorts,
    selectedKey: model.selectedKey,
    checkedFingerprints: editing.checkedFingerprints,
    canDelete: model.online && editing.capabilityHint("delete") === null,
    deleteBusy: model.busy,
    onToggleChecked: editing.toggleChecked,
    onClearChecked: editing.clearChecked,
    onRequestDeleteChecked: () => editing.openDelete(editing.checkedTargets),
    onSelectRecord: model.selectRecord,
    onFiltersChange: model.setFilters,
    onSortsChange: model.setSorts,
    onPageChange: model.setPage,
    onPageSizeChange: model.setPageSize,
  }

  const sections = (table: DatabaseTable) => (
    <>
      <Collapsible open={structureOpen} onOpenChange={setStructureOpen}>
        <CollapsibleTrigger className="flex w-full items-center justify-between rounded-md border px-3 text-sm font-medium">
          表结构
          <span className="text-muted-foreground">
            {structureOpen ? "收起" : "展开"}
          </span>
        </CollapsibleTrigger>
        {/* 展开后自己滚，不把记录列表挤没 */}
        <CollapsibleContent className="max-h-64 overflow-auto pt-2">
          <TableStructure table={table} />
        </CollapsibleContent>
      </Collapsible>

      <Card className="flex min-h-0 flex-1 flex-col">
        <CardHeader>
          <CardTitle className="text-base">记录</CardTitle>
        </CardHeader>
        {/* 记录卡要能填满列高，列表才拿得到自己的滚动区 */}
        <CardContent className="flex min-h-0 flex-1 flex-col">
          {/* 换表时重挂载：当前页勾选这类本地状态不跨表保留 */}
          <RecordList key={table.name} table={table} {...list} />
        </CardContent>
      </Card>
    </>
  )

  const insertHint = editing.capabilityHint("insert")
  const failureNotice = dialog === null ? model.actionFailure : null

  /**
   * 表选择做成可搜索下拉：表名数量不可预知，宽库动辄几十张表。
   * 选项文本带上「表/视图」，搜索时也按这个文本匹配。
   */
  const tableOptions = model.tables.map((entry) => ({
    value: entry.name,
    label: `${entry.name}（${entry.kind === "view" ? "视图" : "表"}）`,
  }))

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* 视图标签栏：状态放 URL，刷新与返回都能恢复 */}
      <header className="flex shrink-0 flex-col gap-2 border-b px-4 py-3">
        <PageHeader title="数据库" loading={model.tablesPending} />
        <DatabaseTabNav tab={tab} selectTab={selectTab} />
      </header>

      {tab === "backups" ? (
        // 备份视图自己拥有主体滚动区，不与「数据」的主从布局共用容器
        <BackupsPanel />
      ) : (
        <>
          {/* 固定区：风险提示与表级状态在任何滚动位置都看得见，不折叠隐藏 */}
          <div className="flex shrink-0 flex-col gap-3 px-4 py-3">
            <Alert>
              <AlertTitle>直接操作底层数据</AlertTitle>
              <AlertDescription>
                这里显示的是应用自身 SQLite
                的真实内容：不会做业务校验，也不会自动维护其他域的签名或时间戳。
                外键级联与写触发器可能带来额外影响，改动前请先看清表结构里的标注。
              </AlertDescription>
            </Alert>

            {pageNotice === null ? null : (
              <Alert variant="destructive">
                <AlertTitle>操作被拦住</AlertTitle>
                <AlertDescription>{pageNotice}</AlertDescription>
              </Alert>
            )}

            {failureNotice === null ? null : (
              <Alert variant="destructive">
                <AlertTitle>上一次操作没有完成</AlertTitle>
                <AlertDescription>{failureNotice}</AlertDescription>
              </Alert>
            )}

            {model.unknownNotice === null || dialog !== null ? null : (
              <Alert>
                <AlertTitle>结果未知</AlertTitle>
                <AlertDescription className="space-y-2">
                  <span>{model.unknownNotice}</span>
                  <span className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={editing.verifyAfterUnknown}
                    >
                      重新读取核实
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={model.dismissUnknownResult}
                    >
                      已核对，继续
                    </Button>
                  </span>
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1">
                <Label>库</Label>
                <ToggleGroup
                  value={[model.database]}
                  disabled={dirty}
                  onValueChange={(values) => {
                    const next = values[0]
                    if (next) selectDatabase(next as DatabaseScope)
                  }}
                >
                  <ToggleGroupItem value="settings" className="px-3">
                    设置库
                  </ToggleGroupItem>
                  <ToggleGroupItem value="cache" className="px-3">
                    缓存库
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="database-table">表</Label>
                <Combobox
                  items={tableOptions}
                  itemToStringValue={(item) => item.label}
                  value={
                    tableOptions.find((item) => item.value === model.table) ??
                    null
                  }
                  disabled={model.tables.length === 0 || dirty}
                  onValueChange={(next) => selectTable(next?.value ?? null)}
                >
                  <ComboboxInput
                    id="database-table"
                    className="w-56"
                    autoFocus={autoFocusSearch}
                    placeholder="搜索表"
                    disabled={model.tables.length === 0 || dirty}
                  />
                  <ComboboxContent>
                    <ComboboxEmpty>无匹配表</ComboboxEmpty>
                    <ComboboxList>
                      {(item) => (
                        <ComboboxItem key={item.value} value={item}>
                          {item.label}
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
              </div>
              <RefreshButton
                size="md"
                onRefresh={editing.refreshAll}
                loading={model.tablesPending}
                disabled={model.tablesPending}
              />
              <Button
                onClick={editing.openInsert}
                disabled={
                  tableDetail === null || insertHint !== null || !model.online
                }
              >
                <Plus aria-hidden="true" />
                新增记录
              </Button>
              <span className="text-sm text-muted-foreground">
                {model.updatedAt === null
                  ? "尚未读取"
                  : `最后读取 ${formatReadAt(model.updatedAt)}`}
              </span>
            </div>

            {insertHint === null ? null : (
              <p className="text-sm text-muted-foreground">
                不能新增：{insertHint}
              </p>
            )}
            {dirty ? (
              <p className="text-sm text-muted-foreground">
                有未保存的草稿：请先保存或取消，再切换表。
              </p>
            ) : null}

            {model.tablesError !== null && model.tablesError !== undefined ? (
              <Alert variant="destructive">
                <AlertTitle>表列表读取失败</AlertTitle>
                <AlertDescription>
                  {describeError(model.tablesError)}
                </AlertDescription>
              </Alert>
            ) : null}

            {model.tablesPending ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : model.tables.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>还没有可管理的表</EmptyTitle>
                  <EmptyDescription>
                    库里目前没有普通表；新建业务表后点「刷新」即可看到。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : null}

            {model.table !== null &&
            model.tableError !== null &&
            model.tableError !== undefined ? (
              <Alert variant="destructive">
                <AlertTitle>表结构读取失败</AlertTitle>
                <AlertDescription>
                  {describeError(model.tableError)}
                </AlertDescription>
              </Alert>
            ) : null}
          </div>

          {tableDetail === null ? null : isDesktop ? (
            /* 桌面：左记录列表、右详情两列等高，各自滚动；断点与 useIsDesktop 对齐 */
            <div className="grid min-h-0 min-w-0 flex-1 gap-4 px-4 pb-3 md:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="flex min-h-0 min-w-0 flex-col gap-4">
                {sections(tableDetail)}
              </div>
              <aside className="flex min-h-0 min-w-0 flex-col">
                <Card className="flex min-h-0 flex-1 flex-col gap-0 py-0">
                  <CardHeader className="shrink-0 border-b px-4 py-3">
                    <CardTitle className="text-base">记录详情</CardTitle>
                  </CardHeader>
                  <CardContent className="flex min-h-0 flex-1 flex-col p-0">
                    {detailsOpen ? (
                      detailsFor(tableDetail)
                    ) : (
                      <Empty className="p-4">
                        <EmptyHeader>
                          <EmptyTitle>还没有选中记录</EmptyTitle>
                          <EmptyDescription>
                            在左侧点某条记录的「详情」，这里显示字段与值。
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    )}
                  </CardContent>
                </Card>
              </aside>
            </div>
          ) : (
            /* 手机：列表占满剩余高度，详情走 Sheet，不上下堆叠 */
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 px-4 pb-3">
              {sections(tableDetail)}
              <Dialog
                open={detailsOpen}
                onOpenChange={(open) => {
                  if (!open) model.selectRecord(null)
                }}
              >
                <DialogContent size="sm" className="gap-0 p-0 ">
                  <DialogHeader className="gap-1 border-b p-4">
                    <DialogTitle>记录详情</DialogTitle>
                    <DialogDescription className="break-all font-mono text-xs">
                      {model.table ?? ""}
                      {model.selectedKey === null
                        ? ""
                        : ` ${formatRecordKey(model.selectedKey)}`}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex min-h-0 flex-1 flex-col">
                    {detailsFor(tableDetail)}
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          )}
        </>
      )}

      {/* 同一时刻只挂载一套表单 */}
      {dialog?.kind === "insert" && draft !== null && tableDetail !== null ? (
        <RecordFormDialog
          open
          onOpenChange={(open) => {
            if (!open) editing.closeDialog()
          }}
          table={tableDetail}
          record={null}
          initial={draft.initial}
          state={draft.current}
          onChangeColumn={(name, next) =>
            editing.setDraftState((previous) =>
              previous === null
                ? previous
                : {
                    ...previous,
                    current: { ...previous.current, [name]: next },
                  }
            )
          }
          busy={model.busy}
          preventOutsideDismiss={dirty}
          failure={model.actionFailure}
          unknownNotice={model.unknownNotice}
          onVerify={editing.verifyAfterUnknown}
          onDismissUnknown={model.dismissUnknownResult}
          onSubmit={(values) => void editing.submitInsert(values)}
        />
      ) : null}

      {dialog?.kind === "edit" && draft !== null && tableDetail !== null ? (
        <RecordFormDialog
          open
          onOpenChange={(open) => {
            if (!open) editing.closeDialog()
          }}
          table={tableDetail}
          record={dialog.record}
          initial={draft.initial}
          state={draft.current}
          onChangeColumn={(name, next) =>
            editing.setDraftState((previous) =>
              previous === null
                ? previous
                : {
                    ...previous,
                    current: { ...previous.current, [name]: next },
                  }
            )
          }
          busy={model.busy}
          preventOutsideDismiss={dirty}
          failure={model.actionFailure}
          unknownNotice={model.unknownNotice}
          onVerify={editing.verifyAfterUnknown}
          onDismissUnknown={model.dismissUnknownResult}
          onSubmit={(values) =>
            void editing.submitUpdate(dialog.record, values)
          }
        />
      ) : null}

      {dialog?.kind === "delete" && tableDetail !== null ? (
        <DeleteRecordsDialog
          open
          onOpenChange={(open) => {
            if (!open) editing.closeDialog()
          }}
          table={tableDetail}
          targets={dialog.targets}
          busy={model.busy}
          failure={model.actionFailure}
          unknownNotice={model.unknownNotice}
          onVerify={editing.verifyAfterUnknown}
          onDismissUnknown={model.dismissUnknownResult}
          onConfirm={() => void editing.submitDelete(dialog.targets)}
        />
      ) : null}
    </div>
  )
}

/**
 * 视图导航。
 * 状态放 URL（?tab=backups），刷新、分享与浏览器返回都能恢复；
 * 只认 data/backups，未知值（如 Docker 的分区名）安全回退到数据视图。
 */
const DatabaseTabNav = (props: {
  tab: DatabaseTab
  selectTab: (tab: DatabaseTab) => void
}) => (
  <Tabs
    value={props.tab}
    onValueChange={(next) => {
      if (typeof next === "string") props.selectTab(next as DatabaseTab)
    }}
  >
    <TabsList className="flex-wrap">
      {DATABASE_TABS.map((item) => (
        <TabsTrigger key={item.key} value={item.key}>
          {item.label}
        </TabsTrigger>
      ))}
    </TabsList>
  </Tabs>
)
