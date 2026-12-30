import fs from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import type {
  ChatExportFormat,
  ChatExportQqGroup,
  ChatExportQqMessage,
  ChatExportQqSummary,
} from "@shared/api-contract"
import { parseNtqqMessageElements } from "./ntqq-protobuf"

export type DecryptedQqDbPaths = {
  ntMsgPath: string
  groupInfoPath: string
  profileInfoPath: string
}

const openReadOnly = (filePath: string): DatabaseSync | null => {
  if (!fs.existsSync(filePath)) return null
  return new DatabaseSync(filePath, { readOnly: true })
}

const toInt = (val: unknown): number => {
  if (typeof val === "number" && Number.isFinite(val)) return Math.trunc(val)
  if (typeof val === "bigint") return Number(val)
  if (typeof val === "string" && val.trim()) {
    const n = Number(val)
    return Number.isFinite(n) ? Math.trunc(n) : 0
  }
  return 0
}

const toStr = (val: unknown): string => {
  if (typeof val === "string") return val
  if (typeof val === "number" || typeof val === "bigint") return String(val)
  return ""
}

const normalizeTimestampSec = (raw: number): number | null => {
  if (!raw || raw <= 0) return null
  // 部分字段（如 group_list.60023）为毫秒时间戳
  return raw > 10_000_000_000 ? Math.floor(raw / 1000) : raw
}

export const readQqSummaryCounts = (
  paths: DecryptedQqDbPaths
): {
  groupCount: number
  groupMsgCount: number
  c2cMsgCount: number
} => {
  let groupCount = 0
  let groupMsgCount = 0
  let c2cMsgCount = 0

  const groupDb = openReadOnly(paths.groupInfoPath)
  if (groupDb) {
    try {
      const row = groupDb
        .prepare("SELECT count(*) AS cnt FROM group_list")
        .get() as { cnt?: number } | undefined
      groupCount = toInt(row?.cnt)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      if (!/no such table/i.test(detail)) {
        logduck.warn(`读取 QQ group_list 统计失败：${detail}`, {
          tag: "chat-export",
        })
        throw error
      }
    } finally {
      groupDb.close()
    }
  }

  const msgDb = openReadOnly(paths.ntMsgPath)
  if (msgDb) {
    try {
      const gRow = msgDb
        .prepare("SELECT count(*) AS cnt FROM group_msg_table")
        .get() as { cnt?: number } | undefined
      groupMsgCount = toInt(gRow?.cnt)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      if (!/no such table/i.test(detail)) {
        msgDb.close()
        logduck.warn(`读取 QQ group_msg_table 统计失败：${detail}`, {
          tag: "chat-export",
        })
        throw error
      }
    }
    try {
      const cRow = msgDb
        .prepare("SELECT count(*) AS cnt FROM c2c_msg_table")
        .get() as { cnt?: number } | undefined
      c2cMsgCount = toInt(cRow?.cnt)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      if (!/no such table/i.test(detail)) {
        msgDb.close()
        logduck.warn(`读取 QQ c2c_msg_table 统计失败：${detail}`, {
          tag: "chat-export",
        })
        throw error
      }
    }
    msgDb.close()
  }

  return { groupCount, groupMsgCount, c2cMsgCount }
}

export const readQqGroupStats = (
  ntMsgPath: string,
  groupCode: string
): {
  msgCount: number
  earliestTime: number | null
  latestTime: number | null
} => {
  const msgDb = openReadOnly(ntMsgPath)
  if (!msgDb) return { msgCount: 0, earliestTime: null, latestTime: null }
  try {
    const row = msgDb
      .prepare(
        `SELECT count(*) AS cnt, min("40050") AS minT, max("40050") AS maxT
         FROM group_msg_table
         WHERE "40027" = ? OR "40021" = ?`
      )
      .get(groupCode, groupCode) as
      | { cnt?: number; minT?: number; maxT?: number }
      | undefined
    return {
      msgCount: toInt(row?.cnt),
      earliestTime: normalizeTimestampSec(toInt(row?.minT)),
      latestTime: normalizeTimestampSec(toInt(row?.maxT)),
    }
  } finally {
    msgDb.close()
  }
}

