import type {
  ActionResponse,
  ServiceDomain,
  ServiceLogStream,
} from "@shared/api-contract"
import type { Execution } from "@shared/client-api"
import {
  fetchSystemServiceLogs,
  fetchSystemServices,
  loadSystemService,
  restartSystemService,
  setSystemServiceEnabled,
  startSystemService,
  stopSystemService,
  trashSystemService,
  uninstallSystemService,
} from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"
import type { ServiceAction } from "@web/features/system-services/actions"

export const systemServiceKeys = {
  list: ["system-services", "list"] as const,
  logs: (
    domain: ServiceDomain,
    label: string,
    fileName: string,
    stream: ServiceLogStream
  ) => ["system-services", "logs", domain, label, fileName, stream] as const,
}

export const useServicesQuery = () =>
  useQuery({
    queryKey: systemServiceKeys.list,
    queryFn: fetchSystemServices,
  })

export const useServiceLogsQuery = (
  target: { label: string; domain: ServiceDomain; fileName?: string } | null,
  stream: ServiceLogStream,
  enabled: boolean
) =>
  useQuery({
    queryKey: systemServiceKeys.logs(
      target?.domain ?? "user",
      target?.label ?? "",
      target?.fileName ?? "",
      stream
    ),
    queryFn: ({ signal }) =>
      fetchSystemServiceLogs(
        {
          label: target?.label ?? "",
          domain: target?.domain ?? "user",
          fileName: target?.fileName,
          stream,
          lines: 300,
        },
        { signal }
      ),
    enabled: enabled && target !== null,
    staleTime: 5000,
    retry: false,
  })

export type ServiceActionInput = {
  label: string
  domain: ServiceDomain
  fileName?: string
  action: ServiceAction
}

export const callServiceAction = (
  requestId: string,
  input: ServiceActionInput
): Promise<Execution<ActionResponse>> => {
  const target = {
    label: input.label,
    domain: input.domain,
    fileName: input.fileName,
  }
  switch (input.action) {
    case "start":
      return startSystemService(requestId, target)
    case "stop":
      return stopSystemService(requestId, target)
    case "restart":
      return restartSystemService(requestId, target)
    case "load":
      return loadSystemService(requestId, target)
    case "unload":
      return uninstallSystemService(requestId, target)
    case "trash":
      return trashSystemService(requestId, target)
    case "disable":
      return setSystemServiceEnabled(requestId, { ...target, disabled: true })
    case "enable":
      return setSystemServiceEnabled(requestId, { ...target, disabled: false })
  }
}
