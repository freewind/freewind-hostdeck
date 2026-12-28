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
import type { GlobalDataSyncHostNode } from "@shared/api-contract"
import { downloadPasswordVault, uploadPasswordVault } from "@shared/client-api"
import { describeError } from "@shared/format"
import { formatShortEtag } from "@web/features/password-vault/vault-file"
import { decryptAndMergeEncryptedVaults } from "@web/features/password-vault/vault-merge"
import { KeyRound, Loader2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

type VaultMergeDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  hosts: readonly GlobalDataSyncHostNode[]
  online: boolean
  onMerged: () => void
}

type VersionGroup = {
  etag: string
  representative: GlobalDataSyncHostNode
  hostNames: string[]
}

const groupExistingByEtag = (
  hosts: readonly GlobalDataSyncHostNode[]
): VersionGroup[] => {
  const map = new Map<string, VersionGroup>()
  for (const node of hosts) {
    if (!node.reachable || !node.supported || !node.exists || !node.etag) {
      continue
    }
    const existing = map.get(node.etag)
    if (existing) {
      existing.hostNames.push(node.name)
    } else {
      map.set(node.etag, {
        etag: node.etag,
        representative: node,
        hostNames: [node.name],
      })
    }
  }
  return [...map.values()]
}

export const VaultMergeDialog = ({
  open,
  onOpenChange,
  hosts,
  online,
  onMerged,
}: VaultMergeDialogProps) => {
  const [masterPassword, setMasterPassword] = useState("")
  const [merging, setMerging] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const versionGroups = groupExistingByEtag(hosts)
  const writableTargets = hosts.filter(
    (node) => node.reachable && node.supported
  )

  const resetAndClose = (nextOpen: boolean) => {
    if (merging && !nextOpen) return
    if (!nextOpen) {
      setMasterPassword("")
      setErrorMessage(null)
    }
    onOpenChange(nextOpen)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (merging || !online) return
    const oneTimePassword = masterPassword
    // 立即清空表单里的主密码，避免在界面或后续渲染中保留
    setMasterPassword("")
    if (!oneTimePassword) {
      setErrorMessage("请输入主密码")
      return
    }
    if (versionGroups.length < 2) {
      setErrorMessage("未检测到需要合并的多个不同密文版本")
      return
    }

    setMerging(true)
    setErrorMessage(null)
    try {
      const downloadedTexts = await Promise.all(
        versionGroups.map(async (group) => {
          const res = await downloadPasswordVault({
            hostId: group.representative.isLocal
              ? undefined
              : group.representative.id,
          })
          return res.blob.text()
        })
      )

      const { mergedText, stats } = await decryptAndMergeEncryptedVaults(
        downloadedTexts,
        oneTimePassword
      )

      const outcomes = await Promise.allSettled(
        writableTargets.map((node) =>
          uploadPasswordVault(mergedText, node.exists ? node.etag : "none", {
            hostId: node.isLocal ? undefined : node.id,
          })
        )
      )

      const failedNames: string[] = []
      let succeededCount = 0
      for (const [index, outcome] of outcomes.entries()) {
        const node = writableTargets[index]
        if (!node) continue
        if (outcome.status === "fulfilled") {
          succeededCount += 1
        } else {
          failedNames.push(node.name)
        }
      }

      const summary = `新增 ${stats.added} · 更新 ${stats.updated} · 删除 ${stats.deleted}`
      if (failedNames.length === 0) {
        toast.success(`已合并并同步到 ${succeededCount} 台主机（${summary}）`)
        onOpenChange(false)
        onMerged()
      } else if (succeededCount > 0) {
        toast.warning(
          `已合并（${summary}），${succeededCount} 台成功，失败：${failedNames.join("、")}`
        )
        onOpenChange(false)
        onMerged()
      } else {
        setErrorMessage(
          `密文已合并，但写入全部主机失败：${failedNames.join("、")}`
        )
        onMerged()
      }
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setMerging(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={resetAndClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 shrink-0" aria-hidden="true" />
            输入主密码合并密码库
          </DialogTitle>
          <DialogDescription>
            主密码仅在本次合并时于浏览器内存中临时使用，不会保存或上传到服务端。
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="space-y-3"
        >
          <div className="space-y-1.5 rounded-md border bg-muted/30 p-2.5 text-xs">
            <div className="font-medium text-foreground">
              待合并版本（{versionGroups.length} 个）
            </div>
            {versionGroups.map((group) => (
              <div
                key={group.etag}
                className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground"
              >
                <span className="truncate">{group.hostNames.join("、")}</span>
                <span className="font-mono text-foreground">
                  {formatShortEtag(group.etag)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="vault-merge-master-password">主密码</Label>
            <Input
              id="vault-merge-master-password"
              type="password"
              autoComplete="off"
              autoFocus
              placeholder="输入 Freewind Password 主密码"
              disabled={merging}
              value={masterPassword}
              onChange={(event) => setMasterPassword(event.target.value)}
            />
          </div>

          {errorMessage ? (
            <p className="text-xs text-destructive" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={merging}
              onClick={() => resetAndClose(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={!online || merging || !masterPassword}
            >
              {merging ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  正在解密合并…
                </>
              ) : (
                "解密并合并"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
