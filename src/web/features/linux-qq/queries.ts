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
  instances: () => ["linux-qq", "instances"] as const,
  logs: (name: string) => ["linux-qq", "logs", name] as const,
  ocr: (name: string) => ["linux-qq", "ocr", name] as const,
  sessions: (name: string) => ["linux-qq", "sessions", name] as const,
  history: (name: string, query: Partial<LinuxQqHistoryQuery>) =>
    ["linux-qq", "history", name, query] as const,
  historyAll: (name: string) => ["linux-qq", "history", name] as const,
  personas: () => ["linux-qq", "ai-personas"] as const,
  models: () => ["linux-qq", "pi-models"] as const,
}

export const useLinuxQqInstances = () =>
  useQuery({
    queryKey: linuxQqKeys.instances(),
    queryFn: fetchLinuxQqInstances,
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

export const useLinuxQqSessions = (name: string, enabled: boolean) =>
  useQuery({
    queryKey: linuxQqKeys.sessions(name),
    queryFn: () => fetchLinuxQqSessions(name),
    enabled,
    staleTime: 10_000,
  })

export const useLinuxQqHistory = (
  name: string,
  query: Partial<LinuxQqHistoryQuery>
) =>
  useQuery({
    queryKey: linuxQqKeys.history(name, query),
    queryFn: () => fetchLinuxQqHistory(name, query),
    staleTime: 10_000,
  })

export const useSearchLinuxQqContacts = (name: string) =>
  useMutation({
    mutationFn: (body: LinuxQqSearchBody) => searchLinuxQqContacts(name, body),
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

export const useOpenLinuxQqChat = (name: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: LinuxQqOpenChatBody) => openLinuxQqChat(name, body),
    onSuccess: (res) => {
      if (res.opened) {
        toast.success(`已打开会话：${res.activeChat || res.target || "目标"}`)
      } else {
        toast.error("未在搜索结果中找到匹配会话")
      }
      void qc.invalidateQueries({ queryKey: linuxQqKeys.sessions(name) })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useSendLinuxQqMessage = (name: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: LinuxQqSendBody) => sendLinuxQqMessage(name, body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: linuxQqKeys.sessions(name) })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useSyncLinuxQqHistory = (name: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: LinuxQqHistorySyncBody) =>
      syncLinuxQqHistory(name, body),
    onSuccess: async (res) => {
      const label = res.mode === "backfill" ? "全量滚动同步" : "增量同步"
      toast.success(
        `${label}完成：新增 ${res.inserted} 条，跳过 ${res.skipped} 条（共 ${res.total} 条）`
      )
      await qc.invalidateQueries({ queryKey: linuxQqKeys.historyAll(name) })
      void qc.invalidateQueries({ queryKey: linuxQqKeys.sessions(name) })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}
