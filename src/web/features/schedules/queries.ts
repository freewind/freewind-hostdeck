import {
  type CreateScheduleJobBody,
  createScheduleJob,
  deleteScheduleJob,
  fetchRecentScheduleRuns,
  fetchScheduleRunDetail,
  fetchScheduleRuns,
  fetchSchedules,
  fetchSystemSchedules,
  type RunSystemCrontabBody,
  runScheduleJobNow,
  runSystemCrontabCommand,
  saveSystemCrontab,
  type UpdateScheduleJobBody,
  updateScheduleJob,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const schedulesKeys = {
  all: ["schedules"] as const,
  list: () => [...schedulesKeys.all, "list"] as const,
  recentRuns: (limit: number) =>
    [...schedulesKeys.all, "recent-runs", limit] as const,
  jobRuns: (jobId: string, limit: number) =>
    [...schedulesKeys.all, "job-runs", jobId, limit] as const,
  runDetail: (runId: string) =>
    [...schedulesKeys.all, "run-detail", runId] as const,
  system: () => [...schedulesKeys.all, "system"] as const,
}

export const useSchedulesQuery = () =>
  useQuery({
    queryKey: schedulesKeys.list(),
    queryFn: fetchSchedules,
    refetchInterval: (query) => {
      const hasRunning = query.state.data?.jobs.some(
        (job) => job.runningCount > 0 || job.lastStatus === "running"
      )
      return hasRunning ? 2_000 : 15_000
    },
  })

export const useRecentScheduleRunsQuery = (limit = 50, enabled = true) =>
  useQuery({
    queryKey: schedulesKeys.recentRuns(limit),
    queryFn: () => fetchRecentScheduleRuns(limit),
    enabled,
    refetchInterval: (query) => {
      const hasRunning = query.state.data?.runs.some(
        (run) => run.status === "running"
      )
      return hasRunning ? 2_000 : 15_000
    },
  })

export const useJobScheduleRunsQuery = (jobId: string | null, limit = 50) =>
  useQuery({
    queryKey: schedulesKeys.jobRuns(jobId ?? "", limit),
    queryFn: () => fetchScheduleRuns(jobId ?? "", limit),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      const hasRunning = query.state.data?.runs.some(
        (run) => run.status === "running"
      )
      return hasRunning ? 2_000 : false
    },
  })

export const useScheduleRunDetailQuery = (runId: string | null) =>
  useQuery({
    queryKey: schedulesKeys.runDetail(runId ?? ""),
    queryFn: () => fetchScheduleRunDetail(runId ?? ""),
    enabled: Boolean(runId),
    refetchInterval: (query) =>
      query.state.data?.status === "running" ? 1_500 : false,
  })

export const useSystemSchedulesQuery = (enabled = true) =>
  useQuery({
    queryKey: schedulesKeys.system(),
    queryFn: fetchSystemSchedules,
    enabled,
  })

export const useScheduleMutations = () => {
  const queryClient = useQueryClient()
  const invalidateAll = () =>
    queryClient.invalidateQueries({ queryKey: schedulesKeys.all })

  const create = useMutation({
    mutationFn: (body: CreateScheduleJobBody) => createScheduleJob(body),
    onSuccess: invalidateAll,
  })

  const update = useMutation({
    mutationFn: (input: { id: string; body: UpdateScheduleJobBody }) =>
      updateScheduleJob(input.id, input.body),
    onSuccess: invalidateAll,
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteScheduleJob(id),
    onSuccess: invalidateAll,
  })

  const runNow = useMutation({
    mutationFn: (id: string) => runScheduleJobNow(id),
    onSuccess: invalidateAll,
  })

  const saveCrontab = useMutation({
    mutationFn: (raw: string) => saveSystemCrontab(raw),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: schedulesKeys.system() }),
  })

  const runCrontab = useMutation({
    mutationFn: (body: RunSystemCrontabBody) => runSystemCrontabCommand(body),
  })

  return { create, update, remove, runNow, saveCrontab, runCrontab }
}
