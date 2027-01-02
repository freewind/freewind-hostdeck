import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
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
import { Switch } from "@freewind-ui/primitives/switch"
import type {
  AndroidQuickAction,
  AndroidQuickActionRun,
  AndroidQuickActionRunStatus,
  AndroidQuickActionStep,
  AndroidQuickActionStepStatus,
  AndroidQuickActionUpsertBody,
} from "@shared/api-contract"
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Loader2,
  MinusCircle,
  MonitorSmartphone,
  Pencil,
  Play,
  Plus,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  useAndroidQuickActionRuns,
  useAndroidQuickActions,
  useAndroidRedroid,
  useCreateAndroidQuickAction,
  useDeleteAndroidQuickAction,
  useQqAssetsForAndroidAction,
  useRunAndroidQuickAction,
  useUpdateAndroidQuickAction,
  useViewRedroidContainer,
} from "./queries"

const QQ_PACKAGE = "com.tencent.mobileqq"
const REDROID_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

type ActionFormState = {
  name: string
  description: string
  redroidId: string
  width: string
  height: string
  dpi: string
  packageName: string
  activity: string
  openScrcpy: boolean
  autoLogin: boolean
  username: string
  password: string
  autoAgree: boolean
  autoSubmit: boolean
}

const emptyForm = (): ActionFormState => ({
  name: "",
  description: "",
  redroidId: "1",
  width: "720",
  height: "1280",
  dpi: "320",
  packageName: QQ_PACKAGE,
  activity: "",
  openScrcpy: true,
  autoLogin: true,
  username: "",
  password: "",
  autoAgree: true,
  autoSubmit: true,
})

const actionToForm = (action: AndroidQuickAction): ActionFormState => ({
  name: action.name,
  description: action.description,
  redroidId: String(action.redroidId),
  width: String(action.width),
  height: String(action.height),
  dpi: String(action.dpi),
  packageName: action.packageName,
  activity: action.activity,
  openScrcpy: action.openScrcpy,
  autoLogin: action.autoLogin,
  username: action.username,
  password: action.password,
  autoAgree: action.autoAgree,
  autoSubmit: action.autoSubmit,
})

const runStatusMeta = (
  status: AndroidQuickActionRunStatus
): {
  label: string
  variant: "default" | "secondary" | "outline" | "destructive"
} => {
  switch (status) {
    case "running":
      return { label: "执行中", variant: "default" }
    case "completed":
      return { label: "已完成", variant: "secondary" }
    case "needs_attention":
      return { label: "需关注", variant: "outline" }
    case "failed":
      return { label: "失败", variant: "destructive" }
    case "unknown":
      return { label: "结果未知", variant: "outline" }
  }
}

const stepIcon = (status: AndroidQuickActionStepStatus) => {
  switch (status) {
    case "running":
      return <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
    case "succeeded":
      return <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
    case "needs_attention":
      return <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
    case "failed":
      return <XCircle className="size-3.5 shrink-0 text-destructive" />
    case "skipped":
      return <MinusCircle className="size-3.5 shrink-0 text-muted-foreground" />
    case "pending":
      return <Circle className="size-3.5 shrink-0 text-muted-foreground" />
  }
}

