import type {
  GroupStageCompileBody,
  GroupStageLineCreateBody,
  GroupStageLineUpdateBody,
  GroupStageSceneCreateBody,
  GroupStageSceneDetail,
  GroupStageSceneUpdateBody,
} from "@shared/api-contract"
import {
  addGroupStageLine,
  compileGroupStageScript,
  createGroupStageScene,
  deleteGroupStageLine,
  deleteGroupStageScene,
  fetchAiPersonasForHost,
  fetchGroupStageScene,
  fetchGroupStageScenes,
  fetchPiModelsForHost,
  pauseGroupStageRun,
  reorderGroupStageLines,
  resetGroupStageRun,
  resumeGroupStageRun,
  runGroupStageSingleLine,
  startGroupStageRun,
  stopGroupStageRun,
  updateGroupStageLine,
  updateGroupStageScene,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const groupStageKeys = {
  all: ["group-stage"] as const,
  scenes: ["group-stage", "scenes"] as const,
  scene: (sceneId: string) => ["group-stage", "scene", sceneId] as const,
  localPersonas: ["group-stage", "local-personas"] as const,
  localPiModels: ["group-stage", "local-pi-models"] as const,
}

export const useGroupStageScenes = () =>
  useQuery({
    queryKey: groupStageKeys.scenes,
    queryFn: fetchGroupStageScenes,
    staleTime: 5_000,
  })

export const useGroupStageScene = (sceneId: string | null) =>
  useQuery({
    queryKey: groupStageKeys.scene(sceneId ?? ""),
    queryFn: () => fetchGroupStageScene(sceneId ?? ""),
    enabled: Boolean(sceneId),
    staleTime: 1_000,
    refetchInterval: (query) => {
      const status = query.state.data?.run.status
      return status === "running" ? 1_000 : false
    },
  })

export const useGroupStagePersonas = (enabled = true) =>
  useQuery({
    queryKey: groupStageKeys.localPersonas,
    queryFn: () => fetchAiPersonasForHost(LOCAL_HOST_ID),
    enabled,
    staleTime: 15_000,
  })

export const useGroupStagePiModels = (enabled = true) =>
  useQuery({
    queryKey: groupStageKeys.localPiModels,
    queryFn: () => fetchPiModelsForHost(LOCAL_HOST_ID),
    enabled,
    staleTime: 30_000,
  })

const syncDetail = (
  qc: ReturnType<typeof useQueryClient>,
  detail: GroupStageSceneDetail
) => {
  qc.setQueryData(groupStageKeys.scene(detail.scene.id), detail)
  void qc.invalidateQueries({ queryKey: groupStageKeys.scenes })
}

export const useCreateGroupStageScene = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: GroupStageSceneCreateBody) =>
      createGroupStageScene(body),
    onSuccess: (detail) => {
      syncDetail(qc, detail)
      toast.success(`已创建场景「${detail.scene.name}」`)
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useUpdateGroupStageScene = (sceneId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: GroupStageSceneUpdateBody) =>
      updateGroupStageScene(sceneId, body),
    onSuccess: (detail) => syncDetail(qc, detail),
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useDeleteGroupStageScene = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (sceneId: string) => deleteGroupStageScene(sceneId),
    onSuccess: (_res, sceneId) => {
      qc.removeQueries({ queryKey: groupStageKeys.scene(sceneId) })
      void qc.invalidateQueries({ queryKey: groupStageKeys.scenes })
      toast.success("已删除场景")
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useCompileGroupStageScript = (sceneId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: GroupStageCompileBody) =>
      compileGroupStageScript(sceneId, body),
    onSuccess: (detail, vars) => {
      syncDetail(qc, detail)
      toast.success(
        vars.mode === "append"
          ? `已续写，当前共 ${detail.lines.length} 条台词`
          : `已生成 ${detail.lines.length} 条剧本台词`
      )
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAddGroupStageLine = (sceneId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: GroupStageLineCreateBody) =>
      addGroupStageLine(sceneId, body),
    onSuccess: (detail) => syncDetail(qc, detail),
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useUpdateGroupStageLine = (sceneId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      lineId,
      body,
    }: {
      lineId: string
      body: GroupStageLineUpdateBody
    }) => updateGroupStageLine(sceneId, lineId, body),
    onSuccess: (detail) => syncDetail(qc, detail),
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useDeleteGroupStageLine = (sceneId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (lineId: string) => deleteGroupStageLine(sceneId, lineId),
    onSuccess: (detail) => syncDetail(qc, detail),
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useReorderGroupStageLines = (sceneId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (lineIds: string[]) =>
      reorderGroupStageLines(sceneId, { lineIds }),
    onSuccess: (detail) => syncDetail(qc, detail),
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useRunGroupStageSingleLine = (sceneId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ lineId, dryRun }: { lineId: string; dryRun: boolean }) =>
      runGroupStageSingleLine(sceneId, lineId, { dryRun }),
    onSuccess: (detail, vars) => {
      syncDetail(qc, detail)
      toast.success(vars.dryRun ? "预演单句完成" : "单句已发送")
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useGroupStageRunControls = (sceneId: string) => {
  const qc = useQueryClient()
  const onSuccess = (detail: GroupStageSceneDetail) => syncDetail(qc, detail)
  const onError = (err: unknown) => toast.error(describeError(err))

  return {
    start: useMutation({
      mutationFn: (dryRun: boolean) => startGroupStageRun(sceneId, { dryRun }),
      onSuccess,
      onError,
    }),
    pause: useMutation({
      mutationFn: () => pauseGroupStageRun(sceneId),
      onSuccess,
      onError,
    }),
    resume: useMutation({
      mutationFn: () => resumeGroupStageRun(sceneId),
      onSuccess,
      onError,
    }),
    stop: useMutation({
      mutationFn: () => stopGroupStageRun(sceneId),
      onSuccess,
      onError,
    }),
    reset: useMutation({
      mutationFn: () => resetGroupStageRun(sceneId),
      onSuccess,
      onError,
    }),
  }
}
