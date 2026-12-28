import type {
  IosAptSourceSaveBody,
  IosCommandBody,
  IosControlActionBody,
  IosDeviceInput,
  IosDeviceUpdate,
  IosFileActionBody,
  IosFileArchiveBody,
  IosFileExtractBody,
  IosFileWriteBody,
  IosPackageActionBody,
  IosProcessKillBody,
  IosServiceActionBody,
  IosVncActionBody,
} from "@shared/api-contract"
import {
  actOnIosDeviceControl,
  actOnIosFile,
  actOnIosPackage,
  actOnIosService,
  actOnIosVnc,
  archiveIosFile,
  createIosDevice,
  deleteIosDevice,
  extractIosFile,
  fetchIosApps,
  fetchIosAptSources,
  fetchIosCommandHistory,
  fetchIosCrashLogs,
  fetchIosDeviceInfo,
  fetchIosDevices,
  fetchIosFileContent,
  fetchIosFiles,
  fetchIosNetworkOverview,
  fetchIosPackages,
  fetchIosPlistPreview,
  fetchIosProcesses,
  fetchIosServices,
  fetchIosSqliteQuery,
  fetchIosSqliteTables,
  fetchIosVncStatus,
  killIosProcess,
  probeAllIosDevices,
  probeIosDevice,
  runIosDeviceCommand,
  saveIosAptSource,
  saveIosFileContent,
  searchIosPackages,
  updateIosDevice,
  uploadIosFile,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const iosKeys = {
  all: ["ios"] as const,
  devices: ["ios", "devices"] as const,
  probeAll: ["ios", "probe-all"] as const,
  info: (id: string) => ["ios", "device", id, "info"] as const,
  history: (id: string) => ["ios", "device", id, "history"] as const,
  apps: (id: string) => ["ios", "device", id, "apps"] as const,
  packages: (id: string, query: string) =>
    ["ios", "device", id, "packages", query] as const,
  packageSearch: (id: string, query: string) =>
    ["ios", "device", id, "package-search", query] as const,
  aptSources: (id: string) => ["ios", "device", id, "apt-sources"] as const,
  processes: (id: string) => ["ios", "device", id, "processes"] as const,
  services: (id: string) => ["ios", "device", id, "services"] as const,
  crashLogs: (id: string) => ["ios", "device", id, "crash-logs"] as const,
  files: (id: string, dirPath: string) =>
    ["ios", "device", id, "files", dirPath] as const,
  fileContent: (id: string, filePath: string) =>
    ["ios", "device", id, "file-content", filePath] as const,
  vncStatus: (id: string) => ["ios", "device", id, "vnc-status"] as const,
  network: (id: string) => ["ios", "device", id, "network"] as const,
  plistPreview: (id: string, filePath: string, format: string) =>
    ["ios", "device", id, "plist", filePath, format] as const,
  sqliteTables: (id: string, filePath: string) =>
    ["ios", "device", id, "sqlite-tables", filePath] as const,
  sqliteQuery: (id: string, filePath: string, table: string, limit: number) =>
    ["ios", "device", id, "sqlite-query", filePath, table, limit] as const,
}

export const useIosDevices = () =>
  useQuery({
    queryKey: iosKeys.devices,
    queryFn: fetchIosDevices,
    staleTime: 10_000,
  })

export const useProbeAllIosDevices = () =>
  useMutation({
    mutationFn: probeAllIosDevices,
    onError: (err) => toast.error(describeError(err)),
  })

export const useProbeIosDevice = () =>
  useMutation({
    mutationFn: (id: string) => probeIosDevice(id),
    onError: (err) => toast.error(describeError(err)),
  })

export const useCreateIosDevice = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosDeviceInput) => createIosDevice(body),
    onSuccess: (device) => {
      toast.success(`已添加设备「${device.name}」`)
      void qc.invalidateQueries({ queryKey: iosKeys.devices })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useUpdateIosDevice = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: IosDeviceUpdate }) =>
      updateIosDevice(id, body),
    onSuccess: (device) => {
      toast.success(`已更新设备「${device.name}」`)
      void qc.invalidateQueries({ queryKey: iosKeys.devices })
      void qc.invalidateQueries({ queryKey: iosKeys.info(device.id) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useDeleteIosDevice = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteIosDevice(id),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: iosKeys.devices })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosDeviceInfo = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.info(id ?? ""),
    queryFn: () => fetchIosDeviceInfo(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 15_000,
    retry: false,
  })

export const useIosCommandHistory = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.history(id ?? ""),
    queryFn: () => fetchIosCommandHistory(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 5_000,
  })

export const useRunIosCommand = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosCommandBody) => runIosDeviceCommand(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: iosKeys.history(id) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosControlAction = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosControlActionBody) => actOnIosDeviceControl(id, body),
    onSuccess: (res) => {
      toast.success(res.message)
      if (
        res.action === "sbreload" ||
        res.action === "ldrestart" ||
        res.action === "reboot"
      ) {
        void qc.invalidateQueries({ queryKey: iosKeys.info(id) })
      }
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosApps = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.apps(id ?? ""),
    queryFn: () => fetchIosApps(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 30_000,
    retry: false,
  })

export const useIosPackages = (id: string | null, query = "", enabled = true) =>
  useQuery({
    queryKey: iosKeys.packages(id ?? "", query),
    queryFn: () => fetchIosPackages(id ?? "", query),
    enabled: enabled && Boolean(id),
    staleTime: 30_000,
    retry: false,
  })

