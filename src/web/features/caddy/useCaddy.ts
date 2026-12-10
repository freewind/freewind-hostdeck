import {
  type ActionResponse,
  type CaddyApplyResult,
  type CaddyRule,
  type CaddyRuleInput,
  type CaddyServiceAction,
  type CaddyValidateResult,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  caddyDraftFingerprint,
  caddyMatcherName,
  normalizeCaddyPathPrefix,
  validateCaddyHost,
  validateCaddyPathPrefix,
  validateCaddyUpstream,
} from "@shared/caddy-format"
import { applyCaddyConfig, controlCaddyService } from "@shared/client-api"
import { describeError } from "@shared/format"
import { caddyConfigTaskTarget, serviceTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import { useTaskAction } from "@web/hooks/use-task-action"
import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { buildDraftChanges, toCaddyRuleInput } from "./format"
import {
  caddyKeys,
  useCaddyRulesQuery,
  useValidateCaddyConfig,
} from "./queries"

const prefixesOverlap = (left: string, right: string): boolean => {
  if (left === "/" || right === "/") return true
  return (
    left === right ||
    left.startsWith(`${right}/`) ||
    right.startsWith(`${left}/`)
  )
}

const validateLocalRule = (
  input: CaddyRuleInput,
  existingRules: CaddyRule[],
  editingId: string | null
): string | null => {
  const name = input.name.trim()
  if (name.length === 0) return "请填写名称"
  if (input.matchKind === "host") {
    const err = validateCaddyHost((input.host ?? "").trim())
    if (err !== null) return err
  } else {
    const err = validateCaddyPathPrefix((input.pathPrefix ?? "").trim())
    if (err !== null) return err
  }
  const upstreamErr = validateCaddyUpstream(input.upstream.trim())
  if (upstreamErr !== null) return upstreamErr

  for (const other of existingRules) {
    if (other.id === editingId) continue
    if (other.matchKind !== input.matchKind) continue
    if (
      input.matchKind === "host" &&
      other.host === (input.host ?? "").trim()
    ) {
      return `已有规则「${other.name}」使用同样的域名`
    }
    if (input.matchKind === "path" && other.pathPrefix !== null) {
      if (other.pathPrefix === (input.pathPrefix ?? "").trim()) {
        return `已有规则「${other.name}」使用同样的路径前缀`
      }
      const left = normalizeCaddyPathPrefix((input.pathPrefix ?? "").trim())
      const right = normalizeCaddyPathPrefix(other.pathPrefix)
      if (prefixesOverlap(left, right)) {
        return `路径前缀与规则「${other.name}」（${other.pathPrefix}）重叠`
      }
    }
  }
  return null
}

/**
 * Caddy 页的数据与动作编排：
 * - Caddyfile 是唯一真实来源，支持「规则」可视化编辑与「配置文件」原文编辑；
 * - 点「检查」走服务端语法与 caddy validate 预检；
 * - 点「应用」保存到 Caddyfile 并重载，或控制整个 Caddy 服务启停。
 */
export const useCaddy = () => {
  const queryClient = useQueryClient()
  const { online } = usePwaStatus()
  const rulesQuery = useCaddyRulesQuery()
  const validateMutation = useValidateCaddyConfig()

  const data = rulesQuery.data ?? null
  const fileFingerprint = data?.fileFingerprint ?? null
  const launchdLabel = data?.status.launchdLabel ?? "com.freewind.caddy"

  const [draftState, setDraftState] = useState<{
    baseFingerprint: string
    rules: CaddyRule[]
  } | null>(null)
  const [rawDraftState, setRawDraftState] = useState<{
    baseFingerprint: string
    content: string
  } | null>(null)
  const [checkState, setCheckState] = useState<{
    draftFingerprint: string
    result: CaddyValidateResult
  } | null>(null)
  const [rawCheckState, setRawCheckState] = useState<{
    content: string
    result: CaddyValidateResult
  } | null>(null)
  const [formFailure, setFormFailure] = useState<string | null>(null)
  const [actionFailure, setActionFailure] = useState<string | null>(null)

  const serverRules = data?.rules ?? []
  const activeRules =
    draftState !== null && draftState.baseFingerprint === fileFingerprint
      ? draftState.rules
      : serverRules

  const activeDraftFingerprint = useMemo(
    () => caddyDraftFingerprint(activeRules),
    [activeRules]
  )
  const serverDraftFingerprint = useMemo(
    () => caddyDraftFingerprint(serverRules),
    [serverRules]
  )
  const hasUnappliedChanges =
    data !== null && activeDraftFingerprint !== serverDraftFingerprint

  const activeRawContent =
    rawDraftState !== null && rawDraftState.baseFingerprint === fileFingerprint
      ? rawDraftState.content
      : (data?.rawContent ?? "")
  const hasRawChanges = data !== null && activeRawContent !== data.rawContent

  const changes = useMemo(
    () => buildDraftChanges(serverRules, activeRules),
    [serverRules, activeRules]
  )

  const checkResult =
    checkState !== null &&
    checkState.draftFingerprint === activeDraftFingerprint
      ? checkState.result
      : null

  const rawCheckResult =
    rawCheckState !== null && rawCheckState.content === activeRawContent
      ? rawCheckState.result
      : null

  const invalidateAll = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: caddyKeys.rules })
  }, [queryClient])

  useEffect(() => {
    const unregister = [
      registerTaskCompletion(TASK_KINDS.caddyConfigApply, async (task) => {
        if (task.status === "done") await invalidateAll()
      }),
      registerTaskCompletion(TASK_KINDS.caddyServiceAction, async (task) => {
        if (task.status === "done") await invalidateAll()
      }),
    ]
    return () => {
      for (const off of unregister) off()
    }
  }, [invalidateAll])

  const applyRulesAction = useTaskAction<CaddyApplyResult, undefined>({
    kind: TASK_KINDS.caddyConfigApply,
    target: caddyConfigTaskTarget(),
    run: (requestId) =>
      applyCaddyConfig(requestId, {
        mode: "rules",
        rules: activeRules.map((rule) => toCaddyRuleInput(rule)),
        expectedFingerprint: fileFingerprint ?? "",
      }),
    onCompleted: async (result) => {
      setDraftState(null)
      setRawDraftState(null)
      setCheckState(null)
      setRawCheckState(null)
      await invalidateAll()
      toast.success(result.message)
    },
  })

  const applyRawAction = useTaskAction<CaddyApplyResult, undefined>({
    kind: TASK_KINDS.caddyConfigApply,
    target: caddyConfigTaskTarget(),
    run: (requestId) =>
      applyCaddyConfig(requestId, {
        mode: "raw",
        rawContent: activeRawContent,
        expectedFingerprint: fileFingerprint ?? "",
      }),
    onCompleted: async (result) => {
      setDraftState(null)
      setRawDraftState(null)
      setCheckState(null)
      setRawCheckState(null)
      await invalidateAll()
      toast.success(result.message)
    },
  })

  const serviceAction = useTaskAction<
    ActionResponse,
    CaddyServiceAction["action"]
  >({
    kind: TASK_KINDS.caddyServiceAction,
    target: serviceTaskTarget("user", launchdLabel),
    run: (requestId, action) => controlCaddyService(requestId, { action }),
    onCompleted: async (result) => {
      await invalidateAll()
      toast.success(result.message)
    },
  })

  const commitDraft = (nextRules: CaddyRule[]): void => {
    if (fileFingerprint === null) return
    setDraftState({
      baseFingerprint: fileFingerprint,
      rules: nextRules.map((rule, index) => ({ ...rule, sortOrder: index })),
    })
    setCheckState(null)
    setActionFailure(null)
  }

  const updateRawContent = (content: string): void => {
    if (fileFingerprint === null) return
    setRawDraftState({ baseFingerprint: fileFingerprint, content })
    setRawCheckState(null)
    setActionFailure(null)
  }

  const create = async (input: CaddyRuleInput): Promise<boolean> => {
    setFormFailure(null)
    const err = validateLocalRule(input, activeRules, null)
    if (err !== null) {
      setFormFailure(err)
      return false
    }
    const id = `draft_${caddyMatcherName(`${Date.now()}_${input.name}`)}`
    const nextRule: CaddyRule = {
      id,
      name: input.name.trim(),
      note: input.note.trim(),
      matchKind: input.matchKind,
      host: input.matchKind === "host" ? (input.host ?? "").trim() : null,
      pathPrefix:
        input.matchKind === "path" ? (input.pathPrefix ?? "").trim() : null,
      stripPrefix: input.matchKind === "path" ? input.stripPrefix : false,
      upstream: input.upstream.trim(),
      enabled: input.enabled,
      sortOrder: activeRules.length,
    }
    commitDraft([...activeRules, nextRule])
    toast.success(`已加入草稿「${nextRule.name}」，点击「应用」后写入配置`)
    return true
  }

  const update = async (
    id: string,
    input: CaddyRuleInput
  ): Promise<boolean> => {
    setFormFailure(null)
    const err = validateLocalRule(input, activeRules, id)
    if (err !== null) {
      setFormFailure(err)
      return false
    }
    const nextRules = activeRules.map((rule) =>
      rule.id === id
        ? {
            ...rule,
            name: input.name.trim(),
            note: input.note.trim(),
            matchKind: input.matchKind,
            host: input.matchKind === "host" ? (input.host ?? "").trim() : null,
            pathPrefix:
              input.matchKind === "path"
                ? (input.pathPrefix ?? "").trim()
                : null,
            stripPrefix: input.matchKind === "path" ? input.stripPrefix : false,
            upstream: input.upstream.trim(),
            enabled: input.enabled,
          }
        : rule
    )
    commitDraft(nextRules)
    toast.success(`已更新草稿「${input.name.trim()}」，点击「应用」后生效`)
    return true
  }

  const setEnabled = async (
    rule: CaddyRule,
    enabled: boolean
  ): Promise<boolean> => {
    const nextRules = activeRules.map((item) =>
      item.id === rule.id ? { ...item, enabled } : item
    )
    commitDraft(nextRules)
    toast.success(
      enabled
        ? `已将「${rule.name}」标记为启用（应用后取消注释）`
        : `已将「${rule.name}」标记为停用（应用后将注释掉）`
    )
    return true
  }

  const remove = async (rule: CaddyRule): Promise<boolean> => {
    commitDraft(activeRules.filter((item) => item.id !== rule.id))
    toast.success(`已从草稿移除「${rule.name}」（应用后从文件删除）`)
    return true
  }

  const discardDraft = (): void => {
    setDraftState(null)
    setCheckState(null)
    setActionFailure(null)
    toast.success("已放弃未应用的规则编辑")
  }

  const discardRawDraft = (): void => {
    setRawDraftState(null)
    setRawCheckState(null)
    setActionFailure(null)
    toast.success("已恢复为文件中的内容")
  }

  const check = async (): Promise<CaddyValidateResult | null> => {
    setActionFailure(null)
    try {
      const result = await validateMutation.mutateAsync({
        mode: "rules",
        rules: activeRules.map((rule) => toCaddyRuleInput(rule)),
        expectedFingerprint: fileFingerprint ?? undefined,
      })
      setCheckState({ draftFingerprint: activeDraftFingerprint, result })
      return result
    } catch (error) {
      setActionFailure(describeError(error))
      return null
    }
  }

  const checkRaw = async (): Promise<CaddyValidateResult | null> => {
    setActionFailure(null)
    try {
      const result = await validateMutation.mutateAsync({
        mode: "raw",
        rawContent: activeRawContent,
        expectedFingerprint: fileFingerprint ?? undefined,
      })
      setRawCheckState({ content: activeRawContent, result })
      return result
    } catch (error) {
      setActionFailure(describeError(error))
      return null
    }
  }

  const refresh = async (): Promise<void> => {
    const res = await rulesQuery.refetch()
    if (res.isError) {
      toast.error("读取失败，请稍后再试")
      return
    }
    setDraftState(null)
    setRawDraftState(null)
    setCheckState(null)
    setRawCheckState(null)
    toast.success("已重新读取 Caddyfile")
  }

  return {
    data,
    rules: activeRules,
    externalRules: data?.externalRules ?? [],
    certificates: data?.certificates ?? [],
    rawContent: activeRawContent,
    hasRawChanges,
    status: data?.status ?? null,
    changes,
    checkResult,
    rawCheckResult,
    checking: validateMutation.isPending,
    writable: data?.writable ?? false,
    blockedReason: data?.blockedReason ?? null,
    hasUnappliedChanges,
    unsupportedLines: data?.unsupportedLines ?? 0,
    unsupportedSamples: data?.unsupportedSamples ?? [],
    isLoading: rulesQuery.isLoading,
    isError: rulesQuery.isError,
    error: rulesQuery.isError ? describeError(rulesQuery.error) : null,
    isFetching: rulesQuery.isFetching,
    online,
    applyBusy: applyRulesAction.busy || applyRawAction.busy,
    serviceBusy: serviceAction.busy,
    formFailure,
    actionFailure,
    clearFormFailure: () => setFormFailure(null),
    create,
    update,
    setEnabled,
    remove,
    discardDraft,
    updateRawContent,
    discardRawDraft,
    check,
    checkRaw,
    refresh,
    apply: () => applyRulesAction.run(undefined),
    applyRaw: () => applyRawAction.run(undefined),
    controlService: (action: CaddyServiceAction["action"]) =>
      serviceAction.run(action),
  }
}
