import { createHash } from "node:crypto"

export type ParsedHistoryMessage = {
  msgId: string
  msgDate: string
  msgTime: string
  sender: string
  content: string
  fingerprint: string
}

export type IndexedHistoryMessage = ParsedHistoryMessage & {
  occurrence: number
  seq: number
}

export type AtspiRect = {
  x: number
  y: number
  w: number
  h: number
}

export type AtspiSessionItem = {
  name: string
  lastTime: string
  preview: string
  x: number
  y: number
  w: number
  h: number
  avatarRect: AtspiRect | null
}

export type AtspiSessionsPayload = {
  stage: "login" | "main" | "unknown"
  selfName: string | null
  selfQq?: string | null
  selfAvatarRect: AtspiRect | null
  activeChat: string | null
  activeChatQq?: string | null
  sessions: AtspiSessionItem[]
  timingsMs?: Record<string, number>
}

export type AtspiContactItem = {
  name: string
  category: string
  status: string
  avatarRect: AtspiRect | null
}

export type AtspiGroupItem = {
  name: string
  category: string
  avatarRect: AtspiRect | null
}

export type AtspiContactsPayload = {
  stage: "login" | "main" | "unknown"
  friends: AtspiContactItem[]
  groups: AtspiGroupItem[]
  friendsShotSaved?: boolean
  groupsShotSaved?: boolean
  timingsMs?: Record<string, number>
}

export type AtspiSearchPayload = {
  query: string
  candidates: string[]
}

export type AtspiOpenPayload = {
  opened: boolean
  target: string | null
  activeChat: string | null
  activeChatQq?: string | null
  candidates: string[]
}

export type AtspiSendPayload = {
  sent: boolean
  target: string
  activeChat: string
  kind: "text" | "image"
  timingsMs?: Record<string, number>
}

export type AtspiLiveMessage = {
  msgId: string
  timeLabel: string
  sender: string
  content: string
}

export type AtspiModalMessage = {
  msgId: string
  msgDate: string
  msgTime: string
  sender: string
  content: string
}

export type AtspiHistoryRawPayload = {
  chatName: string
  source: "live" | "modal"
  scrolls: number
  reachedEnd: boolean
  closedModal: boolean
  reusedModal?: boolean
  liveMessages?: AtspiLiveMessage[]
  modalMessages?: AtspiModalMessage[]
  timingsMs?: Record<string, number>
}

export type LegacyHistoryRow = {
  rowId: number
  msgDate: string
  msgTime: string
  sender: string
  content: string
  fingerprint: string
}

export const parsePeerQqFromTexts = (
  texts: Array<{ role: string; text: string }>
): string | null => {
  const isQqDigits = (value: string) => /^\d{5,15}$/.test(value)
  for (let i = 0; i < texts.length; i += 1) {
    const item = texts[i]
    if (!item) continue
    if (item.role === "static" && item.text.trim() === "QQ") {
      for (let j = i + 1; j < Math.min(i + 4, texts.length); j += 1) {
        const next = texts[j]?.text.trim() ?? ""
        if (isQqDigits(next)) return next
      }
    }
  }
  const hasGroupHome = texts.some(
    (item) => item.role === "button" && item.text.trim() === "查看群主页"
  )
  if (hasGroupHome) {
    for (const item of texts) {
      const value = item.text.trim()
      if (item.role === "static" && isQqDigits(value)) return value
    }
  }
  return null
}

export const computeHistoryFingerprint = (input: {
  msgDate: string
  msgTime: string
  sender: string
  content: string
}): string =>
  createHash("sha256")
    .update(
      `${input.msgDate}\0${input.msgTime}\0${input.sender}\0${input.content}`,
      "utf8"
    )
    .digest("hex")
    .slice(0, 24)

/**
 * 将「最新在前」列表转为「旧 -> 新」顺序并分配同指纹 occurrence 与递增 seq。
 */
export const indexMessagesOldestFirst = (
  newestFirst: ParsedHistoryMessage[],
  baseOccurrence: Map<string, number>,
  startSeq: number
): IndexedHistoryMessage[] => {
  const oldestFirst = [...newestFirst].reverse()
  const counts = new Map<string, number>(baseOccurrence)
  let seq = startSeq
  return oldestFirst.map((msg) => {
    const occurrence = counts.get(msg.fingerprint) ?? 0
    counts.set(msg.fingerprint, occurrence + 1)
    seq += 1
    return {
      ...msg,
      occurrence,
      seq,
    }
  })
}

