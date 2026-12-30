import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import type {
  ActionResponse,
  ChatExportFormat,
  ChatExportMode,
  ChatExportQqGroup,
  ChatExportQqJob,
  ChatExportQqJobsResponse,
  ChatExportQqMessagesResponse,
  ChatExportQqScrollBody,
  ChatExportQqStatus,
  ChatExportQqSummary,
  ChatExportQqSyncResponse,
} from "@shared/api-contract"
import { decryptNtqqDb } from "./ntqq-crypto"
import {
  detectQqAccount,
  detectReachedTopHint,
  dumpUiXml,
  isAdbInstalled,
  listQqDevices,
  openQqGroupChat,
  readRemoteRootFile,
  readScreenSize,
  sleep,
  swipeLoadOlderMessages,
} from "./qq-adb"
import {
  type DecryptedQqDbPaths,
  formatQqGroupExport,
  listQqGroupsFromDbs,
  readAllQqGroupMessagesFromDbs,
  readQqSummaryCounts,
} from "./qq-reader"
import { type ChatExportQqStore, getChatExportQqStore } from "./qq-store"

type CachedMeta = {
  accountUin: string
  accountUidHash: string
  syncedAt: number
  deviceSerial: string
}

const MAX_JOBS_KEEP = 20
const MAX_LOGS_KEEP = 80

export type ChatExportQqService = {
  getStatus: () => Promise<ChatExportQqStatus>
  sync: (deviceSerial?: string) => Promise<ChatExportQqSyncResponse>
  listGroups: (query?: string) => {
    summary: ChatExportQqSummary
    items: ChatExportQqGroup[]
  }
  listMessages: (
    groupCode: string,
    options: {
      q?: string
      limit?: number
      offset?: number
      order?: "asc" | "desc"
      onlyNew?: boolean
    }
  ) => ChatExportQqMessagesResponse
  startScrollJob: (
    groupCode: string,
    body: ChatExportQqScrollBody
  ) => Promise<ChatExportQqJob>
  resetCursor: (groupCode: string) => ActionResponse
  listJobs: () => ChatExportQqJobsResponse
  cancelJob: (id: string) => ActionResponse
  buildGroupExport: (
    groupCode: string,
    format: ChatExportFormat,
    options?: { mode?: ChatExportMode; q?: string }
  ) => {
    filename: string
    contentType: string
    content: string
    exportedCount: number
    cursorUpdated: boolean
  }
}

const writeFileAtomic = (targetPath: string, data: Buffer | string): void => {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmpPath, data)
  fs.renameSync(tmpPath, targetPath)
}

