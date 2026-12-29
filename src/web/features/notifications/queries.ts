import type { NotificationTestBody } from "@shared/api-contract"
import {
  clearNotifications,
  deleteNotification,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  sendTestNotification,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const notificationsKeys = {
  all: ["notifications"] as const,
  list: () => ["notifications", "list"] as const,
}

export const useNotificationsQuery = () =>
  useQuery({
    queryKey: notificationsKeys.list(),
    queryFn: () => fetchNotifications(),
    refetchInterval: 4_000,
    refetchIntervalInBackground: true,
    staleTime: 2_000,
    retry: 0,
  })

export const useMarkNotificationRead = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: notificationsKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useMarkAllNotificationsRead = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: notificationsKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useDeleteNotification = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteNotification(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: notificationsKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useClearNotifications = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (scope: "read" | "all") => clearNotifications(scope),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: notificationsKeys.all })
      toast.success(res.message)
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSendTestNotification = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NotificationTestBody = {}) => sendTestNotification(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: notificationsKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}