const formatYmd = (date: Date): string => {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}/${m}/${d}`
}

const formatHm = (date: Date): string => {
  const h = String(date.getHours()).padStart(2, "0")
  const m = String(date.getMinutes()).padStart(2, "0")
  return `${h}:${m}`
}

/**
 * 解析主窗口「消息列表」提取的实时消息（输入为旧 -> 新，输出为新 -> 旧），
 * 保留原生 msgId，并补齐分组时间头与日期。
 */
export const normalizeLiveMessages = (
  items: AtspiLiveMessage[],
  now = new Date()
): ParsedHistoryMessage[] => {
  const todayStr = formatYmd(now)
  const yesterdayStr = formatYmd(new Date(now.getTime() - 86_400_000))
  const beforeYesterdayStr = formatYmd(new Date(now.getTime() - 2 * 86_400_000))

  let currentDate = todayStr
  let currentTime = ""
  const oldestFirst: ParsedHistoryMessage[] = []

  for (const item of items) {
    const rawTime = item.timeLabel.trim()
    if (rawTime) {
      const fullDateMatch = rawTime.match(
        /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+(\d{2}:\d{2}(?::\d{2})?))?$/
      )
      const shortDateMatch = rawTime.match(
        /^(\d{1,2})[/-](\d{1,2})(?:\s+(\d{2}:\d{2}(?::\d{2})?))?$/
      )
      const timeOnlyMatch = rawTime.match(/(\d{2}:\d{2}(?::\d{2})?)/)

      if (fullDateMatch) {
        currentDate = `${fullDateMatch[1]}/${fullDateMatch[2]?.padStart(2, "0")}/${fullDateMatch[3]?.padStart(2, "0")}`
        if (fullDateMatch[4]) currentTime = fullDateMatch[4]
      } else if (shortDateMatch) {
        currentDate = `${now.getFullYear()}/${shortDateMatch[1]?.padStart(2, "0")}/${shortDateMatch[2]?.padStart(2, "0")}`
        if (shortDateMatch[3]) currentTime = shortDateMatch[3]
      } else if (rawTime.startsWith("昨天")) {
        currentDate = yesterdayStr
        if (timeOnlyMatch?.[1]) currentTime = timeOnlyMatch[1]
      } else if (rawTime.startsWith("前天")) {
        currentDate = beforeYesterdayStr
        if (timeOnlyMatch?.[1]) currentTime = timeOnlyMatch[1]
      } else if (timeOnlyMatch?.[1]) {
        currentTime = timeOnlyMatch[1]
      }
    }

    const sender = item.sender.trim()
    const content = item.content.trim()
    if (!sender || !content) continue

    const msgTime = currentTime || formatHm(now)
    oldestFirst.push({
      msgId: item.msgId.trim(),
      msgDate: currentDate,
      msgTime,
      sender,
      content,
      fingerprint: computeHistoryFingerprint({
        msgDate: currentDate,
        msgTime,
        sender,
        content,
      }),
    })
  }

  return oldestFirst.reverse()
}

/**
 * 归一化「聊天记录」弹窗直接提取的结构化消息（输入为新 -> 旧），
 * 保留来自 `md-tips__<msg_id>` 的原生 msgId 与精确日期/分钟。
 */
export const normalizeModalMessages = (
  items: AtspiModalMessage[]
): ParsedHistoryMessage[] => {
  const result: ParsedHistoryMessage[] = []
  for (const item of items) {
    const msgDate = item.msgDate.trim()
    const msgTime = item.msgTime.trim()
    const sender = item.sender.trim()
    const content = item.content.trim()
    if (!msgDate || !msgTime || !sender || !content) continue
    result.push({
      msgId: item.msgId.trim(),
      msgDate,
      msgTime,
      sender,
      content,
      fingerprint: computeHistoryFingerprint({
        msgDate,
        msgTime,
        sender,
        content,
      }),
    })
  }
  return result
}

/**
 * 以原生 msg_id 为唯一集合键去重（绝不比较 id 大小，因为 QQ 同步批次内 id 可能递减）。
 * 对迁移前遗留的 msg_id 为空旧记录，按「先精确时间、再同日同人同内容」一次性认领补齐 msg_id，
 * 避免升级后重复入库。
 */
export const dedupeMessagesByMsgId = (
  incomingNewestFirst: ParsedHistoryMessage[],
  existingMsgIds: Set<string>,
  legacyRowsNewestFirst: LegacyHistoryRow[] = []
): {
  toInsert: ParsedHistoryMessage[]
  toBackfill: Array<{ rowId: number; msgId: string }>
  matchedAnchor: boolean
} => {
  const seenInBatch = new Set<string>()
  const pending: ParsedHistoryMessage[] = []
  let matchedAnchor = false

  for (const msg of incomingNewestFirst) {
    if (msg.msgId) {
      if (existingMsgIds.has(msg.msgId)) {
        matchedAnchor = true
        continue
      }
      if (seenInBatch.has(msg.msgId)) continue
      seenInBatch.add(msg.msgId)
    }
    pending.push(msg)
  }

  const usedLegacyIds = new Set<number>()
  const claimedIndexes = new Set<number>()
  const toBackfill: Array<{ rowId: number; msgId: string }> = []

  // 第一轮：优先按精确 (msgDate, msgTime, sender, content) 认领旧记录
  if (legacyRowsNewestFirst.length > 0 && pending.length > 0) {
    for (let i = 0; i < pending.length; i += 1) {
      const msg = pending[i]
      if (!msg?.msgId) continue
      const match = legacyRowsNewestFirst.find(
        (row) =>
          !usedLegacyIds.has(row.rowId) &&
          row.msgDate === msg.msgDate &&
          row.msgTime === msg.msgTime &&
          row.sender === msg.sender &&
          row.content === msg.content
      )
      if (match) {
        usedLegacyIds.add(match.rowId)
        claimedIndexes.add(i)
        toBackfill.push({ rowId: match.rowId, msgId: msg.msgId })
        matchedAnchor = true
      }
    }

    // 第二轮：处理主窗口分组时间头折叠造成的分钟差异（如 12:00 vs 12:04）
    for (let i = 0; i < pending.length; i += 1) {
      if (claimedIndexes.has(i)) continue
      const msg = pending[i]
      if (!msg?.msgId) continue
      const match = legacyRowsNewestFirst.find(
        (row) =>
          !usedLegacyIds.has(row.rowId) &&
          row.msgDate === msg.msgDate &&
          row.sender === msg.sender &&
          row.content === msg.content
      )
      if (match) {
        usedLegacyIds.add(match.rowId)
        claimedIndexes.add(i)
        toBackfill.push({ rowId: match.rowId, msgId: msg.msgId })
        matchedAnchor = true
      }
    }
  }

  const toInsert = pending.filter((_, idx) => !claimedIndexes.has(idx))
  return { toInsert, toBackfill, matchedAnchor }
}

/**
 * 在容器内通过 stdin 传 JSON 参数执行的纯 AT-SPI Python 脚本。
 * 零注入、零调试器、零 hook，仅使用官方 GTK/AT-SPI 无障碍总线与 xclip/xdotool。
 */
export const ATSPI_PYTHON_SCRIPT = String.raw`
import json
import os
import re
import subprocess
import sys
import time
import pyatspi


def ms_since(t0):
    return round((time.perf_counter() - t0) * 1000, 1)


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def fail(msg):
    sys.stderr.write(msg + "\n")
    sys.exit(2)


def get_ext(node):
    try:
        ext = node.queryComponent().getExtents(pyatspi.DESKTOP_COORDS)
        return ext.x, ext.y, ext.width, ext.height
    except Exception:
        return 0, 0, 0, 0


def get_attrs(node):
    try:
        out = {}
        for item in (node.getAttributes() or []):
            if ":" in item:
                k, v = item.split(":", 1)
                out[k] = v
        return out
    except Exception:
        return {}


def has_class(attrs, cls_name):
    raw = attrs.get("class", "")
    if not raw:
        return False
    return cls_name in raw.split()


def find_qq_app():
    # QQ --relaunch 后旧进程（如 320x460 / 640x424 登录窗）仍可能留在 AT-SPI 总线前端，
    # 若直接返回首个命中会误判「未登录」；按主窗口特征挑出真实活跃的主进程。
    desktop = pyatspi.Registry.getDesktop(0)
    best_app = None
    best_score = None
    for i in range(desktop.childCount):
        app = desktop.getChildAtIndex(i)
        if not app:
            continue
        name = (app.name or "").lower()
        if "qq" not in name:
            continue
        frame = get_main_frame(app)
        if frame is None:
            score = (0, 0, 0, 0, i)
        else:
            _, _, w, h = get_ext(frame)
            area = w * h if w > 0 and h > 0 else 0
            is_qq = 1 if (frame.name or "").strip() == "QQ" else 0
            is_showing = 0
            is_active = 0
            try:
                st = frame.getState()
                is_showing = 1 if st.contains(pyatspi.STATE_SHOWING) else 0
                is_active = 1 if st.contains(pyatspi.STATE_ACTIVE) else 0
            except Exception:
                pass
            if not is_active:
                for j in range(app.childCount):
                    ch = app.getChildAtIndex(j)
                    if not ch:
                        continue
                    try:
                        if ch.getState().contains(pyatspi.STATE_ACTIVE):
                            is_active = 1
                            break
                    except Exception:
                        pass
            score = (is_qq, is_showing, area, is_active, i)
        if best_score is None or score > best_score:
            best_score = score
            best_app = app
    return best_app


def walk(node, pred, max_depth=80, depth=0, out=None):
    if out is None:
        out = []
    if node is None or depth > max_depth:
        return out
    try:
        if pred(node):
            out.append(node)
        for i in range(node.childCount):
            ch = node.getChildAtIndex(i)
            if ch is not None:
                walk(ch, pred, max_depth, depth + 1, out)
    except Exception:
        pass
    return out


