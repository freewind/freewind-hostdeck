import { CopyButton } from "@freewind-ui/components/copy-button"
import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import {
  captureAndroidAdbScreenshot,
  checkProxyLines,
  controlAndroidAdbDevice,
  createGoogleAsset,
  fetchAndroidAdbDevices,
  fetchProxyLines,
  probeProxyLines,
  runAndroidAdbShell,
  startAndroidScrcpy,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Camera,
  Dices,
  ExternalLink,
  Globe,
  Keyboard,
  Radar,
  RefreshCw,
  Save,
  Smartphone,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { useProxyLineHost } from "../proxy-lines/useProxyLineHost"
import {
  buildGoogleSignupEmail,
  generateGoogleIdentity,
} from "./google-signup-generator"
import { invalidateAccountsScope } from "./shared"

const ADD_ACCOUNT_CMD = "am start -a android.settings.ADD_ACCOUNT_SETTINGS"
const OPEN_GMAIL_CMD =
  "monkey -p com.google.android.gm -c android.intent.category.LAUNCHER 1"

export const GoogleAndroidSignupPanel = (props: {
  defaultKeepaliveDays: number
  onRegistered: () => Promise<void>
}) => {
  const queryClient = useQueryClient()
  const [selectedSerial, setSelectedSerial] = useState("")
  const [selectedLineId, setSelectedLineId] = useState("")
  const [prefix, setPrefix] = useState("")
  const [identity, setIdentity] = useState(() => generateGoogleIdentity())
  const [manualPhone, setManualPhone] = useState("")
  const [extraNote, setExtraNote] = useState("")
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(
    null
  )
  const [busyAction, setBusyAction] = useState<string | null>(null)

  const devicesQuery = useQuery({
    queryKey: ["accounts", "android-devices"],
    queryFn: fetchAndroidAdbDevices,
    staleTime: 5_000,
  })

  const lineHost = useProxyLineHost()
  const lineHostId = lineHost.hostId

  const linesQuery = useQuery({
    queryKey: ["proxy-lines", "overview", lineHostId],
    queryFn: ({ signal }) => fetchProxyLines({ hostId: lineHostId, signal }),
    staleTime: 15_000,
    enabled: Boolean(lineHostId),
  })

  const onlineDevices = useMemo(
    () =>
      (devicesQuery.data?.devices ?? []).filter((d) => d.state === "device"),
    [devicesQuery.data]
  )
  const activeSerial =
    onlineDevices.find((d) => d.serial === selectedSerial)?.serial ??
    onlineDevices[0]?.serial ??
    ""

  const lines = linesQuery.data?.lines ?? []
  const activeLine =
    lines.find((item) => item.id === selectedLineId) ?? lines[0] ?? null

  const email = buildGoogleSignupEmail(identity.username)

  const withBusy = async (key: string, fn: () => Promise<void>) => {
    if (busyAction) return
    setBusyAction(key)
    try {
      await fn()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusyAction(null)
    }
  }

  const sendTextToPhone = async (label: string, text: string) => {
    if (!activeSerial) {
      toast.error("请先连接并选择一台在线的 Android 设备")
      return
    }
    if (!text) return
    await withBusy(`send-${label}`, async () => {
      await controlAndroidAdbDevice({
        action: "text",
        serial: activeSerial,
        text,
      })
      toast.success(`已将「${label}」输入到手机当前焦点输入框`)
    })
  }

  const handleOpenScreen = async (label: string, command: string) => {
    if (!activeSerial) {
      toast.error("请先连接并选择一台在线的 Android 设备")
      return
    }
    await withBusy(label, async () => {
      const res = await runAndroidAdbShell({
        serial: activeSerial,
        command,
        timeoutMs: 15_000,
      })
      if (res.exitCode === 0) {
        toast.success(`已在手机打开「${label}」`)
      } else {
        toast.error(res.stderr.trim() || `打开失败（line ${res.exitCode}）`)
      }
    })
  }

  const handleStartScrcpy = async () => {
    if (!activeSerial) {
      toast.error("请先连接并选择一台在线的 Android 设备")
      return
    }
    await withBusy("scrcpy", async () => {
      await startAndroidScrcpy({
        serial: activeSerial,
        stayAwake: true,
        turnScreenOff: false,
        noAudio: true,
        powerOffOnClose: false,
        alwaysOnTop: false,
        windowBorderless: false,
        maxSize: 1280,
        maxFps: null,
        videoBitRate: null,
        videoCodec: null,
        keyboard: null,
        windowTitle: `Google 注册 - ${activeSerial}`,
        extraArgs: "",
      })
      toast.success(`已启动 scrcpy 投屏（${activeSerial}）`)
    })
  }

  const handleScreenshot = async () => {
    if (!activeSerial) {
      toast.error("请先连接并选择一台在线的 Android 设备")
      return
    }
    await withBusy("shot", async () => {
      const res = await captureAndroidAdbScreenshot(activeSerial)
      setScreenshotDataUrl(res.dataUrl)
      toast.success("已刷新手机画面预览")
    })
  }

  const handleProbeLine = async () => {
    if (!activeLine) return
    await withBusy("probe-line", async () => {
      const res = await probeProxyLines(
        { id: activeLine.id },
        { hostId: lineHostId }
      )
      await linesQuery.refetch()
      const item = res.results[0]
      if (item?.ok) {
        toast.success(`实测 IP：${item.ip}（${item.countryCode ?? "—"}）`)
      } else {
        toast.error(`探测失败：${item?.error ?? "未知错误"}`)
      }
    })
  }

  const handleCheckLine = async () => {
    if (!activeLine) return
    await withBusy("check-line", async () => {
      const res = await checkProxyLines(
        { id: activeLine.id },
        { hostId: lineHostId }
      )
      await linesQuery.refetch()
      const item = res.results[0]
      if (item?.ok) {
        toast.success(
          `Google 可用（HTTP ${item.statusCode ?? "—"} · ${item.latencyMs ?? "—"} ms）`
        )
      } else {
        toast.error(`Google 不可用：${item?.error ?? "未知错误"}`)
      }
    })
  }

  const handleSaveAccount = async () => {
    if (!email?.includes("@")) {
      toast.error("请填写有效的 Gmail 用户名")
      return
    }
    await withBusy("save", async () => {
      const notesLines = [
        `来源：Android 引导注册（手动手机号）`,
        `生日：${identity.birthYear}-${identity.birthMonth}-${identity.birthDay}`,
        activeSerial ? `设备：${activeSerial}` : "",
        extraNote.trim(),
      ].filter(Boolean)

      await createGoogleAsset({
        email,
        displayName: `${identity.firstName} ${identity.lastName}`.trim(),
        hostedDomain: "",
        password: identity.password,
        recoveryEmail: "",
        recoveryPhone: manualPhone.trim(),
        totpNote: "",
        status: "active",
        services: ["Gmail", "Google"],
        tags: ["android-signup"],
        keepaliveIntervalDays: props.defaultKeepaliveDays,
        lineId: activeLine?.id ?? "",
        browserProfile: activeSerial ? `android:${activeSerial}` : "",
        registeredIp: activeLine?.lastIp ?? "",
        notes: notesLines.join("\n"),
      })
      await invalidateAccountsScope(queryClient)
      await queryClient.invalidateQueries({ queryKey: ["proxy-lines"] })
      await props.onRegistered()
      toast.success(
        `已将 ${email} 登记入账号台账${activeLine ? `（绑定线路 ${activeLine.id}）` : ""}`
      )
      setIdentity(generateGoogleIdentity(prefix))
      setManualPhone("")
      setExtraNote("")
    })
  }

  const fields: Array<{
    key: string
    label: string
    value: string
    hint?: string
    onChange: (next: string) => void
  }> = [
    {
      key: "firstName",
      label: "名（First Name）",
      value: identity.firstName,
      onChange: (v) => setIdentity((prev) => ({ ...prev, firstName: v })),
    },
    {
      key: "lastName",
      label: "姓（Last Name）",
      value: identity.lastName,
      onChange: (v) => setIdentity((prev) => ({ ...prev, lastName: v })),
    },
    {
      key: "username",
      label: "用户名（不含 @gmail.com）",
      value: identity.username,
      hint: email ? `完整邮箱：${email}` : undefined,
      onChange: (v) => setIdentity((prev) => ({ ...prev, username: v })),
    },
    {
      key: "password",
      label: "密码",
      value: identity.password,
      onChange: (v) => setIdentity((prev) => ({ ...prev, password: v })),
    },
  ]

  return (
    <div className="space-y-4">
      <Alert>
        <AlertDescription>
          参考 <code className="font-mono">reg-factory/gmail_android</code> 与{" "}
          <code className="font-mono">gmail-account-creator</code>{" "}
          流程：本工作台把{" "}
          <strong>
            Android 设备、代理线路预检、资料生成与一键输入、账号台账入库
          </strong>{" "}
          串成闭环。
          <strong>手机号、短信验证码与人机验证停在手机端由人工完成</strong>
          ，不绕过 Google 验证。
        </AlertDescription>
      </Alert>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Step 1: Android 设备 */}
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Smartphone className="size-4" aria-hidden="true" />① 选择 Android
              设备
            </CardTitle>
            <CardDescription>
              通过本机 ADB 与 scrcpy 操作真机或模拟器（推荐先开投屏看着点）。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={activeSerial || "none"}
                onValueChange={(val) =>
                  setSelectedSerial(!val || val === "none" ? "" : val)
                }
              >
                <SelectTrigger className="min-w-[220px] flex-1">
                  <SelectValue placeholder="选择在线 ADB 设备" />
                </SelectTrigger>
                <SelectContent>
                  {onlineDevices.length === 0 ? (
                    <SelectItem value="none">未检测到在线 ADB 设备</SelectItem>
                  ) : (
                    onlineDevices.map((d) => (
                      <SelectItem key={d.serial} value={d.serial}>
                        {d.serial}
                        {d.model ? ` · ${d.model}` : ""}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void devicesQuery.refetch()}
                disabled={devicesQuery.isFetching}
              >
                <RefreshCw aria-hidden="true" />
                刷新
              </Button>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={!activeSerial || busyAction !== null}
                onClick={() => void handleStartScrcpy()}
              >
                <ExternalLink aria-hidden="true" />
                打开 scrcpy 投屏
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!activeSerial || busyAction !== null}
                onClick={() =>
                  void handleOpenScreen("添加账号页", ADD_ACCOUNT_CMD)
                }
              >
                打开添加账号页
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!activeSerial || busyAction !== null}
                onClick={() => void handleOpenScreen("Gmail", OPEN_GMAIL_CMD)}
              >
                打开 Gmail
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!activeSerial || busyAction !== null}
                onClick={() => void handleScreenshot()}
              >
                <Camera aria-hidden="true" />
                刷新预览
              </Button>
            </div>

            {screenshotDataUrl ? (
              <div className="overflow-hidden rounded-md border bg-subtle/30 p-2">
                <img
                  src={screenshotDataUrl}
                  alt="Android 设备当前画面"
                  className="mx-auto max-h-[320px] rounded object-contain"
                />
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Step 2: 代理线路预检 */}
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe className="size-4" aria-hidden="true" />② 绑定代理线路 &
              预检
            </CardTitle>
            <CardDescription>
              自动发现提供代理引擎的主机
              {lineHost.host ? `（当前：${lineHost.host.label}）` : ""}
              ；注册入库时会把线路 ID 与当前实测 IP 一并写入账号台账。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {lineHost.hostsError ? (
              <Alert variant="destructive">
                <AlertDescription>
                  读取主机列表失败：{lineHost.hostsError}
                </AlertDescription>
              </Alert>
            ) : null}
            {lineHost.probeFailures.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>
                  部分代理宿主探测失败：
                  {lineHost.probeFailures
                    .map((item) => `${item.label}（${item.error}）`)
                    .join("；")}
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={activeLine?.id ?? "none"}
                onValueChange={(val) =>
                  setSelectedLineId(!val || val === "none" ? "" : val)
                }
              >
                <SelectTrigger className="min-w-[220px] flex-1">
                  <SelectValue placeholder="选择代理线路" />
                </SelectTrigger>
                <SelectContent>
                  {lines.length === 0 ? (
                    <SelectItem value="none">未发现可用出口</SelectItem>
                  ) : (
                    lines.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}（{item.id} · :{item.port}）
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void linesQuery.refetch()}
                disabled={linesQuery.isFetching}
              >
                <RefreshCw aria-hidden="true" />
                刷新
              </Button>
            </div>

            {activeLine ? (
              <div className="space-y-2 rounded-md border p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono">{activeLine.proxyUrl}</span>
                  <CopyButton value={activeLine.proxyUrl} />
                  <Badge variant="outline">{activeLine.engineTarget}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span>
                    实测 IP：
                    {activeLine.lastIp
                      ? `${activeLine.lastIp} (${activeLine.lastCountryCode ?? "—"})`
                      : "未探测"}
                  </span>
                  {activeLine.lastCheckOk === true ? (
                    <Badge variant="default">
                      Google 可用 · {activeLine.lastCheckLatencyMs ?? "—"} ms
                    </Badge>
                  ) : activeLine.lastCheckOk === false ? (
                    <Badge variant="destructive">Google 不可用</Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => void handleProbeLine()}
                  >
                    <Radar aria-hidden="true" />
                    {busyAction === "probe-line" ? "探测中…" : "测 IP"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => void handleCheckLine()}
                  >
                    <Globe aria-hidden="true" />
                    {busyAction === "check-line" ? "测试中…" : "测 Google 可用"}
                  </Button>
                </div>
              </div>
            ) : null}

            <p className="text-xs text-muted-foreground">
              提示：确保该 Android 设备的 Wi-Fi 网关/代理或 VPN
              实际走上面选中的出口（避免注册 IP 与台账记录不一致）。
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Step 3: 资料生成与输入 */}
      <Card size="sm">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>③ 账号资料（一键复制 / 填到手机）</CardTitle>
            <CardDescription>
              在手机切到对应输入框后点「填到手机」，可避免手动输错强密码；生日建议参考：
              <span className="font-mono">
                {" "}
                {identity.birthYear} 年 · {identity.birthMonth} ·{" "}
                {identity.birthDay} 日
              </span>
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-32"
              placeholder="用户名前缀"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIdentity(generateGoogleIdentity(prefix))}
            >
              <Dices aria-hidden="true" />
              重新生成
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FieldGroup>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {fields.map((field) => (
                <Field key={field.key}>
                  <FieldLabel htmlFor={`gs-${field.key}`}>
                    {field.label}
                  </FieldLabel>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id={`gs-${field.key}`}
                      className="font-mono"
                      value={field.value}
                      onChange={(e) => field.onChange(e.target.value)}
                    />
                    <CopyButton value={field.value} />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!activeSerial || busyAction !== null}
                      onClick={() =>
                        void sendTextToPhone(field.label, field.value)
                      }
                      title="输入到手机当前焦点输入框"
                    >
                      <Keyboard aria-hidden="true" />
                      填到手机
                    </Button>
                  </div>
                  {field.hint ? (
                    <FieldDescription>{field.hint}</FieldDescription>
                  ) : null}
                </Field>
              ))}
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      {/* Step 4: 手动手机号验证 & 入库 */}
      <Card size="sm">
        <CardHeader>
          <CardTitle>④ 手动手机号验证 & 登记入库</CardTitle>
          <CardDescription>
            请在 Android
            手机上亲自输入手机号、接收短信验证码并完成人机验证；注册成功后点击下方按钮直接存入账号台账（自动绑定线路与设备）。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="gs-phone">
                本次使用的手机号（人工验证）
              </FieldLabel>
              <Input
                id="gs-phone"
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="如 +1 415... 或 +86 138..."
              />
              <FieldDescription>
                仅作台账恢复手机号记录，不自动发送或代收验证码。
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="gs-note">补充备注（可选）</FieldLabel>
              <Input
                id="gs-note"
                value={extraNote}
                onChange={(e) => setExtraNote(e.target.value)}
                placeholder="如 主力开发号 / 已绑 2FA"
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              将登记：<span className="font-mono font-medium">{email}</span>
              {activeLine ? ` · 线路 ${activeLine.id}` : ""}
              {activeLine?.lastIp ? ` · IP ${activeLine.lastIp}` : ""}
              {activeSerial ? ` · 设备 android:${activeSerial}` : ""}
            </div>
            <Button
              disabled={busyAction !== null || !email}
              onClick={() => void handleSaveAccount()}
            >
              <Save aria-hidden="true" />
              {busyAction === "save" ? "登记中…" : "注册完成，登记到账号台账"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
