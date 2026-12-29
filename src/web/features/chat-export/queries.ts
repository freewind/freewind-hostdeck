import type {
  ChatExportFormat,
  ChatExportMode,
  ChatExportQqScrollBody,
  ChatExportQqSyncBody,
} from "@shared/api-contract"
import {
  cancelChatExportQqJob,
  downloadChatExportQqGroup,
  fetchChatExportQqGroups,
  fetchChatExportQqJobs,
  fetchChatExportQqMessages,
  fetchChatExportQqStatus,
  resetChatExportQqCursor,
  startChatExportQqScroll,
  syncChatExportQq,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const chatExportKeys = {
  all: ["chat-export"] as const,
  qqStatus: () => ["chat-export", "qq", "status"] as const,
  qqGroups: (q?: string) => ["chat-export", "qq", "groups", q ?? ""] as const,
  qqMessages: (params: {
    groupCode: string
    q?: string
    limit: number
    offset: number
    order: "asc" | "desc"
    onlyNew?: boolean
  }) => ["chat-export", "qq", "messages", params] as const,
  qqJobs: () => ["chat-export", "qq", "jobs"] as const,
}

export const useChatExportQqStatus = () =>
  useQuery({
    queryKey: chatExportKeys.qqStatus(),
    queryFn: fetchChatExportQqStatus,
    refetchInterval: (query) => (query.state.data?.activeJob ? 1500 : false),
  })

export const useChatExportQqGroups = (q: string, active: boolean) =>
  useQuery({
    queryKey: chatExportKeys.qqGroups(q),
    queryFn: () => fetchChatExportQqGroups({ q: q || undefined }),
    refetchInterval: active ? 2500 : false,
  })

export const useChatExportQqMessages = (
  params: {
    groupCode: string
    q?: string
    limit: number
    offset: number
    order: "asc" | "desc"
    onlyNew?: boolean
  },
  enabled: boolean,
  active: boolean
) =>
  useQuery({
    queryKey: chatExportKeys.qqMessages(params),
    queryFn: () =>
      fetchChatExportQqMessages(params.groupCode, {
        q: params.q || undefined,
        limit: params.limit,
        offset: params.offset,
        order: params.order,
        onlyNew: params.onlyNew ? "1" : undefined,
      }),
    enabled,
    refetchInterval: active ? 3000 : false,
  })

export const useChatExportQqJobs = (active: boolean) =>
  useQuery({
    queryKey: chatExportKeys.qqJobs(),
    queryFn: fetchChatExportQqJobs,
    refetchInterval: active ? 1500 : false,
  })

export const useChatExportQqMutations = () => {
  const qc = useQueryClient()

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: chatExportKeys.all })
  }

  const sync = useMutation({
    mutationFn: (body: ChatExportQqSyncBody) => syncChatExportQq(body),
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const startScroll = useMutation({
    mutationFn: ({
      groupCode,
      body,
    }: {
      groupCode: string
      body: Partial<ChatExportQqScrollBody>
    }) => startChatExportQqScroll(groupCode, body),
    onSuccess: (job) => {
      toast.success(
        `已启动${job.mode === "incremental" ? "增量追新" : "全量滚动"}：${job.groupName}`
      )
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const cancelJob = useMutation({
    mutationFn: (id: string) => cancelChatExportQqJob(id),
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const resetCursor = useMutation({
    mutationFn: (groupCode: string) => resetChatExportQqCursor(groupCode),
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const downloadExport = useMutation({
    mutationFn: ({
      groupCode,
      format,
      mode,
      q,
    }: {
      groupCode: string
      format: ChatExportFormat
      mode: ChatExportMode
      q?: string
    }) => downloadChatExportQqGroup(groupCode, format, { mode, q }),
    onSuccess: (res, vars) => {
      const modeLabel = vars.mode === "incremental" ? "增量导出" : "全量导出"
      const cursorNote = res.cursorUpdated
        ? "，已更新导出游标"
        : "（筛选导出未更新游标）"
      toast.success(
        `${modeLabel}完成：${res.exportedCount} 条 → ${res.filename}${cursorNote}`
      )
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  return { sync, startScroll, cancelJob, resetCursor, downloadExport }
}