def find_first(node, pred, max_depth=80, depth=0):
    if node is None or depth > max_depth:
        return None
    try:
        if pred(node):
            return node
        for i in range(node.childCount):
            ch = node.getChildAtIndex(i)
            if ch is None:
                continue
            found = find_first(ch, pred, max_depth, depth + 1)
            if found is not None:
                return found
    except Exception:
        pass
    return None


def click_node_center(node):
    x, y, w, h = get_ext(node)
    if w <= 0 or h <= 0:
        return False
    subprocess.run(
        ["xdotool", "mousemove", str(int(x + w / 2)), str(int(y + h / 2)), "click", "1"],
        check=False,
        timeout=5,
    )
    return True


def parse_collapse_header(raw_name):
    text = (raw_name or "").strip()
    match = re.match(r"^(.*?)\s+(\d+)(?:/(\d+))?$", text)
    if not match:
        return text, None
    label = match.group(1).strip()
    total = int(match.group(3) if match.group(3) is not None else match.group(2))
    return label, total


def find_contact_list_box(main_frame):
    return find_first(
        main_frame,
        lambda n: n.getRoleName() == "embedded"
        and (
            has_class(get_attrs(n), "contact-list")
            or (n.name or "").strip() == "联系人列表"
        ),
        max_depth=32,
    )


def take_scrot(path):
    if not path:
        return False
    try:
        res = subprocess.run(
            ["scrot", "-z", "-o", path],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
            timeout=6,
        )
        return res.returncode == 0 and os.path.exists(path)
    except Exception:
        return False


def read_contact_section(main_frame, skip_categories, shot_path=""):
    """展开「联系人列表」中非空分组并读取条目与头像坐标；返回 (items, shot_saved, expanded_labels)。"""
    box = find_contact_list_box(main_frame)
    if box is None:
        return [], False, []

    expanded_labels = []
    # 按顺序读取所有分组标题；仅点击当前未展开且计数 > 0 的分组
    n_children = box.childCount
    header_infos = []
    for idx in range(n_children):
        ch = box.getChildAtIndex(idx)
        if ch is None:
            continue
        if not has_class(get_attrs(ch), "q-collapse-item__header"):
            continue
        label, count = parse_collapse_header(ch.name)
        if not label or label in skip_categories:
            continue
        if count is not None and count <= 0:
            continue
        # 检查紧随该标题之后、下一标题之前是否已存在 contact-item
        already_open = False
        for j in range(idx + 1, n_children):
            sib = box.getChildAtIndex(j)
            if sib is None:
                continue
            sa = get_attrs(sib)
            if has_class(sa, "q-collapse-item__header"):
                break
            if has_class(sa, "contact-item"):
                already_open = True
                break
        header_infos.append((label, already_open))

    for label, already_open in header_infos:
        if already_open:
            continue
        box = find_contact_list_box(main_frame)
        if box is None:
            break
        target_hdr = None
        for idx in range(box.childCount):
            ch = box.getChildAtIndex(idx)
            if ch is None or not has_class(get_attrs(ch), "q-collapse-item__header"):
                continue
            hlabel, _ = parse_collapse_header(ch.name)
            if hlabel == label:
                target_hdr = ch
                break
        if target_hdr is None:
            continue
        if click_node_center(target_hdr):
            expanded_labels.append(label)
            time.sleep(0.32)

    box = find_contact_list_box(main_frame)
    if box is None:
        return [], False, expanded_labels

    items = []
    seen = set()
    current_category = ""
    for idx in range(box.childCount):
        ch = box.getChildAtIndex(idx)
        if ch is None:
            continue
        ca = get_attrs(ch)
        if has_class(ca, "q-collapse-item__header"):
            current_category, _ = parse_collapse_header(ch.name)
            continue
        if not has_class(ca, "contact-item"):
            continue
        if current_category in skip_categories:
            continue
        info = find_first(
            ch,
            lambda n: has_class(get_attrs(n), "list-item__info"),
            max_depth=5,
        )
        name = ""
        status = ""
        if info is not None:
            for ci in range(info.childCount):
                sub = info.getChildAtIndex(ci)
                if sub is not None and sub.getRoleName() == "static":
                    nm = (sub.name or "").strip()
                    if nm:
                        name = nm
                        break
            sum_node = find_first(
                info,
                lambda n: has_class(get_attrs(n), "summary-main"),
                max_depth=4,
            )
            if sum_node is not None:
                raw_status = collect_statics_text(sum_node, max_depth=4)
                status = raw_status.strip("[] ")
        if not name:
            name = (ch.name or "").strip()
        if not name or name in seen:
            continue
        seen.add(name)

        avatar_node = find_first(
            ch,
            lambda n: has_class(get_attrs(n), "avatar"),
            max_depth=6,
        )
        avatar_rect = None
        if avatar_node is not None:
            ax, ay, aw, ah = get_ext(avatar_node)
            if aw >= 16 and ah >= 16:
                avatar_rect = {"x": ax, "y": ay, "w": aw, "h": ah}

        items.append(
            {
                "name": name,
                "category": current_category,
                "status": status,
                "avatarRect": avatar_rect,
            }
        )

    shot_saved = False
    if shot_path and any(it.get("avatarRect") for it in items):
        shot_saved = take_scrot(shot_path)
    return items, shot_saved, expanded_labels


def collapse_headers_by_label(main_frame, labels):
    if not labels:
        return
    box = find_contact_list_box(main_frame)
    if box is None:
        return
    for label in labels:
        for idx in range(box.childCount):
            ch = box.getChildAtIndex(idx)
            if ch is None or not has_class(get_attrs(ch), "q-collapse-item__header"):
                continue
            hlabel, _ = parse_collapse_header(ch.name)
            if hlabel == label:
                click_node_center(ch)
                time.sleep(0.12)
                break


def do_activate(node):
    try:
        act = node.queryAction()
        if act.nActions > 0:
            return bool(act.doAction(0))
    except Exception:
        pass
    x, y, w, h = get_ext(node)
    if w > 0 and h > 0:
        cx, cy = int(x + w / 2), int(y + h / 2)
        subprocess.run(
            ["xdotool", "mousemove", str(cx), str(cy), "click", "1"],
            check=False,
            timeout=5,
        )
        return True
    return False


def xclip_set_text(text):
    # 必须重定向 stdout/stderr 并 close_fds，否则 xclip 后台驻留进程会挂住 docker exec 管道约 2 秒
    p = subprocess.Popen(
        ["xclip", "-selection", "clipboard"],
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        close_fds=True,
    )
    p.communicate(input=text.encode("utf-8"), timeout=10)
    if p.returncode != 0:
        fail("xclip 写入剪贴板失败")


def xclip_set_image_file(image_path):
    res = subprocess.run(
        ["xclip", "-selection", "clipboard", "-t", "image/png", "-i", image_path],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        close_fds=True,
        check=False,
        timeout=10,
    )
    if res.returncode != 0:
        fail("xclip 写入图片剪贴板失败")


