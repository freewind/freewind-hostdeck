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
  DialogDescription,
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
import {
  Item,
  ItemActions,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@freewind-ui/primitives/item"
import { Label } from "@freewind-ui/primitives/label"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import {
  type ActionResponse,
  DOCKER_RESTART_POLICIES,
  type DockerContainer,
  type DockerContainerCreateBody,
  type DockerContainerCreated,
  type DockerImage,
  type DockerRestartPolicy,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  actOnDockerColima,
  actOnDockerContainer,
  createDockerContainer,
  pullDockerImage,
  removeDockerContainer,
  updateDockerColimaAutoStart,
  updateDockerContainerRestartPolicy,
} from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import {
  dockerColimaTaskTarget,
  dockerContainerTaskTarget,
  dockerImageTaskTarget,
} from "@shared/task-targets"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { useTaskAction } from "@web/hooks/use-task-action"
import {
  Bot,
  Container,
  Download,
  FileText,
  Play,
  Plus,
  Power,
  RotateCw,
  Square,
  Trash2,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  androidKeys,
  useAndroidColimaContainerLogs,
  useAndroidColimaImages,
  useAndroidColimaOverview,
  useAndroidNapcatContainers,
} from "./queries"

const NAPCAT_IMAGE = "mlikiowa/napcat-docker:v4.18.42"

const RESTART_LABELS: Record<DockerRestartPolicy, string> = {
  no: "不自动重启",
  always: "总是重启",
  "unless-stopped": "除非手动停止",
  "on-failure": "失败时重启",
}

const RESTART_DESCRIPTIONS: Record<DockerRestartPolicy, string> = {
  no: "容器退出或宿主机重启后不会自动启动。",
  "unless-stopped":
    "推荐常驻服务：随 Colima 开机自启、崩溃重启，手动停止后除外。",
  always: "无论是否手动停止，随 Colima 启动或退出后都会自动拉起。",
  "on-failure": "仅在进程以非 0 状态码退出时自动重启，不代表开机自启。",
}

const STATE_LABELS: Record<DockerContainer["state"], string> = {
  created: "已创建",
  running: "运行中",
  paused: "已暂停",
  restarting: "重启中",
  removing: "删除中",
  exited: "已停止",
  dead: "已终止",
}

const isAutoStartPolicy = (policy: DockerRestartPolicy): boolean =>
  policy === "always" || policy === "unless-stopped"

const formatPorts = (container: DockerContainer): string => {
  if (container.ports.length === 0) return "—"
  return container.ports
    .map((p) =>
      p.hostPort !== null
        ? `${p.hostPort}→${p.containerPort}`
        : `${p.containerPort}/${p.protocol}`
    )
    .join(" · ")
}

const imageCategory = (image: DockerImage): string | null => {
  const ref = `${image.repository}:${image.tag}`.toLowerCase()
  if (ref.includes("napcat") || ref.includes("qq")) return "QQ 机器人"
  if (
    ref.includes("redroid") ||
    ref.includes("android") ||
    ref.includes("scrcpy") ||
    ref.includes("adb")
  ) {
    return "Android 相关"
  }
  return null
}

let rowIdSeq = 0
const nextRowId = (prefix: string): string => `${prefix}-${++rowIdSeq}`

type DraftPort = { id: string; hostPort: string; containerPort: string }
type DraftVolume = { id: string; source: string; destination: string }
type DraftEnv = { id: string; name: string; value: string }

type CreateDraft = {
  template: "blank" | "napcat"
  name: string
  image: string
  restartPolicy: DockerRestartPolicy
  ports: DraftPort[]
  volumes: DraftVolume[]
  env: DraftEnv[]
}

const blankDraft = (image = ""): CreateDraft => ({
  template: "blank",
  name: "",
  image,
  restartPolicy: "unless-stopped",
  ports: [{ id: nextRowId("p"), hostPort: "", containerPort: "" }],
  volumes: [{ id: nextRowId("v"), source: "", destination: "" }],
  env: [{ id: nextRowId("e"), name: "", value: "" }],
})

const buildNapcatDraft = (containers: DockerContainer[]): CreateDraft => {
  const usedIds = containers
    .map((c) => /^napcat-(\d+)$/i.exec(c.name)?.[1])
    .filter((v): v is string => Boolean(v))
    .map((v) => Number.parseInt(v, 10))
    .filter((n) => Number.isFinite(n))
  const nextId = Math.max(0, ...usedIds) + 1
  const existingMount = containers
    .find((c) => c.name.toLowerCase().startsWith("napcat"))
    ?.mounts.find((m) => m.destination === "/app/napcat/config")?.source
  const baseDir = existingMount
    ? existingMount.replace(/\/instances\/\d+\/config$/, "")
    : "/Users/peng.li/napcat"
  const instanceDir = `${baseDir}/instances/${nextId}`
  const offset = Math.max(0, nextId - 1)
  return {
    template: "napcat",
    name: `napcat-${nextId}`,
    image: NAPCAT_IMAGE,
    restartPolicy: "unless-stopped",
    ports: [
      {
        id: nextRowId("p"),
        hostPort: String(6099 + offset),
        containerPort: "6099",
      },
      {
        id: nextRowId("p"),
        hostPort: String(3000 + offset * 2),
        containerPort: "3000",
      },
      {
        id: nextRowId("p"),
        hostPort: String(3001 + offset * 2),
        containerPort: "3001",
      },
    ],
    volumes: [
      {
        id: nextRowId("v"),
        source: `${instanceDir}/config`,
        destination: "/app/napcat/config",
      },
      {
        id: nextRowId("v"),
        source: `${instanceDir}/qq`,
        destination: "/app/.config/QQ",
      },
      {
        id: nextRowId("v"),
        source: `${instanceDir}/cache`,
        destination: "/app/napcat/cache",
      },
    ],
    env: [
      { id: nextRowId("e"), name: "NAPCAT_UID", value: "1000" },
      { id: nextRowId("e"), name: "NAPCAT_GID", value: "1000" },
      { id: nextRowId("e"), name: "TZ", value: "Asia/Shanghai" },
      { id: nextRowId("e"), name: "ACCOUNT", value: "" },
      { id: nextRowId("e"), name: "WEBUI_TOKEN", value: "" },
    ],
  }
}

const parseCreateDraft = (
  draft: CreateDraft
):
  | { ok: true; body: DockerContainerCreateBody }
  | { ok: false; error: string } => {
  const image = draft.image.trim()
  const name = draft.name.trim()
  if (!image) return { ok: false, error: "请填写镜像地址" }
  if (!/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/.test(image)) {
    return { ok: false, error: "镜像地址包含非法字符" }
  }
  if (name && !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name)) {
    return { ok: false, error: "容器名只能包含字母、数字、点、下划线和连字符" }
  }
  const ports: NonNullable<DockerContainerCreateBody["ports"]> = []
  for (const row of draft.ports) {
    const h = row.hostPort.trim()
    const c = row.containerPort.trim()
    if (!h && !c) continue
    const hostPort = Number(h)
    const containerPort = Number(c)
    if (
      !Number.isInteger(hostPort) ||
      hostPort < 1 ||
      hostPort > 65535 ||
      !Number.isInteger(containerPort) ||
      containerPort < 1 ||
      containerPort > 65535
    ) {
      return { ok: false, error: "端口必须是 1–65535 的整数，且成对填写" }
    }
    ports.push({ hostPort, containerPort, protocol: "tcp" })
  }
  const volumes: NonNullable<DockerContainerCreateBody["volumes"]> = []
  for (const row of draft.volumes) {
    const source = row.source.trim()
    const destination = row.destination.trim()
    if (!source && !destination) continue
    if (!source || !destination.startsWith("/")) {
      return { ok: false, error: "卷挂载需填写宿主机路径和 / 开头的容器路径" }
    }
    volumes.push({ source, destination })
  }
  const env: NonNullable<DockerContainerCreateBody["env"]> = []
  for (const row of draft.env) {
    const key = row.name.trim()
    if (!key && !row.value) continue
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      return { ok: false, error: `环境变量名「${key}」不合法` }
    }
    env.push({ name: key, value: row.value })
  }
  return {
    ok: true,
    body: {
      image,
      ...(name ? { name } : {}),
      ...(ports.length > 0 ? { ports } : {}),
      ...(volumes.length > 0 ? { volumes } : {}),
      ...(env.length > 0 ? { env } : {}),
      restartPolicy: draft.restartPolicy,
    },
  }
}

