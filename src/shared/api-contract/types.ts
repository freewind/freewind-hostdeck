import type { z } from "zod"
import type {
  ActionResponseSchema,
  ApiErrorSchema,
  KillProcessesBodySchema,
  KillProcessesResponseSchema,
  TaskAcceptedSchema,
} from "./schemas/common"
import type {
  DirectoryResponseSchema,
  FileBatchResultSchema,
  FileContentResponseSchema,
  FileEntrySchema,
  FileSearchMatchSchema,
  FileSearchQuerySchema,
  FileSearchResponseSchema,
  TrashedEntrySchema,
  UploadResponseSchema,
} from "./schemas/files"
import type {
  FsIndexBrowseKindSchema,
  FsIndexBrowseModeSchema,
  FsIndexBrowseNodeSchema,
  FsIndexBrowseQuerySchema,
  FsIndexBrowseResponseSchema,
  FsIndexCancelResultSchema,
  FsIndexCleanResultSchema,
  FsIndexMountDecisionBodySchema,
  FsIndexMountDecisionResultSchema,
  FsIndexMountDecisionSchema,
  FsIndexMountInfoSchema,
  FsIndexMountPreviewItemSchema,
  FsIndexMountPreviewQuerySchema,
  FsIndexMountPreviewResponseSchema,
  FsIndexMountsResponseSchema,
  FsIndexPruneResultSchema,
  FsIndexRebuildBodySchema,
  FsIndexRebuildResultSchema,
  FsIndexRebuildScopeSchema,
  FsIndexSearchBodySchema,
  FsIndexSearchItemSchema,
  FsIndexSearchResultSchema,
  FsIndexSettingsSchema,
  FsIndexSkippedPathSchema,
  FsIndexSortBySchema,
  FsIndexSortOrderSchema,
  FsIndexStatusSchema,
} from "./schemas/fs-index"
import type {
  TaskListQuerySchema,
  TaskListResponseSchema,
  TaskProgressSchema,
  TaskStatusSchema,
} from "./schemas/tasks"

import type {
  TrafficAppSchema,
  TrafficAppTargetSchema,
  TrafficLiveResponseSchema,
  TrafficTargetSchema,
  TrafficTargetSourceSchema,
  TrafficTotalsSchema,
} from "./schemas/traffic"

export type TrafficTargetSource = z.infer<typeof TrafficTargetSourceSchema>
export type TrafficAppTarget = z.infer<typeof TrafficAppTargetSchema>
export type TrafficApp = z.infer<typeof TrafficAppSchema>
export type TrafficTarget = z.infer<typeof TrafficTargetSchema>
export type TrafficTotals = z.infer<typeof TrafficTotalsSchema>
export type TrafficLiveResponse = z.infer<typeof TrafficLiveResponseSchema>

import type {
  FlClashAvailabilitySchema,
  FlClashAvailabilityStateSchema,
  FlClashBuilderImportResponseSchema,
  FlClashBuilderOverviewSchema,
  FlClashClientKindSchema,
  FlClashConnectionSchema,
  FlClashConnectionsResponseSchema,
  FlClashEffectiveGroupSchema,
  FlClashEffectiveRuleSchema,
  FlClashGeoipSchema,
  FlClashGeositeCategorySchema,
  FlClashGeositeSchema,
  FlClashLanSubscriptionSchema,
  FlClashMmdbSchema,
  FlClashModeSchema,
  FlClashProfileApplyResponseSchema,
  FlClashProfilePreviewSchema,
  FlClashProfileRuleBindingSchema,
  FlClashProfileSchema,
  FlClashProviderFileSchema,
  FlClashProviderNodeSchema,
  FlClashProviderSchema,
  FlClashProvidersResponseSchema,
  FlClashProviderUpdateResultSchema,
  FlClashProxiesResponseSchema,
  FlClashProxyGroupSchema,
  FlClashProxyGroupTypeSchema,
  FlClashProxySchema,
  FlClashRoutingResponseSchema,
  FlClashRuleEntrySchema,
  FlClashRuleSetSchema,
  FlClashRuleSetsResponseSchema,
  FlClashRuleTypeSchema,
  FlClashRuntimeConfigSchema,
  FlClashStatusSchema,
  FlClashSubscriptionInfoSchema,
  FlClashSubscriptionSchema,
  ImportFlClashRuleSetBodySchema,
  ImportFlClashRuleSetResponseSchema,
  SelectFlClashProxyBodySchema,
  SetFlClashModeBodySchema,
  TestFlClashProxyDelayBodySchema,
  TestFlClashProxyDelayResponseSchema,
  UnpinFlClashProxyBodySchema,
  UpdateFlClashLanSubscriptionBodySchema,
  UpdateFlClashProvidersBodySchema,
  UpdateFlClashProvidersResponseSchema,
  UpsertFlClashProfileBodySchema,
  UpsertFlClashProxyGroupBodySchema,
  UpsertFlClashRuleSetBodySchema,
  UpsertFlClashSubscriptionBodySchema,
} from "./schemas/flclash"

export type FlClashAvailabilityState = z.infer<
  typeof FlClashAvailabilityStateSchema
>
export type FlClashAvailability = z.infer<typeof FlClashAvailabilitySchema>
export type FlClashClientKind = z.infer<typeof FlClashClientKindSchema>
export type FlClashMode = z.infer<typeof FlClashModeSchema>
export type FlClashStatus = z.infer<typeof FlClashStatusSchema>
export type FlClashProxy = z.infer<typeof FlClashProxySchema>
export type FlClashProxiesResponse = z.infer<
  typeof FlClashProxiesResponseSchema
>
export type SetFlClashModeBody = z.infer<typeof SetFlClashModeBodySchema>
export type SelectFlClashProxyBody = z.infer<
  typeof SelectFlClashProxyBodySchema
>
export type UnpinFlClashProxyBody = z.infer<typeof UnpinFlClashProxyBodySchema>
export type TestFlClashProxyDelayBody = z.input<
  typeof TestFlClashProxyDelayBodySchema
>
export type TestFlClashProxyDelayResponse = z.infer<
  typeof TestFlClashProxyDelayResponseSchema
>
export type FlClashConnection = z.infer<typeof FlClashConnectionSchema>
export type FlClashConnectionsResponse = z.infer<
  typeof FlClashConnectionsResponseSchema
>
export type FlClashProviderNode = z.infer<typeof FlClashProviderNodeSchema>
export type FlClashSubscriptionInfo = z.infer<
  typeof FlClashSubscriptionInfoSchema
>
export type FlClashProvider = z.infer<typeof FlClashProviderSchema>
export type FlClashProvidersResponse = z.infer<
  typeof FlClashProvidersResponseSchema
>
export type UpdateFlClashProvidersBody = z.input<
  typeof UpdateFlClashProvidersBodySchema
>
export type FlClashProviderUpdateResult = z.infer<
  typeof FlClashProviderUpdateResultSchema
>
export type UpdateFlClashProvidersResponse = z.infer<
  typeof UpdateFlClashProvidersResponseSchema
>
export type FlClashProviderFile = z.infer<typeof FlClashProviderFileSchema>
export type FlClashEffectiveGroup = z.infer<typeof FlClashEffectiveGroupSchema>
export type FlClashEffectiveRule = z.infer<typeof FlClashEffectiveRuleSchema>
export type FlClashRoutingResponse = z.infer<
  typeof FlClashRoutingResponseSchema
>
export type FlClashRuntimeConfig = z.infer<typeof FlClashRuntimeConfigSchema>
export type FlClashRuleType = z.infer<typeof FlClashRuleTypeSchema>
export type FlClashRuleEntry = z.infer<typeof FlClashRuleEntrySchema>
export type FlClashRuleSet = z.infer<typeof FlClashRuleSetSchema>
export type FlClashRuleSetsResponse = z.infer<
  typeof FlClashRuleSetsResponseSchema
>
export type UpsertFlClashRuleSetBody = z.input<
  typeof UpsertFlClashRuleSetBodySchema
>
export type ImportFlClashRuleSetBody = z.input<
  typeof ImportFlClashRuleSetBodySchema
>
export type ImportFlClashRuleSetResponse = z.infer<
  typeof ImportFlClashRuleSetResponseSchema
>
export type FlClashGeosite = z.infer<typeof FlClashGeositeSchema>
export type FlClashGeoip = z.infer<typeof FlClashGeoipSchema>
export type FlClashMmdb = z.infer<typeof FlClashMmdbSchema>
export type FlClashLanSubscription = z.infer<
  typeof FlClashLanSubscriptionSchema
>
export type UpdateFlClashLanSubscriptionBody = z.input<
  typeof UpdateFlClashLanSubscriptionBodySchema
>
export type FlClashGeositeCategory = z.infer<
  typeof FlClashGeositeCategorySchema
>
export type FlClashSubscription = z.infer<typeof FlClashSubscriptionSchema>
export type UpsertFlClashSubscriptionBody = z.input<
  typeof UpsertFlClashSubscriptionBodySchema
>
export type FlClashProxyGroupType = z.infer<typeof FlClashProxyGroupTypeSchema>
export type FlClashProxyGroup = z.infer<typeof FlClashProxyGroupSchema>
export type UpsertFlClashProxyGroupBody = z.input<
  typeof UpsertFlClashProxyGroupBodySchema
>
export type FlClashProfileRuleBinding = z.infer<
  typeof FlClashProfileRuleBindingSchema
>
export type FlClashProfile = z.infer<typeof FlClashProfileSchema>
export type UpsertFlClashProfileBody = z.input<
  typeof UpsertFlClashProfileBodySchema
>
export type FlClashBuilderOverview = z.infer<
  typeof FlClashBuilderOverviewSchema
>
export type FlClashBuilderImportResponse = z.infer<
  typeof FlClashBuilderImportResponseSchema
>
export type FlClashProfilePreview = z.infer<typeof FlClashProfilePreviewSchema>
export type FlClashProfileApplyResponse = z.infer<
  typeof FlClashProfileApplyResponseSchema
>

export type KillProcessesBody = z.infer<typeof KillProcessesBodySchema>
export type KillProcessesResponse = z.infer<typeof KillProcessesResponseSchema>

import type {
  SelfInspectDatabaseSchema,
  SelfInspectDatabaseTableSchema,
  SelfInspectDirectorySchema,
  SelfInspectLogduckEntrySchema,
  SelfInspectLogduckInstanceSchema,
  SelfInspectLogduckQuerySchema,
  SelfInspectLogduckSchema,
  SelfInspectLogduckStatSchema,
  SelfInspectOverviewSchema,
  SelfInspectRuntimeSchema,
} from "./schemas/self-inspect"

export type SelfInspectDatabaseTable = z.infer<
  typeof SelfInspectDatabaseTableSchema
>
export type SelfInspectDatabase = z.infer<typeof SelfInspectDatabaseSchema>
export type SelfInspectDirectory = z.infer<typeof SelfInspectDirectorySchema>
export type SelfInspectRuntime = z.infer<typeof SelfInspectRuntimeSchema>
export type SelfInspectOverview = z.infer<typeof SelfInspectOverviewSchema>
export type SelfInspectLogduckQuery = z.input<
  typeof SelfInspectLogduckQuerySchema