def xdotool_key(combo):
    subprocess.run(
        ["xdotool", "key", "--clearmodifiers", combo],
        check=False,
        timeout=8,
    )


def get_main_frame(app):
    best_qq = None
    best_qq_area = -1
    best_any = None
    best_any_area = -1
    for i in range(app.childCount):
        f = app.getChildAtIndex(i)
        if not f:
            continue
        x, y, w, h = get_ext(f)
        area = w * h
        if area > best_any_area:
            best_any = f
            best_any_area = area
        if (f.name or "").strip() == "QQ" and area > best_qq_area:
            best_qq = f
            best_qq_area = area
    return best_qq if best_qq is not None else best_any


def ensure_window_active(frame, wait_sync=True):
    """按需将目标窗口切到前台，避免弹窗遮挡主窗口点击。"""
    if frame is None:
        return False
    try:
        if frame.getState().contains(pyatspi.STATE_ACTIVE):
            return False
    except Exception:
        pass
    name = (frame.name or "").strip()
    if not name:
        return False
    _, _, fw, fh = get_ext(frame)
    try:
        res = subprocess.run(
            ["xdotool", "search", "--name", f"^{re.escape(name)}$"],
            capture_output=True,
            text=True,
            check=False,
            timeout=3,
        )
        wids = [line.strip() for line in res.stdout.splitlines() if line.strip()]
    except Exception:
        return False
    if not wids:
        return False
    chosen = wids[0]
    if len(wids) > 1 and fw > 0 and fh > 0:
        needle = f"{fw}x{fh}"
        for wid in wids:
            try:
                geo = subprocess.run(
                    ["xdotool", "getwindowgeometry", wid],
                    capture_output=True,
                    text=True,
                    check=False,
                    timeout=2,
                ).stdout
                if needle in geo:
                    chosen = wid
                    break
            except Exception:
                continue
    cmd = ["xdotool", "windowactivate"]
    if wait_sync:
        cmd.append("--sync")
    cmd.append(chosen)
    subprocess.run(cmd, check=False, timeout=4)
    return True


def scan_main(main_frame):
    """单次遍历主窗口，优先按原生 id / 语义 class 定位关键节点。"""
    snap = {
        "has_login": False,
        "sessions_box": None,
        "msg_list_box": None,
        "send_btn": None,
        "history_btn": None,
        "avatar_btn": None,
        "search_entry": None,
        "header_btn": None,
        "composer": None,
    }
    if main_frame is None:
        return snap

    def walk_skip(node, depth=0):
        if node is None or depth > 60:
            return
        try:
            role = node.getRoleName()
            nm = (node.name or "").strip()
            a = get_attrs(node)
            dom_id = a.get("id", "")

            if role == "embedded":
                if nm == "会话列表" or has_class(a, "recent-contact-list"):
                    snap["sessions_box"] = node
                    return
                if nm == "消息列表" or has_class(a, "chat-msg-area__vlist"):
                    snap["msg_list_box"] = node
                    return

            if dom_id == "id-func-bar-MessageRecord" and snap["history_btn"] is None:
                btn = find_first(node, lambda c: c.getRoleName() == "button", max_depth=4)
                if btn is not None:
                    snap["history_btn"] = btn
                return

            if has_class(a, "main-search__search-input") and snap["search_entry"] is None:
                entry = find_first(node, lambda c: c.getRoleName() == "entry", max_depth=6)
                if entry is not None:
                    snap["search_entry"] = entry
                return

            if role == "button":
                if has_class(a, "send-msg") or nm == "发送":
                    snap["send_btn"] = node
                elif has_class(a, "chat-header__contact-name"):
                    snap["header_btn"] = node
                elif has_class(a, "user-avatar") and snap["avatar_btn"] is None:
                    snap["avatar_btn"] = node
                elif nm in ("登录", "注册账号", "其他登录方式"):
                    snap["has_login"] = True
            elif role == "section":
                if has_class(a, "ExEditor-qq-msg-editor"):
                    snap["composer"] = node

            for i in range(node.childCount):
                ch = node.getChildAtIndex(i)
                if ch is not None:
                    walk_skip(ch, depth + 1)
        except Exception:
            pass

    walk_skip(main_frame)
    return snap


def resolve_stage(snap):
    if snap["sessions_box"] is not None:
        return "main"
    if snap["has_login"]:
        return "login"
    return "unknown"


def resolve_self_avatar(snap):
    avatar_btn = snap["avatar_btn"]
    if avatar_btn is None:
        return None, None
    label = (avatar_btn.name or "").strip()
    self_name = label[:-3].strip() or None if label.endswith("的头像") and len(label) > 3 else None
    ax, ay, aw, ah = get_ext(avatar_btn)
    rect = {"x": ax, "y": ay, "w": aw, "h": ah} if aw >= 16 and ah >= 16 else None
    return self_name, rect


def resolve_active_chat(snap):
    header_btn = snap["header_btn"]
    if header_btn is not None:
        nm = (header_btn.name or "").strip()
        if nm:
            return nm
    # 若标题按钮瞬态缺失，回退到会话列表当前选中的会话项
    box = snap["sessions_box"]
    if box is not None:
        selected = find_first(
            box,
            lambda n: has_class(get_attrs(n), "recent-contact-item--selected"),
            max_depth=6,
        )
        if selected is not None:
            info = find_first(
                selected,
                lambda n: has_class(get_attrs(n), "item__info"),
                max_depth=6,
            )
            if info is not None:
                for i in range(info.childCount):
                    ch = info.getChildAtIndex(i)
                    if ch is not None and ch.getRoleName() == "static":
                        nm = (ch.name or "").strip()
                        if nm:
                            return nm
    return None


def get_active_chat(main_frame):
    return resolve_active_chat(scan_main(main_frame))


def collect_statics_text(node, max_depth=16):
    parts = []
    if node is None:
        return ""

    def visit(cur, depth=0):
        if cur is None or depth > max_depth:
            return
        try:
            if cur.getRoleName() == "static" and (cur.name or ""):
                parts.append(cur.name)
                return
            for i in range(cur.childCount):
                ch = cur.getChildAtIndex(i)
                if ch is not None:
                    visit(ch, depth + 1)
        except Exception:
            pass

    visit(node)
    return "".join(parts).strip()


def extract_msg_id_from_tips(row):
    tips = find_first(
        row,
        lambda n: get_attrs(n).get("id", "").startswith("md-tips__"),
        max_depth=14,
    )
    if tips is None:
        return ""
    tid = get_attrs(tips).get("id", "")
    return tid[len("md-tips__"):].strip() if tid.startswith("md-tips__") else ""


