import {
  type ActionResponse,
  type ServiceDomain,
  type SystemService,
  TASK_KINDS,
} from "@shared/api-contract"
import { revealSystemService } from "@shared/client-api"
import { describeError } from "@shared/format"
import { serviceTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import {
  CONFIRM_REQUIRED,
  type ServiceAction,
} from "@web/features/system-services/actions"
import {
  callServiceAction,
  type ServiceActionInput,
  systemServiceKeys,
  useServicesQuery,
} from "@web/features/system-services/queries"
import {
  compareServices,
  isPersonalService,
  plistFileName,
  serviceLabelKey,
  shortServiceName,
} from "@web/features/system-services/service-presentation"
import { useSystemServicesLocalStore } from "@web/features/system-services/store"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

export type PendingAction = {
  action: ServiceAction
  label: string
  domain: ServiceDomain
  filePath: string
}

export const useSystemServices = () => {
  const queryClient = useQueryClient()
  const local = useSystemServicesLocalStore()
  const [pending, setPending] = useState<PendingAction | null>(null)

  const servicesQuery = useServicesQuery()

  const refreshServices = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: systemServiceKeys.list })
  }, [queryClient])

  useEffect(() => {
    const off = registerTaskCompletion(
      TASK_KINDS.serviceAction,
      refreshServices
    )
    return off
  }, [refreshServices])

  const serviceAction = useTaskAction<ActionResponse, ServiceActionInput>({
    kind: TASK_KINDS.serviceAction,
    target: (payload) => serviceTaskTarget(payload.domain, payload.label),
    run: (requestId, payload) => callServiceAction(requestId, payload),
    onCompleted: (result) => {
      refreshServices()
      toast.success(result.message)
    },
  })

  const services = useMemo(
    () => servicesQuery.data?.services ?? [],
    [servicesQuery.data]
  )
  const skipped = servicesQuery.data?.skipped ?? []

  const filtered = useMemo(() => {
    const needle = local.keyword.trim().toLowerCase()
    const matched = services.filter((service) => {
      if (local.stateFilter !== "all" && service.state !== local.stateFilter) {
        return false
      }
      if (local.scopeFilter === "mine" && !isPersonalService(service)) {
        return false
      }
      if (local.scopeFilter === "writable" && service.requiresRoot) {
        return false
      }
      if (local.scopeFilter === "system" && !service.requiresRoot) {
        return false
      }
      if (needle.length === 0) return true
      const portsText = service.listeningPorts.join(" ")
      return (
        service.label.toLowerCase().includes(needle) ||
        shortServiceName(service.label).toLowerCase().includes(needle) ||
        service.program.toLowerCase().includes(needle) ||
        service.args.join(" ").toLowerCase().includes(needle) ||
        service.filePath.toLowerCase().includes(needle) ||
        portsText.includes(needle)
      )
    })
    return [...matched].sort((left, right) =>
      compareServices(left, right, local.sortBy)
    )
  }, [
    services,
    local.keyword,
    local.stateFilter,
    local.scopeFilter,
    local.sortBy,
  ])

  const duplicateLabelCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const service of services) {
      const key = serviceLabelKey(service.domain, service.label)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [services])

  const duplicateCountOf = useCallback(
    (service: Pick<SystemService, "domain" | "label">): number =>
      duplicateLabelCounts.get(
        serviceLabelKey(service.domain, service.label)
      ) ?? 1,
    [duplicateLabelCounts]
  )

  const inspectedService = useMemo(() => {
    if (!local.inspected) return null
    return (
      services.find(
        (service) => service.filePath === local.inspected?.filePath
      ) ?? null
    )
  }, [services, local.inspected])

  const stats = useMemo(
    () => ({
      total: services.length,
      running: services.filter((item) => item.state === "running").length,
      stopped: services.filter((item) => item.state === "stopped").length,
      failed: services.filter((item) => item.state === "failed").length,
      disabled: services.filter((item) => item.state === "disabled").length,
      mine: services.filter((item) => isPersonalService(item)).length,
      writable: services.filter((item) => !item.requiresRoot).length,
      system: services.filter((item) => item.requiresRoot).length,
    }),
    [services]
  )

  const run = (action: ServiceAction, target: SystemService) =>
    serviceAction.run({
      label: target.label,
      domain: target.domain,
      fileName: plistFileName(target.filePath),
      action,
    })

  const guardAction = (target: SystemService): boolean => {
    if (serviceAction.busy || revealAction.busy) return false
    if (target.requiresRoot) {
      toast.error(
        `${target.label} 位于系统目录，需要 root 权限；此处只提供查看与复制。`
      )
      return false
    }
    return true
  }

  const runAction = (action: ServiceAction, target: SystemService) => {
    if (!guardAction(target)) return
    void run(action, target)
  }

  const requestAction = (action: ServiceAction, target: SystemService) => {
    if (!guardAction(target)) return
    if (CONFIRM_REQUIRED.includes(action)) {
      setPending({
        action,
        label: target.label,
        domain: target.domain,
        filePath: target.filePath,
      })
      return
    }
    void run(action, target)
  }

  const pendingTarget = pending
    ? (services.find((service) => service.filePath === pending.filePath) ??
      null)
    : null

  const confirmPending = async (): Promise<boolean> => {
    if (!pending || !pendingTarget) return false
    const ok = await run(pending.action, pendingTarget)
    if (
      ok &&
      (pending.action === "unload" || pending.action === "trash") &&
      local.inspected?.filePath === pending.filePath
    ) {
      local.closeInspector()
    }
    return ok
  }

  const revealAction = useTaskAction<
    ActionResponse,
    { label: string; domain: ServiceDomain; fileName?: string }
  >({
    kind: TASK_KINDS.serviceAction,
    target: (payload) => serviceTaskTarget(payload.domain, payload.label),
    run: (requestId, payload) => revealSystemService(requestId, payload),
    onCompleted: (result) => {
      toast.success(result.message)
    },
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: systemServiceKeys.list })
  }

  const reveal = (target: SystemService) => {
    if (serviceAction.busy || revealAction.busy) return
    void revealAction.run({
      label: target.label,
      domain: target.domain,
      fileName: plistFileName(target.filePath),
    })
  }

  const copy = (text: string, what: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => toast.success(`已复制${what}`))
      .catch((error) => toast.error(`复制失败：${describeError(error)}`))
  }

  return {
    services,
    filtered,
    skipped,
    stats,
    duplicateCountOf,
    inspected: local.inspected,
    inspectedService,
    openInspector: local.openInspector,
    toggleInspector: local.toggleInspector,
    setInspectorTab: local.setInspectorTab,
    closeInspector: local.closeInspector,
    isLoading: servicesQuery.isLoading,
    isFetching: servicesQuery.isFetching,
    error: servicesQuery.isError ? describeError(servicesQuery.error) : null,
    isPending: serviceAction.busy || revealAction.busy,
    revealing: revealAction.busy,

    keyword: local.keyword,
    setKeyword: local.setKeyword,
    stateFilter: local.stateFilter,
    setStateFilter: local.setStateFilter,
    scopeFilter: local.scopeFilter,
    setScopeFilter: local.setScopeFilter,
    sortBy: local.sortBy,
    setSortBy: local.setSortBy,

    requestAction,
    runAction,
    pending,
    pendingTarget,
    cancelPending: () => setPending(null),
    confirmPending,
    refresh,
    reveal,
    copy,
  }
}