export const ColimaTab = ({ onOpenNapcat }: { onOpenNapcat?: () => void }) => {
  const qc = useQueryClient()
  const isDesktop = useIsDesktop()

  const overviewQuery = useAndroidColimaOverview(true)
  const containersQuery = useAndroidNapcatContainers(true)
  const imagesQuery = useAndroidColimaImages(true)

  const [vmConfirm, setVmConfirm] = useState<"stop" | "restart" | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [draft, setDraft] = useState<CreateDraft>(() => blankDraft())
  const [createError, setCreateError] = useState<string | null>(null)

  const [pullOpen, setPullOpen] = useState(false)
  const [pullImageRef, setPullImageRef] = useState("")
  const [pullError, setPullError] = useState<string | null>(null)

  const [policyFor, setPolicyFor] = useState<DockerContainer | null>(null)
  const [selectedPolicy, setSelectedPolicy] =
    useState<DockerRestartPolicy>("unless-stopped")
  const [removeFor, setRemoveFor] = useState<DockerContainer | null>(null)
  const [logFor, setLogFor] = useState<DockerContainer | null>(null)
  const logsQuery = useAndroidColimaContainerLogs(logFor?.id ?? null)

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: androidKeys.colimaOverview })
    void qc.invalidateQueries({ queryKey: androidKeys.napcatContainers })
    void qc.invalidateQueries({ queryKey: androidKeys.colimaImages })
    void qc.invalidateQueries({ queryKey: androidKeys.napcatStatus })
    void qc.invalidateQueries({ queryKey: ["docker"] })
  }

  const autoStartMutation = useMutation({
    mutationFn: (enabled: boolean) => updateDockerColimaAutoStart({ enabled }),
    onSuccess: (res) => {
      invalidateAll()
      toast.success(res.message)
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const colimaAction = useTaskAction<
    ActionResponse,
    { action: "start" | "stop" | "restart" }
  >({
    kind: TASK_KINDS.dockerColimaAction,
    target: () => dockerColimaTaskTarget(),
    run: (requestId, payload) => actOnDockerColima(requestId, payload),
    onCompleted: (res) => {
      invalidateAll()
      toast.success(res.message)
      setVmConfirm(null)
    },
    onAccepted: () => {
      invalidateAll()
      setVmConfirm(null)
    },
  })

  const containerAction = useTaskAction<
    ActionResponse,
    { containerId: string; action: "start" | "stop" | "restart" }
  >({
    kind: TASK_KINDS.dockerAction,
    target: (p) => dockerContainerTaskTarget(p.containerId),
    run: (requestId, p) => actOnDockerContainer(requestId, p),
    onCompleted: (res) => {
      invalidateAll()
      toast.success(res.message)
    },
    onAccepted: () => invalidateAll(),
  })

  const removeAction = useTaskAction<
    ActionResponse,
    { containerId: string; force: boolean }
  >({
    kind: TASK_KINDS.dockerAction,
    target: (p) => dockerContainerTaskTarget(p.containerId),
    run: (requestId, p) => removeDockerContainer(requestId, p),
    onCompleted: (res) => {
      invalidateAll()
      toast.success(res.message)
      setRemoveFor(null)
    },
    onAccepted: () => {
      invalidateAll()
      setRemoveFor(null)
    },
  })

  const policyAction = useTaskAction<
    ActionResponse,
    { containerId: string; restartPolicy: DockerRestartPolicy }
  >({
    kind: TASK_KINDS.dockerAction,
    target: (p) => dockerContainerTaskTarget(p.containerId),
    run: (requestId, p) => updateDockerContainerRestartPolicy(requestId, p),
    onCompleted: (res) => {
      invalidateAll()
      toast.success(res.message)
      setPolicyFor(null)
    },
    onAccepted: () => {
      invalidateAll()
      setPolicyFor(null)
    },
  })

  const createAction = useTaskAction<
    DockerContainerCreated,
    DockerContainerCreateBody
  >({
    kind: TASK_KINDS.dockerAction,
    target: (body) => dockerContainerTaskTarget(body.name ?? body.image),
    run: async (requestId, body) => {
      setCreateError(null)
      try {
        return await createDockerContainer(requestId, body)
      } catch (err) {
        setCreateError(describeError(err))
        throw err
      }
    },
    onCompleted: (res) => {
      invalidateAll()
      toast.success(res.message)
      setCreateOpen(false)
    },
    onAccepted: () => {
      invalidateAll()
      setCreateOpen(false)
    },
  })

  const pullAction = useTaskAction<ActionResponse, { image: string }>({
    kind: TASK_KINDS.dockerAction,
    target: (p) => dockerImageTaskTarget(p.image),
    run: async (requestId, p) => {
      setPullError(null)
      try {
        return await pullDockerImage(requestId, p)
      } catch (err) {
        setPullError(describeError(err))
        throw err
      }
    },
    onCompleted: (res) => {
      invalidateAll()
      toast.success(res.message)
      setPullOpen(false)
    },
    onAccepted: () => {
      invalidateAll()
      setPullOpen(false)
    },
  })

  const overview = overviewQuery.data ?? null
  const colima = overview?.colima ?? null
  const containers = containersQuery.data?.containers ?? []
  const images = useMemo(
    () =>
      (imagesQuery.data?.images ?? []).filter(
        (img) => img.repository !== "<none>" || img.tag !== "<none>"
      ),
    [imagesQuery.data?.images]
  )
  const localImageRefs = useMemo(
    () => new Set(images.map((img) => `${img.repository}:${img.tag}`)),
    [images]
  )
  const busy =
    colimaAction.busy ||
    autoStartMutation.isPending ||
    containerAction.busy ||
    removeAction.busy ||
    policyAction.busy ||
    createAction.busy

  const openCreate = (nextDraft: CreateDraft) => {
    setCreateError(null)
    setDraft(nextDraft)
    setCreateOpen(true)
  }

  const submitCreate = () => {
    const parsed = parseCreateDraft(draft)
    if (!parsed.ok) {
      setCreateError(parsed.error)
      return
    }
    setCreateError(null)
    void createAction.run(parsed.body)
  }

  const renderContainerActions = (container: DockerContainer) => {
    const running = container.state === "running"
    const isNapcat = container.name.toLowerCase().startsWith("napcat")
    return (
      <>
        {isNapcat && onOpenNapcat ? (
          <Button size="sm" variant="outline" onClick={onOpenNapcat}>
            <Bot />
            控制台
          </Button>
        ) : null}
        {running ? (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void containerAction.run({
                  containerId: container.id,
                  action: "restart",
                })
              }
            >
              <RotateCw />
              重启
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() =>
                void containerAction.run({
                  containerId: container.id,
                  action: "stop",
                })
              }
            >
              <Square />
              停止
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              void containerAction.run({
                containerId: container.id,
                action: "start",
              })
            }
          >
            <Play />
            启动
          </Button>
        )}
        <Button
          size="sm"
          variant={
            isAutoStartPolicy(container.restartPolicy) ? "secondary" : "outline"
          }
          disabled={busy}
          onClick={() => {
            setSelectedPolicy(container.restartPolicy)
            setPolicyFor(container)
          }}
        >
          自启
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setLogFor(container)}
        >
          <FileText />
          日志
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`删除容器 ${container.name}`}
          disabled={busy}
          onClick={() => setRemoveFor(container)}
        >
          <Trash2 />
        </Button>
      </>
    )
  }

  if (overviewQuery.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-36" />
      </div>
    )
  }

  const missingDraftImage =
    draft.image.trim().length > 0 && !localImageRefs.has(draft.image.trim())

  return (
    <div className="flex flex-col gap-4">
      {overviewQuery.error ? (
        <Alert variant="destructive">
          <AlertTitle>读取 Colima 状态失败</AlertTitle>
          <AlertDescription>{overviewQuery.error.message}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <Container className="size-4" />
            <CardTitle className="text-base">Colima 容器运行时</CardTitle>
            <Badge variant={colima?.running ? "default" : "secondary"}>
              {colima?.installed
                ? colima.running
                  ? "运行中"
                  : "未运行"
                : "未安装"}
            </Badge>
            {colima?.arch ? (
              <Badge variant="outline">{colima.arch}</Badge>
            ) : null}
            {overview?.version ? (
              <Badge variant="outline">Docker {overview.version}</Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {colima?.running ? (
              <>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => openCreate(buildNapcatDraft(containers))}
                >
                  <Bot />
                  新建 QQ 机器人
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => openCreate(blankDraft())}
                >
                  <Plus />
                  新建容器
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setPullError(null)
                    setPullImageRef("")
                    setPullOpen(true)
                  }}
                >
                  <Download />
                  拉取镜像
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setVmConfirm("restart")}
                >
                  <RotateCw />
                  重启
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setVmConfirm("stop")}
                >
                  <Power />
                  停止
                </Button>
              </>
            ) : colima?.installed ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void colimaAction.run({ action: "start" })}
              >
                <Play />
                启动 Colima
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-xs">
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground">
            <span>
              容器：{overview?.containers.total ?? 0}（运行{" "}
              {overview?.containers.running ?? 0}）
            </span>
            <span>镜像：{overview?.images.total ?? 0}</span>
            <span>
              镜像占用：{formatBytes(overview?.images.sizeBytes ?? 0)}
            </span>
          </div>
          {colima?.autoStart !== null && colima?.autoStart !== undefined ? (
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div className="min-w-0">
                <Label
                  htmlFor="android-colima-autostart"
                  className="text-xs font-medium"
                >
                  Colima 开机自启（sh.brew.colima）
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  登录后自动启动 Colima；搭配容器「除非手动停止 /
                  总是重启」即可常驻挂机。
                </p>
              </div>
              <Switch
                id="android-colima-autostart"
                checked={colima.autoStart}
                disabled={busy}
                onCheckedChange={(enabled) => autoStartMutation.mutate(enabled)}
              />
            </div>
          ) : null}
          <p className="text-muted-foreground">
            Colima 是本机通用 Docker 容器运行时（NapCat QQ
            机器人等常驻服务运行在这里），与运行安卓容器的 Lima Redroid VM
            相互独立。
          </p>
        </CardContent>
      </Card>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">容器（{containers.length}）</h3>
        </div>
        {!colima?.running ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Colima 当前未运行</EmptyTitle>
              <EmptyDescription>
                启动 Colima 后即可查看、创建并管理容器与镜像。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : containers.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>暂无容器</EmptyTitle>
              <EmptyDescription>
                可点击「新建 QQ
                机器人」一键用模板创建，或点击「新建容器」创建通用常驻实例。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : isDesktop ? (
          <div className="min-w-0 overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>容器</TableHead>
                  <TableHead className="w-[1%] whitespace-nowrap">
                    状态
                  </TableHead>
                  <TableHead className="w-[1%] whitespace-nowrap">
                    自启策略
                  </TableHead>
                  <TableHead>端口</TableHead>
                  <TableHead className="w-[1%] whitespace-nowrap">
                    挂载
                  </TableHead>
                  <TableHead className="w-[1%] whitespace-nowrap text-right">
                    操作
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {containers.map((container) => (
                  <TableRow key={container.id}>
                    <TableCell>
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {container.name}
                        </div>
                        <div className="truncate font-mono text-xs text-muted-foreground">
                          {container.image}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="w-[1%] whitespace-nowrap">
                      <Badge
                        variant={
                          container.state === "running"
                            ? "default"
                            : "secondary"
                        }
                      >
                        {STATE_LABELS[container.state]}
                      </Badge>
                    </TableCell>
                    <TableCell className="w-[1%] whitespace-nowrap">
                      <Badge
                        variant={
                          isAutoStartPolicy(container.restartPolicy)
                            ? "secondary"
                            : "outline"
                        }
                      >
                        {RESTART_LABELS[container.restartPolicy]}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {formatPorts(container)}
                    </TableCell>
                    <TableCell className="w-[1%] whitespace-nowrap text-xs text-muted-foreground">
                      {container.mounts.length} 个
                    </TableCell>
                    <TableCell className="w-[1%] whitespace-nowrap">
                      <div className="flex min-w-max justify-end gap-1.5">
                        {renderContainerActions(container)}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <ItemGroup className="min-w-0">
            {containers.map((container) => (
              <Item
                key={container.id}
                variant="outline"
                className="min-w-0 flex-col items-stretch gap-2 overflow-hidden"
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <ItemTitle className="truncate">{container.name}</ItemTitle>
                    <ItemDescription className="truncate font-mono text-xs">
                      {container.image}
                    </ItemDescription>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    <Badge
                      variant={
                        container.state === "running" ? "default" : "secondary"
                      }
                    >
                      {STATE_LABELS[container.state]}
                    </Badge>
                    <Badge
                      variant={
                        isAutoStartPolicy(container.restartPolicy)
                          ? "secondary"
                          : "outline"
                      }
                    >
                      {RESTART_LABELS[container.restartPolicy]}
                    </Badge>
                  </div>
                </div>
                <p className="font-mono text-xs text-muted-foreground">
                  {formatPorts(container)} · 挂载 {container.mounts.length} 个
                </p>
                <ItemActions className="flex-wrap gap-1.5">
                  {renderContainerActions(container)}
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>
        )}
      </section>

      {colima?.running ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">本地镜像（{images.length}）</h3>
          {images.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              暂无本地镜像，可点击上方「拉取镜像」。
            </p>
          ) : (
            <div className="min-w-0 overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>镜像</TableHead>
                    <TableHead className="w-[1%] whitespace-nowrap">
                      分类
                    </TableHead>
                    <TableHead className="w-[1%] whitespace-nowrap">
                      大小
                    </TableHead>
                    <TableHead className="w-[1%] whitespace-nowrap">
                      引用容器
                    </TableHead>
                    <TableHead className="w-[1%] whitespace-nowrap text-right">
                      操作
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {images.map((image) => {
                    const ref = `${image.repository}:${image.tag}`
                    const category = imageCategory(image)
                    return (
                      <TableRow key={`${image.id}:${ref}`}>
                        <TableCell className="font-mono text-xs">
                          {ref}
                        </TableCell>
                        <TableCell className="w-[1%] whitespace-nowrap">
                          {category ? (
                            <Badge variant="secondary">{category}</Badge>
                          ) : (
                            <Badge variant="outline">通用</Badge>
                          )}
                        </TableCell>
                        <TableCell className="w-[1%] whitespace-nowrap text-xs text-muted-foreground">
                          {formatBytes(image.sizeBytes)}
                        </TableCell>
                        <TableCell className="w-[1%] whitespace-nowrap text-xs text-muted-foreground">
                          {image.containers}
                        </TableCell>
                        <TableCell className="w-[1%] whitespace-nowrap text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              openCreate(
                                ref.toLowerCase().includes("napcat")
                                  ? {
                                      ...buildNapcatDraft(containers),
                                      image: ref,
                                    }
                                  : blankDraft(ref)
                              )
                            }
                          >
                            <Plus />
                            创建容器
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      ) : null}

      {/* 新建容器对话框（含模板预设） */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>新建容器实例</DialogTitle>
            <DialogDescription>
              可从模板快速填充配置（如 NapCat QQ
              机器人），也可修改任意字段创建通用常驻容器。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={draft.template === "blank" ? "default" : "outline"}
              onClick={() => setDraft(blankDraft())}
            >
              通用常驻容器
            </Button>
            <Button
              size="sm"
              variant={draft.template === "napcat" ? "default" : "outline"}
              onClick={() => setDraft(buildNapcatDraft(containers))}
            >
              <Bot />
              NapCat QQ 机器人模板
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="colima-create-name">容器名</Label>
              <Input
                id="colima-create-name"
                value={draft.name}
                placeholder="例如 napcat-2"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="colima-create-image">镜像</Label>
              <Input
                id="colima-create-image"
                list="colima-local-images"
                className="font-mono"
                value={draft.image}
                placeholder={NAPCAT_IMAGE}
                onChange={(e) => setDraft({ ...draft, image: e.target.value })}
              />
              <datalist id="colima-local-images">
                {images.map((img) => (
                  <option
                    key={`${img.id}:${img.tag}`}
                    value={`${img.repository}:${img.tag}`}
                  />
                ))}
              </datalist>
            </div>
          </div>

          {missingDraftImage ? (
            <Alert>
              <AlertTitle>本地尚未找到该镜像</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono break-all">{draft.image}</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pullAction.busy}
                  onClick={() => {
                    setPullError(null)
                    setPullImageRef(draft.image.trim())
                    setPullOpen(true)
                  }}
                >
                  <Download />
                  先拉取镜像
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label>重启策略（开机自启）</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {DOCKER_RESTART_POLICIES.map((policy) => (
                <button
                  key={policy}
                  type="button"
                  onClick={() => setDraft({ ...draft, restartPolicy: policy })}
                  className={`rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
                    draft.restartPolicy === policy
                      ? "border-primary bg-primary/5 font-medium"
                      : "hover:bg-muted/60"
                  }`}
                >
                  {RESTART_LABELS[policy]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label>端口映射（宿主机 : 容器）</Label>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setDraft({
                    ...draft,
                    ports: [
                      ...draft.ports,
                      { id: nextRowId("p"), hostPort: "", containerPort: "" },
                    ],
                  })
                }
              >
                <Plus />
                添加
              </Button>
            </div>
            {draft.ports.map((row, idx) => (
              <div key={row.id} className="flex items-center gap-2">
                <Input
                  value={row.hostPort}
                  placeholder="宿主机端口"
                  onChange={(e) => {
                    const ports = [...draft.ports]
                    ports[idx] = { ...row, hostPort: e.target.value }
                    setDraft({ ...draft, ports })
                  }}
                />
                <span className="text-muted-foreground">:</span>
                <Input
                  value={row.containerPort}
                  placeholder="容器端口"
                  onChange={(e) => {
                    const ports = [...draft.ports]
                    ports[idx] = { ...row, containerPort: e.target.value }
                    setDraft({ ...draft, ports })
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="删除端口行"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      ports: draft.ports.filter((_, i) => i !== idx),
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label>卷挂载（宿主机路径 : 容器路径）</Label>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setDraft({
                    ...draft,
                    volumes: [
                      ...draft.volumes,
                      { id: nextRowId("v"), source: "", destination: "" },
                    ],
                  })
                }
              >
                <Plus />
                添加
              </Button>
            </div>
            {draft.volumes.map((row, idx) => (
              <div key={row.id} className="flex items-center gap-2">
                <Input
                  className="font-mono text-xs"
                  value={row.source}
                  placeholder="宿主机绝对路径"
                  onChange={(e) => {
                    const volumes = [...draft.volumes]
                    volumes[idx] = { ...row, source: e.target.value }
                    setDraft({ ...draft, volumes })
                  }}
                />
                <span className="text-muted-foreground">:</span>
                <Input
                  className="font-mono text-xs"
                  value={row.destination}
                  placeholder="/容器内路径"
                  onChange={(e) => {
                    const volumes = [...draft.volumes]
                    volumes[idx] = { ...row, destination: e.target.value }
                    setDraft({ ...draft, volumes })
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="删除挂载行"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      volumes: draft.volumes.filter((_, i) => i !== idx),
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label>环境变量</Label>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setDraft({
                    ...draft,
                    env: [
                      ...draft.env,
                      { id: nextRowId("e"), name: "", value: "" },
                    ],
                  })
                }
              >
                <Plus />
                添加
              </Button>
            </div>
            {draft.env.map((row, idx) => (
              <div key={row.id} className="flex items-center gap-2">
                <Input
                  className="font-mono text-xs"
                  value={row.name}
                  placeholder="变量名"
                  onChange={(e) => {
                    const env = [...draft.env]
                    env[idx] = { ...row, name: e.target.value }
                    setDraft({ ...draft, env })
                  }}
                />
                <Input
                  className="font-mono text-xs"
                  value={row.value}
                  placeholder="变量值"
                  onChange={(e) => {
                    const env = [...draft.env]
                    env[idx] = { ...row, value: e.target.value }
                    setDraft({ ...draft, env })
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="删除环境变量行"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      env: draft.env.filter((_, i) => i !== idx),
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>

          {createError ? (
            <Alert variant="destructive">
              <AlertTitle>创建失败</AlertTitle>
              <AlertDescription>{createError}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              disabled={createAction.busy}
              onClick={() => setCreateOpen(false)}
            >
              取消
            </Button>
            <Button disabled={createAction.busy} onClick={submitCreate}>
              创建并启动
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 拉取镜像 */}
      <Dialog open={pullOpen} onOpenChange={setPullOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>拉取 Docker 镜像</DialogTitle>
            <DialogDescription>
              输入镜像引用后在后台拉取，进度可在任务中心查看。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="colima-pull-image">镜像地址</Label>
            <Input
              id="colima-pull-image"
              className="font-mono"
              value={pullImageRef}
              placeholder={NAPCAT_IMAGE}
              onChange={(e) => setPullImageRef(e.target.value)}
            />
          </div>
          {pullError ? (
            <Alert variant="destructive">
              <AlertTitle>拉取失败</AlertTitle>
              <AlertDescription>{pullError}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={pullAction.busy}
              onClick={() => setPullOpen(false)}
            >
              取消
            </Button>
            <Button
              disabled={pullAction.busy || !pullImageRef.trim()}
              onClick={() =>
                void pullAction.run({ image: pullImageRef.trim() })
              }
            >
              开始拉取
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 修改自启策略 */}
      <Dialog
        open={policyFor !== null}
        onOpenChange={(open) => {
          if (!open && !policyAction.busy) setPolicyFor(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>容器自启策略</DialogTitle>
            <DialogDescription>
              容器：{policyFor?.name ?? "—"}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {DOCKER_RESTART_POLICIES.map((policy) => (
              <button
                key={policy}
                type="button"
                onClick={() => setSelectedPolicy(policy)}
                className={`flex flex-col gap-0.5 rounded-md border px-3 py-2 text-left transition-colors ${
                  selectedPolicy === policy
                    ? "border-primary bg-primary/5"
                    : "hover:bg-muted/60"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">
                    {RESTART_LABELS[policy]}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {policy}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {RESTART_DESCRIPTIONS[policy]}
                </p>
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={policyAction.busy}
              onClick={() => setPolicyFor(null)}
            >
              取消
            </Button>
            <Button
              disabled={
                policyAction.busy || policyFor?.restartPolicy === selectedPolicy
              }
              onClick={() => {
                if (!policyFor) return
                void policyAction.run({
                  containerId: policyFor.id,
                  restartPolicy: selectedPolicy,
                })
              }}
            >
              保存策略
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除容器确认 */}
      <AlertDialog
        open={removeFor !== null}
        onOpenChange={(open) => {
          if (!open && !removeAction.busy) setRemoveFor(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除容器 {removeFor?.name}？</AlertDialogTitle>
            <AlertDialogDescription>
              {removeFor?.state === "running"
                ? "该容器正在运行，确认后将强制停止并删除（宿主机挂载目录数据不会被删除）。"
                : "确认后将删除该容器（宿主机挂载目录数据不会被删除）。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!removeFor) return
                void removeAction.run({
                  containerId: removeFor.id,
                  force: removeFor.state === "running",
                })
              }}
            >
              {removeFor?.state === "running" ? "强制删除" : "删除容器"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 停止 / 重启 Colima 确认 */}
      <AlertDialog
        open={vmConfirm !== null}
        onOpenChange={(open) => {
          if (!open && !colimaAction.busy) setVmConfirm(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {vmConfirm === "stop" ? "停止 Colima？" : "重启 Colima？"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              当前有 {overview?.containers.running ?? 0}{" "}
              个容器正在运行，操作会中断这些容器。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!vmConfirm) return
                void colimaAction.run({ action: vmConfirm })
              }}
            >
              {vmConfirm === "stop" ? "停止 Colima" : "重启 Colima"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 容器日志 */}
      <Dialog
        open={logFor !== null}
        onOpenChange={(open) => {
          if (!open) setLogFor(null)
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>容器日志：{logFor?.name}</DialogTitle>
          </DialogHeader>
          {logsQuery.isPending ? (
            <Skeleton className="h-64" />
          ) : (
            <pre className="max-h-96 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap">
              {logsQuery.data?.lines.join("\n") ||
                logsQuery.error?.message ||
                "暂无日志"}
            </pre>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