def read_live_messages(msg_list_box):
    """按原生 .ml-item 结构读取主窗口实时「消息列表」（旧 -> 新），保留原生 msgId。"""
    if msg_list_box is None:
        return []
    ml_list = find_first(
        msg_list_box,
        lambda n: has_class(get_attrs(n), "ml-list"),
        max_depth=6,
    )
    container = ml_list if ml_list is not None else msg_list_box
    items = []
    for i in range(container.childCount):
        row = container.getChildAtIndex(i)
        if row is None:
            continue
        row_attrs = get_attrs(row)
        if not has_class(row_attrs, "ml-item"):
            continue
        msg_id = row_attrs.get("id", "").strip()
        if not msg_id:
            msg_id = extract_msg_id_from_tips(row)

        ts_node = find_first(
            row,
            lambda n: has_class(get_attrs(n), "message__timestamp"),
            max_depth=8,
        )
        time_label = collect_statics_text(ts_node, max_depth=4) if ts_node is not None else ""

        avatar_node = find_first(
            row,
            lambda n: has_class(get_attrs(n), "avatar-span"),
            max_depth=10,
        )
        sender = (avatar_node.name or "").strip() if avatar_node is not None else ""

        content_node = find_first(
            row,
            lambda n: has_class(get_attrs(n), "mix-message__inner"),
            max_depth=14,
        )
        if content_node is None:
            content_node = find_first(
                row,
                lambda n: has_class(get_attrs(n), "message-content"),
                max_depth=12,
            )
        content = collect_statics_text(content_node, max_depth=14) if content_node is not None else ""

        if sender and content:
            items.append(
                {
                    "msgId": msg_id,
                    "timeLabel": time_label,
                    "sender": sender,
                    "content": content,
                }
            )
    return items


def read_modal_messages(history_frame, fallback_date=""):
    """按原生 #ml-root / .record-msg-date / .record-msg-detail 读取「聊天记录」弹窗（新 -> 旧）。"""
    ml_root = find_first(
        history_frame,
        lambda n: get_attrs(n).get("id") == "ml-root",
        max_depth=28,
    )
    if ml_root is None:
        return [], fallback_date

    # 定位直接包含 record-msg-date / record-msg-detail 的滚动容器
    container = ml_root
    for _ in range(5):
        found_row = False
        for i in range(min(5, container.childCount)):
            ch = container.getChildAtIndex(i)
            if ch is None:
                continue
            ca = get_attrs(ch)
            if has_class(ca, "record-msg-date") or has_class(ca, "record-msg-detail"):
                found_row = True
                break
        if found_row or container.childCount == 0:
            break
        nxt = container.getChildAtIndex(0)
        if nxt is None:
            break
        container = nxt

    current_date = fallback_date
    items = []
    for i in range(container.childCount):
        row = container.getChildAtIndex(i)
        if row is None:
            continue
        ra = get_attrs(row)
        if has_class(ra, "record-msg-date"):
            dt = collect_statics_text(row, max_depth=5)
            if re.match(r"^\d{4}[/-]\d{2}[/-]\d{2}$", dt):
                current_date = dt.replace("-", "/")
            continue
        if not has_class(ra, "record-msg-detail"):
            continue

        msg_id = extract_msg_id_from_tips(row)
        un_node = find_first(
            row,
            lambda n: has_class(get_attrs(n), "user-name"),
            max_depth=12,
        )
        sender = ""
        msg_time = ""
        if un_node is not None:
            un_statics = walk(
                un_node,
                lambda n: n.getRoleName() == "static" and bool((n.name or "").strip()),
                max_depth=4,
            )
            if len(un_statics) >= 1:
                sender = (un_statics[0].name or "").strip()
            if len(un_statics) >= 2:
                msg_time = (un_statics[1].name or "").strip()

        content_node = find_first(
            row,
            lambda n: has_class(get_attrs(n), "mix-message__inner"),
            max_depth=14,
        )
        if content_node is None:
            content_node = find_first(
                row,
                lambda n: has_class(get_attrs(n), "message-content"),
                max_depth=12,
            )
        content = collect_statics_text(content_node, max_depth=14) if content_node is not None else ""

        if current_date and msg_time and sender and content:
            items.append(
                {
                    "msgId": msg_id,
                    "msgDate": current_date,
                    "msgTime": msg_time,
                    "sender": sender,
                    "content": content,
                }
            )
    return items, current_date


def read_sessions_from_box(box):
    """按原生 .recent-contact-item 语义类解析会话列表（QQ 未在会话行暴露 peer/group ID）。"""
    if box is None:
        return []
    rows = walk(
        box,
        lambda n: has_class(get_attrs(n), "recent-contact-item"),
        max_depth=5,
    )
    items = []
    for row in rows:
        rx, ry, rw, rh = get_ext(row)
        if rw < 100 or rh < 30:
            continue
        info = find_first(
            row,
            lambda n: has_class(get_attrs(n), "item__info"),
            max_depth=6,
        )
        if info is None:
            continue
        name = ""
        for ci in range(info.childCount):
            ch = info.getChildAtIndex(ci)
            if ch is not None and ch.getRoleName() == "static":
                nm = (ch.name or "").strip()
                if nm:
                    name = nm
                    break
        if not name:
            continue
        time_node = find_first(
            info,
            lambda n: has_class(get_attrs(n), "secondary-info"),
            max_depth=4,
        )
        last_time = collect_statics_text(time_node, max_depth=4) if time_node is not None else ""
        summary_node = find_first(
            info,
            lambda n: has_class(get_attrs(n), "summary-main"),
            max_depth=4,
        )
        preview = collect_statics_text(summary_node, max_depth=4) if summary_node is not None else ""

        avatar_node = find_first(
            row,
            lambda n: has_class(get_attrs(n), "avatar"),
            max_depth=6,
        )
        avatar_rect = None
        if avatar_node is not None:
            ax, ay, aw, ah = get_ext(avatar_node)
            if aw >= 20 and ah >= 20:
                avatar_rect = {"x": ax, "y": ay, "w": aw, "h": ah}

        items.append(
            {
                "name": name,
                "lastTime": last_time,
                "preview": preview,
                "x": rx,
                "y": ry,
                "w": rw,
                "h": rh,
                "avatarRect": avatar_rect,
            }
        )
    return items


def find_search_result_items(main_frame):
    """仅选取真实联系人/群结果（.search-result-item），排除联想搜索项（.related-search-list__item）。"""
    return walk(
        main_frame,
        lambda n: n.getRoleName() == "list item"
        and bool((n.name or "").strip())
        and has_class(get_attrs(n), "search-result-item"),
    )


def search_contacts(main_frame, query, snap=None):
    search_entry = snap["search_entry"] if snap is not None else None
    if search_entry is None:
        fail("未找到主界面搜索框，请确认已登录并处于消息页")

    ensure_window_active(main_frame)
    do_activate(search_entry)
    time.sleep(0.1)
    xclip_set_text(query)
    xdotool_key("ctrl+a")
    time.sleep(0.05)
    xdotool_key("ctrl+v")
    time.sleep(0.5)

    list_items = find_search_result_items(main_frame)
    seen = set()
    candidates = []
    for n in list_items:
        label = n.name.strip()
        if label and label not in seen:
            seen.add(label)
            candidates.append(label)

    xdotool_key("ctrl+a")
    time.sleep(0.05)
    xdotool_key("BackSpace")
    time.sleep(0.05)
    xdotool_key("Escape")
    return {"query": query, "candidates": candidates}


