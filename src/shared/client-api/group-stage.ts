import type {
  GroupStageCompileBody,
  GroupStageLineCreateBody,
  GroupStageLinesReorderBody,
  GroupStageLineUpdateBody,
  GroupStageRunStartBody,
  GroupStageSceneCreateBody,
  GroupStageSceneDetail,
  GroupStageScenesResponse,
  GroupStageSceneUpdateBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const groupStageApi = createDomainClient<"groupStage">()

export const fetchGroupStageScenes =
  async (): Promise<GroupStageScenesResponse> =>
    unwrapResponse<GroupStageScenesResponse>(
      await groupStageApi.api["group-stage"].scenes.$get()
    )

export const createGroupStageScene = async (
  body: GroupStageSceneCreateBody
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes.$post({ json: body })
  )

export const fetchGroupStageScene = async (
  sceneId: string
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].$get({
      param: { sceneId },
    })
  )

export const updateGroupStageScene = async (
  sceneId: string,
  body: GroupStageSceneUpdateBody
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].$put({
      param: { sceneId },
      json: body,
    })
  )

export const deleteGroupStageScene = async (sceneId: string): Promise<void> => {
  await unwrapResponse(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].$delete({
      param: { sceneId },
    })
  )
}

export const compileGroupStageScript = async (
  sceneId: string,
  body: GroupStageCompileBody
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].compile.$post({
      param: { sceneId },
      json: body,
    })
  )

export const addGroupStageLine = async (
  sceneId: string,
  body: GroupStageLineCreateBody
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].lines.$post({
      param: { sceneId },
      json: body,
    })
  )

export const reorderGroupStageLines = async (
  sceneId: string,
  body: GroupStageLinesReorderBody
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].lines.$put({
      param: { sceneId },
      json: body,
    })
  )

export const updateGroupStageLine = async (
  sceneId: string,
  lineId: string,
  body: GroupStageLineUpdateBody
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].lines[
      ":lineId"
    ].$patch({
      param: { sceneId, lineId },
      json: body,
    })
  )

export const deleteGroupStageLine = async (
  sceneId: string,
  lineId: string
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].lines[
      ":lineId"
    ].$delete({
      param: { sceneId, lineId },
    })
  )

export const runGroupStageSingleLine = async (
  sceneId: string,
  lineId: string,
  body: GroupStageRunStartBody = { dryRun: false }
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].lines[
      ":lineId"
    ].run.$post({
      param: { sceneId, lineId },
      json: body,
    })
  )

export const startGroupStageRun = async (
  sceneId: string,
  body: GroupStageRunStartBody = { dryRun: false }
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].run.start.$post({
      param: { sceneId },
      json: body,
    })
  )

export const pauseGroupStageRun = async (
  sceneId: string
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].run.pause.$post({
      param: { sceneId },
    })
  )

export const resumeGroupStageRun = async (
  sceneId: string
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].run.resume.$post({
      param: { sceneId },
    })
  )

export const stopGroupStageRun = async (
  sceneId: string
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].run.stop.$post({
      param: { sceneId },
    })
  )

export const resetGroupStageRun = async (
  sceneId: string
): Promise<GroupStageSceneDetail> =>
  unwrapResponse<GroupStageSceneDetail>(
    await groupStageApi.api["group-stage"].scenes[":sceneId"].run.reset.$post({
      param: { sceneId },
    })
  )
