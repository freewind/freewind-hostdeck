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
  generateManagedRules,
  normalizeCaddyPathPrefix,
  validateCaddyHost,
  validateCaddyPathPrefix,
  validateCaddyUpstream,
} from "@shared/caddy-format"
import {
  applyCaddyConfig,
  controlCaddyService,
  restoreCaddyVersion,
} from "@shared/client-api"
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
  useCaddyVersionsQuery,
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
 * - Caddyfile 是唯一真实来源，页面编辑先留在本地草稿；
 * - 点「检查」走服务端语法与 caddy validate 预检；
 * - 点「应用」把草稿保存进 Caddyfile 并重载，或控制整个 Caddy 服务启停。
 */
export const useCaddy = () => {
  const queryClient = useQueryClient()
  const { online } = usePwaStatus()
  const rulesQuery = useCaddyRulesQuery()
  const versionsQuery = useCaddyVersionsQuery()
  const validateMutation = useValidateCaddyConfig()

  const data = rulesQuery.data ?? null
  const fileFingerprint = data?.fileFingerprint ?? null
  const launchdLabel = data?.status.launchdLabel ?? "com.freewind.caddy"

  const [draftState, setDraftState] = useState<{
    baseFingerprint: string
    rules: CaddyRule[]
  } | null>(null)
  const [checkState, setCheckState] = useState<{
    draftFingerprint: string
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

  const changes = useMemo(
    () => buildDraftChanges(serverRules, activeRules),
    [serverRules, activeRules]
  )

  const previewText = useMemo(
    () => generateManagedRules(activeRules),
    [activeRules]
  )

  const checkResult =
    checkState !== null &&
    checkState.draftFingerprint === activeDraftFingerprint
      ? checkState.result
      : null

  const invalidateAll = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: caddyKeys.rules }),
      queryClient.invalidateQueries({ queryKey: caddyKeys.versions }),
    ])
  }, [queryClient])

  useEffect(() => {
    registerTaskCompletion(TASK_KINDS.caddyConfigApply, async (task) => {
      if (task.status === "done") await invalidateAll()
    })
    registerTaskCompletion(TASK_KINDS.caddyServiceAction, async (task) => {
      if (task.status === "done") await invalidateAll()
    })
  }, [invalidateAll])

  const applyAction = useTaskAction<CaddyApplyResult, undefined>({
    kind: TASK_KINDS.caddyConfigApply,
    target: caddyConfigTaskTarget(),
    run: (requestId) =>
      applyCaddyConfig(requestId, {
        rules: activeRules.map((rule) => toCaddyRuleInput(rule)),
        expectedFingerprint: fileFingerprint ?? "",
      }),
    onCompleted: async (result) => {
      setDraftState(null)
      setCheckState(null)
      await invalidateAll()
      toast.success(result.message)
    },
  })

  const restoreAction = useTaskAction<CaddyApplyResult, string>({
    kind: TASK_KINDS.caddyConfigApply,
    target: caddyConfigTaskTarget(),
    run: (requestId, versionId) => restoreCaddyVersion(requestId, versionId),
    onCompleted: async (result) => {
      setDraftState(null)
      setCheckState(null)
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
    toast.success("已放弃未应用的编辑")
  }

  const check = async (): Promise<CaddyValidateResult | null> => {
    setActionFailure(null)
    try {
      const result = await validateMutation.mutateAsync({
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

  const refresh = async (): Promise<void> => {
    const [rules, versions] = await Promise.all([
      rulesQuery.refetch(),
      versionsQuery.refetch(),
    ])
    if (rules.isError || versions.isError) {
      toast.error("读取失败，请稍后再试")
      return
    }
    setDraftState(null)
    setCheckState(null)
    toast.success("已重新读取 Caddyfile")
  }

  return {
    data,
    rules: activeRules,
    externalRules: data?.externalRules ?? [],
    certificates: data?.certificates ?? [],
    versions: versionsQuery.data?.versions ?? [],
    status: data?.status ?? null,
    changes,
    previewText,
    checkResult,
    checking: validateMutation.isPending,
    writable: data?.writable ?? false,
    blockedReason: data?.blockedReason ?? null,
    hasUnappliedChanges,
    unsupportedLines: data?.unsupportedLines ?? 0,
    unsupportedSamples: data?.unsupportedSamples ?? [],
    isLoading: rulesQuery.isLoading,
    isError: rulesQuery.isError,
    error: rulesQuery.isError ? describeError(rulesQuery.error) : null,
    isFetching: rulesQuery.isFetching || versionsQuery.isFetching,
    versionsLoading: versionsQuery.isLoading,
    versionsError: versionsQuery.isError
      ? describeError(versionsQuery.error)
      : null,
    online,
    applyBusy: applyAction.busy,
    restoreBusy: restoreAction.busy,
    serviceBusy: serviceAction.busy,
    applyUnknownResult:
      applyAction.task?.status === "unknown" ||
      restoreAction.task?.status === "unknown",
    formFailure,
    actionFailure,
    clearFormFailure: () => setFormFailure(null),
    create,
    update,
    setEnabled,
    remove,
    discardDraft,
    check,
    refresh,
    apply: () => applyAction.run(undefined),
    restore: (versionId: string) => restoreAction.run(versionId),
    controlService: (action: CaddyServiceAction["action"]) =>
      serviceAction.run(action),
  }
}
