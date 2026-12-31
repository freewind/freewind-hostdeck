import type {
  AndroidAdbBatchUninstallBody,
  AndroidAdbConnectionBody,
  AndroidAdbControlBody,
  AndroidAdbInstallBody,
  AndroidAdbLogcatQuery,
  AndroidAdbPackageActionBody,
  AndroidAdbPackagesQuery,
  AndroidAdbShellBody,
  AndroidAdbTransferBody,
  AndroidAvdActionBody,
  AndroidAvdCreateBody,
  AndroidImeInputBody,
  AndroidImeSwitchBody,
  AndroidQuickActionUpsertBody,
  AndroidRedroidActionBody,
  AndroidRedroidRestartPolicyBody,
  AndroidRedroidStartBody,
  AndroidRedroidVmAutoStartBody,
  AndroidScrcpyStartBody,
  AndroidScrcpyStopBody,
} from "@shared/api-contract"
import {
  actOnAndroidAdbConnection,
  actOnAndroidAdbPackage,
  actOnAndroidAvd,
  actOnAndroidRedroidContainer,
  actOnAndroidRedroidVm,
  captureAndroidAdbScreenshot,
  controlAndroidAdbDevice,
  createAndroidAvd,
  createAndroidQuickAction,
  deleteAndroidQuickAction,
  fetchAndroidAdbDeviceInfo,
  fetchAndroidAdbDevices,
  fetchAndroidAdbFingerprint,
  fetchAndroidAdbLogcat,
  fetchAndroidAdbPackages,
  fetchAndroidAvdLogs,
  fetchAndroidAvds,
  fetchAndroidImeStatus,
  fetchAndroidOverview,
  fetchAndroidQuickActionRuns,
  fetchAndroidQuickActions,
  fetchAndroidRedroid,
  fetchAndroidRedroidLogs,
  fetchAndroidScrcpyLogs,
  fetchAndroidScrcpyStatus,
  fetchDockerContainerLogs,
  fetchDockerContainers,
  fetchDockerImages,
  fetchDockerOverview,
  fetchNapcatStatus,
  fetchQqAssets,
  installAndroidAdbApk,
  runAndroidAdbShell,
  runAndroidQuickAction,
  sendAndroidImeInput,
  startAndroidRedroidContainer,
  startAndroidScrcpy,
  stopAndroidScrcpy,
  switchAndroidIme,
  transferAndroidAdbFile,
  uninstallAndroidAdbPackagesBatch,
  updateAndroidQuickAction,
  updateAndroidRedroidRestartPolicy,
  updateAndroidRedroidVmAutoStart,
  viewAndroidRedroidContainer,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const androidKeys = {
  all: ["android"] as const,
  overview: ["android", "overview"] as const,
  adbDevices: ["android", "adb", "devices"] as const,
  adbDeviceInfo: (serial: string) =>
    ["android", "adb", "device-info", serial] as const,
  adbFingerprint: (serial: string) =>
    ["android", "adb", "fingerprint", serial] as const,
  adbPackages: (serial: string, scope: string, query: string) =>
    ["android", "adb", "packages", serial, scope, query] as const,
  adbLogcat: (serial: string, lines: number, level: string, filter: string) =>
    ["android", "adb", "logcat", serial, lines, level, filter] as const,
  scrcpy: ["android", "scrcpy"] as const,
  scrcpyForHost: (hostId?: string) =>
    hostId
      ? (["android", "scrcpy", hostId] as const)
      : (["android", "scrcpy"] as const),
  scrcpyLogs: (target: string, hostId?: string) =>
    hostId
      ? (["android", "scrcpy", "logs", target, hostId] as const)
      : (["android", "scrcpy", "logs", target] as const),
  imeStatus: (serial?: string | null, hostId?: string) =>
    ["android", "ime", "status", hostId ?? "active", serial ?? "self"] as const,
  avds: ["android", "avds"] as const,
  avdLogs: (name: string) => ["android", "avds", "logs", name] as const,
  redroid: ["android", "redroid"] as const,
  redroidLogs: (id: number) => ["android", "redroid", "logs", id] as const,
  actions: ["android", "actions"] as const,
  actionRuns: ["android", "actions", "runs"] as const,
  qqAssetsForAction: ["android", "actions", "qq-assets"] as const,
  napcatContainers: ["android", "napcat", "containers"] as const,
  napcatStatus: ["android", "napcat", "status"] as const,
  colimaOverview: ["android", "colima", "overview"] as const,
  colimaImages: ["android", "colima", "images"] as const,
  colimaContainerLogs: (containerId: string) =>
    ["android", "colima", "logs", containerId] as const,
}

export const useAndroidOverview = () =>
  useQuery({
    queryKey: androidKeys.overview,
    queryFn: fetchAndroidOverview,
    staleTime: 10_000,
  })

export const useAndroidAdbDevices = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.adbDevices,
    queryFn: fetchAndroidAdbDevices,
    enabled,
    staleTime: 4_000,
  })

