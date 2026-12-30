import type {
  LinuxQqActionBody,
  LinuxQqAiSuggestBody,
  LinuxQqClipboardBody,
  LinuxQqCreateBody,
  LinuxQqHistoryQuery,
  LinuxQqHistorySyncBody,
  LinuxQqInputBody,
  LinuxQqMetaUpdateBody,
  LinuxQqOpenChatBody,
  LinuxQqSearchBody,
  LinuxQqSendBody,
} from "@shared/api-contract"
import {
  createLinuxQqInstance,
  fetchAiPersonasForHost,
  fetchLinuxQqContacts,
  fetchLinuxQqHistory,
  fetchLinuxQqInstances,
  fetchLinuxQqLogs,
  fetchLinuxQqSessions,
  fetchPiModelsForHost,
  inspectLinuxQqOcr,
  openLinuxQqChat,
  runLinuxQqAction,
  runLinuxQqInput,
  searchLinuxQqContacts,
  sendLinuxQqClipboard,
  sendLinuxQqMessage,
  suggestLinuxQqAiReply,
  syncLinuxQqHistory,
  updateLinuxQqMeta,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const linuxQqKeys = {
  all: ["linux-qq"] as const,
  instances: (hostId?: string) =>
    hostId
      ? (["linux-qq", "host", hostId, "instances"] as const)
      : (["linux-qq", "instances"] as const),
  logs: (name: string) => ["linux-qq", "logs", name] as const,
  ocr: (name: string) => ["linux-qq", "ocr", name] as const,
  sessions: (name: string, hostId?: string) =>
    hostId
      ? (["linux-qq", "host", hostId, "sessions", name] as const)
      : (["linux-qq", "sessions", name] as const),
  contacts: (name: string, hostId?: string) =>
    hostId
      ? (["linux-qq", "host", hostId, "contacts", name] as const)
      : (["linux-qq", "contacts", name] as const),
  history: (
    name: string,
    query: Partial<LinuxQqHistoryQuery>,
    hostId?: string
  ) =>
    hostId
      ? (["linux-qq", "host", hostId, "history", name, query] as const)
      : (["linux-qq", "history", name, query] as const),
  historyAll: (name: string, hostId?: string) =>
    hostId
      ? (["linux-qq", "host", hostId, "history", name] as const)
      : (["linux-qq", "history", name] as const),
  personas: () => ["linux-qq", "ai-personas"] as const,
  models: () => ["linux-qq", "pi-models"] as const,
}

export const useLinuxQqInstances = (hostId?: string) =>
  useQuery({
    queryKey: linuxQqKeys.instances(hostId),
    queryFn: () => fetchLinuxQqInstances(hostId),
    refetchInterval: 10_000,
  })

export const useLinuxQqLogs = (name: string, enabled: boolean) =>
  useQuery({
    queryKey: linuxQqKeys.logs(name),
    queryFn: () => fetchLinuxQqLogs(name, 150),
    enabled,
  })

export const useLinuxQqPersonas = (enabled: boolean) =>
  useQuery({
    queryKey: linuxQqKeys.personas(),
    queryFn: () => fetchAiPersonasForHost(),
    enabled,
    staleTime: 60_000,
  })

export const useLinuxQqModels = (enabled: boolean) =>
  useQuery({
    queryKey: linuxQqKeys.models(),
    queryFn: () => fetchPiModelsForHost(),
    enabled,
    staleTime: 60_000,
  })

export const useCreateLinuxQqInstance = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: LinuxQqCreateBody) => createLinuxQqInstance(body),
    onSuccess: (created) => {
      toast.success(`已创建 ${created.displayName || created.name}`)
      void qc.invalidateQueries({ queryKey: linuxQqKeys.instances() })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useLinuxQqAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ name, action }: { name: string } & LinuxQqActionBody) =>
      runLinuxQqAction(name, { action }),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: linuxQqKeys.instances() })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useUpdateLinuxQqMeta = (name: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: LinuxQqMetaUpdateBody) => updateLinuxQqMeta(name, body),
    onSuccess: () => {
      toast.success("已保存实例设置")
      void qc.invalidateQueries({ queryKey: linuxQqKeys.instances() })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useInspectLinuxQqOcr = (name: string) =>
  useMutation({
    mutationFn: () => inspectLinuxQqOcr(name),
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

export const useSendLinuxQqClipboard = (name: string) =>
  useMutation({
    mutationFn: (body: LinuxQqClipboardBody) =>
      sendLinuxQqClipboard(name, body),
    onSuccess: (res) => {
      toast.success(res.message)
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

export const useRunLinuxQqInput = (name: string) =>
  useMutation({
    mutationFn: (body: LinuxQqInputBody) => runLinuxQqInput(name, body),
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

export const useSuggestLinuxQqAiReply = (name: string) =>
  useMutation({
    mutationFn: (body: LinuxQqAiSuggestBody) =>
      suggestLinuxQqAiReply(name, body),
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

export const useLinuxQqSessions = (
  name: string,
  enabled: boolean,
  hostId?: string
) =>
  useQuery({
    queryKey: linuxQqKeys.sessions(name, hostId),
    queryFn: () => fetchLinuxQqSessions(name, hostId),
    enabled,
    staleTime: 10_000,
  })

export const useLinuxQqContacts = (
  name: string,
  enabled: boolean,
  hostId?: string
) =>
  useQuery({
    queryKey: linuxQqKeys.contacts(name, hostId),
    queryFn: () => fetchLinuxQqContacts(name, hostId),
    enabled,
    staleTime: 60_000,
  })

export const useLinuxQqHistory = (
  name: string,
  query: Partial<LinuxQqHistoryQuery>,
  hostId?: string
) =>
  useQuery({
    queryKey: linuxQqKeys.history(name, query, hostId),
    queryFn: () => fetchLinuxQqHistory(name, query, hostId),
    staleTime: 10_000,
  })

export const useSearchLinuxQqContacts = (name: string, hostId?: string) =>
  useMutation({
    mutationFn: (body: LinuxQqSearchBody) =>
      searchLinuxQqContacts(name, body, hostId),
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

export const useOpenLinuxQqChat = (name: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: LinuxQqOpenChatBody) =>
      openLinuxQqChat(name, body, hostId),
    onSuccess: (res) => {
      if (res.opened) {
        toast.success(`已打开会话：${res.activeChat || res.target || "目标"}`)
      } else {
        toast.error("未在搜索结果中找到匹配会话")
      }
      void qc.invalidateQueries({
        queryKey: linuxQqKeys.sessions(name, hostId),
      })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useSendLinuxQqMessage = (name: string, hostId?: string) =>
  useMutation({
    mutationFn: (body: LinuxQqSendBody) =>
      sendLinuxQqMessage(name, body, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      // 不在发送成功瞬间抢刷新 /sessions，避免与紧随其后的增量同步争抢容器串行锁
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

export const useSyncLinuxQqHistory = (name: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: LinuxQqHistorySyncBody) =>
      syncLinuxQqHistory(name, body, hostId),
    onSuccess: async (res) => {
      const label = res.mode === "backfill" ? "全量滚动同步" : "增量同步"
      toast.success(
        `${label}完成：新增 ${res.inserted} 条，跳过 ${res.skipped} 条（共 ${res.total} 条）`
      )
      await qc.invalidateQueries({
        queryKey: linuxQqKeys.historyAll(name, hostId),
      })
      void qc.invalidateQueries({
        queryKey: linuxQqKeys.sessions(name, hostId),
      })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}
