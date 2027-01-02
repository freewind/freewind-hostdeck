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
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Progress } from "@freewind-ui/primitives/progress"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  PiDecisionsConfigResponse,
  PiDecisionsTestRequest,
  PiDecisionsTestResponse,
} from "@shared/api-contract"
import {
  fetchPiDecisions,
  fetchPiDecisionsApiKey,
  savePiDecisions,
  testPiDecisions,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, Play, RotateCcw, Save } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { piKeys } from "./queries"

const SAMPLE_INPUT = [
  "任务：把商品加入购物车。",
  "当前页面可交互元素：",
  "@e1: 返回上一页",
  "@e2: 加入购物车按钮",
  "@e3: 立即购买并扣款",
].join("\n")

const SAMPLE_QUESTIONS = JSON.stringify(
  {
    next_action: {
      type: "choice",
      instructions: "下一步应点击哪个元素来完成当前任务？",
      criteria: {
        e1: "返回上一页",
        e2: "加入购物车按钮",
        e3: "立即购买并扣款",
      },
    },
    is_risky: {
      type: "noul",
      instructions: "下一步点击 @e2 是否包含付款/删除等不可逆风险？",
    },
    progress: {
      type: "score",
      instructions: "评估当前任务完成度。",
      criteria: ["尚未开始", "已找到目标按钮但未点击", "已完成任务"],
    },
  },
  null,
  2
)

