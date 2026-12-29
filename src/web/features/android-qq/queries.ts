import type {
  AndroidQqActionBody,
  AndroidQqOpenBody,
  AndroidQqSendBody,
} from "@shared/api-contract"
import {
  fetchAndroidQqChats,
  fetchAndroidQqGroups,
  fetchAndroidQqMessages,
  fetchAndroidQqStatus,
  openAndroidQqChat,
  runAndroidQqAction,
  sendAndroidQqMessage,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const androidQqKeys = {
  all: ["android-qq"] as const,
  status: (serial?: string) => ["android-qq", "status", serial ?? ""] as const,
  chats: (serial?: string) => ["android-qq", "chats", serial ?? ""] as const,
  groups: (serial?: string, scrolls = 2) =>
    ["android-qq", "groups", serial ?? "", scrolls] as const,
  messages: (serial?: string) =>
    ["android-qq", "messages", serial ?? ""] as const,
}

export const useAndroidQqStatus = (serial?: string) =>
  useQuery({
    queryKey: androidQqKeys.status(serial),
    queryFn: () => fetchAndroidQqStatus(serial),
    staleTime: 3_000,
    retry: 0,
  })

export const useAndroidQqChats = (serial?: string, enabled = false) =>
  useQuery({
    queryKey: androidQqKeys.chats(serial),
    queryFn: () => fetchAndroidQqChats(serial),
    enabled,
    staleTime: 5_000,
    retry: 0,
  })

export const useAndroidQqGroups = (
  serial?: string,
  scrolls = 2,
  enabled = false
) =>
  useQuery({
    queryKey: androidQqKeys.groups(serial, scrolls),
    queryFn: () => fetchAndroidQqGroups({ serial, scrolls }),
    enabled,
    staleTime: 10_000,
    retry: 0,
  })

export const useAndroidQqMessages = (serial?: string, enabled = false) =>
  useQuery({
    queryKey: androidQqKeys.messages(serial),
    queryFn: () => fetchAndroidQqMessages({ serial }),
    enabled,
    staleTime: 2_000,
    retry: 0,
  })

export const useOpenAndroidQqChat = (serial?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidQqOpenBody) => openAndroidQqChat(body),
    onSuccess: (data) => {
      qc.setQueryData(androidQqKeys.messages(serial), data)
      void qc.invalidateQueries({ queryKey: androidQqKeys.status(serial) })
      toast.success(`已打开：${data.chatTitle ?? "会话"}`)
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useLoadOlderAndroidQqMessages = (serial?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => fetchAndroidQqMessages({ serial, scrollUp: true }),
    onSuccess: (data) => {
      qc.setQueryData(androidQqKeys.messages(serial), data)
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSendAndroidQqMessage = (serial?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidQqSendBody) => sendAndroidQqMessage(body),
    onSuccess: (data) => {
      qc.setQueryData(androidQqKeys.messages(serial), data)
      toast.success("已通过手机 QQ 发送")
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useRunAndroidQqAction = (serial?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidQqActionBody) => runAndroidQqAction(body),
    onSuccess: (status) => {
      qc.setQueryData(androidQqKeys.status(serial), status)
      if (status.screen === "chat") {
        void qc.invalidateQueries({ queryKey: androidQqKeys.messages(serial) })
      }
    },
    onError: (err) => toast.error(describeError(err)),
  })
}