def open_chat(main_frame, query, snap=None):
    if snap is None:
        snap = scan_main(main_frame)
    current_active = resolve_active_chat(snap)
    sessions = read_sessions_from_box(snap["sessions_box"])
    if current_active == query:
        return {
            "opened": True,
            "target": query,
            "activeChat": current_active,
            "candidates": [s["name"] for s in sessions],
        }

    # 先尝试在左侧可见会话列表中精确点击（无需改剪贴板）
    for item in sessions:
        if item["name"] == query:
            ensure_window_active(main_frame)
            cx = int(item["x"] + item["w"] / 2)
            cy = int(item["y"] + item["h"] / 2)
            active = None
            for attempt in range(2):
                subprocess.run(
                    ["xdotool", "mousemove", str(cx), str(cy), "click", "1"],
                    check=False,
                    timeout=5,
                )
                for _ in range(12 if attempt == 0 else 16):
                    time.sleep(0.12)
                    active = get_active_chat(main_frame)
                    if active == query:
                        return {
                            "opened": True,
                            "target": item["name"],
                            "activeChat": active,
                            "candidates": [s["name"] for s in sessions],
                        }
                if active is not None:
                    break
            return {
                "opened": active == query,
                "target": item["name"],
                "activeChat": active,
                "candidates": [s["name"] for s in sessions],
            }

    search_entry = snap["search_entry"]
    if search_entry is None:
        fail("未找到主界面搜索框，请确认已登录并处于消息页")

    ensure_window_active(main_frame)
    do_activate(search_entry)
    time.sleep(0.1)
    xclip_set_text(query)
    xdotool_key("ctrl+a")
    time.sleep(0.05)
    xdotool_key("ctrl+v")
    time.sleep(0.5)

    list_items = find_search_result_items(main_frame)
    candidates = [n.name.strip() for n in list_items]
    chosen = None
    for n in list_items:
        label = n.name.strip()
        if label == query or label.startswith(query + " "):
            chosen = n
            break
    if chosen is None:
        for n in list_items:
            if query in n.name.strip():
                chosen = n
                break
    if chosen is None and list_items:
        chosen = list_items[0]

    if chosen is None:
        xdotool_key("ctrl+a")
        time.sleep(0.05)
        xdotool_key("BackSpace")
        time.sleep(0.05)
        xdotool_key("Escape")
        return {
            "opened": False,
            "target": None,
            "activeChat": get_active_chat(main_frame),
            "candidates": candidates,
        }

    target_name = chosen.name.strip()
    do_activate(chosen)
    active = None
    for _ in range(20):
        time.sleep(0.12)
        active = get_active_chat(main_frame)
        if active:
            break
    return {
        "opened": True,
        "target": target_name,
        "activeChat": active,
        "candidates": candidates,
    }


def find_history_frames(app, main_frame, chat_name):
    """区分目标会话与其它会话已打开的「聊天记录」窗口，并跳过后台隐藏的 QQ 窗。"""
    other = None
    for i in range(app.childCount):
        f = app.getChildAtIndex(i)
        if not f or f == main_frame:
            continue
        fname = (f.name or "").strip()
        if not fname or fname == "QQ":
            continue
        if chat_name and fname == chat_name:
            return f, None
        panel = find_first(
            f,
            lambda n: has_class(get_attrs(n), "record-msg-panel"),
            max_depth=25,
        )
        if panel is not None:
            if not chat_name:
                return f, None
            other = f
    return None, other


def find_close_button(frame):
    return find_first(
        frame,
        lambda n: n.getRoleName() == "button"
        and (has_class(get_attrs(n), "close") or (n.name or "").strip() == "关闭"),
        max_depth=20,
    )


def read_self_qq():
    login_dir = "/home/qq/.config/QQ/global/nt_data/Login"
    try:
        entries = os.listdir(login_dir)
    except OSError:
        return None
    for entry in entries:
        candidate = entry[1:] if entry.startswith(".") else entry
        if candidate.isdigit() and 5 <= len(candidate) <= 15:
            return candidate
    return None


def parse_peer_qq_from_texts(items):
    for i, (role, text) in enumerate(items):
        if role == "static" and text == "QQ":
            for _, next_text in items[i + 1 : i + 4]:
                if next_text.isdigit() and 5 <= len(next_text) <= 15:
                    return next_text
    if any(role == "button" and text == "查看群主页" for role, text in items):
        for role, text in items:
            if role == "static" and text.isdigit() and 5 <= len(text) <= 15:
                return text
    return None


def collect_frame_role_texts(frame, max_depth=30):
    items = []
    for n in walk(frame, lambda _: True, max_depth=max_depth):
        try:
            role = n.getRoleName()
            if role not in ("static", "button"):
                continue
            text = (n.name or "").strip()
            if text:
                items.append((role, text))
        except Exception:
            continue
    return items


def peek_peer_qq(app, main_frame):
    btn = find_first(
        main_frame,
        lambda n: has_class(get_attrs(n), "chat-header__contact-name"),
        max_depth=30,
    )
    if btn is None:
        return None
    before_qq_by_frame = {}
    for i in range(app.childCount):
        f = app.getChildAtIndex(i)
        if f is None or f is main_frame:
            continue
        before_qq_by_frame[i] = parse_peer_qq_from_texts(collect_frame_role_texts(f))
    try:
        ensure_window_active(main_frame)
        click_node_center(btn)
        for _ in range(12):
            time.sleep(0.08)
            for i in range(app.childCount - 1, -1, -1):
                f = app.getChildAtIndex(i)
                if f is None or f is main_frame:
                    continue
                qq = parse_peer_qq_from_texts(collect_frame_role_texts(f))
                if qq and qq != before_qq_by_frame.get(i):
                    return qq
        return None
    finally:
        xdotool_key("Escape")
        time.sleep(0.08)


