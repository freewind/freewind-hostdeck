import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import type {
  DownloadEngineInfo,
  DownloadSettings,
} from "@shared/api-contract/schemas/downloads"
import { describeError } from "@shared/format"
import { Import, Save } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useDownloadMutations, useDownloadSettings } from "./queries"

export const SettingsTab = ({ engines }: { engines: DownloadEngineInfo[] }) => {
  const settingsQuery = useDownloadSettings()
  const { saveSettings, importManifest } = useDownloadMutations()
  const [edits, setEdits] = useState<DownloadSettings | null>(null)
  const draft = edits ?? settingsQuery.data ?? null

  const handleSave = async () => {
    if (!draft) return
    try {
      const updated = await saveSettings.mutateAsync(draft)
      setEdits(updated)
      toast.success("设置已保存")
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const handleImportManifest = async () => {
    try {
      const res = await importManifest.mutateAsync(null)
      toast.success(
        `已从清单导入抖音记录：新增 ${res.inserted} 条，更新 ${res.updated} 条`
      )
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {draft ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">路径与下载配置</CardTitle>
            <CardDescription>
              索引信息保存在 HostDeck 的
              settings.sqlite3（支持在全局「数据同步」中多机同步）；下载任务记录保存在
              cache.sqlite3；.torrent 原文件保存在 data/downloads-torrents/。
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="dl-set-download-dir">
                本机默认下载目录
              </FieldLabel>
              <Input
                id="dl-set-download-dir"
                value={draft.downloadDir}
                onChange={(e) =>
                  setEdits({ ...draft, downloadDir: e.currentTarget.value })
                }
              />
              <FieldDescription>
                下载目录与已下载文件仅保留在本机，不随跨机数据同步搬运。
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="dl-set-ytdlp-args">
                yt-dlp 额外参数（可选）
              </FieldLabel>
              <Input
                id="dl-set-ytdlp-args"
                placeholder='例如：--cookies-from-browser chrome -f "bv*+ba/b"'
                value={draft.ytdlpExtraArgs}
                onChange={(e) =>
                  setEdits({ ...draft, ytdlpExtraArgs: e.currentTarget.value })
                }
              />
            </Field>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="dl-set-douyin-dir">
                  douyin-downloader 目录
                </FieldLabel>
                <Input
                  id="dl-set-douyin-dir"
                  value={draft.douyinDownloaderDir}
                  onChange={(e) =>
                    setEdits({
                      ...draft,
                      douyinDownloaderDir: e.currentTarget.value,
                    })
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dl-set-douyin-manifest">
                  抖音下载清单路径（JSONL）
                </FieldLabel>
                <Input
                  id="dl-set-douyin-manifest"
                  value={draft.douyinManifestPath}
                  onChange={(e) =>
                    setEdits({
                      ...draft,
                      douyinManifestPath: e.currentTarget.value,
                    })
                  }
                />
              </Field>
            </div>

            <div className="flex items-center gap-2 text-[length:var(--fw-font-sm)]">
              <Checkbox
                id="dl-set-auto-probe"
                checked={draft.autoProbeDirectLinks}
                onCheckedChange={(checked) =>
                  setEdits({ ...draft, autoProbeDirectLinks: checked === true })
                }
              />
              <FieldLabel
                htmlFor="dl-set-auto-probe"
                className="cursor-pointer font-normal"
              >
                添加 HTTP/HTTPS 直链时自动发送 HEAD 探测文件名与大小
              </FieldLabel>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                loading={saveSettings.isPending}
                onClick={() => void handleSave()}
              >
                <Save className="size-3.5" aria-hidden="true" />
                保存设置
              </Button>
              <Button
                variant="outline"
                loading={importManifest.isPending}
                onClick={() => void handleImportManifest()}
              >
                <Import className="size-3.5" aria-hidden="true" />
                立即扫描抖音清单
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">本机引擎探测详情</CardTitle>
          <CardDescription>
            未安装的引擎会直接提示安装命令，不做假下载兜底。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2.5">
          {engines.map((engine) => (
            <div
              key={engine.id}
              className="flex flex-col gap-1 rounded-[var(--radius-md)] border border-border p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusDot
                  tone={engine.available ? "success" : "warning"}
                  label={engine.name}
                  className="font-medium"
                />
                {engine.path ? (
                  <code className="font-mono text-[11px] text-muted-foreground">
                    {engine.path}
                  </code>
                ) : engine.installHint ? (
                  <code className="rounded-[var(--radius-sm)] bg-subtle px-1.5 py-0.5 font-mono text-[11px]">
                    {engine.installHint}
                  </code>
                ) : null}
              </div>
              <p className="text-[length:var(--fw-font-sm)] text-muted-foreground">
                {engine.note}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
