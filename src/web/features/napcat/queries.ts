import type {
  NapcatAiReplyBody,
  NapcatMessagesQuery,
  NapcatSendMessageBody,
  NapcatSettingsUpdateBody,
} from "@shared/api-contract"
import {
  enableNapcatAutoLogin,
  fetchNapcatContacts,
  fetchNapcatInstances,
  fetchNapcatMessages,
  fetchNapcatSettings,
  fetchNapcatStatus,
  fetchPiModels,
  generateNapcatAiReply,
  sendNapcatMessage,
  updateNapcatSettings,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const napcatKeys = {
  all: ["napcat"] as const,
  instances: ["napcat", "instances"] as const,
  instanceAll: (instance: string) => ["napcat", "instance", instance] as const,
  status: (instance: string) =>
    ["napcat", "instance", instance, "status"] as const,
  settings: (instance: string) =>
    ["napcat", "instance", instance, "settings"] as const,
  contacts: (instance: string) =>
    ["napcat", "instance", instance, "contacts"] as const,
  messages: (instance: string, type: string, targetId: string) =>
    ["napcat", "instance", instance, "messages", type, targetId] as const,
  piModels: ["napcat", "pi-models"] as const,
}

export const useNapcatInstances = () =>
  useQuery({
    queryKey: napcatKeys.instances,
    queryFn: fetchNapcatInstances,
    staleTime: 5_000,
  })

export const useNapcatStatus = (instance: string) =>
  useQuery({
    queryKey: napcatKeys.status(instance),
    queryFn: () => fetchNapcatStatus(instance),
    staleTime: 5_000,
  })

export const useNapcatSettings = (instance: string, enabled = true) =>
  useQuery({
    queryKey: napcatKeys.settings(instance),
    queryFn: () => fetchNapcatSettings(instance),
    enabled,
    staleTime: 10_000,
  })

export const useNapcatContacts = (instance: string, enabled = true) =>
  useQuery({
    queryKey: napcatKeys.contacts(instance),
    queryFn: () => fetchNapcatContacts(instance),
    enabled,
    staleTime: 15_000,
  })

export const useNapcatMessages = (
  instance: string,
  query: NapcatMessagesQuery,
  enabled = true
) =>
  useQuery({
    queryKey: napcatKeys.messages(instance, query.type, query.targetId),
    queryFn: () => fetchNapcatMessages({ ...query, instance }),
    enabled: enabled && /^\d+$/.test(query.targetId),
    staleTime: 3_000,
  })

export const useUpdateNapcatSettings = (instance: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatSettingsUpdateBody) =>
      updateNapcatSettings(body, instance),
    onSuccess: () => {
      toast.success("已保存 NapCat 连接配置")
      void qc.invalidateQueries({ queryKey: napcatKeys.instanceAll(instance) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useEnableNapcatAutoLogin = (instance: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => enableNapcatAutoLogin(instance),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: napcatKeys.status(instance) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useNapcatPiModels = (enabled = true) =>
  useQuery({
    queryKey: napcatKeys.piModels,
    queryFn: fetchPiModels,
    enabled,
    staleTime: 30_000,
  })

export const useGenerateNapcatAiReply = (instance: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatAiReplyBody) =>
      generateNapcatAiReply(body, instance),
    onSuccess: (res, vars) => {
      if (res.sent) {
        toast.success(`AI 已发送消息（${res.modelId}）`)
        void qc.invalidateQueries({
          queryKey: napcatKeys.messages(instance, vars.type, vars.targetId),
        })
      } else {
        toast.success(`AI 已生成草稿（${res.modelId}）`)
      }
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSendNapcatMessage = (instance: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatSendMessageBody) =>
      sendNapcatMessage(body, instance),
    onSuccess: (_res, vars) => {
      toast.success("消息已发送")
      void qc.invalidateQueries({
        queryKey: napcatKeys.messages(instance, vars.type, vars.targetId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}