export const listQqGroupsFromDbs = (
  paths: DecryptedQqDbPaths,
  query?: string
): ChatExportQqGroup[] => {
  const statsMap = new Map<
    string,
    { msgCount: number; earliestTime: number | null; latestTime: number | null }
  >()

  const msgDb = openReadOnly(paths.ntMsgPath)
  if (msgDb) {
    try {
      const rows = msgDb
        .prepare(
          `SELECT "40027" AS code, count(*) AS cnt, min("40050") AS minT, max("40050") AS maxT
           FROM group_msg_table
           GROUP BY "40027"`
        )
        .all() as Array<{
        code: unknown
        cnt: unknown
        minT: unknown
        maxT: unknown
      }>
      for (const row of rows) {
        const code = toStr(row.code)
        if (!code || code === "0") continue
        statsMap.set(code, {
          msgCount: toInt(row.cnt),
          earliestTime: normalizeTimestampSec(toInt(row.minT)),
          latestTime: normalizeTimestampSec(toInt(row.maxT)),
        })
      }
    } finally {
      msgDb.close()
    }
  }

  const groupMap = new Map<string, ChatExportQqGroup>()
  const groupDb = openReadOnly(paths.groupInfoPath)
  if (groupDb) {
    try {
      const rows = groupDb
        .prepare(
          `SELECT "60001" AS code, "60007" AS name, "60026" AS remark,
                  "60005" AS members, "60023" AS lastActive
           FROM group_list`
        )
        .all() as Array<{
        code: unknown
        name: unknown
        remark: unknown
        members: unknown
        lastActive: unknown
      }>
      for (const row of rows) {
        const code = toStr(row.code)
        if (!code) continue
        const stat = statsMap.get(code)
        groupMap.set(code, {
          groupCode: code,
          groupName: toStr(row.name) || code,
          remarkName: toStr(row.remark),
          memberCount: toInt(row.members),
          msgCount: stat?.msgCount ?? 0,
          earliestTime: stat?.earliestTime ?? null,
          latestTime: stat?.latestTime ?? null,
          lastActiveTime: normalizeTimestampSec(toInt(row.lastActive)),
          lastExportedAt: null,
          lastExportedMsgTime: null,
          lastExportedFormat: null,
          totalExportedCount: 0,
          pendingExportCount: stat?.msgCount ?? 0,
        })
      }
    } finally {
      groupDb.close()
    }
  }

  // 把只在消息表出现但不在 group_list 里的群也补进来
  for (const [code, stat] of statsMap.entries()) {
    if (!groupMap.has(code)) {
      groupMap.set(code, {
        groupCode: code,
        groupName: code,
        remarkName: "",
        memberCount: 0,
        msgCount: stat.msgCount,
        earliestTime: stat.earliestTime,
        latestTime: stat.latestTime,
        lastActiveTime: stat.latestTime,
        lastExportedAt: null,
        lastExportedMsgTime: null,
        lastExportedFormat: null,
        totalExportedCount: 0,
        pendingExportCount: stat.msgCount,
      })
    }
  }

  const kw = query?.trim().toLowerCase() ?? ""
  const items = Array.from(groupMap.values()).filter((g) => {
    if (!kw) return true
    return (
      g.groupCode.toLowerCase().includes(kw) ||
      g.groupName.toLowerCase().includes(kw) ||
      g.remarkName.toLowerCase().includes(kw)
    )
  })

  return items.sort(
    (a, b) =>
      b.msgCount - a.msgCount ||
      (b.latestTime ?? b.lastActiveTime ?? 0) -
        (a.latestTime ?? a.lastActiveTime ?? 0) ||
      a.groupName.localeCompare(b.groupName, "zh-Hans-CN")
  )
}

