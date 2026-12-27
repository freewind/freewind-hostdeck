import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { DetailItem, DetailList } from "@freewind-ui/primitives/detail-list"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import { toast } from "@freewind-ui/primitives/sonner"
import type { AccountsSettingsResponse } from "@shared/api-contract"
import {
  fetchAccountsSettings,
  testAccountsChromeDir,
  updateAccountsSettings,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckCircle2, FlaskConical, Globe, Save, XCircle } from "lucide-react"
import { useState } from "react"
import { accountsKeys, invalidateAccountsScope } from "./shared"

const SettingsFormInner = ({ data }: { data: AccountsSettingsResponse }) => {
  const queryClient = useQueryClient()
  const [chromeDir, setChromeDir] = useState(data.settings.chromeUserDataDir)
  const [defaultKeepaliveDays, setDefaultKeepaliveDays] = useState(
    data.settings.defaultKeepaliveDays
  )
  const [warnBeforeDays, setWarnBeforeDays] = useState(
    data.settings.warnBeforeDays
  )
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)

  const handleTestChrome = async () => {
    if (!chromeDir.trim()) {
      toast.error("请先填写 Chrome 目录路径")
      return
    }
    setTesting(true)
    try {
      const res = await testAccountsChromeDir(chromeDir.trim())
      setTestResult({ ok: res.ok, message: res.message })
    } catch (error) {
      setTestResult({ ok: false, message: describeError(error) })
    } finally {
      setTesting(false)
    }
  }

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      await updateAccountsSettings({
        chromeUserDataDir: chromeDir.trim(),
        defaultKeepaliveDays: Number(defaultKeepaliveDays) || 30,
        warnBeforeDays: Number(warnBeforeDays) || 7,
      })
      toast.success("账号管理配置已保存")
      setTestResult(null)
      await invalidateAccountsScope(queryClient)
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-4">
      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <Globe className="size-4" />
            <span>本机 Chrome 数据目录（仅对当前主机生效）</span>
            <Badge
              variant={data.chromeProbe.localStateFound ? "success" : "warning"}
            >
              {data.chromeProbe.localStateFound
                ? `已识别 ${data.chromeProbe.profileCount} Profile / ${data.chromeProbe.accountCount} 账号`
                : "未就绪"}
            </Badge>
          </CardTitle>
          <CardDescription>
            指向当前主机的 Chrome User Data 目录（含 Local
            State）；跨主机数据同步不会覆盖此路径。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="hd-cfg-chrome-dir">
                Chrome User Data 目录
              </FieldLabel>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="hd-cfg-chrome-dir"
                  className="font-mono text-xs"
                  value={chromeDir}
                  onChange={(e) => setChromeDir(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  loading={testing}
                  onClick={() => void handleTestChrome()}
                >
                  <FlaskConical />
                  <span>测试读取</span>
                </Button>
              </div>
            </Field>
            {testResult ? (
              <Alert variant={testResult.ok ? "success" : "destructive"}>
                {testResult.ok ? <CheckCircle2 /> : <XCircle />}
                <AlertTitle>
                  {testResult.ok ? "目录检测通过" : "目录检测失败"}
                </AlertTitle>
                <AlertDescription>{testResult.message}</AlertDescription>
              </Alert>
            ) : null}
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle className="text-base">保活策略默认值</CardTitle>
          <CardDescription>
            跨主机同步时会同步此两项配置，控制新入库账号默认周期与预警窗口。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="hd-cfg-keepalive-days">
                默认保活周期（天）
              </FieldLabel>
              <Input
                id="hd-cfg-keepalive-days"
                type="number"
                min={1}
                max={730}
                value={defaultKeepaliveDays}
                onChange={(e) =>
                  setDefaultKeepaliveDays(Number(e.target.value) || 30)
                }
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="hd-cfg-warn-days">
                提前预警窗口（天）
              </FieldLabel>
              <Input
                id="hd-cfg-warn-days"
                type="number"
                min={1}
                max={180}
                value={warnBeforeDays}
                onChange={(e) => setWarnBeforeDays(Number(e.target.value) || 7)}
              />
              <FieldDescription>
                剩余天数小于等于该值时标记为「即将到期」。
              </FieldDescription>
            </Field>
          </div>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" loading={saving}>
            <Save />
            <span>保存配置</span>
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle className="text-base">存储信息</CardTitle>
        </CardHeader>
        <CardContent>
          <DetailList columns={1}>
            <DetailItem label="HostDeck 设置库文件" mono>
              {data.settings.databaseFile}
            </DetailItem>
          </DetailList>
        </CardContent>
      </Card>
    </form>
  )
}

export const AccountsSettingsPanel = () => {
  const settingsQuery = useQuery({
    queryKey: accountsKeys.settings(),
    queryFn: fetchAccountsSettings,
  })
  if (!settingsQuery.data) {
    return <p className="py-6 text-sm text-muted-foreground">正在加载配置...</p>
  }
  const key = `${settingsQuery.data.settings.chromeUserDataDir}:${settingsQuery.data.settings.defaultKeepaliveDays}:${settingsQuery.data.settings.warnBeforeDays}`
  return <SettingsFormInner key={key} data={settingsQuery.data} />
}
