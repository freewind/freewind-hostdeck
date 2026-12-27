import { CopyButton } from "@freewind-ui/components/copy-button"
import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input, Textarea } from "@freewind-ui/primitives/input"
import { toast } from "@freewind-ui/primitives/sonner"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import {
  type AccountPlatformDefinition,
  parsePlatformImportLines,
} from "@shared/accounts"
import type { PlatformAssetAccount } from "@shared/api-contract"
import { importPlatformAssets } from "@shared/client-api"
import { describeError } from "@shared/format"
import { Download, Upload } from "lucide-react"
import { useMemo, useState } from "react"

type PlatformImportExportInnerProps = {
  config: AccountPlatformDefinition
  accounts: PlatformAssetAccount[]
  onClose: () => void
  onImported: () => Promise<void>
}

const PlatformImportExportInner = ({
  config,
  accounts,
  onClose,
  onImported,
}: PlatformImportExportInnerProps) => {
  const [tab, setTab] = useState<"import" | "export">("import")
  const [rawText, setRawText] = useState("")
  const [defaultServices, setDefaultServices] = useState<string[]>(
    config.services[0] ? [config.services[0]] : []
  )
  const [keepaliveDays, setKeepaliveDays] = useState(
    config.defaultKeepaliveDays
  )
  const [importing, setImporting] = useState(false)
  const [exportFormat, setExportFormat] = useState<"lines" | "json">("lines")

  const preview = useMemo(
    () => parsePlatformImportLines(config.id, rawText),
    [config.id, rawText]
  )

  const exportContent = useMemo(() => {
    if (exportFormat === "json") {
      return JSON.stringify(
        accounts.map((acc) => ({
          platform: acc.platform,
          handle: acc.handle,
          displayName: acc.displayName,
          boundEmail: acc.boundEmail,
          boundPhone: acc.boundPhone,
          password: acc.password,
          securityNote: acc.securityNote,
          status: acc.status,
          services: acc.services,
          tags: acc.tags,
          keepaliveIntervalDays: acc.keepaliveIntervalDays,
          registeredAt: acc.registeredAt,
          lastActiveAt: acc.lastActiveAt,
          notes: acc.notes,
        })),
        null,
        2
      )
    }
    return accounts
      .map((acc) =>
        [acc.handle, acc.password, acc.boundEmail || acc.boundPhone, acc.notes]
          .filter((item, idx) => idx === 0 || item.length > 0)
          .join("----")
      )
      .join("\n")
  }, [accounts, exportFormat])

  const handleImport = async () => {
    if (preview.parsed.length === 0) {
      toast.error(`没有检测到有效的 ${config.name} 账号行`)
      return
    }
    setImporting(true)
    try {
      const res = await importPlatformAssets(config.id, {
        text: rawText,
        defaultServices,
        defaultTags: [],
        keepaliveIntervalDays: keepaliveDays,
      })
      toast.success(
        `导入完成：新增 ${res.added} 个，已存在跳过 ${res.skippedExisting} 个`
      )
      setRawText("")
      await onImported()
      onClose()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setImporting(false)
    }
  }

  const handleDownload = () => {
    const ext = exportFormat === "json" ? "json" : "txt"
    const mime =
      exportFormat === "json"
        ? "application/json;charset=utf-8"
        : "text/plain;charset=utf-8"
    const blob = new Blob([exportContent], { type: mime })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `hostdeck-${config.id}-accounts.${ext}`
    link.click()
    URL.revokeObjectURL(url)
    toast.success(`已导出 ${accounts.length} 条 ${config.name} 记录`)
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>批量导入 / 导出 {config.name} 账号</DialogTitle>
        <DialogDescription>
          导入已有 {config.name} 账号清单（自动去重），或导出当前台账备份。
        </DialogDescription>
      </DialogHeader>

      <DialogBody>
        <Tabs
          value={tab}
          onValueChange={(val) => setTab(val as "import" | "export")}
        >
          <TabsList>
            <TabsTrigger value="import">
              <Upload />
              <span>批量导入</span>
            </TabsTrigger>
            <TabsTrigger value="export">
              <Download />
              <span>导出备份 ({accounts.length})</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="import" className="flex flex-col gap-4 pt-2">
            <Field>
              <FieldLabel htmlFor="pf-import-text">
                {config.name} 账号列表文本
              </FieldLabel>
              <Textarea
                id="pf-import-text"
                rows={8}
                className="font-mono text-xs"
                placeholder={config.importPlaceholder}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
              <FieldDescription>{config.importHint}</FieldDescription>
            </Field>

            {rawText.trim().length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success" size="lg">
                  可解析 {preview.parsed.length} 条
                </Badge>
                {preview.duplicateInInput > 0 ? (
                  <Badge variant="warning" size="lg">
                    输入内重复 {preview.duplicateInInput} 条
                  </Badge>
                ) : null}
                {preview.invalid.length > 0 ? (
                  <Badge variant="destructive" size="lg">
                    无法识别 {preview.invalid.length} 行
                  </Badge>
                ) : null}
              </div>
            ) : null}

            {preview.invalid.length > 0 ? (
              <Alert variant="warning">
                <AlertDescription>
                  以下示例行格式未通过校验：
                  {preview.invalid.slice(0, 3).join(" / ")}
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>默认关联用途</FieldLabel>
                <div className="flex flex-wrap gap-1.5">
                  {config.services.slice(0, 5).map((srv) => {
                    const active = defaultServices.includes(srv)
                    return (
                      <button
                        key={srv}
                        type="button"
                        onClick={() =>
                          setDefaultServices((prev) =>
                            prev.includes(srv)
                              ? prev.filter((item) => item !== srv)
                              : [...prev, srv]
                          )
                        }
                        className="cursor-pointer rounded-full"
                      >
                        <Badge variant={active ? "default" : "outline"}>
                          {srv}
                        </Badge>
                      </button>
                    )
                  })}
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor="pf-import-interval">
                  默认保活周期（天）
                </FieldLabel>
                <Input
                  id="pf-import-interval"
                  type="number"
                  min={1}
                  max={730}
                  value={keepaliveDays}
                  onChange={(e) =>
                    setKeepaliveDays(
                      Number(e.target.value) || config.defaultKeepaliveDays
                    )
                  }
                />
              </Field>
            </div>
          </TabsContent>

          <TabsContent value="export" className="flex flex-col gap-4 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={exportFormat === "lines" ? "default" : "outline"}
                  onClick={() => setExportFormat("lines")}
                >
                  文本行 (----)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={exportFormat === "json" ? "default" : "outline"}
                  onClick={() => setExportFormat("json")}
                >
                  结构化 JSON
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <CopyButton
                  value={exportContent}
                  variant="outline"
                  size="sm"
                  showLabel
                  copyLabel="复制全部"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleDownload}
                  disabled={accounts.length === 0}
                >
                  <Download />
                  <span>下载文件</span>
                </Button>
              </div>
            </div>

            <Textarea
              readOnly
              rows={10}
              className="font-mono text-xs"
              value={exportContent || `当前没有可导出的 ${config.name} 账号`}
            />
          </TabsContent>
        </Tabs>
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          关闭
        </Button>
        {tab === "import" ? (
          <Button
            type="button"
            loading={importing}
            disabled={preview.parsed.length === 0}
            onClick={() => void handleImport()}
          >
            导入 {preview.parsed.length} 条账号
          </Button>
        ) : null}
      </DialogFooter>
    </>
  )
}

type PlatformImportExportDialogProps = {
  config: AccountPlatformDefinition
  open: boolean
  onOpenChange: (open: boolean) => void
  accounts: PlatformAssetAccount[]
  onImported: () => Promise<void>
}

export const PlatformImportExportDialog = ({
  config,
  open,
  onOpenChange,
  accounts,
  onImported,
}: PlatformImportExportDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent size="lg">
      {open ? (
        <PlatformImportExportInner
          key={config.id}
          config={config}
          accounts={accounts}
          onClose={() => onOpenChange(false)}
          onImported={onImported}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)