export const useIosPackageSearch = (
  id: string | null,
  query: string,
  enabled = false
) =>
  useQuery({
    queryKey: iosKeys.packageSearch(id ?? "", query),
    queryFn: () => searchIosPackages(id ?? "", query),
    enabled: enabled && Boolean(id) && query.trim().length > 0,
    staleTime: 15_000,
    retry: false,
  })

export const useIosPackageAction = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosPackageActionBody) => actOnIosPackage(id, body),
    onSuccess: (res, vars) => {
      if (res.exitCode === 0) {
        toast.success(`操作完成（${vars.action}）`)
      } else if (res.timedOut) {
        toast.error("操作超时，结果未知，请刷新状态核实")
      } else {
        toast.error(`操作退出码 ${res.exitCode}`)
      }
      void qc.invalidateQueries({ queryKey: iosKeys.history(id) })
      if (
        vars.action === "install" ||
        vars.action === "remove" ||
        vars.action === "upgrade" ||
        vars.action === "install-deb"
      ) {
        void qc.invalidateQueries({
          queryKey: ["ios", "device", id, "packages"],
        })
        void qc.invalidateQueries({ queryKey: iosKeys.info(id) })
      }
      if (vars.action === "update") {
        void qc.invalidateQueries({ queryKey: iosKeys.aptSources(id) })
      }
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosAptSources = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.aptSources(id ?? ""),
    queryFn: () => fetchIosAptSources(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 20_000,
    retry: false,
  })

export const useSaveIosAptSource = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosAptSourceSaveBody) => saveIosAptSource(id, body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: iosKeys.aptSources(id) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosProcesses = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.processes(id ?? ""),
    queryFn: () => fetchIosProcesses(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 5_000,
    retry: false,
  })

export const useKillIosProcess = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosProcessKillBody) => killIosProcess(id, body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: iosKeys.processes(id) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosServices = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.services(id ?? ""),
    queryFn: () => fetchIosServices(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 10_000,
    retry: false,
  })

export const useActOnIosService = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosServiceActionBody) => actOnIosService(id, body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: iosKeys.services(id) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosCrashLogs = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.crashLogs(id ?? ""),
    queryFn: () => fetchIosCrashLogs(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 15_000,
    retry: false,
  })

export const useIosFiles = (
  id: string | null,
  dirPath: string,
  enabled = true
) =>
  useQuery({
    queryKey: iosKeys.files(id ?? "", dirPath),
    queryFn: () => fetchIosFiles(id ?? "", dirPath),
    enabled: enabled && Boolean(id) && Boolean(dirPath),
    staleTime: 5_000,
    retry: false,
  })

export const useIosFileContent = (id: string | null, filePath: string | null) =>
  useQuery({
    queryKey: iosKeys.fileContent(id ?? "", filePath ?? ""),
    queryFn: () => fetchIosFileContent(id ?? "", filePath ?? ""),
    enabled: Boolean(id && filePath),
    staleTime: 0,
    retry: false,
  })

export const useSaveIosFileContent = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosFileWriteBody) => saveIosFileContent(id, body),
    onSuccess: (res, vars) => {
      toast.success(res.message)
      void qc.invalidateQueries({
        queryKey: iosKeys.fileContent(id, vars.path),
      })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useActOnIosFile = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosFileActionBody) => actOnIosFile(id, body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: ["ios", "device", id, "files"] })
      void qc.invalidateQueries({ queryKey: iosKeys.crashLogs(id) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useUploadIosFile = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ targetPath, file }: { targetPath: string; file: File }) =>
      uploadIosFile(id, targetPath, file),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: ["ios", "device", id, "files"] })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosVncStatus = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.vncStatus(id ?? ""),
    queryFn: () => fetchIosVncStatus(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 5_000,
    retry: false,
  })

export const useIosVncAction = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosVncActionBody) => actOnIosVnc(id, body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: iosKeys.vncStatus(id) })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useIosNetworkOverview = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: iosKeys.network(id ?? ""),
    queryFn: () => fetchIosNetworkOverview(id ?? ""),
    enabled: enabled && Boolean(id),
    staleTime: 10_000,
    retry: false,
  })

export const useIosPlistPreview = (
  id: string | null,
  filePath: string | null,
  format: "json" | "xml" | "text",
  enabled = true
) =>
  useQuery({
    queryKey: iosKeys.plistPreview(id ?? "", filePath ?? "", format),
    queryFn: () => fetchIosPlistPreview(id ?? "", filePath ?? "", format),
    enabled: enabled && Boolean(id && filePath),
    staleTime: 0,
    retry: false,
  })

export const useIosSqliteTables = (
  id: string | null,
  filePath: string | null,
  enabled = true
) =>
  useQuery({
    queryKey: iosKeys.sqliteTables(id ?? "", filePath ?? ""),
    queryFn: () => fetchIosSqliteTables(id ?? "", filePath ?? ""),
    enabled: enabled && Boolean(id && filePath),
    staleTime: 0,
    retry: false,
  })

export const useIosSqliteQuery = (
  id: string | null,
  filePath: string | null,
  table: string | null,
  limit = 50
) =>
  useQuery({
    queryKey: iosKeys.sqliteQuery(id ?? "", filePath ?? "", table ?? "", limit),
    queryFn: () =>
      fetchIosSqliteQuery(id ?? "", filePath ?? "", table ?? "", limit),
    enabled: Boolean(id && filePath && table),
    staleTime: 0,
    retry: false,
  })

export const useArchiveIosFile = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosFileArchiveBody) => archiveIosFile(id, body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: ["ios", "device", id, "files"] })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}

export const useExtractIosFile = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: IosFileExtractBody) => extractIosFile(id, body),
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: ["ios", "device", id, "files"] })
    },
    onError: (err) => toast.error(describeError(err)),
  })
}
