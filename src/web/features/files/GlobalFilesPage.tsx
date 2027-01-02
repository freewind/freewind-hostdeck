import { PageHeader } from "@freewind-ui/components/page-header"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import type { FileConflictPolicy } from "@shared/api-contract"
import {
  copyEntries,
  crossHostTransferEntries,
  fetchDirectory,
  moveEntries,
} from "@shared/client-api"
import { LOCAL_HOST_ID, sortByHostOrder } from "@shared/hosts"
import { useQueryClient } from "@tanstack/react-query"
import { useHostsQuery, useHostsStatusQuery } from "@web/features/hosts/queries"
import { useTaskAction } from "@web/hooks/use-task-action"
import {
  ArrowLeftRight,
  Copy,
  Eye,
  EyeOff,
  FolderSync,
  Plus,
  Scissors,
  X,
} from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { toast } from "sonner"
import { normalizePath } from "./domain"
import { FileHostPane, type HostOptionItem } from "./FileHostPane"
import {
  DropActionMenu,
  FileConflictDialog,
  FileTransferTasksBar,
  type PendingConflictState,
  type PendingDropRequest,
} from "./FileTransferOverlays"
import { filesKeys } from "./queries"
import type {
  FinderClipboard,
  FinderDragPayload,
  FinderExtraPane,
} from "./types"

const makePane = (id: string, hostId: string): FinderExtraPane => ({
  id,
  hostId,
  path: "/",
  history: ["/"],
  historyIndex: 0,
  initialized: false,
})

const MAX_PANES = 4