>
export type SelfInspectLogduckInstance = z.infer<
  typeof SelfInspectLogduckInstanceSchema
>
export type SelfInspectLogduckEntry = z.infer<
  typeof SelfInspectLogduckEntrySchema
>
export type SelfInspectLogduckStat = z.infer<
  typeof SelfInspectLogduckStatSchema
>
export type SelfInspectLogduck = z.infer<typeof SelfInspectLogduckSchema>

export type ApiError = z.infer<typeof ApiErrorSchema>
export type ActionResponse = z.infer<typeof ActionResponseSchema>
export type TaskAccepted = z.infer<typeof TaskAcceptedSchema>
export type TaskProgress = z.infer<typeof TaskProgressSchema>
export type TaskStatus = z.infer<typeof TaskStatusSchema>
export type TaskListQuery = z.infer<typeof TaskListQuerySchema>
/** 请求侧的入参类型：带默认值的字段在这里是可选的。 */
export type TaskListQueryInput = z.input<typeof TaskListQuerySchema>
export type TaskListResponse = z.infer<typeof TaskListResponseSchema>
export type TrashedEntry = z.infer<typeof TrashedEntrySchema>
export type FileBatchResult = z.infer<typeof FileBatchResultSchema>
/** 任务记录与种类只在 schemas/tasks.ts 定义一份，这里只转发。 */
export type { TaskKind, TaskRecord } from "./schemas/tasks"
export type FileEntry = z.infer<typeof FileEntrySchema>
export type FileSearchQuery = z.infer<typeof FileSearchQuerySchema>
export type FileSearchMatch = z.infer<typeof FileSearchMatchSchema>
export type FileSearchResponse = z.infer<typeof FileSearchResponseSchema>
export type DirectoryResponse = z.infer<typeof DirectoryResponseSchema>
export type FileContentResponse = z.infer<typeof FileContentResponseSchema>
export type UploadResponse = z.infer<typeof UploadResponseSchema>
export type FsIndexSkippedPath = z.infer<typeof FsIndexSkippedPathSchema>
export type FsIndexStatus = z.infer<typeof FsIndexStatusSchema>
export type FsIndexRebuildScope = z.infer<typeof FsIndexRebuildScopeSchema>
export type FsIndexRebuildBody = z.input<typeof FsIndexRebuildBodySchema>
export type FsIndexRebuildResult = z.infer<typeof FsIndexRebuildResultSchema>
export type FsIndexCleanResult = z.infer<typeof FsIndexCleanResultSchema>
export type FsIndexBrowseMode = z.infer<typeof FsIndexBrowseModeSchema>
export type FsIndexBrowseKind = z.infer<typeof FsIndexBrowseKindSchema>
export type FsIndexSortBy = z.infer<typeof FsIndexSortBySchema>
export type FsIndexSortOrder = z.infer<typeof FsIndexSortOrderSchema>
export type FsIndexBrowseQuery = z.infer<typeof FsIndexBrowseQuerySchema>
export type FsIndexBrowseNode = z.infer<typeof FsIndexBrowseNodeSchema>
export type FsIndexBrowseResponse = z.infer<typeof FsIndexBrowseResponseSchema>
export type FsIndexSettings = z.infer<typeof FsIndexSettingsSchema>
export type FsIndexSearchBody = z.input<typeof FsIndexSearchBodySchema>
export type FsIndexSearchItem = z.infer<typeof FsIndexSearchItemSchema>
export type FsIndexSearchResult = z.infer<typeof FsIndexSearchResultSchema>
export type FsIndexMountDecision = z.infer<typeof FsIndexMountDecisionSchema>
export type FsIndexMountInfo = z.infer<typeof FsIndexMountInfoSchema>
export type FsIndexMountsResponse = z.infer<typeof FsIndexMountsResponseSchema>
export type FsIndexMountDecisionBody = z.input<
  typeof FsIndexMountDecisionBodySchema
>
export type FsIndexMountDecisionResult = z.infer<
  typeof FsIndexMountDecisionResultSchema
>
export type FsIndexMountPreviewQuery = z.input<
  typeof FsIndexMountPreviewQuerySchema
>
export type FsIndexMountPreviewItem = z.infer<
  typeof FsIndexMountPreviewItemSchema
>
export type FsIndexMountPreviewResponse = z.infer<
  typeof FsIndexMountPreviewResponseSchema
>
export type FsIndexPruneResult = z.infer<typeof FsIndexPruneResultSchema>
export type FsIndexCancelResult = z.infer<typeof FsIndexCancelResultSchema>

import type {
  CpuInfoSchema,
  DashboardOverviewSchema,
  DiskVolumeSchema,
  MachineOverviewSchema,
  MemoryInfoSchema,
  MemoryPressureLevelSchema,
  NetworkInfoSchema,
  PortInfoSchema,
  PortsResponseSchema,
  ProcessesResponseSchema,
  ProcessInfoSchema,
  SystemInfoSchema,
} from "./schemas/dashboard"

export type SystemInfo = z.infer<typeof SystemInfoSchema>
export type CpuInfo = z.infer<typeof CpuInfoSchema>
export type MemoryPressureLevel = z.infer<typeof MemoryPressureLevelSchema>
export type MemoryInfo = z.infer<typeof MemoryInfoSchema>
export type DiskVolume = z.infer<typeof DiskVolumeSchema>
export type NetworkInfo = z.infer<typeof NetworkInfoSchema>
export type MachineOverview = z.infer<typeof MachineOverviewSchema>
export type DashboardOverview = z.infer<typeof DashboardOverviewSchema>
export type ProcessInfo = z.infer<typeof ProcessInfoSchema>
export type PortInfo = z.infer<typeof PortInfoSchema>
export type ProcessesResponse = z.infer<typeof ProcessesResponseSchema>
export type PortsResponse = z.infer<typeof PortsResponseSchema>

import type {
  KillPortProcessesBodySchema,
  KillPortProcessesResponseSchema,
  KillPortProcessResultSchema,
  PortBindingSchema,
  PortBindingsResponseSchema,
} from "./schemas/ports"

export type PortBinding = z.infer<typeof PortBindingSchema>
export type PortBindingsResponse = z.infer<typeof PortBindingsResponseSchema>
export type KillPortProcessesBody = z.infer<typeof KillPortProcessesBodySchema>
export type KillPortProcessResult = z.infer<typeof KillPortProcessResultSchema>
export type KillPortProcessesResponse = z.infer<
  typeof KillPortProcessesResponseSchema
>

import type { HardwareOverviewSchema } from "./schemas/hardware"

export type HardwareOverview = z.infer<typeof HardwareOverviewSchema>

import type {
  AiAssistantExecutionResponseSchema,
  AiAssistantExecutionSchema,
  AiAssistantHistoryMessageSchema,
  AiAssistantSessionListSchema,
  AiAssistantSessionSchema,
  AiAssistantSettingsMutationSchema,
  AiAssistantSettingsResponseSchema,
  AiAssistantSettingsSchema,
} from "./schemas/ai-assistant"
import type {
  PiBenchmarkDeleteSchema,
  PiBenchmarkErrorSchema,
  PiBenchmarkListSchema,
  PiBenchmarkRequestSchema,
  PiBenchmarkResultSchema,
  PiBenchmarkStartSchema,
  PiBenchmarkTaskPayloadSchema,
  PiDecisionsConfigMutationSchema,
  PiDecisionsConfigResponseSchema,
  PiDecisionsQuestionSchema,
  PiDecisionsTestRequestSchema,
  PiDecisionsTestResponseSchema,
  PiModelSchema,
  PiModelsResponseSchema,
  PiProviderInputSchema,
  PiProviderSchema,
  PiSettingsDocumentSchema,
  PiSettingsMutationSchema,
  PiSettingsResponseSchema,
} from "./schemas/pi"
import type {
  ProcessEntrySchema,
  ProcessKindSchema,
  ProcessListResponseSchema,
  ProcessStateSchema,
} from "./schemas/processes"

export type PiModel = z.infer<typeof PiModelSchema>
export type PiBenchmarkRequest = z.input<typeof PiBenchmarkRequestSchema>
export type PiBenchmarkTaskPayload = z.infer<
  typeof PiBenchmarkTaskPayloadSchema
>
export type PiBenchmarkResult = z.infer<typeof PiBenchmarkResultSchema>
export type PiBenchmarkStart = z.infer<typeof PiBenchmarkStartSchema>
export type PiBenchmarkList = z.infer<typeof PiBenchmarkListSchema>
export type PiBenchmarkDelete = z.infer<typeof PiBenchmarkDeleteSchema>
export type PiBenchmarkError = z.infer<typeof PiBenchmarkErrorSchema>
export type PiProvider = z.infer<typeof PiProviderSchema>
export type PiProviderInput = z.infer<typeof PiProviderInputSchema>
export type PiModelsResponse = z.infer<typeof PiModelsResponseSchema>
export type PiSettingsResponse = z.infer<typeof PiSettingsResponseSchema>
export type PiSettingsDocument = z.infer<typeof PiSettingsDocumentSchema>
export type PiSettingsInput = z.input<typeof PiSettingsMutationSchema>
export type PiDecisionsQuestion = z.infer<typeof PiDecisionsQuestionSchema>
export type PiDecisionsConfigResponse = z.infer<
  typeof PiDecisionsConfigResponseSchema
>
export type PiDecisionsConfigMutation = z.input<
  typeof PiDecisionsConfigMutationSchema
>
export type PiDecisionsTestRequest = z.input<
  typeof PiDecisionsTestRequestSchema
>
export type PiDecisionsTestResponse = z.infer<
  typeof PiDecisionsTestResponseSchema
>
export type AiAssistantSettingsResponse = z.infer<
  typeof AiAssistantSettingsResponseSchema
>
export type AiAssistantSettingsInput = z.input<
  typeof AiAssistantSettingsMutationSchema
>
export type AiAssistantSessionList = z.infer<
  typeof AiAssistantSessionListSchema
>
export type AiAssistantSettingsDocument = z.infer<
  typeof AiAssistantSettingsSchema
>
export type AiAssistantSessionSummary = z.infer<typeof AiAssistantSessionSchema>
export type AiAssistantExecution = z.infer<typeof AiAssistantExecutionSchema>
export type AiAssistantExecutionResponse = z.infer<
  typeof AiAssistantExecutionResponseSchema
>
export type AiAssistantHistoryMessage = z.infer<
  typeof AiAssistantHistoryMessageSchema
>

export type ProcessEntry = z.infer<typeof ProcessEntrySchema>
export type ProcessState = z.infer<typeof ProcessStateSchema>
export type ProcessKind = z.infer<typeof ProcessKindSchema>
export type ProcessListResponse = z.infer<typeof ProcessListResponseSchema>

