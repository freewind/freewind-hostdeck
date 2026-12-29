import type {
  NapcatAiReplyBody,
  NapcatMessagesQuery,
  NapcatSendMessageBody,
  NapcatSettingsUpdateBody,
} from "@shared/api-contract"
import {
  enableNapcatAutoLogin,
  fetchAiPersonasForHost,
  fetchNapcatContacts,
  fetchNapcatInstances,
  fetchNapcatMessages,
  fetchNapcatSettings,
  fetchNapcatStatus,
  fetchPiModelsForHost,
  generateNapcatAiReply,
  sendNapcatMessage,
  updateNapcatSettings,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

const hostScope = (hostId?: string) =>
  hostId ? (["host", hostId] as const) : ([] as const)

export const napcatKeys = {
  all: ["napcat"] as const,
  instances: (hostId?: string) =>
    ["napcat", ...hostScope(hostId), "instances"] as const,
  instanceAll: (instance: string, hostId?: string) =>
    ["napcat", ...hostScope(hostId), "instance", instance] as const,
  status: (instance: string, hostId?: string) =>
    ["napcat", ...hostScope(hostId), "instance", instance, "status"] as const,
  settings: (instance: string, hostId?: string) =>
    ["napcat", ...hostScope(hostId), "instance", instance, "settings"] as const,
  contacts: (instance: string, hostId?: string) =>
    ["napcat", ...hostScope(hostId), "instance", instance, "contacts"] as const,
  messages: (
    instance: string,
    type: string,
    targetId: string,
    hostId?: string
  ) =>
    [
      "napcat",
      ...hostScope(hostId),
      "instance",
      instance,
      "messages",
      type,
      targetId,
    ] as const,
  piModels: (hostId?: string) =>
    ["napcat", ...hostScope(hostId), "pi-models"] as const,
  aiPersonas: (hostId?: string) =>
    ["ai-personas", ...hostScope(hostId), "list"] as const,
}

export const useNapcatInstances = (hostId?: string) =>
  useQuery({
    queryKey: napcatKeys.instances(hostId),
    queryFn: () => fetchNapcatInstances(hostId),
    staleTime: 5_000,
  })

export const useNapcatStatus = (instance: string, hostId?: string) =>
  useQuery({
    queryKey: napcatKeys.status(instance, hostId),
    queryFn: () => fetchNapcatStatus(instance, hostId),
    staleTime: 5_000,
  })

export const useNapcatSettings = (
  instance: string,
  enabled = true,
  hostId?: string
) =>
  useQuery({
    queryKey: napcatKeys.settings(instance, hostId),
    queryFn: () => fetchNapcatSettings(instance, hostId),
    enabled,
    staleTime: 10_000,
  })

export const useNapcatContacts = (
  instance: string,
  enabled = true,
  hostId?: string
) =>
  useQuery({
    queryKey: napcatKeys.contacts(instance, hostId),
    queryFn: () => fetchNapcatContacts(instance, hostId),
    enabled,
    staleTime: 15_000,
  })

export const useNapcatMessages = (
  instance: string,
  query: NapcatMessagesQuery,
  enabled = true,
  hostId?: string
) =>
  useQuery({
    queryKey: napcatKeys.messages(instance, query.type, query.targetId, hostId),
    queryFn: () => fetchNapcatMessages({ ...query, instance }, hostId),
    enabled: enabled && /^\d+$/.test(query.targetId),
    staleTime: 3_000,
  })

export const useUpdateNapcatSettings = (instance: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatSettingsUpdateBody) =>
      updateNapcatSettings(body, instance, hostId),
    onSuccess: () => {
      toast.success("已保存 NapCat 连接配置")
      void qc.invalidateQueries({
        queryKey: napcatKeys.instanceAll(instance, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useEnableNapcatAutoLogin = (instance: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => enableNapcatAutoLogin(instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.status(instance, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useNapcatPiModels = (enabled = true, hostId?: string) =>
  useQuery({
    queryKey: napcatKeys.piModels(hostId),
    queryFn: () => fetchPiModelsForHost(hostId),
    enabled,
    staleTime: 30_000,
  })

export const useNapcatAiPersonas = (enabled = true, hostId?: string) =>
  useQuery({
    queryKey: napcatKeys.aiPersonas(hostId),
    queryFn: () => fetchAiPersonasForHost(hostId),
    enabled,
    staleTime: 15_000,
  })

export const useGenerateNapcatAiReply = (instance: string, hostId?: string) =>
  useMutation({
    mutationFn: (body: NapcatAiReplyBody) =>
      generateNapcatAiReply(body, instance, hostId),
  })

export const useSendNapcatMessage = (instance: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatSendMessageBody) =>
      sendNapcatMessage(body, instance, hostId),
    onSuccess: (_res, vars) => {
      toast.success("消息已发送")
      void qc.invalidateQueries({
        queryKey: napcatKeys.messages(
          instance,
          vars.type,
          vars.targetId,
          hostId
        ),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}