def main():
    t_total = time.perf_counter()
    timings = {}
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    raw_in = sys.argv[2].strip() if len(sys.argv) > 2 else ""
    payload = json.loads(raw_in) if raw_in else {}

    t0 = time.perf_counter()
    app = find_qq_app()
    if app is None:
        fail("未在 AT-SPI 总线上检测到 QQ 进程，请确认容器已启用无障碍服务")

    main_frame = get_main_frame(app)
    if main_frame is None:
        fail("未找到 QQ 主窗口")
    timings["findMainMs"] = ms_since(t0)

    t0 = time.perf_counter()
    snap = scan_main(main_frame)
    stage = resolve_stage(snap)
    timings["scanMainMs"] = ms_since(t0)

    if cmd == "sessions":
        if stage != "main":
            emit(
                {
                    "stage": stage,
                    "selfName": None,
                    "selfQq": None,
                    "selfAvatarRect": None,
                    "activeChat": None,
                    "activeChatQq": None,
                    "sessions": [],
                    "timingsMs": timings,
                }
            )
            return
        t0 = time.perf_counter()
        self_name, self_avatar_rect = resolve_self_avatar(snap)
        self_qq = read_self_qq()
        active_chat = resolve_active_chat(snap)
        sessions = read_sessions_from_box(snap["sessions_box"])
        timings["readSessionsMs"] = ms_since(t0)
        active_chat_qq = None
        if active_chat and bool(payload.get("peekActiveChatQq", False)):
            t1 = time.perf_counter()
            active_chat_qq = peek_peer_qq(app, main_frame)
            timings["peekPeerQqMs"] = ms_since(t1)
        timings["pythonTotalMs"] = ms_since(t_total)
        emit(
            {
                "stage": stage,
                "selfName": self_name,
                "selfQq": self_qq,
                "selfAvatarRect": self_avatar_rect,
                "activeChat": active_chat,
                "activeChatQq": active_chat_qq,
                "sessions": sessions,
                "timingsMs": timings,
            }
        )
        return

    if cmd == "contacts":
        if stage == "login":
            emit({"stage": "login", "friends": [], "groups": [], "timingsMs": timings})
            return
        nav_contacts = find_first(
            main_frame,
            lambda n: has_class(get_attrs(n), "nav-item")
            and (n.name or "").strip() == "联系人",
            max_depth=24,
        )
        nav_msgs = find_first(
            main_frame,
            lambda n: has_class(get_attrs(n), "nav-item")
            and (n.name or "").strip() == "消息",
            max_depth=24,
        )
        if nav_contacts is None:
            fail("未找到左侧「联系人」导航入口")

        friends_shot = str(payload.get("friendsShotPath", "")).strip()
        groups_shot = str(payload.get("groupsShotPath", "")).strip()
        ensure_window_active(main_frame)
        started_on_contacts = find_contact_list_box(main_frame) is not None
        if not started_on_contacts:
            click_node_center(nav_contacts)
            for _ in range(20):
                time.sleep(0.08)
                if find_contact_list_box(main_frame) is not None:
                    break
        if find_contact_list_box(main_frame) is None:
            emit({"stage": stage, "friends": [], "groups": [], "timingsMs": timings})
            return

        friends = []
        groups = []
        friends_shot_saved = False
        groups_shot_saved = False
        friend_expanded = []
        group_expanded = []
        switched_to_groups = False

        try:
            t0 = time.perf_counter()
            friends_tab = find_first(
                main_frame,
                lambda n: n.getRoleName() == "page tab"
                and (n.name or "").strip() == "好友",
                max_depth=28,
            )
            groups_tab = find_first(
                main_frame,
                lambda n: n.getRoleName() == "page tab"
                and (n.name or "").strip() == "群聊",
                max_depth=28,
            )
            if friends_tab is not None and "radio-tab__item--selected" not in get_attrs(friends_tab).get("class", ""):
                click_node_center(friends_tab)
                time.sleep(0.3)

            friends, friends_shot_saved, friend_expanded = read_contact_section(
                main_frame, {"我的设备"}, friends_shot
            )
            timings["friendsMs"] = ms_since(t0)
            collapse_headers_by_label(main_frame, friend_expanded)
            friend_expanded = []

            if groups_tab is not None:
                t0 = time.perf_counter()
                click_node_center(groups_tab)
                switched_to_groups = True
                time.sleep(0.35)
                raw_groups, groups_shot_saved, group_expanded = read_contact_section(
                    main_frame, set(), groups_shot
                )
                groups = [
                    {
                        "name": g["name"],
                        "category": g["category"],
                        "avatarRect": g["avatarRect"],
                    }
                    for g in raw_groups
                ]
                timings["groupsMs"] = ms_since(t0)
                collapse_headers_by_label(main_frame, group_expanded)
                group_expanded = []
        finally:
            collapse_headers_by_label(main_frame, friend_expanded)
            collapse_headers_by_label(main_frame, group_expanded)
            if switched_to_groups:
                ft = find_first(
                    main_frame,
                    lambda n: n.getRoleName() == "page tab"
                    and (n.name or "").strip() == "好友",
                    max_depth=28,
                )
                if ft is not None:
                    click_node_center(ft)
                    time.sleep(0.12)
            if nav_msgs is not None:
                click_node_center(nav_msgs)
                time.sleep(0.18)

        timings["pythonTotalMs"] = ms_since(t_total)
        emit(
            {
                "stage": "main",
                "friends": friends,
                "groups": groups,
                "friendsShotSaved": friends_shot_saved,
                "groupsShotSaved": groups_shot_saved,
                "timingsMs": timings,
            }
        )
        return

    if cmd == "search":
        if stage != "main":
            fail("当前 QQ 未登录或不在主界面")
        query = str(payload.get("query", "")).strip()
        if not query:
            fail("请输入要搜索的联系人或群名称")
        emit(search_contacts(main_frame, query, snap))
        return

    if cmd == "open":
        if stage != "main":
            fail("当前 QQ 未登录或不在主界面")
        query = str(payload.get("query", "")).strip()
        if not query:
            fail("请输入要打开的联系人或群名称")
        result = open_chat(main_frame, query, snap)
        active_chat_qq = None
        if result.get("opened") and bool(payload.get("peekChatQq", False)):
            active_chat_qq = peek_peer_qq(app, main_frame)
        result["activeChatQq"] = active_chat_qq
        emit(result)
        return

    if cmd == "send":
        if stage != "main":
            fail("当前 QQ 未登录或不在主界面")
        target = str(payload.get("target", "")).strip()
        kind = str(payload.get("kind", "text")).strip()
        auto_open = bool(payload.get("autoOpen", False))
        text = str(payload.get("text", ""))
        image_path = str(payload.get("imagePath", "")).strip()

        try:
            if not target:
                fail("请指定发送目标")
            if kind == "text" and not text:
                fail("请输入要发送的消息")
            if kind == "image" and not image_path:
                fail("缺少待发送图片文件")

            composer = snap["composer"]
            active = resolve_active_chat(snap)
            if active != target and auto_open:
                t0 = time.perf_counter()
                open_chat(main_frame, target, snap)
                time.sleep(0.15)
                snap = scan_main(main_frame)
                composer = snap["composer"]
                active = resolve_active_chat(snap)
                timings["autoOpenMs"] = ms_since(t0)

            if composer is None or active != target:
                fail(
                    f"目标核对失败：当前会话为「{active or '未打开'}」，与发送目标「{target}」不一致，已中止发送"
                )

            t0 = time.perf_counter()
            if ensure_window_active(main_frame):
                timings["activateMainMs"] = ms_since(t0)

            t0 = time.perf_counter()
            if kind == "text":
                xclip_set_text(text)
            else:
                xclip_set_image_file(image_path)

            cx_box, cy_box, cw_box, ch_box = get_ext(composer)
            if cw_box > 0 and ch_box > 0:
                subprocess.run(
                    [
                        "xdotool",
                        "mousemove",
                        str(int(cx_box + cw_box / 2)),
                        str(int(cy_box + ch_box / 2)),
                        "click",
                        "1",
                    ],
                    check=False,
                    timeout=5,
                )
            time.sleep(0.06)
            xdotool_key("ctrl+v")
            time.sleep(0.12)
            timings["pasteMs"] = ms_since(t0)

            # 粘贴后单次遍历同时完成目标二次核对与「发送」按钮定位
            t0 = time.perf_counter()
            snap_check = scan_main(main_frame)
            active_check = resolve_active_chat(snap_check)
            timings["verifyScanMs"] = ms_since(t0)
            if snap_check["composer"] is None or active_check != target:
                fail(
                    f"发送前二次核对失败：当前会话已变为「{active_check or '未知'}」，已中止发送"
                )

            send_btn = snap_check["send_btn"]
            if send_btn is None:
                fail("未找到「发送」按钮")
            t0 = time.perf_counter()
            do_activate(send_btn)
            timings["clickSendMs"] = ms_since(t0)
            timings["pythonTotalMs"] = ms_since(t_total)
            emit(
                {
                    "sent": True,
                    "target": target,
                    "activeChat": active_check,
                    "kind": kind,
                    "timingsMs": timings,
                }
            )
        finally:
            if image_path and os.path.exists(image_path):
                try:
                    os.remove(image_path)
                except Exception:
                    pass
        return

    if cmd == "history_sync":
        if stage != "main":
            fail("当前 QQ 未登录或不在主界面")
        mode = str(payload.get("mode", "incremental"))
        requested_chat = str(payload.get("chatName", "")).strip()
        max_scrolls = int(payload.get("maxScrolls", 20))
        max_scrolls = max(0, min(max_scrolls, 300))

        active = resolve_active_chat(snap)
        if requested_chat and active != requested_chat:
            t0 = time.perf_counter()
            opened = open_chat(main_frame, requested_chat, snap)
            if not opened.get("opened"):
                fail(f"未找到会话：{requested_chat}")
            time.sleep(0.2)
            snap = scan_main(main_frame)
            active = resolve_active_chat(snap)
            timings["openChatMs"] = ms_since(t0)

        chat_name = active or requested_chat
        if not chat_name:
            fail("请先打开一个聊天窗口或指定联系人/群名称")

        # 增量同步直读主窗口实时「消息列表」：QQ「聊天记录」弹窗是静态快照，不会随新消息更新
        if mode == "incremental":
            t0 = time.perf_counter()
            live_messages = read_live_messages(snap["msg_list_box"])
            timings["readLiveMs"] = ms_since(t0)
            timings["pythonTotalMs"] = ms_since(t_total)
            emit(
                {
                    "chatName": chat_name,
                    "source": "live",
                    "scrolls": 0,
                    "reachedEnd": False,
                    "closedModal": False,
                    "reusedModal": False,
                    "liveMessages": live_messages,
                    "timingsMs": timings,
                }
            )
            return

        # 全量同步走官方「聊天记录」弹窗；若已存在旧快照弹窗则重开以防漏掉最新消息
        t0 = time.perf_counter()
        existing_frame, other_history_frame = find_history_frames(
            app, main_frame, chat_name
        )
        timings["findModalMs"] = ms_since(t0)

        stale_modal = existing_frame or other_history_frame
        if stale_modal is not None:
            stale_close = find_close_button(stale_modal)
            if stale_close is not None:
                do_activate(stale_close)
                time.sleep(0.15)

        t0 = time.perf_counter()
        btn = snap["history_btn"]
        if btn is None:
            for attempt in range(18):
                wrap = find_first(
                    main_frame,
                    lambda n: get_attrs(n).get("id") == "id-func-bar-MessageRecord",
                )
                if wrap is not None:
                    btn = find_first(wrap, lambda c: c.getRoleName() == "button", max_depth=4)
                if btn is not None:
                    break
                if attempt == 6 and requested_chat and get_active_chat(main_frame) != requested_chat:
                    open_chat(main_frame, requested_chat)
                time.sleep(0.12)
        if btn is None:
            fail("未找到当前会话的「聊天记录」按钮")
        do_activate(btn)
        history_frame = None
        for _ in range(50):
            time.sleep(0.08)
            history_frame, _ = find_history_frames(app, main_frame, chat_name)
            if history_frame is not None:
                break
        if history_frame is None:
            fail("打开「聊天记录」弹窗超时")
        # 等待弹窗 #ml-root 完成渲染
        for _ in range(30):
            root = find_first(
                history_frame,
                lambda n: get_attrs(n).get("id") == "ml-root",
                max_depth=28,
            )
            if root is not None and root.childCount > 0:
                break
            time.sleep(0.1)
        timings["openModalMs"] = ms_since(t0)

        collected = []
        seen_ids = set()
        seen_no_id = set()
        last_date = ""
        scrolls = 0
        reached_end = False
        closed_modal = False

        def append_batch(batch):
            added = 0
            for item in batch:
                mid = item.get("msgId", "")
                if mid:
                    if mid in seen_ids:
                        continue
                    seen_ids.add(mid)
                else:
                    sig = (
                        item.get("msgDate", ""),
                        item.get("msgTime", ""),
                        item.get("sender", ""),
                        item.get("content", ""),
                    )
                    if sig in seen_no_id:
                        continue
                    seen_no_id.add(sig)
                collected.append(item)
                added += 1
            return added

        try:
            t0 = time.perf_counter()
            first_batch, last_date = read_modal_messages(history_frame, last_date)
            append_batch(first_batch)
            timings["readPage0Ms"] = ms_since(t0)

            step_limit = max_scrolls
            if step_limit > 0:
                t0 = time.perf_counter()
                if ensure_window_active(history_frame):
                    timings["activateModalMs"] = ms_since(t0)
                fx, fy, fw, fh = get_ext(history_frame)
                scroll_x = int(fx + fw / 2)
                scroll_y = int(fy + max(200, fh * 0.55))
                same_count = 0
                scroll_ms = 0.0
                read_ms = 0.0

                for _ in range(step_limit):
                    ts = time.perf_counter()
                    subprocess.run(
                        [
                            "xdotool",
                            "mousemove",
                            str(scroll_x),
                            str(scroll_y),
                            "click",
                            "--delay",
                            "12",
                            "--repeat",
                            "6",
                            "5",
                        ],
                        check=False,
                        timeout=5,
                    )
                    scrolls += 1
                    time.sleep(0.18)
                    scroll_ms += (time.perf_counter() - ts) * 1000

                    tr = time.perf_counter()
                    batch, last_date = read_modal_messages(history_frame, last_date)
                    read_ms += (time.perf_counter() - tr) * 1000

                    if not batch:
                        continue
                    added = append_batch(batch)
                    if added == 0:
                        same_count += 1
                        if same_count >= 2:
                            reached_end = True
                            break
                        continue
                    same_count = 0
                timings["scrollTotalMs"] = round(scroll_ms, 1)
                timings["readMoreMs"] = round(read_ms, 1)
        finally:
            close_btn = find_close_button(history_frame)
            if close_btn is not None:
                closed_modal = do_activate(close_btn)

        timings["pythonTotalMs"] = ms_since(t_total)
        emit(
            {
                "chatName": chat_name,
                "source": "modal",
                "scrolls": scrolls,
                "reachedEnd": reached_end,
                "closedModal": closed_modal,
                "reusedModal": False,
                "modalMessages": collected,
                "timingsMs": timings,
            }
        )
        return

    fail(f"未知命令：{cmd}")


if __name__ == "__main__":
    main()
`