const formatTime = (ms: number | null): string => {
  if (!ms) return "—"
  return new Date(ms).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

const StepList = ({ steps }: { steps: AndroidQuickActionStep[] }) => (
  <ul className="flex flex-col gap-1.5 text-xs">
    {steps.map((step) => (
      <li key={step.id} className="flex items-start gap-2">
        <span className="mt-0.5">{stepIcon(step.status)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="font-medium">{step.label}</span>
            {step.status === "skipped" ? (
              <span className="text-muted-foreground">（已跳过）</span>
            ) : null}
          </div>
          {step.detail ? (
            <p className="break-words text-muted-foreground">{step.detail}</p>
          ) : null}
        </div>
      </li>
    ))}
  </ul>
)

type ActionsTabProps = {
  onOpenAdb: (serial: string) => void
  onOpenScrcpy: (serial: string) => void
}

export const ActionsTab = ({ onOpenAdb, onOpenScrcpy }: ActionsTabProps) => {
  const actionsQuery = useAndroidQuickActions()
  const runsQuery = useAndroidQuickActionRuns()
  const redroidQuery = useAndroidRedroid()

  const createMutation = useCreateAndroidQuickAction()
  const updateMutation = useUpdateAndroidQuickAction()
  const deleteMutation = useDeleteAndroidQuickAction()
  const runMutation = useRunAndroidQuickAction()
  const viewMutation = useViewRedroidContainer()

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingAction, setEditingAction] = useState<AndroidQuickAction | null>(
    null
  )
  const [form, setForm] = useState<ActionFormState>(emptyForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [selectedQqId, setSelectedQqId] = useState("")
  const [deleteTarget, setDeleteTarget] = useState<AndroidQuickAction | null>(
    null
  )

  const qqAssetsQuery = useQqAssetsForAndroidAction(
    dialogOpen && form.autoLogin && form.packageName === QQ_PACKAGE
  )

  const containerById = useMemo(() => {
    const map = new Map<number, { running: boolean; bootCompleted: boolean }>()
    for (const c of redroidQuery.data?.containers ?? []) {
      map.set(c.id, { running: c.running, bootCompleted: c.bootCompleted })
    }
    return map
  }, [redroidQuery.data?.containers])

  const latestRunByAction = useMemo(() => {
    const map = new Map<string, AndroidQuickActionRun>()
    for (const run of runsQuery.data?.runs ?? []) {
      if (!map.has(run.actionId)) {
        map.set(run.actionId, run)
      }
    }
    return map
  }, [runsQuery.data?.runs])

  const openCreateDialog = () => {
    setEditingAction(null)
    setForm(emptyForm())
    setFormError(null)
    setShowPassword(false)
    setSelectedQqId("")
    setDialogOpen(true)
  }

  const openEditDialog = (action: AndroidQuickAction) => {
    setEditingAction(action)
    setForm(actionToForm(action))
    setFormError(null)
    setShowPassword(false)
    setSelectedQqId("")
    setDialogOpen(true)
  }

  const handleSave = async () => {
    setFormError(null)
    const name = form.name.trim()
    const packageName = form.packageName.trim()
    if (!name) {
      setFormError("请填写动作名称")
      return
    }
    if (!/^[A-Za-z0-9_.]+$/.test(packageName)) {
      setFormError("包名格式不合法，仅支持字母、数字、点和下划线")
      return
    }
    const payload: AndroidQuickActionUpsertBody = {
      name,
      description: form.description.trim(),
      redroidId: Number.parseInt(form.redroidId, 10) || 1,
      width: Number.parseInt(form.width, 10) || 720,
      height: Number.parseInt(form.height, 10) || 1280,
      dpi: Number.parseInt(form.dpi, 10) || 320,
      packageName,
      activity: form.activity.trim(),
      openScrcpy: form.openScrcpy,
      autoLogin: form.autoLogin,
      username: form.username.trim(),
      password: form.password,
      autoAgree: form.autoAgree,
      autoSubmit: form.autoSubmit,
    }
    try {
      if (editingAction) {
        await updateMutation.mutateAsync({
          id: editingAction.id,
          body: payload,
        })
      } else {
        await createMutation.mutateAsync(payload)
      }
      setDialogOpen(false)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error))
    }
  }

  const handlePickQqAccount = (accountId: string | null) => {
    if (!accountId) return
    setSelectedQqId(accountId)
    const found = qqAssetsQuery.data?.accounts.find((a) => a.id === accountId)
    if (!found) return
    setForm((prev) => ({
      ...prev,
      username: found.qqNumber,
      password: found.password,
    }))
  }

  if (actionsQuery.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>读取快捷动作失败</AlertTitle>
        <AlertDescription>{actionsQuery.error.message}</AlertDescription>
      </Alert>
    )
  }

  if (actionsQuery.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-16" />
        <Skeleton className="h-44" />
      </div>
    )
  }

  const actions = actionsQuery.data?.actions ?? []
  const runs = runsQuery.data?.runs ?? []
  const saving = createMutation.isPending || updateMutation.isPending
  const redroidReady = redroidQuery.data?.vm.exists ?? true

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
        <p className="text-xs text-muted-foreground">
          在宿主机一键拉起指定 Redroid
          虚拟实例、打开投屏窗口、启动应用并自动尝试填入账号密码登录。任务在后端执行，切换页面或手机锁屏不影响继续运行。
        </p>
        <Button size="sm" onClick={openCreateDialog}>
          <Plus />
          新建动作
        </Button>
      </div>

      {!redroidReady ? (
        <Alert>
          <AlertTitle>尚未检测到 Lima redroid 虚拟机</AlertTitle>
          <AlertDescription className="text-xs">
            请先在宿主机创建 Lima redroid 虚拟机后，再执行这里的快捷动作。
          </AlertDescription>
        </Alert>
      ) : null}

      {actions.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>暂无快捷动作</EmptyTitle>
            <EmptyDescription>
              点击右上角「新建动作」，配置要自动打开的 Redroid 实例与应用。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {actions.map((action) => {
            const latestRun = latestRunByAction.get(action.id) ?? null
            const isRunning = latestRun?.status === "running"
            const container = containerById.get(action.redroidId)
            const adbAddress = `127.0.0.1:${5554 + action.redroidId}`
            const hasCreds = Boolean(action.username && action.password)
            const statusMeta = latestRun
              ? runStatusMeta(latestRun.status)
              : null

            return (
              <Card key={action.id} className="min-w-0">
                <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">
                      {action.name}
                    </CardTitle>
                    {action.description ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {action.description}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    <Badge variant="outline">
                      redroid-{action.redroidId}
                      {container?.running
                        ? container.bootCompleted
                          ? " · 已就绪"
                          : " · 启动中"
                        : " · 未运行"}
                    </Badge>
                    {statusMeta ? (
                      <Badge variant={statusMeta.variant}>
                        {statusMeta.label}
                      </Badge>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="flex flex-col gap-3">
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <Badge variant="secondary" className="font-mono">
                      {action.packageName}
                    </Badge>
                    {action.openScrcpy ? (
                      <Badge variant="outline">自动投屏</Badge>
                    ) : null}
                    {action.autoLogin ? (
                      <Badge variant={hasCreds ? "outline" : "destructive"}>
                        {hasCreds
                          ? `自动登录 · ${action.username}`
                          : "自动登录 · 未填凭据"}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={isRunning || runMutation.isPending}
                      onClick={() => runMutation.mutate(action.id)}
                    >
                      {isRunning ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <Play />
                      )}
                      {isRunning ? "执行中…" : "一键执行"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!container?.running || viewMutation.isPending}
                      onClick={() => viewMutation.mutate(action.redroidId)}
                    >
                      <MonitorSmartphone />
                      投屏
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenAdb(adbAddress)}
                    >
                      <Terminal />
                      ADB
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenScrcpy(adbAddress)}
                    >
                      配置投屏
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`编辑 ${action.name}`}
                      onClick={() => openEditDialog(action)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isRunning}
                      aria-label={`删除 ${action.name}`}
                      onClick={() => setDeleteTarget(action)}
                    >
                      <Trash2 />
                    </Button>
                  </div>

                  {latestRun ? (
                    <div className="flex flex-col gap-2 rounded-md border bg-subtle/30 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                        <span className="font-medium">{latestRun.summary}</span>
                        <span className="text-muted-foreground">
                          {formatTime(latestRun.startedAt)}
                        </span>
                      </div>
                      <StepList steps={latestRun.steps} />
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">最近执行记录</CardTitle>
        </CardHeader>
        <CardContent>
          {runsQuery.isPending ? (
            <Skeleton className="h-20" />
          ) : runsQuery.error ? (
            <p className="text-xs text-destructive">
              读取执行记录失败：{runsQuery.error.message}
            </p>
          ) : runs.length === 0 ? (
            <p className="text-xs text-muted-foreground">暂无执行记录。</p>
          ) : (
            <div className="flex flex-col gap-2">
              {runs.map((run) => {
                const meta = runStatusMeta(run.status)
                return (
                  <div
                    key={run.id}
                    className="flex flex-col gap-1.5 rounded-md border p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                      <span className="font-medium">{run.actionName}</span>
                      <span className="font-mono text-muted-foreground">
                        redroid-{run.redroidId} · {run.packageName}
                      </span>
                      <span className="ml-auto text-muted-foreground">
                        {formatTime(run.startedAt)}
                        {run.finishedAt
                          ? ` → ${formatTime(run.finishedAt)}`
                          : ""}
                      </span>
                    </div>
                    <p className="text-muted-foreground">{run.summary}</p>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingAction
                ? `编辑动作：${editingAction.name}`
                : "新建快捷动作"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            {formError ? (
              <Alert variant="destructive">
                <AlertDescription className="text-xs">
                  {formError}
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="action-name">动作名称</Label>
              <Input
                id="action-name"
                value={form.name}
                placeholder="例如：打开 QQ"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, name: e.target.value }))
                }
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="action-desc">说明（可选）</Label>
              <Input
                id="action-desc"
                value={form.description}
                placeholder="简要说明动作用途"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="action-redroid-id">目标 Redroid 实例</Label>
                <Select
                  value={form.redroidId}
                  onValueChange={(value) => {
                    if (value) {
                      setForm((prev) => ({ ...prev, redroidId: value }))
                    }
                  }}
                >
                  <SelectTrigger id="action-redroid-id">
                    <SelectValue>redroid-{form.redroidId}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {REDROID_IDS.map((id) => {
                      const info = containerById.get(id)
                      return (
                        <SelectItem key={id} value={String(id)}>
                          redroid-{id} (:{5554 + id})
                          {info?.running ? " · 运行中" : ""}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="action-package">应用包名</Label>
                <Input
                  id="action-package"
                  className="font-mono"
                  value={form.packageName}
                  placeholder="com.tencent.mobileqq"
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      packageName: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="action-activity">
                启动 Activity（可选，留空自动使用桌面入口）
              </Label>
              <Input
                id="action-activity"
                className="font-mono"
                value={form.activity}
                placeholder="例如：.activity.SplashActivity"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, activity: e.target.value }))
                }
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="action-width">宽度</Label>
                <Input
                  id="action-width"
                  type="number"
                  value={form.width}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, width: e.target.value }))
                  }
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="action-height">高度</Label>
                <Input
                  id="action-height"
                  type="number"
                  value={form.height}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, height: e.target.value }))
                  }
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="action-dpi">DPI</Label>
                <Input
                  id="action-dpi"
                  type="number"
                  value={form.dpi}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, dpi: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div>
                <Label htmlFor="action-scrcpy">自动打开 scrcpy 投屏窗口</Label>
                <p className="text-xs text-muted-foreground">
                  在宿主机弹出该 Redroid 实例画面，方便查看与处理验证
                </p>
              </div>
              <Switch
                id="action-scrcpy"
                checked={form.openScrcpy}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({ ...prev, openScrcpy: checked }))
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div>
                <Label htmlFor="action-autologin">自动填入账号密码登录</Label>
                <p className="text-xs text-muted-foreground">
                  通过 uiautomator 识别登录页输入框；出现滑块/验证码会停下提醒
                </p>
              </div>
              <Switch
                id="action-autologin"
                checked={form.autoLogin}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({ ...prev, autoLogin: checked }))
                }
              />
            </div>

            {form.autoLogin ? (
              <div className="flex flex-col gap-3 rounded-md border bg-subtle/20 p-3">
                {form.packageName === QQ_PACKAGE ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="action-qq-pick">
                      从 QQ 账号库一键填入（可选）
                    </Label>
                    {qqAssetsQuery.isPending ? (
                      <Skeleton className="h-9" />
                    ) : qqAssetsQuery.error ? (
                      <p className="text-xs text-muted-foreground">
                        读取账号库失败，可直接在下方手动填写。
                      </p>
                    ) : (qqAssetsQuery.data?.accounts.length ?? 0) === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        账号库暂无 QQ 记录，可直接在下方填写。
                      </p>
                    ) : (
                      <Select
                        value={selectedQqId}
                        onValueChange={handlePickQqAccount}
                      >
                        <SelectTrigger id="action-qq-pick">
                          <SelectValue>
                            {selectedQqId
                              ? (qqAssetsQuery.data?.accounts.find(
                                  (a) => a.id === selectedQqId
                                )?.qqNumber ?? "选择 QQ 账号")
                              : "选择已保存的 QQ 账号…"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {(qqAssetsQuery.data?.accounts ?? []).map((acct) => (
                            <SelectItem key={acct.id} value={acct.id}>
                              {acct.qqNumber}
                              {acct.nickname ? ` (${acct.nickname})` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                ) : null}

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="action-username">用户名 / QQ 号</Label>
                  <Input
                    id="action-username"
                    autoComplete="off"
                    value={form.username}
                    placeholder="请输入账号（仅支持 ASCII 字符）"
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, username: e.target.value }))
                    }
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="action-password">密码</Label>
                  <div className="flex gap-2">
                    <Input
                      id="action-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="off"
                      value={form.password}
                      placeholder="请输入密码（保存于本机 SQLite）"
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          password: e.target.value,
                        }))
                      }
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-md"
                      aria-label={showPassword ? "隐藏密码" : "显示密码"}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? <EyeOff /> : <Eye />}
                    </Button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="action-autoagree">自动勾选用户协议</Label>
                  <Switch
                    id="action-autoagree"
                    checked={form.autoAgree}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, autoAgree: checked }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="action-autosubmit">自动点击登录按钮</Label>
                  <Switch
                    id="action-autosubmit"
                    checked={form.autoSubmit}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, autoSubmit: checked }))
                    }
                  />
                </div>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? "保存中…" : "保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              删除快捷动作「{deleteTarget?.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              将移除该动作配置，历史执行记录保留；不会影响 Redroid
              容器或应用本身。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) {
                  deleteMutation.mutate(deleteTarget.id)
                  setDeleteTarget(null)
                }
              }}
            >
              删除动作
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
