import type {
  ActionResponse,
  CleanupExecuteBody,
  CleanupExecuteResult,
  CleanupRevealBody,
  CleanupScanMode,
  CleanupScanResponse,
  CleanupSizesBody,
  CleanupSizesResponse,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const cleanupApi = createDomainClient<"cleanup">()

export const fetchCleanupScan = async (
  mode: CleanupScanMode = "index"
): Promise<CleanupScanResponse> =>
  unwrapResponse<CleanupScanResponse>(
    await cleanupApi.api.cleanup.scan.$get({
      query: { mode },
    })
  )

export const fetchCleanupSizes = async (
  body: CleanupSizesBody
): Promise<CleanupSizesResponse> =>
  unwrapResponse<CleanupSizesResponse>(
    await cleanupApi.api.cleanup.sizes.$post({ json: body })
  )

export const executeCleanup = (
  requestId: string,
  body: CleanupExecuteBody
): Promise<Execution<CleanupExecuteResult>> =>
  runExecution<CleanupExecuteResult>(() =>
    cleanupApi.api.cleanup.execute.$post({
      header: taskRequestHeaders(requestId),
      json: body,
    })
  )

export const revealCleanupEntry = async (
  body: CleanupRevealBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await cleanupApi.api.cleanup.reveal.$post({ json: body })
  )