import type {
  ServiceDomainSchema,
  ServiceEnabledBodySchema,
  ServiceLogStreamSchema,
  ServiceLogsQuerySchema,
  ServiceLogsResponseSchema,
  ServiceStateSchema,
  ServicesResponseSchema,
  ServiceTargetBodySchema,
  ServiceTargetQuerySchema,
  SystemServiceSchema,
} from "./schemas/system-services"

export type SystemService = z.infer<typeof SystemServiceSchema>
export type ServiceDomain = z.infer<typeof ServiceDomainSchema>
export type ServiceState = z.infer<typeof ServiceStateSchema>
export type ServicesResponse = z.infer<typeof ServicesResponseSchema>
export type ServiceTargetBody = z.infer<typeof ServiceTargetBodySchema>
export type ServiceTargetQuery = z.infer<typeof ServiceTargetQuerySchema>
export type ServiceEnabledBody = z.infer<typeof ServiceEnabledBodySchema>
export type ServiceLogStream = z.infer<typeof ServiceLogStreamSchema>
export type ServiceLogsQuery = z.input<typeof ServiceLogsQuerySchema>
export type ServiceLogsResponse = z.infer<typeof ServiceLogsResponseSchema>

import type {
  FrpConfigInputSchema,
  FrpConfigSchema,
  FrpProbeBodySchema,
  FrpProbeSchema,
  FrpProxySchema,
  FrpProxyTypeSchema,
  FrpServerSchema,
  FrpServiceActionSchema,
} from "./schemas/frp"

export type FrpProxyType = z.infer<typeof FrpProxyTypeSchema>
export type FrpProxy = z.infer<typeof FrpProxySchema>
export type FrpServer = z.infer<typeof FrpServerSchema>
export type FrpConfig = z.infer<typeof FrpConfigSchema>
export type FrpConfigInput = z.infer<typeof FrpConfigInputSchema>
export type FrpProbeBody = z.infer<typeof FrpProbeBodySchema>
export type FrpProbe = z.infer<typeof FrpProbeSchema>
export type FrpServiceAction = z.infer<typeof FrpServiceActionSchema>

import type {
  CaddyApplyInputSchema,
  CaddyApplyResultSchema,
  CaddyApplyStatusSchema,
  CaddyCertificateSchema,
  CaddyExternalRuleSchema,
  CaddyMatchKindSchema,
  CaddyRuleChangesSchema,
  CaddyRuleInputSchema,
  CaddyRuleSchema,
  CaddyRulesResponseSchema,
  CaddyServiceActionSchema,
  CaddyStatusSchema,
  CaddyValidateInputSchema,
  CaddyValidateResultSchema,
} from "./schemas/caddy"

export type CaddyMatchKind = z.infer<typeof CaddyMatchKindSchema>
export type CaddyRule = z.infer<typeof CaddyRuleSchema>
export type CaddyExternalRule = z.infer<typeof CaddyExternalRuleSchema>
export type CaddyCertificate = z.infer<typeof CaddyCertificateSchema>
export type CaddyRuleInput = z.infer<typeof CaddyRuleInputSchema>
export type CaddyRuleChanges = z.infer<typeof CaddyRuleChangesSchema>
export type CaddyApplyStatus = z.infer<typeof CaddyApplyStatusSchema>
export type CaddyApplyResult = z.infer<typeof CaddyApplyResultSchema>
export type CaddyApplyInput = z.infer<typeof CaddyApplyInputSchema>
export type CaddyValidateInput = z.infer<typeof CaddyValidateInputSchema>
export type CaddyValidateResult = z.infer<typeof CaddyValidateResultSchema>
export type CaddyServiceAction = z.infer<typeof CaddyServiceActionSchema>
export type CaddyStatus = z.infer<typeof CaddyStatusSchema>
export type CaddyRulesResponse = z.infer<typeof CaddyRulesResponseSchema>

import type {
  DockerColimaActionBodySchema,
  DockerColimaAutoStartBodySchema,
  DockerColimaStatusSchema,
  DockerContainerActionBodySchema,
  DockerContainerCommitBodySchema,
  DockerContainerCreateBodySchema,
  DockerContainerCreatedSchema,
  DockerContainerDeleteBodySchema,
  DockerContainerDisplayNameBodySchema,
  DockerContainerDisplayNameResponseSchema,
  DockerContainerLogsQuerySchema,
  DockerContainerLogsResponseSchema,
  DockerContainerRestartPolicyBodySchema,
  DockerContainerSchema,
  DockerContainerStateSchema,
  DockerContainersResponseSchema,
  DockerImageContainerRefSchema,
  DockerImageDeleteBodySchema,
  DockerImagePullBodySchema,
  DockerImageSchema,
  DockerImagesResponseSchema,
  DockerImageTagBodySchema,
  DockerMountSchema,
  DockerNetworkDeleteBodySchema,
  DockerNetworkSchema,
  DockerNetworksResponseSchema,
  DockerOverviewSchema,
  DockerPortMappingSchema,
  DockerProfileQuerySchema,
  DockerRestartPolicySchema,
  DockerUnavailableReasonSchema,
  DockerVmInstanceSchema,
  DockerVmKindSchema,
  DockerVmLogFileSchema,
  DockerVmLogsQuerySchema,
  DockerVmLogsResponseSchema,
  DockerVmMountSchema,
  DockerVmPortForwardSchema,
  DockerVmProcessSchema,
  DockerVmsResponseSchema,
  DockerVolumeDeleteBodySchema,
  DockerVolumeSchema,
  DockerVolumesResponseSchema,
} from "./schemas/docker"

export type DockerRestartPolicy = z.infer<typeof DockerRestartPolicySchema>
export type DockerUnavailableReason = z.infer<
  typeof DockerUnavailableReasonSchema
>
export type DockerContainerState = z.infer<typeof DockerContainerStateSchema>
export type DockerPortMapping = z.infer<typeof DockerPortMappingSchema>
export type DockerMount = z.infer<typeof DockerMountSchema>
export type DockerContainer = z.infer<typeof DockerContainerSchema>
export type DockerContainersResponse = z.infer<
  typeof DockerContainersResponseSchema
>
export type DockerContainerCreated = z.infer<
  typeof DockerContainerCreatedSchema
>
export type DockerColimaStatus = z.infer<typeof DockerColimaStatusSchema>
export type DockerOverview = z.infer<typeof DockerOverviewSchema>
export type DockerImageContainerRef = z.infer<
  typeof DockerImageContainerRefSchema
>
export type DockerImage = z.infer<typeof DockerImageSchema>
export type DockerImagesResponse = z.infer<typeof DockerImagesResponseSchema>
export type DockerVolume = z.infer<typeof DockerVolumeSchema>
export type DockerVolumesResponse = z.infer<typeof DockerVolumesResponseSchema>
export type DockerNetwork = z.infer<typeof DockerNetworkSchema>
export type DockerNetworksResponse = z.infer<
  typeof DockerNetworksResponseSchema
>
export type DockerContainerLogsQuery = z.infer<
  typeof DockerContainerLogsQuerySchema
>
export type DockerContainerLogsResponse = z.infer<
  typeof DockerContainerLogsResponseSchema
>
export type DockerContainerCreateBody = z.infer<
  typeof DockerContainerCreateBodySchema
>
export type DockerContainerActionBody = z.infer<
  typeof DockerContainerActionBodySchema
>
export type DockerContainerCommitBody = z.infer<
  typeof DockerContainerCommitBodySchema
>
export type DockerContainerRestartPolicyBody = z.infer<
  typeof DockerContainerRestartPolicyBodySchema
>
export type DockerContainerDeleteBody = z.infer<
  typeof DockerContainerDeleteBodySchema
>
export type DockerContainerDisplayNameBody = z.infer<
  typeof DockerContainerDisplayNameBodySchema
>
export type DockerContainerDisplayNameResponse = z.infer<
  typeof DockerContainerDisplayNameResponseSchema
>
export type DockerImagePullBody = z.infer<typeof DockerImagePullBodySchema>
export type DockerImageTagBody = z.infer<typeof DockerImageTagBodySchema>
export type DockerImageDeleteBody = z.infer<typeof DockerImageDeleteBodySchema>
export type DockerVolumeDeleteBody = z.infer<
  typeof DockerVolumeDeleteBodySchema
>
export type DockerNetworkDeleteBody = z.infer<
  typeof DockerNetworkDeleteBodySchema
>
export type DockerColimaActionBody = z.infer<
  typeof DockerColimaActionBodySchema
>
export type DockerColimaAutoStartBody = z.infer<
  typeof DockerColimaAutoStartBodySchema
>
export type DockerProfileQuery = z.infer<typeof DockerProfileQuerySchema>
export type DockerVmKind = z.infer<typeof DockerVmKindSchema>
export type DockerVmLogFile = z.infer<typeof DockerVmLogFileSchema>
export type DockerVmProcess = z.infer<typeof DockerVmProcessSchema>
export type DockerVmMount = z.infer<typeof DockerVmMountSchema>
export type DockerVmPortForward = z.infer<typeof DockerVmPortForwardSchema>
export type DockerVmInstance = z.infer<typeof DockerVmInstanceSchema>
export type DockerVmsResponse = z.infer<typeof DockerVmsResponseSchema>
export type DockerVmLogsQuery = z.infer<typeof DockerVmLogsQuerySchema>
export type DockerVmLogsResponse = z.infer<typeof DockerVmLogsResponseSchema>

import type {
  DatabaseCapabilitySchema,
  DatabaseColumnAffinitySchema,
  DatabaseColumnSchema,
  DatabaseConstraintsSchema,
  DatabaseDeleteBodySchema,
  DatabaseDeleteResultSchema,
  DatabaseFilterOperatorSchema,
  DatabaseFilterSchema,
  DatabaseIncomingForeignKeySchema,
  DatabaseInsertBodySchema,
  DatabaseOperationDisabledReasonSchema,
  DatabaseOperationSchema,
  DatabaseRecordKeySchema,
  DatabaseRecordLocatorKeySchema,
  DatabaseRecordQuerySchema,
  DatabaseRecordResponseSchema,
  DatabaseRecordSchema,
  DatabaseRecordsQuerySchema,
  DatabaseRecordsResponseSchema,
  DatabaseSortDirectionSchema,
  DatabaseSortSchema,
  DatabaseTableKindSchema,
  DatabaseTablePathParamsSchema,
  DatabaseTableSchema,
  DatabaseTableSummarySchema,
  DatabaseTablesResponseSchema,
  DatabaseUpdateBodySchema,
  SqliteValueSchema,
  SqliteWritableValueSchema,
} from "./schemas/database"

/** database 域的类型全部从 schema 派生，不另建 DTO。 */
export type SqliteValue = z.infer<typeof SqliteValueSchema>
export type SqliteWritableValue = z.infer<typeof SqliteWritableValueSchema>
export type DatabaseColumnAffinity = z.infer<
  typeof DatabaseColumnAffinitySchema
>
export type DatabaseOperation = z.infer<typeof DatabaseOperationSchema>
export type DatabaseOperationDisabledReason = z.infer<
  typeof DatabaseOperationDisabledReasonSchema
