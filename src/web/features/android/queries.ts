import type {
  AndroidAvdActionBody,
  AndroidAvdCreateBody,
  AndroidRedroidActionBody,
  AndroidRedroidStartBody,
} from "@shared/api-contract"
import {
  actOnAndroidAvd,
  actOnAndroidRedroidContainer,
  actOnAndroidRedroidVm,
  createAndroidAvd,
  fetchAndroidAvdLogs,
  fetchAndroidAvds,
  fetchAndroidOverview,
  fetchAndroidRedroid,
  fetchAndroidRedroidLogs,
  startAndroidRedroidContainer,
  viewAndroidRedroidContainer,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const androidKeys = {
  all: ["android"] as const,
  overview: ["android", "overview"] as const,
  avds: ["android", "avds"] as const,
  avdLogs: (name: string) => ["android", "avds", "logs", name] as const,
  redroid: ["android", "redroid"] as const,
  redroidLogs: (id: number) => ["android", "redroid", "logs", id] as const,
}

export const useAndroidOverview = () =>
  useQuery({
    queryKey: androidKeys.overview,
    queryFn: fetchAndroidOverview,
    staleTime: 10_000,
  })

export const useAndroidAvds = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.avds,
    queryFn: fetchAndroidAvds,
    enabled,
    staleTime: 5_000,
  })

export const useAndroidRedroid = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.redroid,
    queryFn: fetchAndroidRedroid,
    enabled,
    staleTime: 5_000,
  })

export const useAndroidAvdLogs = (name: string | null) =>
  useQuery({
    queryKey: androidKeys.avdLogs(name ?? ""),
    queryFn: () => fetchAndroidAvdLogs(name ?? "", 160),
    enabled: Boolean(name),
    staleTime: 0,
  })

export const useAndroidRedroidLogs = (id: number | null) =>
  useQuery({
    queryKey: androidKeys.redroidLogs(id ?? 0),
    queryFn: () => fetchAndroidRedroidLogs(id ?? 0, 160),
    enabled: id !== null && id > 0,
    staleTime: 0,
  })

export const useCreateAndroidAvd = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidAvdCreateBody) => createAndroidAvd(body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidAvdAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidAvdActionBody) => actOnAndroidAvd(body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidRedroidVmAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (action: "start" | "stop") => actOnAndroidRedroidVm({ action }),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useStartRedroidContainer = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidRedroidStartBody) =>
      startAndroidRedroidContainer(body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidRedroidAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidRedroidActionBody) =>
      actOnAndroidRedroidContainer(body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useViewRedroidContainer = () =>
  useMutation({
    mutationFn: (id: number) => viewAndroidRedroidContainer({ id }),
    onSuccess: (res) => {
      toast.success(res.message)
    },
    onError: (err) => toast.error(describeError(err)),
  })