export const useAndroidAdbDeviceInfo = (serial: string | null) =>
  useQuery({
    queryKey: androidKeys.adbDeviceInfo(serial ?? ""),
    queryFn: () => fetchAndroidAdbDeviceInfo(serial ?? ""),
    enabled: Boolean(serial),
    staleTime: 10_000,
  })

export const useAndroidAdbFingerprint = (
  serial: string | null,
  enabled = false
) =>
  useQuery({
    queryKey: androidKeys.adbFingerprint(serial ?? ""),
    queryFn: () => fetchAndroidAdbFingerprint(serial ?? ""),
    enabled: enabled && Boolean(serial),
    staleTime: 30_000,
  })

export const useAndroidAdbPackages = (
  query: AndroidAdbPackagesQuery,
  enabled = true
) =>
  useQuery({
    queryKey: androidKeys.adbPackages(
      query.serial,
      query.scope,
      query.query ?? ""
    ),
    queryFn: () => fetchAndroidAdbPackages(query),
    enabled: enabled && Boolean(query.serial),
    staleTime: 10_000,
  })

export const useAndroidAdbLogcat = (
  query: AndroidAdbLogcatQuery,
  enabled = false
) =>
  useQuery({
    queryKey: androidKeys.adbLogcat(
      query.serial,
      query.lines,
      query.level,
      query.filter ?? ""
    ),
    queryFn: () => fetchAndroidAdbLogcat(query),
    enabled: enabled && Boolean(query.serial),
    staleTime: 0,
  })

export const useAndroidAdbConnection = (hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidAdbConnectionBody) =>
      actOnAndroidAdbConnection(body, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.all })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidAdbShell = () =>
  useMutation({
    mutationFn: (body: AndroidAdbShellBody) => runAndroidAdbShell(body),
    onError: (err) => toast.error(describeError(err)),
  })

export const useAndroidAdbControl = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidAdbControlBody) => controlAndroidAdbDevice(body),
    onSuccess: (res, vars) => {
      toast.success(res.message)
      if (vars.action === "reboot") {
        void qc.invalidateQueries({ queryKey: androidKeys.adbDevices })
        void qc.invalidateQueries({ queryKey: androidKeys.overview })
      }
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidAdbScreenshot = () =>
  useMutation({
    mutationFn: (serial: string) => captureAndroidAdbScreenshot(serial),
    onError: (err) => toast.error(describeError(err)),
  })

export const useAndroidAdbPackageAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidAdbPackageActionBody) =>
      actOnAndroidAdbPackage(body),
    onSuccess: (res, vars) => {
      toast.success(res.message)
      if (vars.action === "uninstall") {
        void qc.invalidateQueries({
          queryKey: ["android", "adb", "packages", vars.serial],
        })
      }
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidAdbBatchUninstall = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidAdbBatchUninstallBody) =>
      uninstallAndroidAdbPackagesBatch(body),
    onSuccess: (res, vars) => {
      if (res.failedCount === 0) {
        toast.success(`已卸载 ${res.succeededCount} 个应用`)
      } else if (res.succeededCount === 0) {
        toast.error(`批量卸载失败（共 ${res.failedCount} 个应用）`)
      } else {
        toast.warning(
          `已卸载 ${res.succeededCount} 个应用，${res.failedCount} 个失败`
        )
      }
      void qc.invalidateQueries({
        queryKey: ["android", "adb", "packages", vars.serial],
      })
    },
    onError: (err, vars) => {
      toast.error(describeError(err))
      void qc.invalidateQueries({
        queryKey: ["android", "adb", "packages", vars.serial],
      })
    },
  })
}

export const useAndroidAdbInstall = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidAdbInstallBody) => installAndroidAdbApk(body),
    onSuccess: (res, vars) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: ["android", "adb", "packages", vars.serial],
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidAdbTransfer = () =>
  useMutation({
    mutationFn: (body: AndroidAdbTransferBody) => transferAndroidAdbFile(body),
    onSuccess: (res) => toast.success(res.message),
    onError: (err) => toast.error(describeError(err)),
  })

export const useAndroidScrcpyStatus = (enabled = true, hostId?: string) =>
  useQuery({
    queryKey: androidKeys.scrcpyForHost(hostId),
    queryFn: () => fetchAndroidScrcpyStatus(hostId),
    enabled,
    staleTime: 3_000,
  })

export const useAndroidScrcpyLogs = (target: string | null, hostId?: string) =>
  useQuery({
    queryKey: androidKeys.scrcpyLogs(target ?? "", hostId),
    queryFn: () => fetchAndroidScrcpyLogs(target ?? "", 160, hostId),
    enabled: Boolean(target),
    staleTime: 0,
  })