>
export type DatabaseCapability = z.infer<typeof DatabaseCapabilitySchema>
export type DatabaseColumn = z.infer<typeof DatabaseColumnSchema>
export type DatabaseConstraints = z.infer<typeof DatabaseConstraintsSchema>
export type DatabaseIncomingForeignKey = z.infer<
  typeof DatabaseIncomingForeignKeySchema
>
export type DatabaseTableKind = z.infer<typeof DatabaseTableKindSchema>
export type DatabaseTableSummary = z.infer<typeof DatabaseTableSummarySchema>
export type DatabaseTable = z.infer<typeof DatabaseTableSchema>
export type DatabaseTablesResponse = z.infer<
  typeof DatabaseTablesResponseSchema
>
export type DatabaseRecordKey = z.infer<typeof DatabaseRecordKeySchema>
export type DatabaseRecordLocatorKey = z.infer<
  typeof DatabaseRecordLocatorKeySchema
>
export type DatabaseRecord = z.infer<typeof DatabaseRecordSchema>
export type DatabaseRecordResponse = z.infer<
  typeof DatabaseRecordResponseSchema
>
export type DatabaseFilterOperator = z.infer<
  typeof DatabaseFilterOperatorSchema
>
export type DatabaseFilter = z.infer<typeof DatabaseFilterSchema>
export type DatabaseSortDirection = z.infer<typeof DatabaseSortDirectionSchema>
export type DatabaseSort = z.infer<typeof DatabaseSortSchema>
export type DatabaseRecordsQuery = z.infer<typeof DatabaseRecordsQuerySchema>
export type DatabaseRecordQuery = z.infer<typeof DatabaseRecordQuerySchema>
export type DatabaseRecordsResponse = z.infer<
  typeof DatabaseRecordsResponseSchema
>
export type DatabaseInsertBody = z.infer<typeof DatabaseInsertBodySchema>
export type DatabaseUpdateBody = z.infer<typeof DatabaseUpdateBodySchema>
export type DatabaseDeleteBody = z.infer<typeof DatabaseDeleteBodySchema>
export type DatabaseDeleteResult = z.infer<typeof DatabaseDeleteResultSchema>
export type DatabaseTablePathParams = z.infer<
  typeof DatabaseTablePathParamsSchema
>

export type {
  CollaborationComment,
  CollaborationCommentList,
  CollaborationCommentPath,
  CollaborationCommentResponse,
  CollaborationCreateThread,
  CollaborationCreateTopic,
  CollaborationEditComment,
  CollaborationEvent,
  CollaborationReorder,
  CollaborationSearchComment,
  CollaborationSearchQuery,
  CollaborationSearchResult,
  CollaborationSendComment,
  CollaborationThreadDetail,
  CollaborationThreadList,
  CollaborationThreadPath,
  CollaborationTopicDetail,
  CollaborationTopicList,
  CollaborationTopicPath,
  CollaborationUpdateThread,
  CollaborationUpdateTopic,
} from "./schemas/collaboration"

import type {
  DatabaseBackupCreatedSchema,
  DatabaseBackupDeleteBodySchema,
  DatabaseBackupDeleteItemSchema,
  DatabaseBackupDeleteResultSchema,
  DatabaseBackupErrorCodeSchema,
  DatabaseBackupErrorSchema,
  DatabaseBackupIdPathParamsSchema,
  DatabaseBackupSchema,
  DatabaseBackupSourceSchema,
  DatabaseBackupsQuerySchema,
  DatabaseBackupsResponseSchema,
  DatabaseRestorePlanBodySchema,
  DatabaseRestorePlanSchema,
  DatabaseRestoreStateSchema,
  DatabaseRestoreStatusSchema,
} from "./schemas/database-backups"

/** database 备份域的类型全部从 schema 派生，不另建 DTO。 */
export type DatabaseBackup = z.infer<typeof DatabaseBackupSchema>
export type DatabaseBackupSource = z.infer<typeof DatabaseBackupSourceSchema>
export type DatabaseBackupsQuery = z.infer<typeof DatabaseBackupsQuerySchema>
/** 请求侧入参：带默认值的字段在这里是可选的。 */
export type DatabaseBackupsQueryInput = z.input<
  typeof DatabaseBackupsQuerySchema
>
export type DatabaseBackupsResponse = z.infer<
  typeof DatabaseBackupsResponseSchema
>
export type DatabaseBackupCreated = z.infer<typeof DatabaseBackupCreatedSchema>
export type DatabaseBackupDeleteItem = z.infer<
  typeof DatabaseBackupDeleteItemSchema
>
export type DatabaseBackupDeleteBody = z.infer<
  typeof DatabaseBackupDeleteBodySchema
>
export type DatabaseBackupDeleteResult = z.infer<
  typeof DatabaseBackupDeleteResultSchema
>
export type DatabaseBackupErrorCode = z.infer<
  typeof DatabaseBackupErrorCodeSchema
>
export type DatabaseBackupError = z.infer<typeof DatabaseBackupErrorSchema>
export type DatabaseRestoreStatus = z.infer<typeof DatabaseRestoreStatusSchema>
export type DatabaseRestorePlan = z.infer<typeof DatabaseRestorePlanSchema>
export type DatabaseRestorePlanBody = z.infer<
  typeof DatabaseRestorePlanBodySchema
>
export type DatabaseRestorePlanBodyInput = z.input<
  typeof DatabaseRestorePlanBodySchema
>
export type DatabaseRestoreState = z.infer<typeof DatabaseRestoreStateSchema>
export type DatabaseBackupIdPathParams = z.infer<
  typeof DatabaseBackupIdPathParamsSchema
>

import type {
  McpCallKindSchema,
  McpCallRecordSchema,
  McpCallStatusSchema,
  McpCallsQuerySchema,
  McpCallsResponseSchema,
  McpCapabilitiesResponseSchema,
  McpCapabilitiesSchema,
  McpConnectionStateSchema,
  McpContentBlockSchema,
  McpJsonSchemaPropertySchema,
  McpJsonSchemaSchema,
  McpKeyValueSchema,
  McpLogsResponseSchema,
  McpPromptArgumentSchema,
  McpPromptGetInputSchema,
  McpPromptSchema,
  McpResourceReadInputSchema,
  McpResourceSchema,
  McpResourceTemplateSchema,
  McpServerConfigSchema,
  McpServerInfoSchema,
  McpServerInputSchema,
  McpServerSchema,
  McpServerStatusSchema,
  McpServersResponseSchema,
  McpToolAnnotationsSchema,
  McpToolCallInputSchema,
  McpToolSchema,
  McpTransportSchema,
} from "./schemas/mcp-servers"

export type McpTransport = z.infer<typeof McpTransportSchema>
export type McpConnectionState = z.infer<typeof McpConnectionStateSchema>
export type McpKeyValue = z.infer<typeof McpKeyValueSchema>
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>
export type McpServerInfo = z.infer<typeof McpServerInfoSchema>
export type McpServerStatus = z.infer<typeof McpServerStatusSchema>
export type McpJsonSchemaProperty = z.infer<typeof McpJsonSchemaPropertySchema>
export type McpJsonSchema = z.infer<typeof McpJsonSchemaSchema>
export type McpToolAnnotations = z.infer<typeof McpToolAnnotationsSchema>
export type McpTool = z.infer<typeof McpToolSchema>
export type McpResource = z.infer<typeof McpResourceSchema>
export type McpResourceTemplate = z.infer<typeof McpResourceTemplateSchema>
export type McpPromptArgument = z.infer<typeof McpPromptArgumentSchema>
export type McpPrompt = z.infer<typeof McpPromptSchema>
export type McpCapabilities = z.infer<typeof McpCapabilitiesSchema>
export type McpServer = z.infer<typeof McpServerSchema>
export type McpContentBlock = z.infer<typeof McpContentBlockSchema>
export type McpCallKind = z.infer<typeof McpCallKindSchema>
export type McpCallStatus = z.infer<typeof McpCallStatusSchema>
export type McpCallRecord = z.infer<typeof McpCallRecordSchema>
export type McpServersResponse = z.infer<typeof McpServersResponseSchema>
export type McpCapabilitiesResponse = z.infer<
  typeof McpCapabilitiesResponseSchema
>
export type McpCallsQuery = z.infer<typeof McpCallsQuerySchema>
export type McpCallsQueryInput = z.input<typeof McpCallsQuerySchema>
export type McpCallsResponse = z.infer<typeof McpCallsResponseSchema>
export type McpLogsResponse = z.infer<typeof McpLogsResponseSchema>
export type McpServerInput = z.infer<typeof McpServerInputSchema>
export type McpToolCallInput = z.infer<typeof McpToolCallInputSchema>
export type McpResourceReadInput = z.infer<typeof McpResourceReadInputSchema>
export type McpPromptGetInput = z.infer<typeof McpPromptGetInputSchema>

import type {
  CreateHostBodySchema,
  DiscoveredHostItemSchema,
  HostBeaconResponseSchema,
  HostIdentityResponseSchema,
  HostInterfaceOptionSchema,
  HostSourceSchema,
  HostStatusItemSchema,
  HostSyncItemSchema,
  HostSyncSnapshotSchema,
  HostsDiscoverResponseSchema,
  HostsOverviewResponseSchema,
  HostsStatusResponseSchema,
  HostTestResultSchema,
  LocalHostInfoSchema,
  PutHostSyncBodySchema,
  PutHostSyncResponseSchema,
  RemoteHostSummarySchema,
  TestHostBodySchema,
  UpdateHostBodySchema,
  UpdateHostOrderBodySchema,
  UpdateHostOrderResponseSchema,
  UpdateLocalHostBodySchema,
} from "./schemas/hosts"

export type HostSource = z.infer<typeof HostSourceSchema>
export type HostInterfaceOption = z.infer<typeof HostInterfaceOptionSchema>
export type LocalHostInfo = z.infer<typeof LocalHostInfoSchema>
export type UpdateLocalHostBody = z.infer<typeof UpdateLocalHostBodySchema>
export type RemoteHostSummary = z.infer<typeof RemoteHostSummarySchema>
export type DiscoveredHostItem = z.infer<typeof DiscoveredHostItemSchema>
export type HostsOverviewResponse = z.infer<typeof HostsOverviewResponseSchema>
export type HostStatusItem = z.infer<typeof HostStatusItemSchema>
export type HostsStatusResponse = z.infer<typeof HostsStatusResponseSchema>
export type HostsDiscoverResponse = z.infer<typeof HostsDiscoverResponseSchema>
export type CreateHostBody = z.input<typeof CreateHostBodySchema>
export type UpdateHostBody = z.infer<typeof UpdateHostBodySchema>
export type UpdateHostOrderBody = z.infer<typeof UpdateHostOrderBodySchema>
export type UpdateHostOrderResponse = z.infer<
  typeof UpdateHostOrderResponseSchema
