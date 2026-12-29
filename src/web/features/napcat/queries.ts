import type {
  NapcatAiReplyBody,
  NapcatMessagesQuery,
  NapcatSendMessageBody,
  NapcatSettingsUpdateBody,
} from "@shared/api-contract"
import {
  fetchNapcatContacts,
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
  status: ["napcat", "status"] as const,
  settings: ["napcat", "settings"] as const,
  contacts: ["napcat", "contacts"] as const,
  messages: (type: string, targetId: string) =>
    ["napcat", "messages", type, targetId] as const,
  piModels: ["napcat", "pi-models"] as const,
}

export const useNapcatStatus = () =>
  useQuery({
    queryKey: napcatKeys.status,
    queryFn: fetchNapcatStatus,
    staleTime: 5_000,
  })

export const useNapcatSettings = (enabled = true) =>
  useQuery({
    queryKey: napcatKeys.settings,
    queryFn: fetchNapcatSettings,
    enabled,
    staleTime: 10_000,
  })

export const useNapcatContacts = (enabled = true) =>
  useQuery({
    queryKey: napcatKeys.contacts,
    queryFn: fetchNapcatContacts,
    enabled,
    staleTime: 15_000,
  })

export const useNapcatMessages = (query: NapcatMessagesQuery, enabled = true) =>
  useQuery({
    queryKey: napcatKeys.messages(query.type, query.targetId),
    queryFn: () => fetchNapcatMessages(query),
    enabled: enabled && /^\d+$/.test(query.targetId),
    staleTime: 3_000,
  })

export const useUpdateNapcatSettings = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatSettingsUpdateBody) => updateNapcatSettings(body),
    onSuccess: () => {
      toast.success("已保存 NapCat 连接配置")
      void qc.invalidateQueries({ queryKey: napcatKeys.all })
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

export const useGenerateNapcatAiReply = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatAiReplyBody) => generateNapcatAiReply(body),
    onSuccess: (res, vars) => {
      if (res.sent) {
        toast.success(`AI 已发送消息（${res.modelId}）`)
        void qc.invalidateQueries({
          queryKey: napcatKeys.messages(vars.type, vars.targetId),
        })
      } else {
        toast.success(`AI 已生成草稿（${res.modelId}）`)
      }
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSendNapcatMessage = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatSendMessageBody) => sendNapcatMessage(body),
    onSuccess: (_res, vars) => {
      toast.success("消息已发送")
      void qc.invalidateQueries({
        queryKey: napcatKeys.messages(vars.type, vars.targetId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}
