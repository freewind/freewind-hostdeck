import { SplitButton } from "@freewind-ui/components/split-button"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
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
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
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
  updateDockerContainerDisplayName,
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
  Box,
  Check,
  Container,
  Cpu,
  Download,
  FileText,
  HardDrive,
  Layers,
  MemoryStick,
  MoreHorizontal,
  Pencil,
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
  no: "不自启",
  always: "总是自启",
  "unless-stopped": "开机自启",
  "on-failure": "仅崩溃重启",
}

const RESTART_DESCRIPTIONS: Record<DockerRestartPolicy, string> = {
  no: "不会自动启动，需要手动点「启动」。",
  "unless-stopped":
    "推荐：重启电脑或崩溃后自动启动；你手动点「停止」后就保持停止。",
  always: "重启电脑或容器退出后都会自动启动，即使之前手动停止过。",
  "on-failure": "只有报错退出时才重启，开机不会自动启动。",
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
  const seen = new Set<string>()
  const labels: string[] = []
  for (const p of container.ports) {
    const label =
      p.hostPort !== null
        ? `${p.hostPort}→${p.containerPort}`
        : `${p.containerPort}/${p.protocol}`
    if (seen.has(label)) continue
    seen.add(label)
    labels.push(label)
  }
  return labels.join(" · ")
}

const ContainerNameCell = ({
  container,
  disabled,
  onSave,
}: {
  container: DockerContainer
  disabled: boolean
  onSave: (containerName: string, displayName: string) => Promise<void>
}) => {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState("")
  const [saving, setSaving] = useState(false)

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) setValue(container.displayName ?? "")
  }

  const submit = async (nextValue: string) => {
    setSaving(true)
    try {
      await onSave(container.name, nextValue)
      setOpen(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <Box className="size-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <div className="truncate font-medium">
          {container.displayName ?? container.name}
        </div>
        {container.displayName ? (
          <div className="truncate font-mono text-xs text-muted-foreground">
            {container.name}
          </div>
        ) : null}
      </div>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              className="shrink-0 text-muted-foreground"
              disabled={disabled}
              aria-label={`编辑 ${container.name} 显示名`}
            >
              <Pencil className="size-3" />
            </Button>
          }
        />
        <PopoverContent align="start" className="w-72 max-w-[90vw]">
          <PopoverHeader>
            <PopoverTitle>编辑显示名</PopoverTitle>
          </PopoverHeader>
          <form
            className="mt-2 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void submit(value)
            }}
          >
            <div className="flex flex-col gap-1">
              <Label
                htmlFor={`container-display-name-${container.name}`}
                className="font-mono text-xs text-muted-foreground"
              >
                容器名：{container.name}
              </Label>
              <Input
                id={`container-display-name-${container.name}`}
                value={value}
                maxLength={64}
                placeholder="例如 QQ 机器人 · 晚风"
                disabled={saving}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-1.5">
              {container.displayName ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void submit("")}
                >
                  清除
                </Button>
              ) : null}
              <Button type="submit" size="sm" disabled={saving}>
                保存
              </Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
    </div>
  )
}

