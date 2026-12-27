import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Switch } from "@freewind-ui/primitives/switch"
import type {
  StoreConfig,
  StoreStorageStatus,
  UpdateStoreConfigBody,
  UpsertStoreAppBody,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { useState } from "react"

const StoreSettingsForm = (props: {
  config: StoreConfig | undefined
  storageStatus: StoreStorageStatus | null
  saving: boolean
  onCancel: () => void
  onSave: (input: UpdateStoreConfigBody) => void
}) => {
  const [isSource, setIsSource] = useState(props.config?.isSource ?? false)
  const [storageDir, setStorageDir] = useState(props.config?.storageDir ?? "")
  const [keepVersions, setKeepVersions] = useState(
    String(props.config?.keepVersions ?? 3)
  )
  const [sourceUrl, setSourceUrl] = useState(props.config?.sourceUrl ?? "")

  const submit = (): void => {
    const parsedKeep = Number.parseInt(keepVersions, 10)
    const keep =
      Number.isInteger(parsedKeep) && parsedKeep >= 1 && parsedKeep <= 20
        ? parsedKeep
        : 3
    props.onSave({
      isSource,
      storageDir: storageDir.trim(),
      keepVersions: keep,
      sourceUrl: sourceUrl.trim(),
    })
  }

  return (
    <>
      <div className="flex flex-col gap-4 py-2">
        <div className="flex items-center justify-between gap-4 rounded-md border p-3">
          <div className="flex flex-col gap-0.5">
            <Label htmlFor="store-is-source">本机作为商店源站</Label>
            <span className="text-muted-foreground text-xs">
              开启后接收发布脚本上传并存放制品文件
            </span>
          </div>
          <Switch
            id="store-is-source"
            checked={isSource}
            onCheckedChange={setIsSource}
          />
        </div>

        {isSource ? (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="store-storage-dir">制品存储目录</Label>
              <Input
                id="store-storage-dir"
                value={storageDir}
                onChange={(event) => setStorageDir(event.target.value)}
                placeholder="/mnt/1T-soft/freewind-appstore"
              />
              {props.storageStatus ? (
                <p className="text-muted-foreground text-xs">
                  {props.storageStatus.mounted ? "已挂载" : "未挂载"} ·{" "}
                  {props.storageStatus.writable ? "可写" : "不可写"}
                  {props.storageStatus.freeBytes !== null
                    ? ` · 可用 ${formatBytes(props.storageStatus.freeBytes)}`
                    : ""}
                  {props.storageStatus.message
                    ? ` · ${props.storageStatus.message}`
                    : ""}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="store-keep-versions">
                每应用每平台保留版本数（1-20）
              </Label>
              <Input
                id="store-keep-versions"
                type="number"
                min={1}
                max={20}
                value={keepVersions}
                onChange={(event) => setKeepVersions(event.target.value)}
              />
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="store-source-url">源站地址</Label>
            <Input
              id="store-source-url"
              value={sourceUrl}
              onChange={(event) => setSourceUrl(event.target.value)}
              placeholder="http://192.168.1.2:51510"
            />
            <p className="text-muted-foreground text-xs">
              指向开启了源站模式的主机（默认推荐家里 router：
              http://192.168.1.2:51510）。
            </p>
          </div>
        )}
      </div>

      <DialogFooter>
        <Button
          variant="outline"
          onClick={props.onCancel}
          disabled={props.saving}
        >
          取消
        </Button>
        <Button onClick={submit} disabled={props.saving}>
          保存设置
        </Button>
      </DialogFooter>
    </>
  )
}

export const StoreSettingsDialog = (props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  config: StoreConfig | undefined
  storageStatus: StoreStorageStatus | null
  saving: boolean
  onSave: (input: UpdateStoreConfigBody) => void
}) => (
  <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>应用商店设置</DialogTitle>
        <DialogDescription>
          在 router
          上开启「源站模式」存放安装包，其他电脑和手机填入源站地址即可拉取与安装。
        </DialogDescription>
      </DialogHeader>

      {props.open ? (
        <StoreSettingsForm
          key={`${props.config?.isSource ?? false}-${props.config?.storageDir ?? ""}-${props.config?.keepVersions ?? 3}-${props.config?.sourceUrl ?? ""}`}
          config={props.config}
          storageStatus={props.storageStatus}
          saving={props.saving}
          onCancel={() => props.onOpenChange(false)}
          onSave={(input) => {
            props.onSave(input)
            props.onOpenChange(false)
          }}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)

const AddWebAppForm = (props: {
  saving: boolean
  onCancel: () => void
  onSave: (input: UpsertStoreAppBody) => void
}) => {
  const [id, setId] = useState("")
  const [name, setName] = useState("")
  const [webUrl, setWebUrl] = useState("")
  const [description, setDescription] = useState("")

  const trimmedId = id.trim()
  const trimmedName = name.trim()
  const trimmedUrl = webUrl.trim()
  const valid =
    /^[a-z0-9][a-z0-9._-]*$/.test(trimmedId) &&
    trimmedName.length > 0 &&
    trimmedUrl.length > 0

  const submit = (): void => {
    if (!valid) return
    props.onSave({
      id: trimmedId,
      name: trimmedName,
      kind: "web",
      description: description.trim(),
      bundleId: null,
      packageName: null,
      cliName: null,
      webUrl: trimmedUrl,
      appName: null,
    })
  }

  return (
    <>
      <div className="flex flex-col gap-3 py-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="web-app-id">应用 ID（小写字母/数字/短横线）</Label>
          <Input
            id="web-app-id"
            value={id}
            onChange={(event) => setId(event.target.value)}
            placeholder="logduck"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="web-app-name">显示名称</Label>
          <Input
            id="web-app-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="LogDuck 日志中心"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="web-app-url">访问地址</Label>
          <Input
            id="web-app-url"
            value={webUrl}
            onChange={(event) => setWebUrl(event.target.value)}
            placeholder="http://192.168.1.2:52740"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="web-app-desc">说明（可选）</Label>
          <Input
            id="web-app-desc"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="集中日志与心跳控制台"
          />
        </div>
      </div>

      <DialogFooter>
        <Button
          variant="outline"
          onClick={props.onCancel}
          disabled={props.saving}
        >
          取消
        </Button>
        <Button onClick={submit} disabled={!valid || props.saving}>
          登记
        </Button>
      </DialogFooter>
    </>
  )
}

export const AddWebAppDialog = (props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  saving: boolean
  onSave: (input: UpsertStoreAppBody) => void
}) => (
  <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>登记 Web 入口</DialogTitle>
        <DialogDescription>
          把自建网页或服务入口登记到商店目录，方便各设备统一打开。
        </DialogDescription>
      </DialogHeader>

      {props.open ? (
        <AddWebAppForm
          saving={props.saving}
          onCancel={() => props.onOpenChange(false)}
          onSave={(input) => {
            props.onSave(input)
            props.onOpenChange(false)
          }}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)