const loadSenderMaps = (
  paths: DecryptedQqDbPaths,
  groupCode: string
): {
  memberByUid: Map<string, { nick: string; card: string; uin: string }>
  memberByUin: Map<string, { nick: string; card: string }>
  profileByUid: Map<string, { nick: string; remark: string }>
} => {
  const memberByUid = new Map<
    string,
    { nick: string; card: string; uin: string }
  >()
  const memberByUin = new Map<string, { nick: string; card: string }>()
  const profileByUid = new Map<string, { nick: string; remark: string }>()

  const groupDb = openReadOnly(paths.groupInfoPath)
  if (groupDb) {
    try {
      const rows = groupDb
        .prepare(
          `SELECT "1000" AS uid, "1002" AS uin, "64003" AS card, "20002" AS nick
           FROM group_member3 WHERE "60001" = ?`
        )
        .all(groupCode) as Array<{
        uid: unknown
        uin: unknown
        card: unknown
        nick: unknown
      }>
      for (const r of rows) {
        const uid = toStr(r.uid)
        const uin = toStr(r.uin)
        const card = toStr(r.card)
        const nick = toStr(r.nick)
        if (uid) memberByUid.set(uid, { nick, card, uin })
        if (uin) memberByUin.set(uin, { nick, card })
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      if (!/no such table/i.test(detail)) {
        logduck.warn(`读取 QQ 群成员表失败：${detail}`, { tag: "chat-export" })
        throw error
      }
    } finally {
      groupDb.close()
    }
  }

  const profileDb = openReadOnly(paths.profileInfoPath)
  if (profileDb) {
    try {
      const rows = profileDb
        .prepare(
          `SELECT "1000" AS uid, "20002" AS nick, "20009" AS remark
           FROM profile_info_v6`
        )
        .all() as Array<{ uid: unknown; nick: unknown; remark: unknown }>
      for (const r of rows) {
        const uid = toStr(r.uid)
        if (!uid) continue
        profileByUid.set(uid, {
          nick: toStr(r.nick),
          remark: toStr(r.remark),
        })
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      if (!/no such table/i.test(detail)) {
        logduck.warn(`读取 QQ 资料表失败：${detail}`, { tag: "chat-export" })
        throw error
      }
    } finally {
      profileDb.close()
    }
  }

  return { memberByUid, memberByUin, profileByUid }
}

export const readQqGroupMessages = (
  paths: DecryptedQqDbPaths,
  groupCode: string,
  options: {
    q?: string
    limit?: number
    offset?: number
    order?: "asc" | "desc"
  } = {}
): {
  group: ChatExportQqGroup
  total: number
  items: ChatExportQqMessage[]
} => {
  const groups = listQqGroupsFromDbs(paths)
  const group = groups.find((g) => g.groupCode === groupCode) ?? {
    groupCode,
    groupName: groupCode,
    remarkName: "",
    memberCount: 0,
    msgCount: 0,
    earliestTime: null,
    latestTime: null,
    lastActiveTime: null,
    lastExportedAt: null,
    lastExportedMsgTime: null,
    lastExportedFormat: null,
    totalExportedCount: 0,
    pendingExportCount: 0,
  }

  const msgDb = openReadOnly(paths.ntMsgPath)
  if (!msgDb) {
    return { group, total: 0, items: [] }
  }

  const { memberByUid, memberByUin, profileByUid } = loadSenderMaps(
    paths,
    groupCode
  )
  const orderSql = options.order === "asc" ? "ASC" : "DESC"
  const kw = options.q?.trim().toLowerCase() ?? ""

  let rows: Array<{
    msgId: unknown
    msgSeq: unknown
    msgType: unknown
    subMsgType: unknown
    senderUid: unknown
    senderUin: unknown
    msgTime: unknown
    nickName: unknown
    memberName: unknown
    elementsBlob: unknown
  }>
  try {
    rows = msgDb
      .prepare(
        `SELECT CAST("40001" AS TEXT) AS msgId,
                "40003" AS msgSeq,
                "40011" AS msgType,
                "40012" AS subMsgType,
                "40020" AS senderUid,
                CAST("40033" AS TEXT) AS senderUin,
                "40050" AS msgTime,
                "40090" AS nickName,
                "40093" AS memberName,
                "40800" AS elementsBlob
         FROM group_msg_table
         WHERE "40027" = ? OR "40021" = ?
         ORDER BY "40050" ${orderSql}, "40003" ${orderSql}`
      )
      .all(groupCode, groupCode) as typeof rows
  } finally {
    msgDb.close()
  }

  const parsedAll: ChatExportQqMessage[] = []
  for (const row of rows) {
    const senderUid = toStr(row.senderUid)
    const member = memberByUid.get(senderUid)
    const senderUin = toStr(row.senderUin) || member?.uin || ""
    const memberById = senderUin ? memberByUin.get(senderUin) : undefined
    const profile = profileByUid.get(senderUid)

    const senderCard =
      toStr(row.memberName) || member?.card || memberById?.card || ""
    const senderName =
      profile?.remark ||
      toStr(row.nickName) ||
      member?.nick ||
      memberById?.nick ||
      profile?.nick ||
      senderUin ||
      "未知"

    const blob =
      row.elementsBlob instanceof Uint8Array ? row.elementsBlob : null
    const parsed = parseNtqqMessageElements(blob)

    if (kw) {
      const hay =
        `${senderName}\n${senderCard}\n${senderUin}\n${parsed.text}`.toLowerCase()
      if (!hay.includes(kw)) continue
    }

    parsedAll.push({
      msgId: toStr(row.msgId),
      msgSeq: toInt(row.msgSeq),
      msgType: toInt(row.msgType),
      subMsgType: toInt(row.subMsgType),
      senderUin,
      senderUid,
      senderName,
      senderCard,
      timestamp: normalizeTimestampSec(toInt(row.msgTime)) ?? 0,
      text: parsed.text,
      elements: parsed.elements,
    })
  }

  const total = parsedAll.length
  const offset = Math.max(0, options.offset ?? 0)
  const limit =
    options.limit !== undefined ? Math.max(1, options.limit) : total || 1
  const items = parsedAll.slice(offset, offset + limit)

  return { group, total, items }
}

const formatIsoLocal = (timestampSec: number): string => {
  if (!timestampSec) return ""
  const d = new Date(timestampSec * 1000)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

const csvEscape = (value: string): string => {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`
  }
  return value
}

export const readAllQqGroupMessagesFromDbs = (
  paths: DecryptedQqDbPaths,
  onlyGroupCode?: string
): Array<{ groupCode: string; message: ChatExportQqMessage }> => {
  const targets = onlyGroupCode
    ? [onlyGroupCode]
    : listQqGroupsFromDbs(paths)
        .filter((g) => g.msgCount > 0)
        .map((g) => g.groupCode)

  const entries: Array<{ groupCode: string; message: ChatExportQqMessage }> = []
  for (const code of targets) {
    const res = readQqGroupMessages(paths, code, { order: "asc" })
    for (const message of res.items) {
      entries.push({ groupCode: code, message })
    }
  }
  return entries
}

export const formatQqGroupExport = (
  group: ChatExportQqGroup,
  messages: ChatExportQqMessage[],
  format: ChatExportFormat,
  summary: ChatExportQqSummary
): { content: string; contentType: string; extension: string } => {
  if (format === "json") {
    return {
      content: JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          accountUin: summary.accountUin,
          group,
          messageCount: messages.length,
          messages,
        },
        null,
        2
      ),
      contentType: "application/json; charset=utf-8",
      extension: "json",
    }
  }

  if (format === "csv") {
    const header = [
      "时间",
      "发送者名称",
      "群名片",
      "QQ号",
      "消息Seq",
      "消息类型",
      "内容",
    ].join(",")
    const lines = messages.map((msg) =>
      [
        csvEscape(formatIsoLocal(msg.timestamp)),
        csvEscape(msg.senderName),
        csvEscape(msg.senderCard),
        csvEscape(msg.senderUin),
        String(msg.msgSeq),
        String(msg.msgType),
        csvEscape(msg.text),
      ].join(",")
    )
    // 添加 UTF-8 BOM 方便 Excel 直接打开中文不乱码
    return {
      content: `\ufeff${header}\n${lines.join("\n")}\n`,
      contentType: "text/csv; charset=utf-8",
      extension: "csv",
    }
  }

  if (format === "txt") {
    const header = [
      `QQ 群：${group.groupName} (${group.groupCode})`,
      `消息数量：${messages.length}`,
      `导出时间：${formatIsoLocal(Math.floor(Date.now() / 1000))}`,
      "=".repeat(48),
      "",
    ]
    const body = messages.map((msg) => {
      const display = msg.senderCard || msg.senderName
      const uinSuffix = msg.senderUin ? `(${msg.senderUin})` : ""
      return `[${formatIsoLocal(msg.timestamp)}] ${display}${uinSuffix}\n${msg.text || "[空消息]"}\n`
    })
    return {
      content: [...header, ...body].join("\n"),
      contentType: "text/plain; charset=utf-8",
      extension: "txt",
    }
  }

  // Markdown
  const header = [
    `# ${group.groupName}（\`${group.groupCode}\`）`,
    "",
    `- 消息数：${messages.length}`,
    `- 成员数：${group.memberCount}`,
    `- 导出时间：${formatIsoLocal(Math.floor(Date.now() / 1000))}`,
    "",
    "---",
    "",
  ]
  const body = messages.map((msg) => {
    const display = msg.senderCard || msg.senderName
    const uinSuffix = msg.senderUin ? ` \`${msg.senderUin}\`` : ""
    const content = (msg.text || "[空消息]").replaceAll("\n", "  \n")
    return `**${display}**${uinSuffix} · ${formatIsoLocal(msg.timestamp)}\n\n${content}\n`
  })
  return {
    content: [...header, ...body].join("\n"),
    contentType: "text/markdown; charset=utf-8",
    extension: "md",
  }
}
