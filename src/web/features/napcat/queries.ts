import type {
  NapcatAiReplyBody,
  NapcatMessagesQuery,
  NapcatOnlineStatusCode,
  NapcatSendMessageBody,
  NapcatSettingsUpdateBody,
  NapcatUpdateProfileBody,
} from "@shared/api-contract"
import {
  enableNapcatAutoLogin,
  fetchAiPersonasForHost,
  fetchNapcatContacts,
  fetchNapcatGroupInfo,
  fetchNapcatGroupMembers,
  fetchNapcatInstances,
  fetchNapcatMessages,
  fetchNapcatProfile,
  fetchNapcatSettings,
  fetchNapcatStatus,
  fetchPiModelsForHost,
  generateNapcatAiReply,
  kickNapcatGroupMember,
  leaveNapcatGroup,
  recallNapcatMessage,
  sendNapcatGroupNotice,
  sendNapcatMessage,
  setNapcatFriendRemark,
  setNapcatGroupAdmin,
  setNapcatGroupBan,
  setNapcatGroupCard,
  setNapcatGroupName,
  setNapcatGroupWholeBan,
  setNapcatOnlineStatus,
  updateNapcatAvatar,
  updateNapcatProfile,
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
  profile: (instance: string, userId = "self", hostId?: string) =>
    [
      "napcat",
      ...hostScope(hostId),
      "instance",
      instance,
      "profile",
      userId,
    ] as const,
  groupInfo: (instance: string, groupId: string, hostId?: string) =>
    [
      "napcat",
      ...hostScope(hostId),
      "instance",
      instance,
      "group",
      groupId,
      "info",
    ] as const,
  groupMembers: (instance: string, groupId: string, hostId?: string) =>
    [
      "napcat",
      ...hostScope(hostId),
      "instance",
      instance,
      "group",
      groupId,
      "members",
    ] as const,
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

export const useNapcatProfile = (
  instance: string,
  userId?: string,
  enabled = true,
  hostId?: string
) =>
  useQuery({
    queryKey: napcatKeys.profile(instance, userId || "self", hostId),
    queryFn: () => fetchNapcatProfile(userId, instance, hostId),
    enabled,
    staleTime: 15_000,
  })

export const useNapcatGroupInfo = (
  instance: string,
  groupId: string,
  enabled = true,
  hostId?: string
) =>
  useQuery({
    queryKey: napcatKeys.groupInfo(instance, groupId, hostId),
    queryFn: () => fetchNapcatGroupInfo(groupId, instance, hostId),
    enabled: enabled && /^\d+$/.test(groupId),
    staleTime: 10_000,
  })

export const useNapcatGroupMembers = (
  instance: string,
  groupId: string,
  enabled = true,
  hostId?: string
) =>
  useQuery({
    queryKey: napcatKeys.groupMembers(instance, groupId, hostId),
    queryFn: () => fetchNapcatGroupMembers(groupId, instance, hostId),
    enabled: enabled && /^\d+$/.test(groupId),
    staleTime: 15_000,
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

export const useRecallNapcatMessage = (instance: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { messageId: string; type: string; targetId: string }) =>
      recallNapcatMessage(vars.messageId, instance, hostId),
    onSuccess: (res, vars) => {
      toast.success(res.message)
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

export const useUpdateNapcatProfile = (instance: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NapcatUpdateProfileBody) =>
      updateNapcatProfile(body, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.status(instance, hostId),
      })
      void qc.invalidateQueries({
        queryKey: napcatKeys.profile(instance, "self", hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useUpdateNapcatAvatar = (instance: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (file: string) => updateNapcatAvatar(file, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.status(instance, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSetNapcatOnlineStatus = (instance: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (status: NapcatOnlineStatusCode) =>
      setNapcatOnlineStatus(status, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.status(instance, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSetNapcatFriendRemark = (instance: string, hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { userId: string; remark: string }) =>
      setNapcatFriendRemark(vars.userId, vars.remark, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.contacts(instance, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSetNapcatGroupName = (
  instance: string,
  groupId: string,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (groupName: string) =>
      setNapcatGroupName(groupId, groupName, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.groupInfo(instance, groupId, hostId),
      })
      void qc.invalidateQueries({
        queryKey: napcatKeys.contacts(instance, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSetNapcatGroupWholeBan = (
  instance: string,
  groupId: string,
  hostId?: string
) =>
  useMutation({
    mutationFn: (enable: boolean) =>
      setNapcatGroupWholeBan(groupId, enable, instance, hostId),
    onSuccess: (res) => toast.success(res.message),
    onError: (err) => toast.error(describeError(err)),
  })

export const useSendNapcatGroupNotice = (
  instance: string,
  groupId: string,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (content: string) =>
      sendNapcatGroupNotice(groupId, content, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.groupInfo(instance, groupId, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useLeaveNapcatGroup = (
  instance: string,
  groupId: string,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (isDismiss: boolean) =>
      leaveNapcatGroup(groupId, isDismiss, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.contacts(instance, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSetNapcatGroupCard = (
  instance: string,
  groupId: string,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { userId: string; card: string }) =>
      setNapcatGroupCard(groupId, vars.userId, vars.card, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.groupMembers(instance, groupId, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSetNapcatGroupBan = (
  instance: string,
  groupId: string,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { userId: string; duration: number }) =>
      setNapcatGroupBan(groupId, vars.userId, vars.duration, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.groupMembers(instance, groupId, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSetNapcatGroupAdmin = (
  instance: string,
  groupId: string,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { userId: string; enable: boolean }) =>
      setNapcatGroupAdmin(groupId, vars.userId, vars.enable, instance, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.groupMembers(instance, groupId, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useKickNapcatGroupMember = (
  instance: string,
  groupId: string,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { userId: string; rejectAddRequest: boolean }) =>
      kickNapcatGroupMember(
        groupId,
        vars.userId,
        vars.rejectAddRequest,
        instance,
        hostId
      ),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: napcatKeys.groupMembers(instance, groupId, hostId),
      })
      void qc.invalidateQueries({
        queryKey: napcatKeys.groupInfo(instance, groupId, hostId),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}
