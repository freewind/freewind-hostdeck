import type {
  AiGroupConsensusCreate,
  AiGroupMemeCreate,
  AiGroupMemeUpdate,
  AiGroupMessageReaction,
  AiGroupPersonaBrainUpdate,
  AiGroupPersonaUpdate,
  AiGroupSendMessage,
  AiGroupSettingsUpdate,
  AiGroupTriggerRound,
} from "@shared/api-contract"
import {
  addAiGroupConsensus,
  analyzeAiGroupMeme,
  clearAiGroupMessages,
  createAiGroupMeme,
  deleteAiGroupConsensus,
  deleteAiGroupMeme,
  deleteAiGroupMessage,
  fetchAiGroupOverview,
  fetchAiGroupPersonaBrain,
  refreshAiGroupPersonaBrain,
  sendAiGroupMessage,
  setAiGroupMessageReaction,
  summarizeAiGroupConsensus,
  triggerAiGroupRound,
  updateAiGroupMeme,
  updateAiGroupPersona,
  updateAiGroupPersonaBrain,
  updateAiGroupSettings,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const aiGroupKeys = {
  all: ["ai-group"] as const,
  overview: () => ["ai-group", "overview"] as const,
  brain: (personaId: string) => ["ai-group", "brain", personaId] as const,
}

export const useAiGroupOverviewQuery = () =>
  useQuery({
    queryKey: aiGroupKeys.overview(),
    queryFn: fetchAiGroupOverview,
    // 生成中或开启自动闲聊时加快轮询，让群友碎发消息自然一条条冒出来。
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data) return false
      if (data.isGenerating) return 2500
      if (data.settings.autoChatEnabled) return 6000
      return 15_000
    },
  })

export const useSendAiGroupMessage = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: AiGroupSendMessage) => sendAiGroupMessage(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useClearAiGroupMessages = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => clearAiGroupMessages(),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useDeleteAiGroupMessage = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (messageId: number) => deleteAiGroupMessage(messageId),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useSetAiGroupMessageReaction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      messageId: number
      reaction: AiGroupMessageReaction["reaction"]
    }) =>
      setAiGroupMessageReaction(params.messageId, {
        reaction: params.reaction,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useTriggerAiGroupRound = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: AiGroupTriggerRound = {}) => triggerAiGroupRound(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useUpdateAiGroupSettings = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: AiGroupSettingsUpdate) => updateAiGroupSettings(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useUpdateAiGroupPersona = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { personaId: string; input: AiGroupPersonaUpdate }) =>
      updateAiGroupPersona(params.personaId, params.input),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useAiGroupPersonaBrainQuery = (
  personaId: string | null,
  enabled: boolean
) =>
  useQuery({
    queryKey: aiGroupKeys.brain(personaId ?? ""),
    queryFn: () => fetchAiGroupPersonaBrain(personaId ?? ""),
    enabled: Boolean(personaId) && enabled,
  })

export const useUpdateAiGroupPersonaBrain = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      personaId: string
      input: AiGroupPersonaBrainUpdate
    }) => updateAiGroupPersonaBrain(params.personaId, params.input),
    onSuccess: (res) => {
      qc.setQueryData(aiGroupKeys.brain(res.personaId), res)
    },
  })
}

export const useRefreshAiGroupPersonaBrain = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (personaId: string) => refreshAiGroupPersonaBrain(personaId),
    onSuccess: (res, personaId) => {
      qc.setQueryData(aiGroupKeys.brain(personaId), {
        personaId,
        fileName: res.fileName,
        content: res.content,
      })
    },
  })
}

export const useAnalyzeAiGroupMeme = () =>
  useMutation({
    mutationFn: analyzeAiGroupMeme,
  })

export const useCreateAiGroupMeme = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: AiGroupMemeCreate) => createAiGroupMeme(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useUpdateAiGroupMeme = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { memeId: string; input: AiGroupMemeUpdate }) =>
      updateAiGroupMeme(params.memeId, params.input),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useDeleteAiGroupMeme = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (memeId: string) => deleteAiGroupMeme(memeId),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useAddAiGroupConsensus = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: AiGroupConsensusCreate) => addAiGroupConsensus(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useDeleteAiGroupConsensus = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (consensusId: number) => deleteAiGroupConsensus(consensusId),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}

export const useSummarizeAiGroupConsensus = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => summarizeAiGroupConsensus(),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiGroupKeys.all }),
  })
}