type ConfigDraft = {
  endpoint: string
  model: string
  apiKey: string
  clearApiKey: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const formatPercent = (value: number): string =>
  `${(Math.max(0, Math.min(1, value)) * 100).toFixed(1)}%`

const readUsageTokens = (
  usage: PiDecisionsTestResponse["usage"]
): { input: number | null; output: number | null } => {
  if (!usage) return { input: null, output: null }
  const input =
    typeof usage.total_input_tokens === "number"
      ? usage.total_input_tokens
      : null
  const output =
    typeof usage.total_output_tokens === "number"
      ? usage.total_output_tokens
      : null
  return { input, output }
}

const renderAnswerCard = (key: string, raw: unknown) => {
  if (!isRecord(raw)) {
    return (
      <div key={key} className="rounded-md border p-3">
        <p className="text-xs font-medium">{key}</p>
        <pre className="mt-1 overflow-auto text-xs text-muted-foreground">
          {JSON.stringify(raw, null, 2)}
        </pre>
      </div>
    )
  }

  const type = typeof raw.type === "string" ? raw.type : "unknown"
  const confidence =
    typeof raw.confidence === "number" ? raw.confidence : undefined

  if (type === "noul" && typeof raw.noul === "number") {
    return (
      <div key={key} className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{key}</span>
            <Badge variant="outline">noul</Badge>
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">
            {raw.noul >= 0.5 ? "是" : "否"} · 概率 {formatPercent(raw.noul)}
            {confidence !== undefined
              ? ` · 置信度 ${formatPercent(confidence)}`
              : ""}
          </span>
        </div>
        <Progress value={raw.noul * 100} />
      </div>
    )
  }

  if (
    type === "choice" &&
    typeof raw.choice === "string" &&
    isRecord(raw.probabilities)
  ) {
    const entries = Object.entries(raw.probabilities)
      .filter(
        (entry): entry is [string, number] => typeof entry[1] === "number"
      )
      .sort((a, b) => b[1] - a[1])
    return (
      <div key={key} className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{key}</span>
            <Badge variant="outline">choice</Badge>
            <Badge>{raw.choice}</Badge>
          </div>
          {confidence !== undefined ? (
            <span className="text-xs tabular-nums text-muted-foreground">
              置信度 {formatPercent(confidence)}
            </span>
          ) : null}
        </div>
        <div className="space-y-1.5">
          {entries.map(([option, prob]) => (
            <div key={option} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono">{option}</span>
                <span className="tabular-nums text-muted-foreground">
                  {formatPercent(prob)}
                </span>
              </div>
              <Progress value={prob * 100} />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (type === "score" && typeof raw.score === "number") {
    const legend = isRecord(raw.legend) ? raw.legend : {}
    const probs = isRecord(raw.probabilities)
      ? Object.entries(raw.probabilities)
          .filter(
            (entry): entry is [string, number] => typeof entry[1] === "number"
          )
          .sort((a, b) => Number(a[0]) - Number(b[0]))
      : []
    return (
      <div key={key} className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{key}</span>
            <Badge variant="outline">score</Badge>
            <Badge>{raw.score.toFixed(2)}</Badge>
          </div>
          {confidence !== undefined ? (
            <span className="text-xs tabular-nums text-muted-foreground">
              置信度 {formatPercent(confidence)}
            </span>
          ) : null}
        </div>
        {probs.length > 0 ? (
          <div className="space-y-1.5">
            {probs.map(([level, prob]) => {
              const label =
                typeof legend[level] === "string"
                  ? `${level}：${legend[level]}`
                  : level
              return (
                <div key={level} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate">{label}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {formatPercent(prob)}
                    </span>
                  </div>
                  <Progress value={prob * 100} />
                </div>
              )
            })}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div key={key} className="rounded-md border p-3">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">{key}</span>
        <Badge variant="outline">{type}</Badge>
      </div>
      <pre className="mt-2 overflow-auto text-xs text-muted-foreground">
        {JSON.stringify(raw, null, 2)}
      </pre>
    </div>
  )
}

const resolveDraft = (config: PiDecisionsConfigResponse): ConfigDraft => ({
  endpoint: config.endpoint,
  model: config.model,
  apiKey: "",
  clearApiKey: false,
})

export const DecisionsTab = () => {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: piKeys.decisions(),
    queryFn: fetchPiDecisions,
    retry: false,
  })
  const [draft, setDraft] = useState<ConfigDraft | null>(null)
  const [testInput, setTestInput] = useState(SAMPLE_INPUT)
  const [testQuestionsJson, setTestQuestionsJson] = useState(SAMPLE_QUESTIONS)
  const [parseError, setParseError] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<PiDecisionsTestResponse | null>(
    null
  )

  const current = draft ?? (query.data ? resolveDraft(query.data) : null)

  const save = useMutation({
    mutationFn: async () => {
      if (!query.data || !current) throw new Error("请先读取配置")
      return savePiDecisions({
        endpoint: current.endpoint.trim(),
        model: current.model.trim(),
        ...(current.apiKey.trim() ? { apiKey: current.apiKey.trim() } : {}),
        clearApiKey: current.clearApiKey,
        signature: query.data.signature,
      })
    },
    onSuccess: (next) => {
      client.setQueryData(piKeys.decisions(), next)
      setDraft(null)
      toast.success("已保存 Gemini Decisions 配置")
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "保存失败")
    },
  })

  const copyKey = useMutation({
    mutationFn: async () => {
      const result = await fetchPiDecisionsApiKey()
      if (!result.apiKey) throw new Error("当前未配置 API Key")
      await navigator.clipboard.writeText(result.apiKey)
    },
    onSuccess: () => toast.success("已复制 API Key"),
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "复制失败")
    },
  })

  const runTest = useMutation({
    mutationFn: async () => {
      let parsed: unknown
      try {
        parsed = JSON.parse(testQuestionsJson)
      } catch (error) {
        throw new Error(
          `questions JSON 格式错误：${error instanceof Error ? error.message : String(error)}`
        )
      }
      if (!isRecord(parsed)) {
        throw new Error("questions 必须是 JSON 对象")
      }
      return testPiDecisions({
        input: testInput,
        questions: parsed as PiDecisionsTestRequest["questions"],
      })
    },
    onSuccess: (result) => {
      setParseError(null)
      setTestResult(result)
      toast.success(`判定完成（${result.elapsedMs} ms）`)
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : "判定失败"
      setParseError(message)
      toast.error(message)
    },
  })

  const updateDraft = (patch: Partial<ConfigDraft>) => {
    if (!current) return
    setDraft({ ...current, ...patch })
  }

  if (query.isLoading) {
    return (
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <p role="status" className="text-sm text-muted-foreground">
          正在读取 Gemini Decisions 配置…
        </p>
      </div>
    )
  }

  if (query.isError || !query.data || !current) {
    return (
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <Card>
          <CardHeader>
            <CardTitle>无法读取 Gemini Decisions 配置</CardTitle>
            <CardDescription>
              {query.error instanceof Error ? query.error.message : "未知错误"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={() => void query.refetch()}>重试读取</Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const usageTokens = readUsageTokens(testResult?.usage)

  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Gemini Decisions 配置</CardTitle>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant={query.data.installed ? "default" : "secondary"}>
                  {query.data.installed ? "扩展已安装" : "扩展未安装"}
                </Badge>
                <Badge
                  variant={query.data.configured ? "default" : "destructive"}
                >
                  {query.data.configured ? "已配置" : "未配置"}
                </Badge>
              </div>
            </div>
            <CardDescription>
              管理 Pi 扩展 gemini-decisions（直连 Google 原生 POST
              /v1beta/decisions），供浏览器 / 桌面 UI / Android 自动判断下一步。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!query.data.installed ? (
              <Alert>
                <AlertTitle>未检测到扩展入口</AlertTitle>
                <AlertDescription className="break-all">
                  未在 {query.data.extensionDir} 找到 index.ts；仍可提前保存
                  config.json。
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-1">
              <Label>配置文件路径</Label>
              <p className="break-all rounded-md bg-subtle px-3 py-2 font-mono text-xs text-muted-foreground">
                {query.data.configPath}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pi-decisions-endpoint">Endpoint</Label>
              <Input
                id="pi-decisions-endpoint"
                value={current.endpoint}
                onChange={(event) =>
                  updateDraft({ endpoint: event.target.value })
                }
                placeholder="https://generativelanguage.googleapis.com/v1beta/decisions"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pi-decisions-model">Model</Label>
              <Input
                id="pi-decisions-model"
                value={current.model}
                onChange={(event) => updateDraft({ model: event.target.value })}
                placeholder="gemini-decision-2"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="pi-decisions-key">API Key</Label>
                {query.data.hasApiKey ? (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      {query.data.apiKeyPreview}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      onClick={() => copyKey.mutate()}
                      disabled={copyKey.isPending}
                    >
                      <Copy />
                      复制
                    </Button>
                  </div>
                ) : null}
              </div>
              <Input
                id="pi-decisions-key"
                type="password"
                value={current.apiKey}
                disabled={current.clearApiKey}
                onChange={(event) =>
                  updateDraft({ apiKey: event.target.value })
                }
                placeholder={
                  query.data.hasApiKey ? "留空则保留当前已保存密钥" : "输入 Key"
                }
              />
              {query.data.hasApiKey ? (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="pi-decisions-clear-key"
                    checked={current.clearApiKey}
                    onCheckedChange={(checked) =>
                      updateDraft({
                        clearApiKey: checked === true,
                        apiKey: checked === true ? "" : current.apiKey,
                      })
                    }
                  />
                  <Label
                    htmlFor="pi-decisions-clear-key"
                    className="text-xs font-normal text-muted-foreground"
                  >
                    清除已保存的 API Key
                  </Label>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {draft ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDraft(null)}
                  disabled={save.isPending}
                >
                  放弃修改
                </Button>
              ) : null}
              <Button
                type="button"
                onClick={() => save.mutate()}
                disabled={save.isPending || !current.endpoint || !current.model}
              >
                <Save />
                {save.isPending ? "保存中…" : "保存配置"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>在线判定测试</CardTitle>
            <CardDescription>
              使用当前已保存配置真实调用 {query.data.model}（支持 noul / choice
              / score，0 输出 token）。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="pi-decisions-input">共享上下文（input）</Label>
              <Textarea
                id="pi-decisions-input"
                rows={5}
                value={testInput}
                onChange={(event) => setTestInput(event.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pi-decisions-questions">
                问题定义（questions JSON）
              </Label>
              <Textarea
                id="pi-decisions-questions"
                rows={10}
                className="font-mono text-xs"
                value={testQuestionsJson}
                onChange={(event) => setTestQuestionsJson(event.target.value)}
              />
            </div>

            {parseError ? (
              <Alert variant="destructive">
                <AlertTitle>判定失败</AlertTitle>
                <AlertDescription className="break-all">
                  {parseError}
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setTestInput(SAMPLE_INPUT)
                  setTestQuestionsJson(SAMPLE_QUESTIONS)
                  setParseError(null)
                }}
              >
                <RotateCcw />
                重置示例
              </Button>
              <Button
                type="button"
                onClick={() => runTest.mutate()}
                disabled={!query.data.configured || runTest.isPending}
              >
                <Play />
                {runTest.isPending ? "判定中…" : "发起判定"}
              </Button>
            </div>

            {testResult ? (
              <div className="space-y-3 border-t pt-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline">{testResult.model}</Badge>
                  <span className="tabular-nums">
                    耗时 {testResult.elapsedMs} ms
                  </span>
                  {usageTokens.input !== null ? (
                    <span className="tabular-nums">
                      输入 {usageTokens.input} / 输出 {usageTokens.output ?? 0}{" "}
                      tokens
                    </span>
                  ) : null}
                </div>
                <div className="space-y-2">
                  {Object.entries(testResult.answers).map(([key, answer]) =>
                    renderAnswerCard(key, answer)
                  )}
                </div>
                <details className="rounded-md border p-2">
                  <summary className="cursor-pointer text-xs text-muted-foreground">
                    查看原始 JSON
                  </summary>
                  <pre className="mt-2 overflow-auto text-xs">
                    {JSON.stringify(testResult, null, 2)}
                  </pre>
                </details>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