>
export type HostSyncItem = z.infer<typeof HostSyncItemSchema>
export type HostSyncSnapshot = z.infer<typeof HostSyncSnapshotSchema>
export type PutHostSyncBody = z.infer<typeof PutHostSyncBodySchema>
export type PutHostSyncResponse = z.infer<typeof PutHostSyncResponseSchema>
export type TestHostBody = z.infer<typeof TestHostBodySchema>
export type HostTestResult = z.infer<typeof HostTestResultSchema>
export type HostIdentityResponse = z.infer<typeof HostIdentityResponseSchema>
export type HostBeaconResponse = z.infer<typeof HostBeaconResponseSchema>

import type {
  ClearOutdatedPermissionsBodySchema,
  ClearOutdatedPermissionsResponseSchema,
  ClearOutdatedTargetSchema,
  OpenPanelHelperModeSchema,
  OpenPermissionPanelBodySchema,
  OpenPermissionPanelResponseSchema,
  PermissionAppRowSchema,
  PermissionAuthStateSchema,
  PermissionMatrixResponseSchema,
  ResetAllPermissionsBodySchema,
  ResetPermissionBodySchema,
  RevealPermissionTargetBodySchema,
  TccAccessStatusSchema,
} from "./schemas/permissions"

export type PermissionAuthStateValue = z.infer<typeof PermissionAuthStateSchema>
export type PermissionAppRow = z.infer<typeof PermissionAppRowSchema>
export type TccAccessStatus = z.infer<typeof TccAccessStatusSchema>
export type PermissionMatrixResponse = z.infer<
  typeof PermissionMatrixResponseSchema
>
export type OpenPermissionPanelBody = z.input<
  typeof OpenPermissionPanelBodySchema
>
export type OpenPanelHelperMode = z.infer<typeof OpenPanelHelperModeSchema>
export type OpenPermissionPanelResponse = z.infer<
  typeof OpenPermissionPanelResponseSchema
>
export type RevealPermissionTargetBody = z.infer<
  typeof RevealPermissionTargetBodySchema
>
export type ResetPermissionBody = z.infer<typeof ResetPermissionBodySchema>
export type ResetAllPermissionsBody = z.infer<
  typeof ResetAllPermissionsBodySchema
>
export type ClearOutdatedTarget = z.infer<typeof ClearOutdatedTargetSchema>
export type ClearOutdatedPermissionsBody = z.infer<
  typeof ClearOutdatedPermissionsBodySchema
>
export type ClearOutdatedPermissionsResponse = z.infer<
  typeof ClearOutdatedPermissionsResponseSchema
>

import type {
  AddMediaFolderBodySchema,
  ClearMediaThumbsResponseSchema,
  DeleteMediaDirectoryBodySchema,
  DeleteMediaDirectoryResponseSchema,
  DeleteMediaItemsBodySchema,
  DeleteMediaItemsResponseSchema,
  MediaBasicItemSchema,
  MediaCapabilitiesResponseSchema,
  MediaDedupGroupSchema,
  MediaDedupItemSchema,
  MediaDedupMatchKindSchema,
  MediaDedupRootSchema,
  MediaDedupRootSourceSchema,
  MediaDedupRootsResponseSchema,
  MediaDedupScanBodySchema,
  MediaDedupStageSchema,
  MediaDedupStatusResponseSchema,
  MediaDedupSummarySchema,
  MediaDirectoriesQuerySchema,
  MediaDirectoriesResponseSchema,
  MediaDirectoryItemSchema,
  MediaDiscoverDirSchema,
  MediaDiscoverResponseSchema,
  MediaFolderCountsSchema,
  MediaFolderSchema,
  MediaFolderSummarySchema,
  MediaFoldersResponseSchema,
  MediaItemDetailQuerySchema,
  MediaItemDetailResponseSchema,
  MediaItemDetailsSchema,
  MediaItemSchema,
  MediaItemsBasicBodySchema,
  MediaItemsBasicResponseSchema,
  MediaItemsBatchBodySchema,
  MediaItemsBatchResponseSchema,
  MediaItemsSortBySchema,
  MediaItemsSortOrderSchema,
  MediaLibraryResponseSchema,
  MediaProbeInfoSchema,
  MediaSampleGroupSchema,
  MediaSamplesDeleteResponseSchema,
  MediaSamplesListResponseSchema,
  MediaSamplesMapItemSchema,
  MediaSamplesMapResponseSchema,
  MediaSamplesRelinkResponseSchema,
  MediaScanResponseSchema,
  MediaSettingsResponseSchema,
  MediaThumbCacheItemSchema,
  MediaThumbCacheListResponseSchema,
  MediaThumbCacheStatsSchema,
  MediaThumbPrewarmStatusSchema,
  MediaTrashResponseSchema,
  MediaVideoSamplesBodySchema,
  MediaVideoSamplesErrorItemSchema,
  MediaVideoSamplesResultSchema,
  UpdateMediaSettingsBodySchema,
} from "./schemas/media"

export type MediaFolder = z.infer<typeof MediaFolderSchema>
export type MediaFolderCounts = z.infer<typeof MediaFolderCountsSchema>
export type MediaFolderSummary = z.infer<typeof MediaFolderSummarySchema>
export type MediaFoldersResponse = z.infer<typeof MediaFoldersResponseSchema>
export type MediaCapabilitiesResponse = z.infer<
  typeof MediaCapabilitiesResponseSchema
>
export type MediaItem = z.infer<typeof MediaItemSchema>
export type MediaDirectoriesQuery = z.infer<typeof MediaDirectoriesQuerySchema>
export type MediaDirectoriesQueryInput = z.input<
  typeof MediaDirectoriesQuerySchema
>
export type MediaDirectoryItem = z.infer<typeof MediaDirectoryItemSchema>
export type MediaDirectoriesResponse = z.infer<
  typeof MediaDirectoriesResponseSchema
>
export type MediaItemsSortBy = z.infer<typeof MediaItemsSortBySchema>
export type MediaItemsSortOrder = z.infer<typeof MediaItemsSortOrderSchema>
export type MediaBasicItem = z.infer<typeof MediaBasicItemSchema>
export type MediaItemsBasicBody = z.infer<typeof MediaItemsBasicBodySchema>
export type MediaItemsBasicInput = z.input<typeof MediaItemsBasicBodySchema>
export type MediaItemsBasicResponse = z.infer<
  typeof MediaItemsBasicResponseSchema
>
export type MediaItemsBatchBody = z.infer<typeof MediaItemsBatchBodySchema>
export type MediaItemDetails = z.infer<typeof MediaItemDetailsSchema>
export type MediaItemsBatchResponse = z.infer<
  typeof MediaItemsBatchResponseSchema
>
export type MediaItemDetailQuery = z.infer<typeof MediaItemDetailQuerySchema>
export type MediaProbeInfo = z.infer<typeof MediaProbeInfoSchema>
export type MediaItemDetailResponse = z.infer<
  typeof MediaItemDetailResponseSchema
>
export type MediaLibraryResponse = z.infer<typeof MediaLibraryResponseSchema>
export type MediaTrashResponse = z.infer<typeof MediaTrashResponseSchema>
export type AddMediaFolderBody = z.infer<typeof AddMediaFolderBodySchema>
export type MediaDiscoverDir = z.infer<typeof MediaDiscoverDirSchema>
export type MediaDiscoverResponse = z.infer<typeof MediaDiscoverResponseSchema>
export type MediaScanResponse = z.infer<typeof MediaScanResponseSchema>
export type DeleteMediaItemsBody = z.infer<typeof DeleteMediaItemsBodySchema>
export type DeleteMediaItemsResponse = z.infer<
  typeof DeleteMediaItemsResponseSchema
>
export type DeleteMediaDirectoryBody = z.infer<
  typeof DeleteMediaDirectoryBodySchema
>
export type DeleteMediaDirectoryResponse = z.infer<
  typeof DeleteMediaDirectoryResponseSchema
>
export type MediaVideoSamplesBody = z.input<typeof MediaVideoSamplesBodySchema>
export type MediaVideoSamplesErrorItem = z.infer<
  typeof MediaVideoSamplesErrorItemSchema
>
export type MediaVideoSamplesResult = z.infer<
  typeof MediaVideoSamplesResultSchema
>
export type MediaSampleGroup = z.infer<typeof MediaSampleGroupSchema>
export type MediaSamplesListResponse = z.infer<
  typeof MediaSamplesListResponseSchema
>
export type MediaSamplesMapItem = z.infer<typeof MediaSamplesMapItemSchema>
export type MediaSamplesMapResponse = z.infer<
  typeof MediaSamplesMapResponseSchema
>
export type MediaSamplesRelinkResponse = z.infer<
  typeof MediaSamplesRelinkResponseSchema
>
export type MediaSamplesDeleteResponse = z.infer<
  typeof MediaSamplesDeleteResponseSchema
>
export type MediaDedupRootSource = z.infer<typeof MediaDedupRootSourceSchema>
export type MediaDedupRoot = z.infer<typeof MediaDedupRootSchema>
export type MediaDedupRootsResponse = z.infer<
  typeof MediaDedupRootsResponseSchema
>
export type MediaDedupMatchKind = z.infer<typeof MediaDedupMatchKindSchema>
export type MediaDedupScanBody = z.input<typeof MediaDedupScanBodySchema>
export type MediaDedupItem = z.infer<typeof MediaDedupItemSchema>
export type MediaDedupGroup = z.infer<typeof MediaDedupGroupSchema>
export type MediaDedupStage = z.infer<typeof MediaDedupStageSchema>
export type MediaDedupSummary = z.infer<typeof MediaDedupSummarySchema>
export type MediaDedupStatusResponse = z.infer<
  typeof MediaDedupStatusResponseSchema
>
export type MediaThumbCacheStats = z.infer<typeof MediaThumbCacheStatsSchema>
export type MediaSettingsResponse = z.infer<typeof MediaSettingsResponseSchema>
export type UpdateMediaSettingsBody = z.infer<
  typeof UpdateMediaSettingsBodySchema
>
export type ClearMediaThumbsResponse = z.infer<
  typeof ClearMediaThumbsResponseSchema
>
export type MediaThumbCacheItem = z.infer<typeof MediaThumbCacheItemSchema>
export type MediaThumbCacheListResponse = z.infer<
  typeof MediaThumbCacheListResponseSchema
>
export type MediaThumbPrewarmStatus = z.infer<
  typeof MediaThumbPrewarmStatusSchema
>

import type {
  FeatureCapabilitySchema,
  ServerCaddyConfigSchema,
  ServerConfigResponseSchema,
  ServerConfigSettingsSchema,
  ServerFilesConfigSchema,
  ServerFlClashConfigSchema,
  ServerFrpConfigSchema,
  ServerPiConfigSchema,
  UpdateServerConfigBodySchema,
} from "./schemas/server-config"

export type ServerFlClashConfig = z.infer<typeof ServerFlClashConfigSchema>
export type ServerFrpConfig = z.infer<typeof ServerFrpConfigSchema>
export type ServerCaddyConfig = z.infer<typeof ServerCaddyConfigSchema>
export type ServerFilesConfig = z.infer<typeof ServerFilesConfigSchema>
export type ServerPiConfig = z.infer<typeof ServerPiConfigSchema>
export type ServerConfigSettings = z.infer<typeof ServerConfigSettingsSchema>
export type FeatureCapability = z.infer<typeof FeatureCapabilitySchema>
export type ServerConfigResponse = z.infer<typeof ServerConfigResponseSchema>
export type UpdateServerConfigBody = z.infer<
  typeof UpdateServerConfigBodySchema