export const GlobalFilesPage = () => {
  const queryClient = useQueryClient()
  const hostsQuery = useHostsQuery(true)
  const hostsStatusQuery = useHostsStatusQuery(true)
  const local = hostsQuery.data?.local
  const remotes = (hostsQuery.data?.hosts ?? []).filter((h) => h.enabled)

  const hostOrder = hostsQuery.data?.hostOrder ?? []
  const hostOptions = useMemo<HostOptionItem[]>(
    () =>
      sortByHostOrder(
        [
          {
            id: LOCAL_HOST_ID,
            instanceId: local?.instanceId ?? null,
            name: local?.displayName || "本机",
            subtitle: local?.primaryIp
              ? `${local.primaryIp}:${local.port}`
              : "本机",
            isLocal: true,
          },
          ...remotes.map((r) => ({
            id: r.id,
            instanceId: r.instanceId,
            host: r.host,
            port: r.port,
            name: r.name,
            subtitle: `${r.host}:${r.port}`,
            isLocal: false,
          })),
        ],
        hostOrder
      ).map(({ id, name, subtitle, isLocal }) => ({
        id,
        name,
        subtitle,
        isLocal,
      })),
    [local, remotes, hostOrder]
  )

  const [panes, setPanes] = useState<FinderExtraPane[]>(() => [
    makePane("global-pane-1", LOCAL_HOST_ID),
  ])
  const [rightInitialized, setRightInitialized] = useState(false)
  const [nextPaneSeq, setNextPaneSeq] = useState(3)
  const [showHidden, setShowHidden] = useState(false)
  const [clipboard, setClipboard] = useState<FinderClipboard | null>(null)
  const [refreshSeq, setRefreshSeq] = useState(0)
  const [pendingDrop, setPendingDrop] = useState<PendingDropRequest | null>(
    null
  )
  const [pendingConflict, setPendingConflict] =
    useState<PendingConflictState | null>(null)

  const statusById = useMemo(
    () =>
      new Map(
        (hostsStatusQuery.data?.hosts ?? []).map((item) => [item.id, item])
      ),
    [hostsStatusQuery.data?.hosts]
  )

  const defaultRemoteHostId = useMemo(() => {
    if (!hostsStatusQuery.data) return null
    return (
      hostOptions.find(
        (h) => !h.isLocal && statusById.get(h.id)?.reachable === true
      )?.id ?? null
    )
  }, [hostOptions, hostsStatusQuery.data, statusById])

  // 在线状态就绪后自动补上第二栏，跳过已知离线主机
  const displayedPanes = useMemo(() => {
    if (!rightInitialized && panes.length === 1 && defaultRemoteHostId) {
      return [...panes, makePane("global-pane-2", defaultRemoteHostId)]
    }
    return panes
  }, [defaultRemoteHostId, panes, rightInitialized])

  const ensureMaterialized = useCallback((): FinderExtraPane[] => {
    if (!rightInitialized && panes.length === 1 && defaultRemoteHostId) {
      const next = [...panes, makePane("global-pane-2", defaultRemoteHostId)]
      setRightInitialized(true)
      setPanes(next)
      return next
    }
    return panes
  }, [defaultRemoteHostId, panes, rightInitialized])

  const invalidateAllFiles = useCallback(async () => {
    setRefreshSeq((n) => n + 1)
    await queryClient.invalidateQueries({ queryKey: ["files"] })
    for (const host of hostOptions) {
      await queryClient.invalidateQueries({
        queryKey: filesKeys.hostAll(host.id),
      })
    }
  }, [queryClient, hostOptions])

  const copyAction = useTaskAction({
    kind: "files:copy",
    target: (p: { destPath: string }) => p.destPath,
    run: (
      reqId,
      p: {
        paths: string[]
        destPath: string
        conflictPolicy: FileConflictPolicy
        hostId: string
      }
    ) =>
      copyEntries(reqId, p.paths, p.destPath, {
        conflictPolicy: p.conflictPolicy,
        hostId: p.hostId,
      }),
    onCompleted: async (res) => {
      toast.success(
        `已复制 ${res.completed.length} 项${res.skipped.length > 0 ? `，跳过 ${res.skipped.length} 项` : ""}`
      )
      await invalidateAllFiles()
    },
  })

  const moveAction = useTaskAction({
    kind: "files:move",
    target: (p: { destPath: string }) => p.destPath,
    run: (
      reqId,
      p: {
        paths: string[]
        destPath: string
        conflictPolicy: FileConflictPolicy
        hostId: string
      }
    ) =>
      moveEntries(reqId, p.paths, p.destPath, {
        conflictPolicy: p.conflictPolicy,
        hostId: p.hostId,
      }),
    onCompleted: async (res) => {
      toast.success(
        `已移动 ${res.completed.length} 项${res.skipped.length > 0 ? `，跳过 ${res.skipped.length} 项` : ""}`
      )
      await invalidateAllFiles()
    },
  })

  const crossHostTransferAction = useTaskAction({
    kind: "files:cross-host-transfer",
    target: (p: { destHostName: string; destPath: string }) =>
      `${p.destHostName}:${p.destPath}`,
    run: (
      reqId,
      p: {
        mode: "copy" | "move"
        sourceHostId: string
        destHostId: string
        destHostName: string
        paths: string[]
        destPath: string
        conflictPolicy: FileConflictPolicy
      }
    ) =>
      crossHostTransferEntries(reqId, {
        mode: p.mode,
        sourceHostId: p.sourceHostId,
        destHostId: p.destHostId,
        paths: p.paths,
        destPath: p.destPath,
        conflictPolicy: p.conflictPolicy,
      }),
    onCompleted: async (res) => {
      const issueCount = res.failed.length + (res.partial?.length ?? 0)
      if (issueCount > 0) {
        const firstMsg =
          res.failed[0]?.message ?? res.partial?.[0]?.message ?? "部分条目失败"
        toast.error(
          `跨主机传输未全部成功（完成 ${res.completed.length} 项，失败 ${issueCount} 项）：${firstMsg}`
        )
      } else {
        toast.success(
          `跨主机传输完成：${res.completed.length} 项${res.skipped.length > 0 ? `，跳过 ${res.skipped.length} 项` : ""}`
        )
      }
      await invalidateAllFiles()
    },
  })

  const executeTransfer = useCallback(
    async (params: {
      mode: "copy" | "move"
      sourceHostId: string
      destHostId: string
      destHostName: string
      paths: string[]
      destPath: string
      conflictPolicy: FileConflictPolicy
    }): Promise<boolean> => {
      if (params.sourceHostId === params.destHostId) {
        if (params.mode === "copy") {
          return copyAction.run({
            paths: params.paths,
            destPath: params.destPath,
            conflictPolicy: params.conflictPolicy,
            hostId: params.destHostId,
          })
        }
        return moveAction.run({
          paths: params.paths,
          destPath: params.destPath,
          conflictPolicy: params.conflictPolicy,
          hostId: params.destHostId,
        })
      }
      return crossHostTransferAction.run({
        mode: params.mode,
        sourceHostId: params.sourceHostId,
        destHostId: params.destHostId,
        destHostName: params.destHostName,
        paths: params.paths,
        destPath: params.destPath,
        conflictPolicy: params.conflictPolicy,
      })
    },
    [copyAction, moveAction, crossHostTransferAction]
  )

  const requestTransfer = useCallback(
    async (params: {
      mode: "copy" | "move"
      sourceHostId: string
      sourceHostName: string
      destHostId: string
      destHostName: string
      paths: string[]
      destPath: string
      clearClipboardOnSuccess?: boolean
    }) => {
      const validPaths =
        params.sourceHostId === params.destHostId
          ? params.paths.filter(
              (p) => normalizePath(p) !== normalizePath(params.destPath)
            )
          : params.paths
      if (validPaths.length === 0) return

      let conflictNames: string[] = []
      try {
        const listing = await fetchDirectory(params.destPath, params.destHostId)
        const existing = new Set(listing.entries.map((entry) => entry.name))
        conflictNames = validPaths
          .map((p) => normalizePath(p).split("/").filter(Boolean).pop() ?? "")
          .filter((name) => name.length > 0 && existing.has(name))
      } catch {
        // 读取目标目录失败时不阻断，交由后端任务给出明确错误
      }

      if (conflictNames.length > 0) {
        setPendingConflict({
          mode: params.mode,
          sourceHostId: params.sourceHostId,
          sourceHostName: params.sourceHostName,
          destHostId: params.destHostId,
          destHostName: params.destHostName,
          paths: validPaths,
          destPath: params.destPath,
          conflictNames,
        })
        return
      }

      const ok = await executeTransfer({
        mode: params.mode,
        sourceHostId: params.sourceHostId,
        destHostId: params.destHostId,
        destHostName: params.destHostName,
        paths: validPaths,
        destPath: params.destPath,
        conflictPolicy: "fail",
      })
      if (ok && params.clearClipboardOnSuccess) {
        setClipboard(null)
      }
    },
    [executeTransfer]
  )

  const updatePane = useCallback(
    (paneId: string, updater: (pane: FinderExtraPane) => FinderExtraPane) => {
      setPanes((prev) => {
        const base =
          !rightInitialized && prev.length === 1 && defaultRemoteHostId
            ? [...prev, makePane("global-pane-2", defaultRemoteHostId)]
            : prev
        return base.map((p) => (p.id === paneId ? updater(p) : p))
      })
      if (!rightInitialized && defaultRemoteHostId) {
        setRightInitialized(true)
      }
    },
    [defaultRemoteHostId, rightInitialized]
  )

  const handleChangeHost = useCallback(
    (paneId: string, hostId: string) => {
      updatePane(paneId, (pane) => ({
        ...pane,
        hostId,
        path: "/",
        history: ["/"],
        historyIndex: 0,
        initialized: false,
      }))
    },
    [updatePane]
  )

  const handleInitHome = useCallback(
    (paneId: string, homePath: string) => {
      updatePane(paneId, (pane) =>
        pane.initialized
          ? pane
          : {
              ...pane,
              path: homePath,
              history: [homePath],
              historyIndex: 0,
              initialized: true,
            }
      )
    },
    [updatePane]
  )

  const handleNavigate = useCallback(
    (paneId: string, rawPath: string) => {
      const nextPath = normalizePath(rawPath)
      updatePane(paneId, (pane) => {
        if (pane.path === nextPath) return pane
        const nextHistory = [
          ...pane.history.slice(0, pane.historyIndex + 1),
          nextPath,
        ]
        return {
          ...pane,
          path: nextPath,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          initialized: true,
        }
      })
    },
    [updatePane]
  )

  const handleGoBack = useCallback(
    (paneId: string) => {
      updatePane(paneId, (pane) => {
        if (pane.historyIndex <= 0) return pane
        const idx = pane.historyIndex - 1
        return {
          ...pane,
          historyIndex: idx,
          path: pane.history[idx] ?? pane.path,
        }
      })
    },
    [updatePane]
  )

  const handleGoForward = useCallback(
    (paneId: string) => {
      updatePane(paneId, (pane) => {
        if (pane.historyIndex >= pane.history.length - 1) return pane
        const idx = pane.historyIndex + 1
        return {
          ...pane,
          historyIndex: idx,
          path: pane.history[idx] ?? pane.path,
        }
      })
    },
    [updatePane]
  )

  const handleClosePane = useCallback(
    (paneId: string) => {
      const base = ensureMaterialized()
      if (base.length <= 1) {
        toast.info("至少保留一个文件窗格")
        return
      }
      setPanes(base.filter((p) => p.id !== paneId))
    },
    [ensureMaterialized]
  )

  const handleAddPane = (): void => {
    const base = ensureMaterialized()
    if (base.length >= MAX_PANES) {
      toast.info(`最多同时打开 ${MAX_PANES} 个窗格`)
      return
    }
    const usedIds = new Set(base.map((p) => p.hostId))
    const suggestedHost =
      hostOptions.find(
        (h) =>
          !usedIds.has(h.id) &&
          (h.isLocal || statusById.get(h.id)?.reachable === true)
      )?.id ?? LOCAL_HOST_ID
    setPanes([...base, makePane(`global-pane-${nextPaneSeq}`, suggestedHost)])
    setNextPaneSeq((n) => n + 1)
  }

  const handleSwapTwo = (): void => {
    const base = ensureMaterialized()
    if (base.length !== 2) return
    setPanes([base[1], base[0]])
  }

  const handlePasteIntoPane = useCallback(
    (destHostId: string, destPath: string) => {
      if (!clipboard) return
      const sourceHostId = clipboard.hostId ?? LOCAL_HOST_ID
      const sourceHostName =
        clipboard.hostName ??
        hostOptions.find((h) => h.id === sourceHostId)?.name ??
        sourceHostId
      const destHostName =
        hostOptions.find((h) => h.id === destHostId)?.name ?? destHostId
      void requestTransfer({
        mode: clipboard.mode === "cut" ? "move" : "copy",
        sourceHostId,
        sourceHostName,
        destHostId,
        destHostName,
        paths: clipboard.paths,
        destPath,
        clearClipboardOnSuccess: clipboard.mode === "cut",
      })
    },
    [clipboard, hostOptions, requestTransfer]
  )

  const handleDropRequest = useCallback(
    (
      payload: FinderDragPayload,
      destHostId: string,
      destHostName: string,
      destPath: string,
      pos: { x: number; y: number }
    ) => {
      setPendingDrop({
        sourceHostId: payload.sourceHostId,
        sourceHostName: payload.sourceHostName,
        destHostId,
        destHostName,
        paths: payload.paths,
        destPath,
        x: pos.x,
        y: pos.y,
      })
    },
    []
  )

  const gridClass =
    displayedPanes.length <= 1
      ? "grid-cols-1"
      : displayedPanes.length === 2
        ? "grid-cols-1 md:grid-cols-2"
        : displayedPanes.length === 3
          ? "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
          : "grid-cols-1 md:grid-cols-2"

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <FolderSync className="size-4" />
        <PageHeader
          title="文件复制"
          loading={hostsQuery.isLoading || hostsStatusQuery.isLoading}
        />

        {clipboard ? (
          <Badge variant="secondary" className="gap-1.5 text-xs font-normal">
            {clipboard.mode === "cut" ? (
              <Scissors className="size-3" />
            ) : (
              <Copy className="size-3" />
            )}
            已{clipboard.mode === "cut" ? "剪切" : "复制"}{" "}
            {clipboard.paths.length} 项（{clipboard.hostName ?? "本机"}）
            <button
              type="button"
              aria-label="清空剪贴板"
              onClick={() => setClipboard(null)}
              className="ml-0.5 cursor-pointer rounded hover:bg-subtle"
            >
              <X className="size-3" />
            </button>
          </Badge>
        ) : null}

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {displayedPanes.length === 2 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleSwapTwo}
            >
              <ArrowLeftRight className="size-3.5" />
              互换左右
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant={showHidden ? "secondary" : "outline"}
            onClick={() => setShowHidden((prev) => !prev)}
          >
            {showHidden ? (
              <Eye className="size-3.5" />
            ) : (
              <EyeOff className="size-3.5" />
            )}
            隐藏文件
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={displayedPanes.length >= MAX_PANES}
            onClick={handleAddPane}
          >
            <Plus className="size-3.5" />
            添加窗格
          </Button>
        </div>
      </header>

      <FileTransferTasksBar onTaskSettled={() => void invalidateAllFiles()} />

      <div
        className={`grid min-h-0 flex-1 ${gridClass} divide-y md:divide-x md:divide-y-0 overflow-hidden`}
      >
        {displayedPanes.map((pane) => (
          <div
            key={pane.id}
            className="min-h-64 min-w-0 flex-1 overflow-hidden"
          >
            <FileHostPane
              pane={pane}
              hostOptions={hostOptions}
              showHidden={showHidden}
              clipboard={clipboard}
              refreshToken={refreshSeq}
              onChangeHost={handleChangeHost}
              onInitHome={handleInitHome}
              onNavigate={handleNavigate}
              onGoBack={handleGoBack}
              onGoForward={handleGoForward}
              onClose={handleClosePane}
              onCopyToClipboard={setClipboard}
              onPasteIntoPane={handlePasteIntoPane}
              onDropRequest={handleDropRequest}
            />
          </div>
        ))}
      </div>

      <DropActionMenu
        request={pendingDrop}
        onClose={() => setPendingDrop(null)}
        onSelect={(mode) => {
          if (!pendingDrop) return
          const req = pendingDrop
          setPendingDrop(null)
          void requestTransfer({
            mode,
            sourceHostId: req.sourceHostId,
            sourceHostName: req.sourceHostName,
            destHostId: req.destHostId,
            destHostName: req.destHostName,
            paths: req.paths,
            destPath: req.destPath,
          })
        }}
      />

      <FileConflictDialog
        state={pendingConflict}
        onCancel={() => setPendingConflict(null)}
        onChoose={(policy) => {
          if (!pendingConflict) return
          const conflict = pendingConflict
          setPendingConflict(null)
          void executeTransfer({
            mode: conflict.mode,
            sourceHostId: conflict.sourceHostId,
            destHostId: conflict.destHostId,
            destHostName: conflict.destHostName,
            paths: conflict.paths,
            destPath: conflict.destPath,
            conflictPolicy: policy,
          }).then((ok) => {
            if (ok && conflict.mode === "move") setClipboard(null)
          })
        }}
      />
    </div>
  )
}