export const createChatExportQqService = (
  baseDir: string = path.join(DATA_DIR, "chat-export", "qq"),
  store: ChatExportQqStore = getChatExportQqStore()
): ChatExportQqService => {
  const metaPath = path.join(baseDir, "meta.json")
  const paths: DecryptedQqDbPaths = {
    ntMsgPath: path.join(baseDir, "nt_msg.db"),
    groupInfoPath: path.join(baseDir, "group_info.db"),
    profileInfoPath: path.join(baseDir, "profile_info.db"),
  }

  let jobs: ChatExportQqJob[] = []
  let activeJobId: string | null = null
  const cancelledJobIds = new Set<string>()
  let syncLock = false

  const readMeta = (): CachedMeta | null => {
    if (!fs.existsSync(metaPath)) return null
    try {
      return JSON.parse(fs.readFileSync(metaPath, "utf8")) as CachedMeta
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.error(`解析 QQ 导出元数据失败（${metaPath}）：${detail}`, {
        tag: "chat-export",
      })
      throw new PublicOperationError(500, `QQ 导出元数据文件损坏：${detail}`)
    }
  }

  const getSummary = (): ChatExportQqSummary => {
    const meta = readMeta()
    const archived = store.getSummaryCounts()
    const rawCounts = readQqSummaryCounts(paths)
    return {
      accountUin: meta?.accountUin ?? null,
      accountUidHash: meta?.accountUidHash ?? null,
      syncedAt: meta?.syncedAt ?? null,
      groupCount: archived.groupCount || rawCounts.groupCount,
      groupMsgCount: archived.groupMsgCount,
      c2cMsgCount: rawCounts.c2cMsgCount,
    }
  }

  const getActiveJob = (): ChatExportQqJob | null =>
    activeJobId ? (jobs.find((j) => j.id === activeJobId) ?? null) : null

  const resolveTargetDevice = async (
    requestedSerial?: string
  ): Promise<string> => {
    const devices = await listQqDevices()
    if (requestedSerial) {
      const found = devices.find((d) => d.serial === requestedSerial)
      if (!found) {
        throw new PublicOperationError(404, `未检测到设备 ${requestedSerial}`)
      }
      if (found.state !== "device") {
        throw new PublicOperationError(
          409,
          `设备 ${requestedSerial} 当前状态为 ${found.state}`
        )
      }
      if (!found.rooted) {
        throw new PublicOperationError(
          403,
          `设备 ${requestedSerial} 未取得 root 权限，无法读取 QQ 数据库`
        )
      }
      if (!found.hasQq) {
        throw new PublicOperationError(
          404,
          `设备 ${requestedSerial} 上未安装 QQ`
        )
      }
      return found.serial
    }

    const candidate = devices.find(
      (d) => d.state === "device" && d.rooted && d.hasQq
    )
    if (!candidate) {
      throw new PublicOperationError(
        409,
        "未检测到已连接、已 root 且安装 QQ 的 Android 设备"
      )
    }
    return candidate.serial
  }

  const pullDecryptAndArchive = async (
    serial: string,
    options: { onlyNtMsg?: boolean; archiveGroupCode?: string } = {}
  ): Promise<{ uin: string; pathHash: string; addedMessages: number }> => {
    const account = await detectQqAccount(serial)
    const dbTargets = options.onlyNtMsg
      ? [{ remote: "nt_msg.db", local: paths.ntMsgPath }]
      : [
          { remote: "nt_msg.db", local: paths.ntMsgPath },
          { remote: "group_info.db", local: paths.groupInfoPath },
          { remote: "profile_info.db", local: paths.profileInfoPath },
        ]

    for (const target of dbTargets) {
      const remoteDb = `${account.remoteDbDir}/${target.remote}`
      const remoteWal = `${remoteDb}-wal`
      const [dbBuf, walBuf] = await Promise.all([
        readRemoteRootFile(serial, remoteDb, 90_000),
        readRemoteRootFile(serial, remoteWal, 60_000),
      ])
      if (!dbBuf) {
        throw new PublicOperationError(
          500,
          `读取设备上的 ${target.remote} 失败（文件为空或无权限）`
        )
      }
      const decrypted = decryptNtqqDb(dbBuf, walBuf, account.uid)
      writeFileAtomic(target.local, decrypted.data)
    }

    if (!options.onlyNtMsg) {
      const groups = listQqGroupsFromDbs(paths)
      store.upsertGroups(groups)
    }
    const entries = readAllQqGroupMessagesFromDbs(
      paths,
      options.archiveGroupCode
    )
    const archived = store.upsertMessages(entries)

    const meta: CachedMeta = {
      accountUin: account.uin,
      accountUidHash: account.pathHash,
      syncedAt: Date.now(),
      deviceSerial: serial,
    }
    writeFileAtomic(metaPath, JSON.stringify(meta, null, 2))
    return {
      uin: account.uin,
      pathHash: account.pathHash,
      addedMessages: archived.inserted,
    }
  }

  const appendLog = (job: ChatExportQqJob, line: string): void => {
    const stamp = new Date().toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
    job.logs.push(`[${stamp}] ${line}`)
    if (job.logs.length > MAX_LOGS_KEEP) {
      job.logs.splice(0, job.logs.length - MAX_LOGS_KEEP)
    }
  }

  const ensureHasArchive = (): void => {
    const archived = store.getSummaryCounts()
    if (archived.groupCount === 0 && archived.groupMsgCount === 0) {
      throw new PublicOperationError(
        404,
        "尚未同步 QQ 数据库，请先点击「同步数据库」"
      )
    }
  }

  return {
    getStatus: async () => {
      const devices = await listQqDevices()
      const defaultDev =
        devices.find((d) => d.state === "device" && d.rooted && d.hasQq) ?? null
      return {
        adbAvailable: isAdbInstalled(),
        devices,
        defaultDeviceSerial: defaultDev?.serial ?? null,
        summary: getSummary(),
        activeJob: getActiveJob(),
      }
    },

    sync: async (deviceSerial?: string) => {
      if (syncLock) {
        throw new PublicOperationError(409, "已有同步任务正在执行，请稍候")
      }
      syncLock = true
      try {
        const serial = await resolveTargetDevice(deviceSerial)
        const { uin, addedMessages } = await pullDecryptAndArchive(serial)
        const summary = getSummary()
        const groups = store.listGroups()
        return {
          summary,
          groups,
          addedMessages,
          message: `已同步账号 ${uin}：新增归档 ${addedMessages} 条消息（共 ${groups.length} 个群，已归档 ${summary.groupMsgCount} 条）`,
        }
      } finally {
        syncLock = false
      }
    },

    listGroups: (query?: string) => ({
      summary: getSummary(),
      items: store.listGroups(query),
    }),

    listMessages: (groupCode, options) => {
      ensureHasArchive()
      const result = store.queryMessages(groupCode, options)
      return {
        group: result.group,
        total: result.total,
        offset: options.offset ?? 0,
        limit: options.limit ?? 100,
        items: result.items,
      }
    },

    startScrollJob: async (groupCode, body) => {
      if (activeJobId) {
        throw new PublicOperationError(
          409,
          "当前已有正在运行的滚动抓取任务，请先等待完成或停止后再启动"
        )
      }
      const serial = await resolveTargetDevice(body.deviceSerial)
      const existingGroup = store
        .listGroups()
        .find((g) => g.groupCode === groupCode)

      const job: ChatExportQqJob = {
        id: crypto.randomUUID(),
        groupCode,
        groupName: existingGroup?.groupName ?? groupCode,
        deviceSerial: serial,
        mode: body.mode,
        status: "running",
        round: 0,
        maxRounds: body.maxRounds,
        msgCount: existingGroup?.msgCount ?? 0,
        addedCount: 0,
        earliestTime: existingGroup?.earliestTime ?? null,
        latestTime: existingGroup?.latestTime ?? null,
        message: "准备启动滚动抓取…",
        logs: [],
        startedAt: Date.now(),
        finishedAt: null,
      }

      jobs.unshift(job)
      if (jobs.length > MAX_JOBS_KEEP) {
        jobs = jobs.slice(0, MAX_JOBS_KEEP)
      }
      activeJobId = job.id
      appendLog(
        job,
        `模式：${body.mode === "incremental" ? "增量追新（接上归档即停）" : "全量滚动（至顶部）"}，设备：${serial}，目标群：${job.groupName} (${groupCode})`
      )

      void (async () => {
        try {
          if (body.openGroupChat) {
            job.message = "正在打开目标群聊…"
            await openQqGroupChat(serial, groupCode, (line) =>
              appendLog(job, line)
            )
          }

          if (cancelledJobIds.has(job.id)) {
            throw new Error("__CANCELLED__")
          }

          const screen = await readScreenSize(serial)
          appendLog(job, `屏幕分辨率：${screen.width}x${screen.height}`)

          if (!fs.existsSync(paths.ntMsgPath)) {
            job.message = "正在建立初始数据库快照与归档…"
            const init = await pullDecryptAndArchive(serial)
            job.addedCount += init.addedMessages
          }
          let prev = store.getGroupStats(groupCode)
          job.msgCount = prev.msgCount
          job.earliestTime = prev.earliestTime
          job.latestTime = prev.latestTime
          appendLog(
            job,
            `初始归档数：${prev.msgCount}${prev.earliestTime ? `，最早：${new Date(prev.earliestTime * 1000).toLocaleString("zh-CN")}` : ""}`
          )

          let staleChecks = 0
          const checkInterval = 3

          for (let round = 1; round <= body.maxRounds; round += 1) {
            if (cancelledJobIds.has(job.id)) {
              throw new Error("__CANCELLED__")
            }
            job.round = round
            job.message = `正在向上滚动加载历史消息（第 ${round}/${body.maxRounds} 轮）…`
            await swipeLoadOlderMessages(serial, screen)
            await sleep(1100)

            if (round % checkInterval === 0 || round === body.maxRounds) {
              job.message = `正在增量拉取并归档第 ${round} 轮数据…`
              const syncRes = await pullDecryptAndArchive(serial, {
                onlyNtMsg: true,
                archiveGroupCode: groupCode,
              })
              const curr = store.getGroupStats(groupCode)
              job.addedCount += syncRes.addedMessages
              job.msgCount = curr.msgCount
              job.earliestTime = curr.earliestTime
              job.latestTime = curr.latestTime

              const progressed =
                body.mode === "incremental"
                  ? syncRes.addedMessages > 0
                  : curr.msgCount > prev.msgCount ||
                    (curr.earliestTime !== null &&
                      (prev.earliestTime === null ||
                        curr.earliestTime < prev.earliestTime))

              if (progressed) {
                staleChecks = 0
                appendLog(
                  job,
                  `第 ${round} 轮：新增归档 +${syncRes.addedMessages} 条（总计 ${curr.msgCount}）`
                )
              } else {
                staleChecks += 1
                const uiXml = await dumpUiXml(serial)
                const hint = detectReachedTopHint(uiXml)
                if (hint) {
                  appendLog(job, `检测到「${hint}」，已到达聊天顶部`)
                  break
                }
                appendLog(
                  job,
                  `第 ${round} 轮：无新增消息（连续无变化 ${staleChecks}/${body.staleStopRounds}）`
                )
                if (staleChecks >= body.staleStopRounds) {
                  appendLog(
                    job,
                    body.mode === "incremental"
                      ? "已接上历史归档且无新增消息，增量追新结束"
                      : "连续多轮未加载出更早消息，判定已获取全部数据"
                  )
                  break
                }
              }
              prev = curr
            }
          }

          job.message = "正在执行最终全量同步与归档…"
          const finalSync = await pullDecryptAndArchive(serial)
          job.addedCount += finalSync.addedMessages
          const finalStats = store.getGroupStats(groupCode)
          job.msgCount = finalStats.msgCount
          job.earliestTime = finalStats.earliestTime
          job.latestTime = finalStats.latestTime
          job.status = "completed"
          job.message = `抓取完成：本次新增 ${job.addedCount} 条，当前共归档 ${finalStats.msgCount} 条（待增量导出 ${finalStats.pendingExportCount} 条）`
          appendLog(job, job.message)
        } catch (error) {
          if (error instanceof Error && error.message === "__CANCELLED__") {
            try {
              const tailSync = await pullDecryptAndArchive(serial)
              job.addedCount += tailSync.addedMessages
              const finalStats = store.getGroupStats(groupCode)
              job.msgCount = finalStats.msgCount
              job.earliestTime = finalStats.earliestTime
              job.latestTime = finalStats.latestTime
            } catch {
              // 取消收尾失败不影响取消状态
            }
            job.status = "cancelled"
            job.message = `任务已停止，本次新增 ${job.addedCount} 条，当前共归档 ${job.msgCount} 条`
            appendLog(job, job.message)
          } else {
            const msg = error instanceof Error ? error.message : String(error)
            job.status = "failed"
            job.message = `抓取失败：${msg}`
            appendLog(job, job.message)
          }
        } finally {
          job.finishedAt = Date.now()
          cancelledJobIds.delete(job.id)
          if (activeJobId === job.id) activeJobId = null
        }
      })()

      return job
    },

    resetCursor: (groupCode) => {
      const removed = store.resetCursor(groupCode)
      return {
        message: removed
          ? `已重置群 ${groupCode} 的导出进度，下次增量导出将包含全部已归档消息`
          : `群 ${groupCode} 当前没有历史导出记录`,
      }
    },

    listJobs: () => ({
      activeJob: getActiveJob(),
      items: jobs,
    }),

    cancelJob: (id: string) => {
      const target = jobs.find((j) => j.id === id)
      if (!target) {
        throw new PublicOperationError(404, "未找到对应的抓取任务")
      }
      if (target.status !== "running") {
        return { message: "该任务已结束" }
      }
      cancelledJobIds.add(id)
      appendLog(target, "已收到停止指令，正在收尾并保存已加载数据…")
      return { message: "已发送停止指令，稍后将保存当前已抓取的数据" }
    },

    buildGroupExport: (groupCode, format, options = {}) => {
      ensureHasArchive()
      const mode: ChatExportMode = options.mode ?? "full"
      const hasKeywordFilter = Boolean(options.q?.trim())
      const summary = getSummary()
      const result = store.queryMessages(groupCode, {
        q: options.q,
        mode,
        order: "asc",
      })

      if (mode === "incremental" && result.items.length === 0) {
        throw new PublicOperationError(
          409,
          hasKeywordFilter
            ? "未筛选到符合关键词的新增消息"
            : "暂无可增量导出的新消息"
        )
      }

      const formatted = formatQqGroupExport(
        result.group,
        result.items,
        format,
        summary
      )

      // 带关键词筛选的局部导出不推进游标，避免跳过未匹配的正常消息。
      let cursorUpdated = false
      if (!hasKeywordFilter && result.items.length > 0) {
        store.recordExport(groupCode, format, result.items)
        cursorUpdated = true
      }

      const safeName = result.group.groupName
        .replaceAll(/[\\/:*?"<>|\s]+/g, "_")
        .slice(0, 40)
      const modeSuffix = mode === "incremental" ? "-inc" : ""
      const filename = `qq-${safeName || groupCode}-${groupCode}${modeSuffix}.${formatted.extension}`
      return {
        filename,
        contentType: formatted.contentType,
        content: formatted.content,
        exportedCount: result.items.length,
        cursorUpdated,
      }
    },
  }
}

let sharedService: ChatExportQqService | null = null

export const getChatExportQqService = (): ChatExportQqService => {
  sharedService ??= createChatExportQqService()
  return sharedService
}