>

import type {
  CertificatesListResponseSchema,
  CertificatesSummarySchema,
  CertificateTrustDomainSchema,
  CertificateTrustPolicySchema,
  DeleteCertificateBodySchema,
  GenerateCertificateBodySchema,
  GenerateCertificateResponseSchema,
  ImportCertificateBodySchema,
  ImportCertificateResponseSchema,
  KeychainSummaryItemSchema,
  MachineCertificateSchema,
  UpdateCertificateTrustBodySchema,
  VerifyCertificateBodySchema,
  VerifyCertificateResponseSchema,
} from "./schemas/certificates"

export type CertificateTrustPolicy = z.infer<
  typeof CertificateTrustPolicySchema
>
export type CertificateTrustDomain = z.infer<
  typeof CertificateTrustDomainSchema
>
export type MachineCertificate = z.infer<typeof MachineCertificateSchema>
export type KeychainSummaryItem = z.infer<typeof KeychainSummaryItemSchema>
export type CertificatesSummary = z.infer<typeof CertificatesSummarySchema>
export type CertificatesListResponse = z.infer<
  typeof CertificatesListResponseSchema
>
export type VerifyCertificateInput = z.input<typeof VerifyCertificateBodySchema>
export type VerifyCertificateBody = z.infer<typeof VerifyCertificateBodySchema>
export type VerifyCertificateResponse = z.infer<
  typeof VerifyCertificateResponseSchema
>
export type ImportCertificateInput = z.input<typeof ImportCertificateBodySchema>
export type ImportCertificateBody = z.infer<typeof ImportCertificateBodySchema>
export type ImportCertificateResponse = z.infer<
  typeof ImportCertificateResponseSchema
>
export type GenerateCertificateInput = z.input<
  typeof GenerateCertificateBodySchema
>
export type GenerateCertificateBody = z.infer<
  typeof GenerateCertificateBodySchema
>
export type GenerateCertificateResponse = z.infer<
  typeof GenerateCertificateResponseSchema
>
export type UpdateCertificateTrustInput = z.input<
  typeof UpdateCertificateTrustBodySchema
>
export type UpdateCertificateTrustBody = z.infer<
  typeof UpdateCertificateTrustBodySchema
>
export type DeleteCertificateInput = z.input<typeof DeleteCertificateBodySchema>
export type DeleteCertificateBody = z.infer<typeof DeleteCertificateBodySchema>

import type {
  GeminiConfigFileEntrySchema,
  GeminiExportFormatSchema,
  GeminiFileContentResponseSchema,
  GeminiOverviewResponseSchema,
  GeminiSaveFileBodySchema,
  GeminiSessionExportResponseSchema,
  GeminiSessionSourceSchema,
  GeminiSessionSourceSummarySchema,
  GeminiSessionSummarySchema,
  GeminiSessionsResponseSchema,
} from "./schemas/gemini"

export type GeminiSessionSource = z.infer<typeof GeminiSessionSourceSchema>
export type GeminiExportFormat = z.infer<typeof GeminiExportFormatSchema>
export type GeminiConfigFileEntry = z.infer<typeof GeminiConfigFileEntrySchema>
export type GeminiSessionSourceSummary = z.infer<
  typeof GeminiSessionSourceSummarySchema
>
export type GeminiOverviewResponse = z.infer<
  typeof GeminiOverviewResponseSchema
>
export type GeminiFileContentResponse = z.infer<
  typeof GeminiFileContentResponseSchema
>
export type GeminiSaveFileBody = z.infer<typeof GeminiSaveFileBodySchema>
export type GeminiSessionSummary = z.infer<typeof GeminiSessionSummarySchema>
export type GeminiSessionsResponse = z.infer<
  typeof GeminiSessionsResponseSchema
>
export type GeminiSessionExportResponse = z.infer<
  typeof GeminiSessionExportResponseSchema
>

import type {
  McpBridgeBuiltinToolNameSchema,
  McpBridgeConfigSchema,
  McpBridgeConfigUpdateSchema,
  McpBridgePerfLogResponseSchema,
  McpBridgeStateResponseSchema,
  McpBridgeToolSwitchesSchema,
  McpBridgeUpstreamConfigSchema,
  McpBridgeUpstreamHttpSchema,
  McpBridgeUpstreamStdioSchema,
} from "./schemas/mcp-bridge"

export type McpBridgeBuiltinToolName = z.infer<
  typeof McpBridgeBuiltinToolNameSchema
>
export type McpBridgeToolSwitches = z.infer<typeof McpBridgeToolSwitchesSchema>
export type McpBridgeUpstreamStdio = z.infer<
  typeof McpBridgeUpstreamStdioSchema
>
export type McpBridgeUpstreamHttp = z.infer<typeof McpBridgeUpstreamHttpSchema>
export type McpBridgeUpstreamConfig = z.infer<
  typeof McpBridgeUpstreamConfigSchema
>
export type McpBridgeConfig = z.infer<typeof McpBridgeConfigSchema>
export type McpBridgeConfigUpdateInput = z.input<
  typeof McpBridgeConfigUpdateSchema
>
export type McpBridgeConfigUpdate = z.infer<typeof McpBridgeConfigUpdateSchema>
export type McpBridgeStateResponse = z.infer<
  typeof McpBridgeStateResponseSchema
>
export type McpBridgePerfLogResponse = z.infer<
  typeof McpBridgePerfLogResponseSchema
>

import type {
  MihomoErrorBreakdownItemSchema,
  MihomoErrorOverviewSchema,
  MihomoErrorRecentRecordSchema,
  MihomoErrorRecentResponseSchema,
  MihomoErrorSeriesPointSchema,
  MihomoTrafficBreakdownItemSchema,
  MihomoTrafficFiltersResponseSchema,
  MihomoTrafficHealthSchema,
  MihomoTrafficOverviewSchema,
  MihomoTrafficRecordSchema,
  MihomoTrafficRecordsResponseSchema,
  MihomoTrafficSeriesPointSchema,
  MihomoTrafficSettingsSchema,
  MihomoTrafficStatusSchema,
  MihomoTrafficTargetDetailResponseSchema,
  MihomoTrafficTargetSummarySchema,
  MihomoTrafficTargetsResponseSchema,
  PurgeMihomoTrafficBodySchema,
  PurgeMihomoTrafficResponseSchema,
  UpdateMihomoTrafficServiceUrlBodySchema,
  UpdateMihomoTrafficSettingsBodySchema,
} from "./schemas/mihomo-traffic"

export type MihomoErrorSeriesPoint = z.infer<
  typeof MihomoErrorSeriesPointSchema
>
export type MihomoErrorBreakdownItem = z.infer<
  typeof MihomoErrorBreakdownItemSchema
>
export type MihomoErrorOverview = z.infer<typeof MihomoErrorOverviewSchema>
export type MihomoErrorRecentRecord = z.infer<
  typeof MihomoErrorRecentRecordSchema
>
export type MihomoErrorRecentResponse = z.infer<
  typeof MihomoErrorRecentResponseSchema
>
export type MihomoTrafficHealth = z.infer<typeof MihomoTrafficHealthSchema>
export type MihomoTrafficStatus = z.infer<typeof MihomoTrafficStatusSchema>
export type UpdateMihomoTrafficServiceUrlBody = z.infer<
  typeof UpdateMihomoTrafficServiceUrlBodySchema
>
export type MihomoTrafficSeriesPoint = z.infer<
  typeof MihomoTrafficSeriesPointSchema
>
export type MihomoTrafficBreakdownItem = z.infer<
  typeof MihomoTrafficBreakdownItemSchema
>
export type MihomoTrafficOverview = z.infer<typeof MihomoTrafficOverviewSchema>
export type MihomoTrafficTargetSummary = z.infer<
  typeof MihomoTrafficTargetSummarySchema
>
export type MihomoTrafficTargetsResponse = z.infer<
  typeof MihomoTrafficTargetsResponseSchema
>
export type MihomoTrafficTargetDetailResponse = z.infer<
  typeof MihomoTrafficTargetDetailResponseSchema
>
export type MihomoTrafficRecord = z.infer<typeof MihomoTrafficRecordSchema>
export type MihomoTrafficRecordsResponse = z.infer<
  typeof MihomoTrafficRecordsResponseSchema
>
export type MihomoTrafficFiltersResponse = z.infer<
  typeof MihomoTrafficFiltersResponseSchema
>
export type MihomoTrafficSettings = z.infer<typeof MihomoTrafficSettingsSchema>
export type UpdateMihomoTrafficSettingsBody = z.infer<
  typeof UpdateMihomoTrafficSettingsBodySchema
>
export type PurgeMihomoTrafficBody = z.infer<
  typeof PurgeMihomoTrafficBodySchema
>
export type PurgeMihomoTrafficResponse = z.infer<
  typeof PurgeMihomoTrafficResponseSchema
>

import type {
  AppEntrySchema,
  AppsActionResponseSchema,
  AppsOverviewSchema,
  RevealAppBodySchema,
  UninstallAppBodySchema,
} from "./schemas/apps"
import type {
  DiskActionBodySchema,
  DiskActionResponseSchema,
  DisksOverviewSchema,
  ManagedDiskDeviceSchema,
  ManagedDiskVolumeSchema,
} from "./schemas/disks"
import type {
  AddFirewallRuleBodySchema,
  DeleteFirewallRuleBodySchema,
  FirewallActionResponseSchema,
  FirewallOverviewSchema,
  FirewallRuleSchema,
  FirewallToggleSchema,
  ToggleFirewallBodySchema,
} from "./schemas/firewall"
import type {
  NetworkActionResponseSchema,
  NetworkAddressSchema,
  NetworkInterfaceSchema,
  NetworkOverviewSchema,
  NetworkRouteSchema,
  NetworkServiceSchema,
  SetNetworkDnsBodySchema,
  SetNetworkIpv4BodySchema,
} from "./schemas/network"

export type ManagedDiskVolume = z.infer<typeof ManagedDiskVolumeSchema>
export type ManagedDiskDevice = z.infer<typeof ManagedDiskDeviceSchema>
export type DisksOverview = z.infer<typeof DisksOverviewSchema>
export type DiskActionBody = z.infer<typeof DiskActionBodySchema>
export type DiskActionResponse = z.infer<typeof DiskActionResponseSchema>

export type NetworkAddress = z.infer<typeof NetworkAddressSchema>
export type NetworkInterface = z.infer<typeof NetworkInterfaceSchema>
export type NetworkRoute = z.infer<typeof NetworkRouteSchema>
export type NetworkService = z.infer<typeof NetworkServiceSchema>
export type NetworkOverview = z.infer<typeof NetworkOverviewSchema>
export type SetNetworkDnsBody = z.infer<typeof SetNetworkDnsBodySchema>
export type SetNetworkIpv4Body = z.infer<typeof SetNetworkIpv4BodySchema>
export type NetworkActionResponse = z.infer<typeof NetworkActionResponseSchema>