export const useStartAndroidScrcpy = (hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidScrcpyStartBody) =>
      startAndroidScrcpy(body, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.scrcpy })
      void qc.invalidateQueries({ queryKey: androidKeys.overview })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useStopAndroidScrcpy = (hostId?: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidScrcpyStopBody) =>
      stopAndroidScrcpy(body, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.scrcpy })
      void qc.invalidateQueries({ queryKey: androidKeys.overview })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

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

export const useUpdateRedroidVmAutoStart = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidRedroidVmAutoStartBody) =>
      updateAndroidRedroidVmAutoStart(body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.redroid })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useUpdateRedroidRestartPolicy = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidRedroidRestartPolicyBody) =>
      updateAndroidRedroidRestartPolicy(body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.redroid })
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

export const useViewRedroidContainer = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => viewAndroidRedroidContainer({ id }),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.scrcpy })
      void qc.invalidateQueries({ queryKey: androidKeys.overview })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidQuickActions = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.actions,
    queryFn: fetchAndroidQuickActions,
    enabled,
    staleTime: 10_000,
  })

export const useAndroidQuickActionRuns = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.actionRuns,
    queryFn: () => fetchAndroidQuickActionRuns(20),
    enabled,
    staleTime: 1_500,
    refetchInterval: (query) =>
      query.state.data?.runs.some((run) => run.status === "running")
        ? 1_500
        : false,
  })

export const useQqAssetsForAndroidAction = (enabled = false) =>
  useQuery({
    queryKey: androidKeys.qqAssetsForAction,
    queryFn: () => fetchQqAssets(),
    enabled,
    staleTime: 30_000,
  })

export const useCreateAndroidQuickAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidQuickActionUpsertBody) =>
      createAndroidQuickAction(body),
    onSuccess: () => {
      toast.success("已新建快捷动作")
      void qc.invalidateQueries({ queryKey: androidKeys.actions })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useUpdateAndroidQuickAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string
      body: AndroidQuickActionUpsertBody
    }) => updateAndroidQuickAction(id, body),
    onSuccess: () => {
      toast.success("已保存快捷动作")
      void qc.invalidateQueries({ queryKey: androidKeys.actions })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useDeleteAndroidQuickAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteAndroidQuickAction(id),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: androidKeys.actions })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useRunAndroidQuickAction = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => runAndroidQuickAction(id),
    onSuccess: (res) => {
      toast.success(`已开始执行「${res.run.actionName}」`)
      void qc.invalidateQueries({ queryKey: androidKeys.actionRuns })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useAndroidNapcatContainers = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.napcatContainers,
    queryFn: () => fetchDockerContainers(),
    enabled,
    staleTime: 5_000,
    retry: false,
  })

export const useAndroidNapcatStatus = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.napcatStatus,
    queryFn: () => fetchNapcatStatus(),
    enabled,
    staleTime: 5_000,
    retry: false,
  })

export const useAndroidColimaOverview = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.colimaOverview,
    queryFn: () => fetchDockerOverview(),
    enabled,
    staleTime: 5_000,
    retry: false,
  })

export const useAndroidColimaImages = (enabled = true) =>
  useQuery({
    queryKey: androidKeys.colimaImages,
    queryFn: () => fetchDockerImages(),
    enabled,
    staleTime: 10_000,
    retry: false,
  })

export const useAndroidColimaContainerLogs = (
  containerId: string | null,
  tail = 200
) =>
  useQuery({
    queryKey: androidKeys.colimaContainerLogs(containerId ?? ""),
    queryFn: () =>
      fetchDockerContainerLogs({ containerId: containerId ?? "", tail }),
    enabled: Boolean(containerId),
    staleTime: 0,
    retry: false,
  })

export const useAndroidImeStatus = (
  serial?: string | null,
  hostId?: string,
  enabled = true
) =>
  useQuery({
    queryKey: androidKeys.imeStatus(serial, hostId),
    queryFn: () => fetchAndroidImeStatus(serial ? { serial } : {}, hostId),
    enabled,
    staleTime: 3_000,
    retry: false,
  })

export const useSwitchAndroidIme = (
  serial?: string | null,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidImeSwitchBody) => switchAndroidIme(body, hostId),
    onSuccess: (res) => {
      toast.success(res.message)
      qc.setQueryData(androidKeys.imeStatus(serial, hostId), res.status)
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useSendAndroidImeInput = (
  serial?: string | null,
  hostId?: string
) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AndroidImeInputBody) =>
      sendAndroidImeInput(body, hostId),
    onSuccess: (res) => {
      qc.setQueryData(androidKeys.imeStatus(serial, hostId), res.status)
    },
    onError: (err) => toast.error(describeError(err)),
  })
}
