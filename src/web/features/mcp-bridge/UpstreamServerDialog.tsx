import { IdeaEditor } from "@freewind-ui/components/idea-editor"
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
import type { McpBridgeUpstreamConfig } from "@shared/api-contract"
import {
  BARE_IDEA_EDITOR_FEATURES,
  getSharedIdeaEditorPlugins,
  useEditorKeymapStore,
} from "@web/hooks/use-editor-keymap"
import { useState } from "react"

export type UpstreamServerDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingName: string | null
  initialConfig: McpBridgeUpstreamConfig | null
  existingNames: string[]
  submitting: boolean
  onSubmit: (name: string, config: McpBridgeUpstreamConfig) => Promise<void>
}

const recordToLines = (record?: Record<string, string>): string =>
  record
    ? Object.entries(record)
        .map(([k, v]) => `${k}=${v}`)
        .join("\n")
    : ""

const linesToRecord = (text: string): Record<string, string> | undefined => {
  const out: Record<string, string> = {}
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    const idx = line.indexOf("=")
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1)
    if (key) out[key] = val
  }
  return Object.keys(out).length ? out : undefined
}

export const UpstreamServerDialog = ({
  open,
  onOpenChange,
  editingName,
  initialConfig,
  existingNames,
  submitting,
  onSubmit,
}: UpstreamServerDialogProps) => {
  const keymap = useEditorKeymapStore((s) => s.keymap)
  const setKeymap = useEditorKeymapStore((s) => s.setKeymap)
  const isHttpInit = Boolean(initialConfig && "url" in initialConfig)
  const [name, setName] = useState(editingName ?? "")
  const [transport, setTransport] = useState<"stdio" | "http">(
    isHttpInit ? "http" : "stdio"
  )
  const [command, setCommand] = useState(
    initialConfig && !("url" in initialConfig) ? initialConfig.command : ""
  )
  const [argsText, setArgsText] = useState(
    initialConfig && !("url" in initialConfig)
      ? (initialConfig.args ?? []).join("\n")
      : ""
  )
  const [cwd, setCwd] = useState(
    initialConfig && !("url" in initialConfig) ? (initialConfig.cwd ?? "") : ""
  )
  const [envText, setEnvText] = useState(
    initialConfig && !("url" in initialConfig)
      ? recordToLines(initialConfig.env)
      : ""
  )
  const [url, setUrl] = useState(
    initialConfig && "url" in initialConfig ? initialConfig.url : ""
  )
  const [headersText, setHeadersText] = useState(
    initialConfig && "url" in initialConfig
      ? recordToLines(initialConfig.headers)
      : ""
  )
  const [disabled, setDisabled] = useState(Boolean(initialConfig?.disabled))
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError("请填写上游服务器名称（将作为工具名前缀，如 fsearch__grep）")
      return
    }
    if (editingName === null && existingNames.includes(trimmedName)) {
      setError(`已存在名为「${trimmedName}」的上游服务器`)
      return
    }
    let cfg: McpBridgeUpstreamConfig
    if (transport === "http") {
      const trimmedUrl = url.trim()
      if (!/^https?:\/\//.test(trimmedUrl)) {
        setError("HTTP 服务地址必须以 http:// 或 https:// 开头")
        return
      }
      cfg = {
        url: trimmedUrl,
        headers: linesToRecord(headersText),
        ...(disabled ? { disabled: true } : {}),
      }
    } else {
      const trimmedCmd = command.trim()
      if (!trimmedCmd) {
        setError("stdio 服务器必须填写启动命令")
        return
      }
      const args = argsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
      cfg = {
        command: trimmedCmd,
        ...(args.length ? { args } : {}),
        ...(cwd.trim() ? { cwd: cwd.trim() } : {}),
        env: linesToRecord(envText),
        ...(disabled ? { disabled: true } : {}),
      }
    }
    setError(null)
    await onSubmit(trimmedName, cfg)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editingName
              ? `编辑上游 MCP：${editingName}`
              : "添加上游 MCP 服务器"}
          </DialogTitle>
          <DialogDescription>
            上游服务器的工具将以 &lt;名称&gt;__&lt;工具名&gt; 的形式透传给扩展。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="upstream-name">名称</Label>
            <Input
              id="upstream-name"
              value={name}
              disabled={editingName !== null}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如 codegraph、fsearch、playwright"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={transport === "stdio" ? "default" : "outline"}
              onClick={() => setTransport("stdio")}
            >
              Stdio 本地命令
            </Button>
            <Button
              type="button"
              size="sm"
              variant={transport === "http" ? "default" : "outline"}
              onClick={() => setTransport("http")}
            >
              Streamable HTTP
            </Button>
          </div>

          {transport === "stdio" ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="upstream-cmd">启动命令</Label>
                <Input
                  id="upstream-cmd"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="例如 npx、codegraph、/Users/you/.local/bin/fsearch"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="upstream-args">参数（每行一个）</Label>
                <IdeaEditor
                  id="upstream-args"
                  value={argsText}
                  defaultLanguage="plaintext"
                  plugins={getSharedIdeaEditorPlugins()}
                  features={BARE_IDEA_EDITOR_FEATURES}
                  keymapLayout="none"
                  keymap={keymap}
                  onKeymapChange={setKeymap}
                  height={96}
                  placeholder={"serve\n--mcp"}
                  onValueChange={setArgsText}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="upstream-cwd">工作目录（可选）</Label>
                <Input
                  id="upstream-cwd"
                  value={cwd}
                  onChange={(e) => setCwd(e.target.value)}
                  placeholder="留空或 . 表示当前目录"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="upstream-env">
                  环境变量（可选，每行 KEY=VALUE）
                </Label>
                <IdeaEditor
                  id="upstream-env"
                  value={envText}
                  defaultLanguage="plaintext"
                  plugins={getSharedIdeaEditorPlugins()}
                  features={BARE_IDEA_EDITOR_FEATURES}
                  keymapLayout="none"
                  keymap={keymap}
                  onKeymapChange={setKeymap}
                  height={96}
                  placeholder="NODE_ENV=production"
                  onValueChange={setEnvText}
                />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="upstream-url">服务地址</Label>
                <Input
                  id="upstream-url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8080/mcp"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="upstream-headers">
                  请求头（可选，每行 Key=Value）
                </Label>
                <IdeaEditor
                  id="upstream-headers"
                  value={headersText}
                  defaultLanguage="plaintext"
                  plugins={getSharedIdeaEditorPlugins()}
                  features={BARE_IDEA_EDITOR_FEATURES}
                  keymapLayout="none"
                  keymap={keymap}
                  onKeymapChange={setKeymap}
                  height={96}
                  placeholder="Authorization=Bearer xxx"
                  onValueChange={setHeadersText}
                />
              </div>
            </>
          )}

          <div className="flex items-center justify-between rounded-md border px-3 py-2">
            <div>
              <div className="text-sm font-medium">暂时禁用</div>
              <div className="text-xs text-muted-foreground">
                禁用后不会启动或透传该上游服务器的工具
              </div>
            </div>
            <Switch checked={disabled} onCheckedChange={setDisabled} />
          </div>

          {error ? (
            <div className="text-sm text-destructive">{error}</div>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => void handleSave()}
          >
            {submitting ? "保存中…" : "保存"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