export type AppEntry = z.infer<typeof AppEntrySchema>
export type AppsOverview = z.infer<typeof AppsOverviewSchema>
export type UninstallAppBody = z.infer<typeof UninstallAppBodySchema>
export type RevealAppBody = z.infer<typeof RevealAppBodySchema>
export type AppsActionResponse = z.infer<typeof AppsActionResponseSchema>

export type FirewallToggle = z.infer<typeof FirewallToggleSchema>
export type FirewallRule = z.infer<typeof FirewallRuleSchema>
export type FirewallOverview = z.infer<typeof FirewallOverviewSchema>
export type ToggleFirewallBody = z.infer<typeof ToggleFirewallBodySchema>
export type AddFirewallRuleBody = z.infer<typeof AddFirewallRuleBodySchema>
export type DeleteFirewallRuleBody = z.infer<
  typeof DeleteFirewallRuleBodySchema
>
export type FirewallActionResponse = z.infer<
  typeof FirewallActionResponseSchema
>

import type {
  PiDaemonBufferedEventSchema,
  PiDaemonHealthSchema,
  PiDaemonProcessDetailSchema,
  PiDaemonProcessInfoSchema,
  PiDaemonProcessListSchema,
  PiDaemonRpcBodySchema,
  PiDaemonRpcMethodSchema,
  PiDaemonRpcResultSchema,
  PiDaemonServiceActionSchema,
  PiDaemonServiceStateSchema,
  PiDaemonSseEventSchema,
  PiDaemonStatusSchema,
} from "./schemas/pi-daemon"

export type PiDaemonHealth = z.infer<typeof PiDaemonHealthSchema>
export type PiDaemonServiceState = z.infer<typeof PiDaemonServiceStateSchema>
export type PiDaemonStatus = z.infer<typeof PiDaemonStatusSchema>
export type PiDaemonProcessInfo = z.infer<typeof PiDaemonProcessInfoSchema>
export type PiDaemonProcessList = z.infer<typeof PiDaemonProcessListSchema>
export type PiDaemonBufferedEvent = z.infer<typeof PiDaemonBufferedEventSchema>
export type PiDaemonProcessDetail = z.infer<typeof PiDaemonProcessDetailSchema>
export type PiDaemonRpcMethod = z.infer<typeof PiDaemonRpcMethodSchema>
export type PiDaemonRpcBody = z.infer<typeof PiDaemonRpcBodySchema>
export type PiDaemonRpcResult = z.infer<typeof PiDaemonRpcResultSchema>
export type PiDaemonServiceAction = z.infer<typeof PiDaemonServiceActionSchema>
export type PiDaemonSseEvent = z.infer<typeof PiDaemonSseEventSchema>

import type {
  Fail2banJailSchema,
  Fail2banStatusSchema,
  Hysteria2StatusSchema,
  JournaldSummarySchema,
  NetworkTuningSchema,
  NftablesSummarySchema,
  SshHardeningSchema,
  WireguardInterfaceSchema,
  WireguardLanNeighborSchema,
  WireguardOverviewSchema,
  WireguardPeerSchema,
  WireguardPingBodySchema,
  WireguardPingResultSchema,
  WireguardRestartInterfaceBodySchema,
  WireguardTopologyEdgeSchema,
  WireguardTopologyLanDeviceSchema,
  WireguardTopologyLanSubnetSchema,
  WireguardTopologyMemberSchema,
  WireguardTopologyNodeInterfaceSchema,
  WireguardTopologyNodeSchema,
  WireguardTopologySchema,
  WireguardTopologySubnetSchema,
  WireguardTopologyUnreachableHostSchema,
  WireguardUnbanBodySchema,
  XrayInboundSummarySchema,
  XrayStatusSchema,
} from "./schemas/wireguard"

export type WireguardPeer = z.infer<typeof WireguardPeerSchema>
export type WireguardInterface = z.infer<typeof WireguardInterfaceSchema>
export type XrayInboundSummary = z.infer<typeof XrayInboundSummarySchema>
export type XrayStatus = z.infer<typeof XrayStatusSchema>
export type Hysteria2Status = z.infer<typeof Hysteria2StatusSchema>
export type NetworkTuning = z.infer<typeof NetworkTuningSchema>
export type JournaldSummary = z.infer<typeof JournaldSummarySchema>
export type Fail2banJail = z.infer<typeof Fail2banJailSchema>
export type Fail2banStatus = z.infer<typeof Fail2banStatusSchema>
export type SshHardening = z.infer<typeof SshHardeningSchema>
export type NftablesSummary = z.infer<typeof NftablesSummarySchema>
export type WireguardOverview = z.infer<typeof WireguardOverviewSchema>
export type WireguardPingBody = z.infer<typeof WireguardPingBodySchema>
export type WireguardPingResult = z.infer<typeof WireguardPingResultSchema>
export type WireguardRestartInterfaceBody = z.infer<
  typeof WireguardRestartInterfaceBodySchema
>
export type WireguardUnbanBody = z.infer<typeof WireguardUnbanBodySchema>
export type WireguardTopologyNodeInterface = z.infer<
  typeof WireguardTopologyNodeInterfaceSchema
>
export type WireguardTopologyNode = z.infer<typeof WireguardTopologyNodeSchema>
export type WireguardTopologyMember = z.infer<
  typeof WireguardTopologyMemberSchema
>
export type WireguardTopologySubnet = z.infer<
  typeof WireguardTopologySubnetSchema
>
export type WireguardTopologyUnreachableHost = z.infer<
  typeof WireguardTopologyUnreachableHostSchema
>
export type WireguardLanNeighbor = z.infer<typeof WireguardLanNeighborSchema>
export type WireguardTopologyEdge = z.infer<typeof WireguardTopologyEdgeSchema>
export type WireguardTopologyLanDevice = z.infer<
  typeof WireguardTopologyLanDeviceSchema
>
export type WireguardTopologyLanSubnet = z.infer<
  typeof WireguardTopologyLanSubnetSchema
>
export type WireguardTopology = z.infer<typeof WireguardTopologySchema>

import type {
  GlobalAlertActionSchema,
  GlobalAlertSchema,
  GlobalAlertSeveritySchema,
  GlobalDataSyncExecuteBodySchema,
  GlobalDataSyncExecuteResultSchema,
  GlobalDataSyncHostNodeSchema,
  GlobalDataSyncItemKeySchema,
  GlobalDataSyncItemSchema,
  GlobalDataSyncItemStatusSchema,
  GlobalDataSyncResponseSchema,
  GlobalDataSyncTargetOutcomeSchema,
  GlobalDataSyncTargetResultSchema,
  GlobalFeatureEntrySchema,
  GlobalFeaturesHostSchema,
  GlobalFeaturesResponseSchema,
  GlobalFsIndexHostSchema,
  GlobalFsIndexResponseSchema,
  GlobalHardwareHostSchema,
  GlobalHardwareResponseSchema,
  GlobalHostDiskSchema,
  GlobalHostSecuritySummarySchema,
  GlobalHostSnapshotSchema,
  GlobalMenuLayoutResponseSchema,
  GlobalMenuLayoutSchema,
  GlobalMenuLayoutSyncFailureSchema,
  GlobalNetworkHostSchema,
  GlobalNetworkInterfaceSummarySchema,
  GlobalNetworkResponseSchema,
  GlobalOverviewSchema,
  GlobalOverviewSummarySchema,
  GlobalPortEntrySchema,
  GlobalPortsHostSchema,
  GlobalPortsResponseSchema,
  GlobalSelfDeployHostSchema,
  GlobalSelfDeployResponseSchema,
  GlobalSelfDeploySyncBodySchema,
  GlobalServiceEntrySchema,
  GlobalServicesHostSchema,
  GlobalServicesResponseSchema,
  GlobalSpeedtestBodySchema,
  GlobalSpeedtestResultSchema,
  GlobalStoreHostSchema,
  GlobalStoreResponseSchema,
  GlobalToolsHostSchema,
  GlobalToolsResponseSchema,
  SelfDeployBuildBodySchema,
  SelfDeployBuildTargetSchema,
  SelfDeployJobNullableSchema,
  SelfDeployJobSchema,
  SelfDeployJobStatusSchema,
  SelfDeployNodeInfoSchema,
  SelfDeployRestartMethodSchema,
  SelfDeployRuntimeModeSchema,
  SelfDeployTargetKindSchema,
  SelfDeployTargetProgressSchema,
  SelfDeployTargetStatusSchema,
  SpeedtestTransferSchema,
  UpdateGlobalMenuLayoutBodySchema,
  UpdateGlobalMenuLayoutResponseSchema,
} from "./schemas/global"

export type GlobalAlertSeverity = z.infer<typeof GlobalAlertSeveritySchema>
export type GlobalAlertAction = z.infer<typeof GlobalAlertActionSchema>
export type GlobalAlert = z.infer<typeof GlobalAlertSchema>
export type GlobalHostDisk = z.infer<typeof GlobalHostDiskSchema>
export type GlobalHostSecuritySummary = z.infer<
  typeof GlobalHostSecuritySummarySchema
>
export type GlobalHostSnapshot = z.infer<typeof GlobalHostSnapshotSchema>
export type GlobalOverviewSummary = z.infer<typeof GlobalOverviewSummarySchema>
export type GlobalOverview = z.infer<typeof GlobalOverviewSchema>
export type GlobalHardwareHost = z.infer<typeof GlobalHardwareHostSchema>
export type GlobalHardwareResponse = z.infer<
  typeof GlobalHardwareResponseSchema
>
export type GlobalPortEntry = z.infer<typeof GlobalPortEntrySchema>
export type GlobalPortsHost = z.infer<typeof GlobalPortsHostSchema>
export type GlobalPortsResponse = z.infer<typeof GlobalPortsResponseSchema>
export type GlobalServiceEntry = z.infer<typeof GlobalServiceEntrySchema>
export type GlobalServicesHost = z.infer<typeof GlobalServicesHostSchema>
export type GlobalServicesResponse = z.infer<
  typeof GlobalServicesResponseSchema
>
export type GlobalNetworkInterfaceSummary = z.infer<
  typeof GlobalNetworkInterfaceSummarySchema
>
export type GlobalNetworkHost = z.infer<typeof GlobalNetworkHostSchema>
export type GlobalNetworkResponse = z.infer<typeof GlobalNetworkResponseSchema>
export type GlobalFeatureEntry = z.infer<typeof GlobalFeatureEntrySchema>
export type GlobalFeaturesHost = z.infer<typeof GlobalFeaturesHostSchema>
export type GlobalFeaturesResponse = z.infer<
  typeof GlobalFeaturesResponseSchema