const renderMountsPopover = (container: DockerContainer) => {
  if (container.mounts.length === 0) {
    return <span className="text-xs text-muted-foreground">—</span>
  }
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="cursor-pointer underline decoration-dotted underline-offset-4 hover:text-foreground"
          >
            {container.mounts.length} 个目录
          </button>
        }
      />
      <PopoverContent align="end" className="w-96 max-w-[90vw]">
        <PopoverHeader>
          <PopoverTitle>挂载目录（{container.name}）</PopoverTitle>
        </PopoverHeader>
        <div className="mt-2 flex max-h-72 flex-col gap-2 overflow-y-auto">
          {container.mounts.map((mount) => (
            <div
              key={`${mount.source}:${mount.destination}`}
              className="flex flex-col gap-0.5 rounded-md border p-2 text-xs"
            >
              <div className="flex items-center gap-1.5">
                <Badge variant="outline">{mount.type}</Badge>
                {mount.readOnly ? (
                  <Badge variant="secondary">只读</Badge>
                ) : null}
              </div>
              <p className="font-mono break-all">
                <span className="text-muted-foreground">宿主机：</span>
                {mount.source}
              </p>
              <p className="font-mono break-all">
                <span className="text-muted-foreground">容器内：</span>
                {mount.destination}
              </p>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

const shortMemory = (usage: string): string =>
  usage.split("/")[0]?.trim() || usage

const renderResourceBadges = (container: DockerContainer) => {
  const hasAny =
    container.cpuPercent !== null ||
    container.memoryUsage !== null ||
    container.diskSize !== null
  if (!hasAny) {
    return <span className="text-xs text-muted-foreground">—</span>
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-muted-foreground">
      {container.cpuPercent ? (
        <span
          title="CPU 使用率"
          className="inline-flex items-center gap-1 whitespace-nowrap"
        >
          <Cpu className="size-3.5 shrink-0" />
          {container.cpuPercent}
        </span>
      ) : null}
      {container.memoryUsage ? (
        <span
          title={`内存占用：${container.memoryUsage}`}
          className="inline-flex items-center gap-1 whitespace-nowrap"
        >
          <MemoryStick className="size-3.5 shrink-0" />
          {shortMemory(container.memoryUsage)}
        </span>
      ) : null}
      {container.diskSize ? (
        <span
          title="容器可写层磁盘占用（不含挂载目录与只读镜像层）"
          className="inline-flex items-center gap-1 whitespace-nowrap"
        >
          <HardDrive className="size-3.5 shrink-0" />
          {container.diskSize}
        </span>
      ) : null}
    </div>
  )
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
  displayName: string
  image: string
  restartPolicy: DockerRestartPolicy
  ports: DraftPort[]
  volumes: DraftVolume[]
  env: DraftEnv[]
}

const blankDraft = (image = ""): CreateDraft => ({
  template: "blank",
  name: "",
  displayName: "",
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
    displayName: "",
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
  const displayName = draft.displayName.trim()
  if (!image) return { ok: false, error: "请填写镜像地址" }
  if (!/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/.test(image)) {
    return { ok: false, error: "镜像地址包含非法字符" }
  }
  if (name && !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name)) {
    return { ok: false, error: "容器名只能包含字母、数字、点、下划线和连字符" }
  }
  if (displayName.length > 64) {
    return { ok: false, error: "显示名最多 64 个字符" }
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
      ...(displayName ? { displayName } : {}),
      ...(ports.length > 0 ? { ports } : {}),
      ...(volumes.length > 0 ? { volumes } : {}),
      ...(env.length > 0 ? { env } : {}),
      restartPolicy: draft.restartPolicy,
    },
  }
}

export const ColimaTab = ({
  onOpenNapcat,
}: {
  onOpenNapcat?: (instance?: string) => void
}) => {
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

  const [removeFor, setRemoveFor] = useState<DockerContainer | null>(null)
  const [pendingStateAction, setPendingStateAction] = useState<{
    container: DockerContainer
    action: "start" | "stop" | "restart"
  } | null>(null)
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

  const displayNameMutation = useMutation({
    mutationFn: (input: { containerName: string; displayName: string }) =>
      updateDockerContainerDisplayName(input),
    onSuccess: (res) => {
      invalidateAll()
      toast.success(
        res.displayName
          ? `已将 ${res.containerName} 显示为「${res.displayName}」`
          : `已清除 ${res.containerName} 的显示名`
      )
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const saveDisplayName = async (
    containerName: string,
    displayName: string
  ) => {
    await displayNameMutation.mutateAsync({ containerName, displayName })
  }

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
    },
    onAccepted: () => {
      invalidateAll()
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
  const hasColima = Boolean(colima?.installed)
  const dockerReady = Boolean(overview?.available)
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
  const imageGroups = useMemo(() => {
    const byImage = new Map<string, DockerContainer[]>()
    const orphans: DockerContainer[] = []
    for (const container of containers) {
      if (localImageRefs.has(container.image)) {
        const list = byImage.get(container.image) ?? []
        list.push(container)
        byImage.set(container.image, list)
      } else {
        orphans.push(container)
      }
    }
    const groups: {
      key: string
      ref: string
      image: DockerImage | null
      containers: DockerContainer[]
    }[] = images.map((image) => {
      const ref = `${image.repository}:${image.tag}`
      return {
        key: `${image.id}:${ref}`,
        ref,
        image,
        containers: byImage.get(ref) ?? [],
      }
    })
    if (orphans.length > 0) {
      groups.push({
        key: "__orphans__",
        ref: "其他镜像 / 已移除标签",
        image: null,
        containers: orphans,
      })
    }
    return groups
  }, [images, containers, localImageRefs])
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

  const renderStateSplitButton = (container: DockerContainer) => {
    const running = container.state === "running"
    return (
      <SplitButton
        size="sm"
        variant={running ? "default" : "secondary"}
        disabled={busy}
        menuClassName="w-max min-w-24"
        menuAriaLabel={`切换容器 ${container.name} 状态`}
        menu={
          running ? (
            <>
              <DropdownMenuItem
                onClick={() =>
                  setPendingStateAction({ container, action: "restart" })
                }
              >
                <RotateCw />
                重启
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() =>
                  setPendingStateAction({ container, action: "stop" })
                }
              >
                <Square />
                停止
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem
              onClick={() =>
                setPendingStateAction({ container, action: "start" })
              }
            >
              <Play />
              启动
            </DropdownMenuItem>
          )
        }
      >
        {STATE_LABELS[container.state]}
      </SplitButton>
    )
  }

  const renderRestartPolicySplitButton = (container: DockerContainer) => (
    <SplitButton
      size="sm"
      variant={
        isAutoStartPolicy(container.restartPolicy) ? "secondary" : "outline"
      }
      disabled={busy}
      menuAlign="start"
      menuClassName="w-64"
      menuAriaLabel={`修改容器 ${container.name} 自启策略`}
      menu={DOCKER_RESTART_POLICIES.map((policy) => {
        const active = container.restartPolicy === policy
        return (
          <DropdownMenuItem
            key={policy}
            className="flex flex-col items-start gap-0.5 py-1.5"
            onClick={() => {
              if (active) return
              void policyAction.run({
                containerId: container.id,
                restartPolicy: policy,
              })
            }}
          >
            <div className="flex w-full items-center gap-1.5">
              <span className="text-xs font-medium">
                {RESTART_LABELS[policy]}
              </span>
              {active ? <Check className="ml-auto size-3.5" /> : null}
            </div>
            <span className="whitespace-normal text-[11px] font-normal text-muted-foreground">
              {RESTART_DESCRIPTIONS[policy]}
            </span>
          </DropdownMenuItem>
        )
      })}
    >
      {RESTART_LABELS[container.restartPolicy]}
    </SplitButton>
  )

  const renderContainerActions = (container: DockerContainer) => {
    const isNapcat = container.name.toLowerCase().startsWith("napcat")
    return (
      <>
        {isNapcat && onOpenNapcat ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOpenNapcat(container.name)}
          >
            <Bot />
            控制台
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="sm"
                variant="outline"
                aria-label={`更多 ${container.name} 操作`}
                disabled={busy}
              >
                <MoreHorizontal />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setLogFor(container)}>
              <FileText />
              查看日志
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setRemoveFor(container)}
            >
              <Trash2 />
              删除容器
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }

  if (overviewQuery.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-14" />
        <Skeleton className="h-36" />
      </div>
    )
  }

  const missingDraftImage =
    draft.image.trim().length > 0 && !localImageRefs.has(draft.image.trim())

  return (
    <div className="flex flex-col gap-3">
      {overviewQuery.error ? (
        <Alert variant="destructive">
          <AlertTitle>读取 Docker 状态失败</AlertTitle>
          <AlertDescription>{overviewQuery.error.message}</AlertDescription>
        </Alert>
      ) : null}

      {/* 顶部单条状态栏：跨平台统一为 Docker；macOS 下保留 Colima 虚拟机启停与自启开关 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Container className="size-4 shrink-0" />
          <span className="font-medium">Docker</span>
          {hasColima && colima ? (
            <SplitButton
              size="sm"
              variant={colima.running ? "default" : "secondary"}
              disabled={busy}
              menuAlign="start"
              menuClassName="w-max min-w-24"
              menuAriaLabel="切换 Colima 虚拟机运行状态"
              menu={
                colima.running ? (
                  <>
                    <DropdownMenuItem onClick={() => setVmConfirm("restart")}>
                      <RotateCw />
                      重启
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => setVmConfirm("stop")}
                    >
                      <Power />
                      停止
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem
                    onClick={() => void colimaAction.run({ action: "start" })}
                  >
                    <Play />
                    启动
                  </DropdownMenuItem>
                )
              }
            >
              {colima.running ? "运行中" : "未运行"}
            </SplitButton>
          ) : (
            <Badge variant={dockerReady ? "default" : "secondary"}>
              {dockerReady ? "运行中" : "未运行"}
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">
            {[
              hasColima ? "Colima" : null,
              colima?.arch,
              overview?.version ? `Docker ${overview.version}` : null,
              `${overview?.images.total ?? 0} 镜像`,
              `${overview?.containers.total ?? 0} 容器`,
              overview?.images.sizeBytes
                ? formatBytes(overview.images.sizeBytes)
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {colima?.autoStart !== null && colima?.autoStart !== undefined ? (
            <label
              htmlFor="android-colima-autostart"
              className="flex cursor-pointer items-center gap-1.5 pr-1 text-xs text-muted-foreground"
            >
              <span>开机自启</span>
              <Switch
                id="android-colima-autostart"
                checked={colima.autoStart}
                disabled={busy}
                onCheckedChange={(enabled) => autoStartMutation.mutate(enabled)}
              />
            </label>
          ) : null}
          {dockerReady ? (
            <>
              <Button
                size="sm"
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
            </>
          ) : null}
        </div>
      </div>

      {/* 按「镜像 → 所属容器」层级分组展示 */}
      {!dockerReady ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              {hasColima ? "Colima 当前未运行" : "Docker 当前未运行"}
            </EmptyTitle>
            <EmptyDescription>
              {hasColima
                ? "点击左上角「未运行」按钮启动 Colima 后即可查看并管理镜像与容器。"
                : "请确认宿主机 docker 服务已启动后刷新。"}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : imageGroups.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>暂无本地镜像与容器</EmptyTitle>
            <EmptyDescription>
              点击「拉取镜像」或「新建容器」开始创建常驻实例。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {imageGroups.map((group) => {
            const category = group.image ? imageCategory(group.image) : null
            return (
              <Card key={group.key} className="overflow-hidden py-0">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b bg-subtle/30 px-3 py-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Layers className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="text-xs text-muted-foreground">镜像</span>
                    <CardTitle className="truncate font-mono text-xs font-medium">
                      {group.ref}
                    </CardTitle>
                    {category ? (
                      <Badge variant="secondary">{category}</Badge>
                    ) : null}
                    {group.image ? (
                      <span
                        title="镜像占用磁盘空间"
                        className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                      >
                        <HardDrive className="size-3.5 shrink-0" />
                        {formatBytes(group.image.sizeBytes)}
                      </span>
                    ) : null}
                  </div>
                  {group.image ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        openCreate(
                          group.ref.toLowerCase().includes("napcat")
                            ? {
                                ...buildNapcatDraft(containers),
                                image: group.ref,
                              }
                            : blankDraft(group.ref)
                        )
                      }
                    >
                      <Plus />
                      创建容器
                    </Button>
                  ) : null}
                </CardHeader>
                <CardContent className="p-0">
                  {group.containers.length === 0 ? (
                    <p className="px-3 py-3 text-xs text-muted-foreground">
                      该镜像下暂无容器。
                    </p>
                  ) : isDesktop ? (
                    <div className="min-w-0 overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="pl-6">容器</TableHead>
                            <TableHead className="w-[1%] whitespace-nowrap">
                              状态
                            </TableHead>
                            <TableHead className="w-[1%] whitespace-nowrap">
                              自启策略
                            </TableHead>
                            <TableHead className="w-[1%] whitespace-nowrap">
                              资源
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
                          {group.containers.map((container) => (
                            <TableRow key={container.id}>
                              <TableCell className="pl-6">
                                <ContainerNameCell
                                  container={container}
                                  disabled={displayNameMutation.isPending}
                                  onSave={saveDisplayName}
                                />
                              </TableCell>
                              <TableCell className="w-[1%] whitespace-nowrap">
                                {renderStateSplitButton(container)}
                              </TableCell>
                              <TableCell className="w-[1%] whitespace-nowrap">
                                {renderRestartPolicySplitButton(container)}
                              </TableCell>
                              <TableCell className="w-[1%] whitespace-nowrap">
                                {renderResourceBadges(container)}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {formatPorts(container)}
                              </TableCell>
                              <TableCell className="w-[1%] whitespace-nowrap text-xs text-muted-foreground">
                                {renderMountsPopover(container)}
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
                    <ItemGroup className="min-w-0 divide-y">
                      {group.containers.map((container) => (
                        <Item
                          key={container.id}
                          className="min-w-0 flex-col items-stretch gap-2 rounded-none border-0 px-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <ItemTitle className="min-w-0">
                              <ContainerNameCell
                                container={container}
                                disabled={displayNameMutation.isPending}
                                onSave={saveDisplayName}
                              />
                            </ItemTitle>
                            <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                              {renderStateSplitButton(container)}
                              {renderRestartPolicySplitButton(container)}
                            </div>
                          </div>
                          <ItemDescription className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
                            <span>{formatPorts(container)}</span>
                            <span>·</span>
                            {renderMountsPopover(container)}
                          </ItemDescription>
                          {renderResourceBadges(container)}
                          <ItemActions className="flex-wrap gap-1.5">
                            {renderContainerActions(container)}
                          </ItemActions>
                        </Item>
                      ))}
                    </ItemGroup>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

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
                className="font-mono"
                value={draft.name}
                placeholder="例如 napcat-2"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="colima-create-display-name">显示名（可选）</Label>
              <Input
                id="colima-create-display-name"
                value={draft.displayName}
                maxLength={64}
                placeholder="例如 糖有点多 / 机器人主号"
                onChange={(e) =>
                  setDraft({ ...draft, displayName: e.target.value })
                }
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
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
                      : "hover:bg-subtle/60"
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

      {/* 容器启停 / 重启确认 */}
      <AlertDialog
        open={pendingStateAction !== null}
        onOpenChange={(open) => {
          if (!open && !containerAction.busy) setPendingStateAction(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingStateAction?.action === "start"
                ? `启动容器 ${pendingStateAction.container.name}？`
                : pendingStateAction?.action === "restart"
                  ? `重启容器 ${pendingStateAction.container.name}？`
                  : `停止容器 ${pendingStateAction?.container.name}？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingStateAction?.action === "start"
                ? "将启动该容器并恢复其端口服务。"
                : pendingStateAction?.action === "restart"
                  ? "重启期间服务会短暂中断，挂载目录数据不会丢失。"
                  : "停止后服务将不可用，直到你再次手动启动。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!pendingStateAction) return
                const { container, action } = pendingStateAction
                setPendingStateAction(null)
                void containerAction.run({
                  containerId: container.id,
                  action,
                })
              }}
            >
              {pendingStateAction?.action === "start"
                ? "启动容器"
                : pendingStateAction?.action === "restart"
                  ? "重启容器"
                  : "停止容器"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
            <pre className="max-h-96 overflow-auto rounded-md border bg-subtle/40 p-3 font-mono text-xs whitespace-pre-wrap">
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
