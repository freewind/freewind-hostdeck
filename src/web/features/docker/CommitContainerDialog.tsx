import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import type {
  DockerContainer,
  DockerContainerCommitBody,
} from "@shared/api-contract"
import { useState } from "react"

/** 与后端契约一致的镜像引用白名单；首字符必须是字母数字。 */
const IMAGE_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/

const suggestCommitImage = (container: DockerContainer): string => {
  const withoutDigest = container.image.split("@")[0] ?? container.image
  const lastSlash = withoutDigest.lastIndexOf("/")
  const lastColon = withoutDigest.lastIndexOf(":")
  const rawRepo =
    lastColon > lastSlash ? withoutDigest.slice(0, lastColon) : withoutDigest
  const repo =
    rawRepo && rawRepo !== "<none>" && IMAGE_REFERENCE_PATTERN.test(rawRepo)
      ? rawRepo
      : container.name
  const safeName = container.name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return `${repo}:${safeName || "container"}-snapshot`
}

type CommitContainerDialogProps = {
  container: DockerContainer | null
  busy: boolean
  failure: string | null
  onClose: () => void
  onSubmit: (body: DockerContainerCommitBody) => void
}

export const CommitContainerDialog = (props: CommitContainerDialogProps) => (
  <Dialog
    open={props.container !== null}
    onOpenChange={(open) => {
      if (!open && !props.busy) props.onClose()
    }}
  >
    {props.container ? (
      <CommitContainerDialogForm
        key={props.container.id}
        container={props.container}
        busy={props.busy}
        failure={props.failure}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    ) : null}
  </Dialog>
)

const CommitContainerDialogForm = (props: {
  container: DockerContainer
  busy: boolean
  failure: string | null
  onClose: () => void
  onSubmit: (body: DockerContainerCommitBody) => void
}) => {
  const { container } = props
  const [image, setImage] = useState(() => suggestCommitImage(container))
  const [comment, setComment] = useState(() => `从容器 ${container.name} 生成`)
  const [pause, setPause] = useState(false)
  const [touched, setTouched] = useState(false)

  const trimmedImage = image.trim()
  const imageInvalid =
    trimmedImage.length === 0 || !IMAGE_REFERENCE_PATTERN.test(trimmedImage)

  const handleSubmit = (): void => {
    setTouched(true)
    if (imageInvalid) return
    const trimmedComment = comment.trim()
    props.onSubmit({
      containerId: container.id,
      image: trimmedImage,
      comment: trimmedComment || undefined,
      pause,
    })
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>生成镜像</DialogTitle>
        <DialogDescription>
          将容器 <span className="font-mono">{container.name}</span> （基于{" "}
          <span className="font-mono">{container.image}</span>
          ）当前文件系统提交为新的本地镜像；耗时较长时在任务中心查看进度。
        </DialogDescription>
      </DialogHeader>

      <FieldGroup>
        <Field data-invalid={touched && imageInvalid ? true : undefined}>
          <FieldLabel htmlFor="commit-image-ref">目标镜像（必填）</FieldLabel>
          <Input
            id="commit-image-ref"
            value={image}
            autoComplete="off"
            disabled={props.busy}
            aria-describedby="commit-image-ref-hint"
            onChange={(event) => setImage(event.target.value)}
            onBlur={() => setTouched(true)}
          />
          <FieldDescription id="commit-image-ref-hint">
            形如 repository:tag；只影响本地镜像，不包含挂载卷或 bind 目录数据。
          </FieldDescription>
          {touched && imageInvalid ? (
            <FieldError>
              {trimmedImage.length === 0
                ? "请填写目标镜像引用"
                : "镜像引用格式不合法"}
            </FieldError>
          ) : null}
        </Field>

        <Field>
          <FieldLabel htmlFor="commit-comment">提交说明（可选）</FieldLabel>
          <Input
            id="commit-comment"
            value={comment}
            maxLength={500}
            autoComplete="off"
            disabled={props.busy}
            onChange={(event) => setComment(event.target.value)}
          />
        </Field>

        <div className="flex items-start gap-2 pt-1">
          <Checkbox
            id="commit-pause"
            checked={pause}
            disabled={props.busy}
            onCheckedChange={(checked) => setPause(checked === true)}
          />
          <div className="flex flex-col gap-0.5">
            <Label htmlFor="commit-pause" className="text-sm font-normal">
              提交时暂停容器
            </Label>
            <p className="text-xs text-muted-foreground">
              默认不暂停，避免冻结正在运行的服务；需要严格文件一致性时再勾选。
            </p>
          </div>
        </div>
      </FieldGroup>

      {props.failure ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>生成镜像没有完成</AlertTitle>
          <AlertDescription>{props.failure}</AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        <Button variant="outline" disabled={props.busy} onClick={props.onClose}>
          取消
        </Button>
        <Button
          loading={props.busy}
          loadingLabel="正在提交…"
          onClick={handleSubmit}
        >
          生成镜像
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
