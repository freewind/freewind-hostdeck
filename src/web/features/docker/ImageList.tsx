import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Button } from "@freewind-ui/primitives/button"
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
  EmptyMedia,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@freewind-ui/primitives/tooltip"
import type { DockerImage } from "@shared/api-contract"
import { formatBytes, formatTimestamp } from "@shared/format"
import { CreateContainerDialog } from "@web/features/docker/CreateContainerDialog"
import { containerStateLabels } from "@web/features/docker/labels"
import {
  hasImageTagRef,
  RenameImageDialog,
} from "@web/features/docker/RenameImageDialog"
import {
  useDockerCreateContainer,
  useDockerImages,
} from "@web/features/docker/useDocker"
import { useDialogSubmit } from "@web/hooks/use-dialog-submit"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { CornerDownRight, Download, Pencil, Play, Trash2 } from "lucide-react"
import { useState } from "react"

/** 与后端契约一致的镜像引用白名单；首字符必须是字母数字。 */
const IMAGE_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/

const imageLabelOf = (image: DockerImage): string =>
  `${image.repository}:${image.tag}`

/** 传给后端删除接口的引用：无标签镜像传真实 ID，避免把 <none>:<none> 交给白名单校验。 */
const imageTargetOf = (image: DockerImage): string =>
  hasImageTagRef(image) ? imageLabelOf(image) : image.id

/** 面向用户展示的名称：无标签镜像带上短 ID 便于区分。 */
const imageDisplayNameOf = (image: DockerImage): string =>
  hasImageTagRef(image)
    ? imageLabelOf(image)
    : `无标签镜像 (${image.id.slice(0, 12)})`

const formatUsedContainers = (image: DockerImage): string =>
  image.usedByContainers
    .map(
      (container) =>
        `${container.name}（${containerStateLabels[container.state]}）`
    )
    .join("、")

const imageRowKey = (image: DockerImage): string =>
  `${image.id}:${image.repository}:${image.tag}`

type ImageTreeRow = {
  image: DockerImage
  depth: number
  parentLabel: string | null
}

/** 按 parentId 排成父子树顺序；仅对本地存在父镜像的条目缩进展示。 */
const flattenImageTree = (images: DockerImage[]): ImageTreeRow[] => {
  const representativeById = new Map<string, DockerImage>()
  for (const image of images) {
    if (!representativeById.has(image.id)) {
      representativeById.set(image.id, image)
    }
  }
  const childrenByParentKey = new Map<string, DockerImage[]>()
  const roots: DockerImage[] = []
  for (const image of images) {
    const parent = image.parentId
      ? representativeById.get(image.parentId)
      : undefined
    if (parent && parent.id !== image.id) {
      const parentKey = imageRowKey(parent)
      const list = childrenByParentKey.get(parentKey)
      if (list) list.push(image)
      else childrenByParentKey.set(parentKey, [image])
    } else {
      roots.push(image)
    }
  }
  const visited = new Set<string>()
  const ordered: ImageTreeRow[] = []
  const visit = (
    image: DockerImage,
    depth: number,
    parentLabel: string | null
  ): void => {
    const key = imageRowKey(image)
    if (visited.has(key)) return
    visited.add(key)
    ordered.push({ image, depth, parentLabel })
    const children = childrenByParentKey.get(key)
    if (!children) return
    const label = imageLabelOf(image)
    for (const child of children) {
      visit(child, depth + 1, label)
    }
  }
  for (const root of roots) visit(root, 0, null)
  for (const image of images) visit(image, 0, null)
  return ordered
}

