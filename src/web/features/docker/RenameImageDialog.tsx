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
import type { DockerImage, DockerImageTagBody } from "@shared/api-contract"
import { useState } from "react"

/** 与后端契约一致的镜像引用白名单；首字符必须是字母数字。 */
const IMAGE_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/

export const hasImageTagRef = (image: DockerImage): boolean =>
  image.repository !== "<none>" && image.tag !== "<none>"

const imageKeyOf = (image: DockerImage): string =>
  `${image.id}:${image.repository}:${image.tag}`

const imageSourceOf = (image: DockerImage): string =>
  hasImageTagRef(image) ? `${image.repository}:${image.tag}` : image.id

type RenameImageDialogProps = {
  image: DockerImage | null
  busy: boolean
  failure: string | null
  onClose: () => void
  onSubmit: (body: DockerImageTagBody) => void
}

export const RenameImageDialog = (props: RenameImageDialogProps) => (
  <Dialog
    open={props.image !== null}
    onOpenChange={(open) => {
      if (!open && !props.busy) props.onClose()
    }}
  >
    {props.image ? (
      <RenameImageDialogForm
        key={imageKeyOf(props.image)}
        image={props.image}
        busy={props.busy}
        failure={props.failure}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    ) : null}
  </Dialog>
)

const RenameImageDialogForm = (props: {
  image: DockerImage
  busy: boolean
  failure: string | null
  onClose: () => void
  onSubmit: (body: DockerImageTagBody) => void
}) => {
  const { image } = props
  const tagged = hasImageTagRef(image)
  const source = imageSourceOf(image)
  const shortId = image.id.slice(0, 12)
  const [target, setTarget] = useState(() => (tagged ? source : ""))
  const [removeSource, setRemoveSource] = useState(tagged)
  const [touched, setTouched] = useState(false)

  const trimmed = target.trim()
  const errorMessage =
    trimmed.length === 0
      ? "请填写新的镜像名称"
      : !IMAGE_REFERENCE_PATTERN.test(trimmed)
        ? "镜像名称格式不合法"
        : tagged && trimmed === source
          ? "新名称不能与当前名称相同"
          : null

  const handleSubmit = (): void => {
    setTouched(true)
    if (errorMessage !== null) return
    props.onSubmit({
      source,
      target: trimmed,
      removeSource: tagged ? removeSource : false,
    })
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{tagged ? "重命名镜像" : "为镜像添加标签"}</DialogTitle>
        <DialogDescription>
          {tagged ? (
            <>
              为 <span className="font-mono break-all">{source}</span> 设置新的{" "}
              <span className="font-mono">repository:tag</span>
              （底层镜像层完全共享，不增加额外磁盘占用）。
            </>
          ) : (
            <>
              为无标签镜像 <span className="font-mono">{shortId}</span> 添加{" "}
              <span className="font-mono">repository:tag</span>。
            </>
          )}
        </DialogDescription>
      </DialogHeader>

      <FieldGroup>
        <Field
          data-invalid={touched && errorMessage !== null ? true : undefined}
        >
          <FieldLabel htmlFor="rename-image-ref">新镜像名称（必填）</FieldLabel>
          <Input
            id="rename-image-ref"
            value={target}
            autoComplete="off"
            placeholder="例如 local/napcat-1:20261230"
            disabled={props.busy}
            aria-describedby="rename-image-ref-hint"
            onChange={(event) => setTarget(event.target.value)}
            onBlur={() => setTouched(true)}
          />
          <FieldDescription id="rename-image-ref-hint">
            推荐使用 <span className="font-mono">local/名称:日期</span>{" "}
            或自己的命名空间，避免与上游镜像混淆；只允许 ASCII 字母数字与 . _ /
            : @ -。
          </FieldDescription>
          {touched && errorMessage !== null ? (
            <FieldError>{errorMessage}</FieldError>
          ) : null}
        </Field>

        {tagged ? (
          <div className="flex items-start gap-2 pt-1">
            <Checkbox
              id="rename-remove-source"
              checked={removeSource}
              disabled={props.busy}
              onCheckedChange={(checked) => setRemoveSource(checked === true)}
            />
            <div className="flex flex-col gap-0.5">
              <Label
                htmlFor="rename-remove-source"
                className="text-sm font-normal"
              >
                改名后移除原标签
              </Label>
              <p className="text-xs text-muted-foreground">
                仅移除旧名称{" "}
                <span className="font-mono break-all">{source}</span>
                ，不会删除底层镜像层；取消勾选可同时保留新旧两个名称。
              </p>
            </div>
          </div>
        ) : null}
      </FieldGroup>

      {props.failure ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>
            {tagged ? "重命名没有完成" : "添加标签没有完成"}
          </AlertTitle>
          <AlertDescription>{props.failure}</AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        <Button variant="outline" disabled={props.busy} onClick={props.onClose}>
          取消
        </Button>
        <Button
          loading={props.busy}
          loadingLabel="正在保存…"
          onClick={handleSubmit}
        >
          {tagged ? "确认改名" : "添加标签"}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