>
export type GlobalFsIndexHost = z.infer<typeof GlobalFsIndexHostSchema>
export type GlobalFsIndexResponse = z.infer<typeof GlobalFsIndexResponseSchema>
export type GlobalStoreHost = z.infer<typeof GlobalStoreHostSchema>
export type GlobalStoreResponse = z.infer<typeof GlobalStoreResponseSchema>
export type GlobalToolsHost = z.infer<typeof GlobalToolsHostSchema>
export type GlobalToolsResponse = z.infer<typeof GlobalToolsResponseSchema>
export type GlobalSpeedtestBody = z.infer<typeof GlobalSpeedtestBodySchema>
export type SpeedtestTransfer = z.infer<typeof SpeedtestTransferSchema>
export type GlobalSpeedtestResult = z.infer<typeof GlobalSpeedtestResultSchema>
export type SelfDeployBuildTarget = z.infer<typeof SelfDeployBuildTargetSchema>
export type SelfDeployBuildBody = z.input<typeof SelfDeployBuildBodySchema>
export type SelfDeployTargetKind = z.infer<typeof SelfDeployTargetKindSchema>
export type SelfDeployRuntimeMode = z.infer<typeof SelfDeployRuntimeModeSchema>
export type SelfDeployRestartMethod = z.infer<
  typeof SelfDeployRestartMethodSchema
>
export type SelfDeployNodeInfo = z.infer<typeof SelfDeployNodeInfoSchema>
export type GlobalSelfDeployHost = z.infer<typeof GlobalSelfDeployHostSchema>
export type GlobalSelfDeployResponse = z.infer<
  typeof GlobalSelfDeployResponseSchema
>
export type GlobalSelfDeploySyncBody = z.input<
  typeof GlobalSelfDeploySyncBodySchema
>
export type SelfDeployTargetStatus = z.infer<
  typeof SelfDeployTargetStatusSchema
>
export type SelfDeployTargetProgress = z.infer<
  typeof SelfDeployTargetProgressSchema
>
export type SelfDeployJobStatus = z.infer<typeof SelfDeployJobStatusSchema>
export type SelfDeployJob = z.infer<typeof SelfDeployJobSchema>
export type SelfDeployJobNullable = z.infer<typeof SelfDeployJobNullableSchema>
export type GlobalDataSyncItemKey = z.infer<typeof GlobalDataSyncItemKeySchema>
export type GlobalDataSyncItemStatus = z.infer<
  typeof GlobalDataSyncItemStatusSchema
>
export type GlobalDataSyncHostNode = z.infer<
  typeof GlobalDataSyncHostNodeSchema
>
export type GlobalDataSyncItem = z.infer<typeof GlobalDataSyncItemSchema>
export type GlobalDataSyncResponse = z.infer<
  typeof GlobalDataSyncResponseSchema
>
export type GlobalDataSyncExecuteBody = z.infer<
  typeof GlobalDataSyncExecuteBodySchema
>
export type GlobalDataSyncTargetOutcome = z.infer<
  typeof GlobalDataSyncTargetOutcomeSchema
>
export type GlobalDataSyncTargetResult = z.infer<
  typeof GlobalDataSyncTargetResultSchema
>
export type GlobalDataSyncExecuteResult = z.infer<
  typeof GlobalDataSyncExecuteResultSchema
>
export type GlobalMenuLayout = z.infer<typeof GlobalMenuLayoutSchema>
export type GlobalMenuLayoutResponse = z.infer<
  typeof GlobalMenuLayoutResponseSchema
>
export type UpdateGlobalMenuLayoutBody = z.infer<
  typeof UpdateGlobalMenuLayoutBodySchema
>
export type GlobalMenuLayoutSyncFailure = z.infer<
  typeof GlobalMenuLayoutSyncFailureSchema
>
export type UpdateGlobalMenuLayoutResponse = z.infer<
  typeof UpdateGlobalMenuLayoutResponseSchema
>

import type {
  InstallToolBodySchema,
  InstallToolResultSchema,
  ToolCategorySchema,
  ToolPackageManagerSchema,
  ToolPlatformSchema,
  ToolStatusItemSchema,
  ToolsOverviewSchema,
  ToolsSummarySchema,
} from "./schemas/tools"

export type ToolCategory = z.infer<typeof ToolCategorySchema>
export type ToolPackageManager = z.infer<typeof ToolPackageManagerSchema>
export type ToolPlatform = z.infer<typeof ToolPlatformSchema>
export type ToolStatusItem = z.infer<typeof ToolStatusItemSchema>
export type ToolsSummary = z.infer<typeof ToolsSummarySchema>
export type ToolsOverview = z.infer<typeof ToolsOverviewSchema>
export type InstallToolBody = z.infer<typeof InstallToolBodySchema>
export type InstallToolResult = z.infer<typeof InstallToolResultSchema>

import type {
  GoogleChromeAccountSchema,
  GoogleChromeCookieSummarySchema,
  GoogleChromeInspectBodySchema,
  GoogleChromeInspectResponseSchema,
  GoogleChromeLiveAccountSchema,
  GoogleChromeOverviewSchema,
  GoogleChromeProfileSchema,
  GoogleChromeSecretBodySchema,
  GoogleChromeSecretKindSchema,
  GoogleChromeSecretResponseSchema,
  GoogleConnectedAppItemSchema,
  GoogleCredentialInspectResponseSchema,
  GoogleCredentialSecretBodySchema,
  GoogleCredentialSecretResponseSchema,
  GoogleCredentialSourceSchema,
  GoogleCredentialsOverviewSchema,
  GoogleCredentialTargetBodySchema,
  GoogleGeminiCliCredentialSchema,
  GoogleGmailMessageSchema,
  GoogleGmailUnreadSchema,
  GoogleIdTokenClaimsSchema,
  GoogleKeychainCredentialSchema,
  GoogleLiveChromeAccountSchema,
  GoogleLiveChromeProfileSchema,
  GoogleLiveItemBodySchema,
  GoogleLiveItemKeySchema,
  GoogleLiveItemResponseSchema,
  GoogleLiveOAuthResultSchema,
  GoogleLocationLanguageDataSchema,
  GoogleModelQuotaSchema,
  GoogleOneStorageDataSchema,
  GooglePaymentsCardGroupSchema,
  GooglePaymentsDataSchema,
  GoogleProfileFieldItemSchema,
  GoogleQuotaBucketSchema,
  GoogleQuotaGroupSchema,
  GoogleRemoteTokenInfoSchema,
  GoogleRemoteUserInfoSchema,
  GoogleStorageBreakdownItemSchema,
  GoogleSubscriptionItemSchema,
  GoogleTokenDigestSchema,
  GoogleTokenFieldSchema,
  GoogleToolAccountSchema,
  GoogleToolsPoolSchema,
} from "./schemas/google"

export type GoogleChromeAccount = z.infer<typeof GoogleChromeAccountSchema>
export type GoogleChromeCookieSummary = z.infer<
  typeof GoogleChromeCookieSummarySchema
>
export type GoogleChromeProfile = z.infer<typeof GoogleChromeProfileSchema>
export type GoogleChromeOverview = z.infer<typeof GoogleChromeOverviewSchema>
export type GoogleChromeSecretKind = z.infer<
  typeof GoogleChromeSecretKindSchema
>
export type GoogleChromeSecretBody = z.infer<
  typeof GoogleChromeSecretBodySchema
>
export type GoogleChromeSecretResponse = z.infer<
  typeof GoogleChromeSecretResponseSchema
>
export type GoogleChromeInspectBody = z.infer<
  typeof GoogleChromeInspectBodySchema
>
export type GoogleChromeLiveAccount = z.infer<
  typeof GoogleChromeLiveAccountSchema
>
export type GoogleChromeInspectResponse = z.infer<
  typeof GoogleChromeInspectResponseSchema
>
export type GoogleCredentialSource = z.infer<
  typeof GoogleCredentialSourceSchema
>
export type GoogleTokenField = z.infer<typeof GoogleTokenFieldSchema>
export type GoogleTokenDigest = z.infer<typeof GoogleTokenDigestSchema>
export type GoogleIdTokenClaims = z.infer<typeof GoogleIdTokenClaimsSchema>
export type GoogleKeychainCredential = z.infer<
  typeof GoogleKeychainCredentialSchema
>
export type GoogleGeminiCliCredential = z.infer<
  typeof GoogleGeminiCliCredentialSchema
>
export type GoogleQuotaBucket = z.infer<typeof GoogleQuotaBucketSchema>
export type GoogleQuotaGroup = z.infer<typeof GoogleQuotaGroupSchema>
export type GoogleModelQuota = z.infer<typeof GoogleModelQuotaSchema>
export type GoogleToolAccount = z.infer<typeof GoogleToolAccountSchema>
export type GoogleToolsPool = z.infer<typeof GoogleToolsPoolSchema>
export type GoogleCredentialsOverview = z.infer<
  typeof GoogleCredentialsOverviewSchema
>
export type GoogleCredentialTargetBody = z.infer<
  typeof GoogleCredentialTargetBodySchema
>
export type GoogleCredentialSecretBody = z.infer<
  typeof GoogleCredentialSecretBodySchema
>
export type GoogleCredentialSecretResponse = z.infer<
  typeof GoogleCredentialSecretResponseSchema
>
export type GoogleRemoteUserInfo = z.infer<typeof GoogleRemoteUserInfoSchema>
export type GoogleRemoteTokenInfo = z.infer<typeof GoogleRemoteTokenInfoSchema>
export type GoogleCredentialInspectResponse = z.infer<
  typeof GoogleCredentialInspectResponseSchema
>
export type GoogleGmailMessage = z.infer<typeof GoogleGmailMessageSchema>
export type GoogleGmailUnread = z.infer<typeof GoogleGmailUnreadSchema>
export type GoogleLiveChromeAccount = z.infer<
  typeof GoogleLiveChromeAccountSchema
>
export type GoogleLiveChromeProfile = z.infer<
  typeof GoogleLiveChromeProfileSchema
>
export type GoogleLiveOAuthResult = z.infer<typeof GoogleLiveOAuthResultSchema>
export type GoogleStorageBreakdownItem = z.infer<
  typeof GoogleStorageBreakdownItemSchema
>
export type GoogleOneStorageData = z.infer<typeof GoogleOneStorageDataSchema>
export type GoogleSubscriptionItem = z.infer<
  typeof GoogleSubscriptionItemSchema
>
export type GoogleConnectedAppItem = z.infer<
  typeof GoogleConnectedAppItemSchema
>
export type GoogleProfileFieldItem = z.infer<
  typeof GoogleProfileFieldItemSchema
>
export type GoogleLocationLanguageData = z.infer<
  typeof GoogleLocationLanguageDataSchema
>
export type GooglePaymentsCardGroup = z.infer<
  typeof GooglePaymentsCardGroupSchema
>
export type GooglePaymentsData = z.infer<typeof GooglePaymentsDataSchema>
export type GoogleLiveItemKey = z.infer<typeof GoogleLiveItemKeySchema>
export type GoogleLiveItemBody = z.infer<typeof GoogleLiveItemBodySchema>
export type GoogleLiveItemResponse = z.infer<
  typeof GoogleLiveItemResponseSchema
>