export const ImageList = ({
  profile,
  onSelectContainer,
}: {
  profile?: string
  onSelectContainer?: (containerName: string) => void
}) => {
  const model = useDockerImages(profile)
  const isDesktop = useIsDesktop()
  const [createFor, setCreateFor] = useState<DockerImage | null>(null)
  const create = useDockerCreateContainer({
    profile,
    onSubmitted: (result) => {
      setCreateFor(null)
      if (result?.name) onSelectContainer?.(result.name)
    },
  })
  const submission = useDialogSubmit(
    () => model.cancelRemove(),
    model.action.busy
  )

  const pending = model.pendingRemove
  const pendingDisplayName = pending ? imageDisplayNameOf(pending) : ""
  const pendingHasRunning =
    pending?.usedByContainers.some((item) => item.state === "running") ?? false
  const pendingHasContainers = (pending?.usedByContainers.length ?? 0) > 0
  const busy =
    model.action.busy || model.renameAction.busy || create.action.busy

  const openCreateFor = (image: DockerImage): void => {
    create.clearFailure()
    setCreateFor(image)
  }

  const confirmRemove = (force?: boolean): void => {
    if (!pending) return
    void submission.submit(() =>
      model.action.run({
        image: imageTargetOf(pending),
        action: "remove",
        force,
      })
    )
  }

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium">镜像</h2>
        <p className="text-xs text-muted-foreground">
          {model.isLoading
            ? "拉取进度在任务中心查看"
            : `共 ${model.images.length} 个；拉取进度在任务中心查看`}
        </p>
        <Button
          variant="outline"
          className="ml-auto shrink-0 px-3"
          onClick={model.openPull}
          disabled={busy}
        >
          <Download aria-hidden="true" />
          拉取镜像
        </Button>
      </div>

      {model.error ? (
        <p className="text-sm text-destructive" role="alert">
          读取镜像列表失败：{model.error}
        </p>
      ) : model.unavailableMessage ? (
        <Alert role="status">
          <AlertTitle>Docker 当前不可用</AlertTitle>
          <AlertDescription>{model.unavailableMessage}</AlertDescription>
        </Alert>
      ) : null}

      {/* 失败原因（如被容器引用）持续展示，不用 toast 代替 */}
      {model.failure ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>操作没有完成</AlertTitle>
          <AlertDescription>{model.failure}</AlertDescription>
        </Alert>
      ) : null}

      {model.isLoading ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">正在读取镜像列表…</p>
          <Skeleton className="h-20 w-full" />
        </div>
      ) : model.images.length === 0 ? (
        <Empty className="py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Download />
            </EmptyMedia>
            <EmptyTitle>没有镜像</EmptyTitle>
            <EmptyDescription>
              用「拉取镜像」输入镜像地址，或 docker pull 之后会出现在这里。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : isDesktop ? (
        <ImageTable
          images={model.images}
          busy={busy}
          onSelectContainer={onSelectContainer}
          onCreateContainer={openCreateFor}
          onRename={model.requestRename}
          onRemove={model.requestRemove}
        />
      ) : (
        <ImageCards
          images={model.images}
          busy={busy}
          onSelectContainer={onSelectContainer}
          onCreateContainer={openCreateFor}
          onRename={model.requestRename}
          onRemove={model.requestRemove}
        />
      )}

      <CreateContainerDialog
        open={createFor !== null}
        initialImage={createFor ? imageTargetOf(createFor) : undefined}
        onOpenChange={(open) => {
          if (!open && !create.action.busy) {
            create.clearFailure()
            setCreateFor(null)
          }
        }}
        images={model.images}
        busy={create.action.busy}
        failure={create.failure}
        onSubmit={(body) => {
          void create.action.run(body)
        }}
      />

      <PullImageDialog
        open={model.pullOpen}
        busy={busy}
        failure={model.failure}
        onOpenChange={(open) => {
          if (open) model.openPull()
          else model.closePull()
        }}
        onSubmit={(image) => {
          void model.action.run({ image, action: "pull" }).then((started) => {
            if (started) model.closePull()
          })
        }}
      />

      <RenameImageDialog
        image={model.pendingRename}
        busy={model.renameAction.busy}
        failure={model.renameFailure}
        onClose={model.cancelRename}
        onSubmit={(body) => {
          void model.renameAction.run(body)
        }}
      />

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) model.cancelRemove()
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除镜像 {pendingDisplayName}？</AlertDialogTitle>
            <AlertDialogDescription>
              删除只影响本地镜像层，不会删除容器、卷或绑定目录；
              {pending && pendingHasRunning
                ? `当前正被运行中的容器使用：${formatUsedContainers(pending)}。运行中容器引用的镜像无法强制删除，请先停止并删除相关容器。`
                : pending && pendingHasContainers
                  ? `当前被以下容器使用：${formatUsedContainers(pending)}。普通删除会被拒绝，请先删除相关容器，或显式选择强制删除。`
                  : "当前没有容器使用它。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {model.failure ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{model.failure}</AlertDescription>
            </Alert>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submission.busy}>
              取消
            </AlertDialogCancel>
            <Button
              variant="destructive"
              loading={submission.busy}
              loadingLabel="正在删除…"
              onClick={() => confirmRemove()}
            >
              删除镜像 {pendingDisplayName}
            </Button>
            {pending && pendingHasContainers && !pendingHasRunning ? (
              <Button
                variant="destructive"
                loading={submission.busy}
                loadingLabel="正在强制删除…"
                onClick={() => confirmRemove(true)}
              >
                强制删除镜像 {pendingDisplayName}
              </Button>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

const PullImageDialog = (props: {
  open: boolean
  busy: boolean
  failure: string | null
  onOpenChange: (open: boolean) => void
  onSubmit: (image: string) => void
}) => {
  const [value, setValue] = useState("")
  const [touched, setTouched] = useState(false)
  const trimmed = value.trim()
  const invalid = trimmed.length === 0 || !IMAGE_REFERENCE_PATTERN.test(trimmed)

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>拉取镜像</DialogTitle>
          <DialogDescription>
            只拉取本地没有的镜像；进度与结果在任务中心查看，这里不显示估算进度。
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={touched && invalid ? true : undefined}>
            <FieldLabel htmlFor="docker-image-ref">镜像地址</FieldLabel>
            <Input
              id="docker-image-ref"
              value={value}
              autoComplete="off"
              placeholder="例如 alpine:3.20"
              aria-describedby="docker-image-ref-hint"
              onChange={(event) => setValue(event.target.value)}
              onBlur={() => setTouched(true)}
            />
            <FieldDescription id="docker-image-ref-hint">
              形如 repository:tag，只允许字母数字与 . _ / : @
              -，不能以连字符开头。
            </FieldDescription>
            {touched && invalid ? (
              <FieldError>
                {trimmed.length === 0 ? "请填写镜像地址" : "镜像地址格式不合法"}
              </FieldError>
            ) : null}
          </Field>
        </FieldGroup>
        {props.failure ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{props.failure}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => props.onOpenChange(false)}
            disabled={props.busy}
          >
            取消
          </Button>
          <Button
            loading={props.busy}
            loadingLabel="正在提交…"
            disabled={props.busy}
            onClick={() => {
              setTouched(true)
              if (invalid) return
              props.onSubmit(trimmed)
            }}
          >
            开始拉取
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const ImageSummary = ({ image }: { image: DockerImage }) => (
  <>
    <p className="truncate font-medium">{image.repository}</p>
    <p className="truncate text-xs text-muted-foreground">
      标签 {image.tag} · {formatBytes(image.sizeBytes)} · 创建于{" "}
      {formatTimestamp(image.createdAt / 1000)}
    </p>
  </>
)

const imageRenameLabelOf = (image: DockerImage): string =>
  hasImageTagRef(image)
    ? `重命名镜像 ${imageLabelOf(image)}`
    : `为镜像 ${image.id.slice(0, 12)} 添加标签`

const UsedContainersList = (props: {
  image: DockerImage
  onSelectContainer?: (containerName: string) => void
  emptyText: string
}) => {
  const { usedByContainers } = props.image
  if (usedByContainers.length === 0) {
    return (
      <span className="text-xs text-muted-foreground">{props.emptyText}</span>
    )
  }
  return (
    <div className="flex flex-wrap gap-1">
      {usedByContainers.map((container) => {
        const running = container.state === "running"
        const label = `${container.name}（${containerStateLabels[container.state]}）`
        return props.onSelectContainer ? (
          <Button
            key={container.id}
            variant={running ? "secondary" : "outline"}
            size="sm"
            className="max-w-full"
            aria-label={`查看关联容器 ${label}`}
            onClick={() => props.onSelectContainer?.(container.name)}
          >
            <span className="truncate">{container.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {containerStateLabels[container.state]}
            </span>
          </Button>
        ) : (
          <span
            key={container.id}
            className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs"
          >
            <span className="truncate">{container.name}</span>
            <span className="shrink-0 text-muted-foreground">
              {containerStateLabels[container.state]}
            </span>
          </span>
        )
      })}
    </div>
  )
}

const ImageActions = (props: {
  image: DockerImage
  busy: boolean
  onCreateContainer: (image: DockerImage) => void
  onRename: (image: DockerImage) => void
  onRemove: (image: DockerImage) => void
}) => (
  <div className="flex items-center justify-end gap-1">
    <Button
      variant="outline"
      size="sm"
      disabled={props.busy}
      aria-label={`使用镜像 ${imageDisplayNameOf(props.image)} 创建容器`}
      onClick={() => props.onCreateContainer(props.image)}
    >
      <Play aria-hidden="true" />
      创建容器
    </Button>
    <Button
      variant="ghost"
      size="icon-md"
      className="size-11"
      aria-label={imageRenameLabelOf(props.image)}
      disabled={props.busy}
      onClick={() => props.onRename(props.image)}
    >
      <Pencil aria-hidden="true" />
    </Button>
    <Button
      variant="ghost"
      size="icon-md"
      className="size-11 text-destructive"
      aria-label={`删除镜像 ${imageDisplayNameOf(props.image)}`}
      disabled={props.busy}
      onClick={() => props.onRemove(props.image)}
    >
      <Trash2 aria-hidden="true" />
    </Button>
  </div>
)

/** 手机默认视图：单列卡片。 */
const ImageCards = (props: {
  images: DockerImage[]
  busy: boolean
  onSelectContainer?: (containerName: string) => void
  onCreateContainer: (image: DockerImage) => void
  onRename: (image: DockerImage) => void
  onRemove: (image: DockerImage) => void
}) => {
  const rows = flattenImageTree(props.images)
  return (
    <ul className="flex min-w-0 flex-col gap-2">
      {rows.map(({ image, depth, parentLabel }) => (
        <li
          key={imageRowKey(image)}
          style={
            depth > 0
              ? { marginLeft: `${Math.min(depth, 3) * 16}px` }
              : undefined
          }
          className="flex min-w-0 flex-col gap-2 rounded-md border px-3 py-2.5"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <ImageSummary image={image} />
            {parentLabel ? (
              <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                <CornerDownRight
                  className="size-3 shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">基于 {parentLabel}</span>
              </p>
            ) : null}
            <UsedContainersList
              image={image}
              onSelectContainer={props.onSelectContainer}
              emptyText="没有容器使用"
            />
          </div>
          <ImageActions
            image={image}
            busy={props.busy}
            onCreateContainer={props.onCreateContainer}
            onRename={props.onRename}
            onRemove={props.onRemove}
          />
        </li>
      ))}
    </ul>
  )
}

/** md 及以上：表格能一次看更多列。 */
const ImageTable = (props: {
  images: DockerImage[]
  busy: boolean
  onSelectContainer?: (containerName: string) => void
  onCreateContainer: (image: DockerImage) => void
  onRename: (image: DockerImage) => void
  onRemove: (image: DockerImage) => void
}) => {
  const rows = flattenImageTree(props.images)
  return (
    <div className="min-w-0 overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>仓库</TableHead>
            <TableHead className="w-[1%] whitespace-nowrap">标签</TableHead>
            <TableHead className="w-[1%] whitespace-nowrap">大小</TableHead>
            <TableHead className="w-[1%] whitespace-nowrap">创建时间</TableHead>
            <TableHead className="w-[1%] whitespace-nowrap">关联容器</TableHead>
            <TableHead className="w-[1%] whitespace-nowrap text-right">
              操作
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ image, depth, parentLabel }) => (
            <TableRow key={imageRowKey(image)}>
              <TableCell className="max-w-0">
                <div
                  className="flex min-w-0 items-center gap-1.5"
                  style={
                    depth > 0
                      ? { paddingLeft: `${Math.min(depth, 4) * 16}px` }
                      : undefined
                  }
                >
                  {depth > 0 ? (
                    <CornerDownRight
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span className="block truncate">
                            {image.repository}
                          </span>
                        }
                      />
                      <TooltipContent className="max-w-lg break-all">
                        {image.repository}
                      </TooltipContent>
                    </Tooltip>
                    {parentLabel ? (
                      <p className="truncate text-[11px] text-muted-foreground">
                        基于 {parentLabel}
                      </p>
                    ) : null}
                  </div>
                </div>
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap">
                {image.tag}
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap">
                {formatBytes(image.sizeBytes)}
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap text-xs text-muted-foreground">
                {formatTimestamp(image.createdAt / 1000)}
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap">
                <UsedContainersList
                  image={image}
                  onSelectContainer={props.onSelectContainer}
                  emptyText="—"
                />
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap">
                <ImageActions
                  image={image}
                  busy={props.busy}
                  onCreateContainer={props.onCreateContainer}
                  onRename={props.onRename}
                  onRemove={props.onRemove}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
