import { createHash } from "node:crypto"

export type AtspiStaticToken = {
  text: string
  x: number
  y: number
  w: number
  h: number
}

export type ParsedHistoryMessage = {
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
  selfAvatarRect: AtspiRect | null
  activeChat: string | null
  sessions: AtspiSessionItem[]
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
  candidates: string[]
}

export type AtspiSendPayload = {
  sent: boolean
  target: string
  activeChat: string
  kind: "text" | "image"
  timingsMs?: Record<string, number>
}

export type AtspiHistoryRawPayload = {
  chatName: string
  scrolls: number
  reachedEnd: boolean
  closedModal: boolean
  reusedModal?: boolean
  pages: AtspiStaticToken[][]
  timingsMs?: Record<string, number>
}

const DATE_RE = /^\d{4}\/\d{2}\/\d{2}$/
const TIME_RE = /^\d{2}:\d{2}(?::\d{2})?$/
const HEADER_SKIP_TEXTS = new Set(["全部", "图片/视频", "表情", "文件", "链接"])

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

const isSameRow = (a: AtspiStaticToken, b: AtspiStaticToken): boolean =>
  Math.abs(a.y - b.y) <= 14

/**
 * 解析官方 Linux QQ「聊天记录」弹窗提取的 static 叶子节点（默认最新在前）。
 * QQ 聊天记录弹窗会把正文拆成单字符 `[static]`（如 `'h','e','l','l','o'`），
 * 因此按「日期头 (`YYYY/MM/DD`) -> 同行发送人+时间 (`HH:MM`) -> 正文拼接」还原。
 */
export const parseHistoryTokens = (
  tokens: AtspiStaticToken[],
  fallbackDate = ""
): ParsedHistoryMessage[] => {
  const messages: ParsedHistoryMessage[] = []
  let currentDate = fallbackDate
  let started = false
  let pending: {
    msgDate: string
    msgTime: string
    sender: string
    parts: string[]
  } | null = null

  const flush = () => {
    if (!pending) return
    const content = pending.parts.join("").trim()
    if (content) {
      const msg: ParsedHistoryMessage = {
        msgDate: pending.msgDate,
        msgTime: pending.msgTime,
        sender: pending.sender,
        content,
        fingerprint: computeHistoryFingerprint({
          msgDate: pending.msgDate,
          msgTime: pending.msgTime,
          sender: pending.sender,
          content,
        }),
      }
      messages.push(msg)
    }
    pending = null
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (!token) continue
    const text = token.text

    if (!started) {
      if (DATE_RE.test(text.trim())) {
        currentDate = text.trim()
        started = true
        continue
      }
      if (HEADER_SKIP_TEXTS.has(text.trim())) {
        continue
      }
      const next = tokens[i + 1]
      if (
        next &&
        fallbackDate &&
        text.trim() &&
        !DATE_RE.test(text.trim()) &&
        TIME_RE.test(next.text.trim()) &&
        isSameRow(token, next)
      ) {
        started = true
        pending = {
          msgDate: currentDate,
          msgTime: next.text.trim(),
          sender: text.trim(),
          parts: [],
        }
        i += 1
      }
      continue
    }

    const trimmed = text.trim()
    if (DATE_RE.test(trimmed)) {
      flush()
      currentDate = trimmed
      continue
    }

    const next = tokens[i + 1]
    if (
      next &&
      trimmed &&
      !TIME_RE.test(trimmed) &&
      TIME_RE.test(next.text.trim()) &&
      isSameRow(token, next)
    ) {
      flush()
      pending = {
        msgDate: currentDate,
        msgTime: next.text.trim(),
        sender: trimmed,
        parts: [],
      }
      i += 1
      continue
    }

    if (pending) {
      pending.parts.push(text)
    }
  }

  flush()
  return messages
}

/**
 * 将多页「最新在前」的滚动快照按指纹重叠拼接，避免滚动翻页造成重复或漏条。
 */
export const mergeOverlappingPages = (
  pages: ParsedHistoryMessage[][]
): ParsedHistoryMessage[] => {
  const merged: ParsedHistoryMessage[] = []
  for (const page of pages) {
    if (page.length === 0) continue
    if (merged.length === 0) {
      merged.push(...page)
      continue
    }

    const maxOverlap = Math.min(merged.length, page.length)
    let overlap = 0
    for (let k = maxOverlap; k >= 1; k -= 1) {
      let matched = true
      for (let idx = 0; idx < k; idx += 1) {
        const left = merged[merged.length - k + idx]
        const right = page[idx]
        if (!left || !right || left.fingerprint !== right.fingerprint) {
          matched = false
          break
        }
      }
      if (matched) {
        overlap = k
        break
      }
    }

    // 防止完全相同的整页再次被追加
    if (overlap === page.length) continue
    merged.push(...page.slice(overlap))
  }
  return merged
}

/**
 * 增量同步时，从「最新在前」的流里截出尚未入库的前缀（遇到连续锚点即停止）。
 * 使用最多 6 条的连续锚点，避免同分钟出现多条相同消息时误命中顶部前缀。
 */
export const extractIncrementalPrefix = (
  newestFirst: ParsedHistoryMessage[],
  knownNewestFingerprints: string[]
): { prefix: ParsedHistoryMessage[]; matchedAnchor: boolean } => {
  if (knownNewestFingerprints.length === 0 || newestFirst.length === 0) {
    return { prefix: newestFirst, matchedAnchor: false }
  }

  const maxAnchor = Math.min(6, knownNewestFingerprints.length)
  const minAnchor = Math.min(
    2,
    knownNewestFingerprints.length,
    newestFirst.length
  )
  for (let i = 0; i <= newestFirst.length - minAnchor; i += 1) {
    const cmpLen = Math.min(maxAnchor, newestFirst.length - i)
    let matched = true
    for (let j = 0; j < cmpLen; j += 1) {
      const msg = newestFirst[i + j]
      if (!msg || msg.fingerprint !== knownNewestFingerprints[j]) {
        matched = false
        break
      }
    }
    if (matched) {
      return { prefix: newestFirst.slice(0, i), matchedAnchor: true }
    }
  }

  // 若已知顶部消息被撤回或滚动跨页偏移，退回到单条锚点匹配
  const anchorSet = new Set(knownNewestFingerprints.slice(0, 12))
  for (let i = 0; i < newestFirst.length; i += 1) {
    const msg = newestFirst[i]
    if (msg && anchorSet.has(msg.fingerprint)) {
      return { prefix: newestFirst.slice(0, i), matchedAnchor: true }
    }
  }

  return { prefix: newestFirst, matchedAnchor: false }
}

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

export const buildPageSignature = (page: ParsedHistoryMessage[]): string =>
  page.map((m) => m.fingerprint).join("|")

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


def find_qq_app():
    desktop = pyatspi.Registry.getDesktop(0)
    for i in range(desktop.childCount):
        app = desktop.getChildAtIndex(i)
        if not app:
            continue
        name = (app.name or "").lower()
        if "qq" in name:
            return app
    return None


def walk(node, pred, max_depth=80, depth=0, out=None):
    if out is None:
        out = []
    if node is None or depth > max_depth:
        return out
    try:
        if pred(node):
            out.append(node)
        for i in range(node.childCount):
            walk(node.getChildAtIndex(i), pred, max_depth, depth + 1, out)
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
            found = find_first(node.getChildAtIndex(i), pred, max_depth, depth + 1)
            if found is not None:
                return found
    except Exception:
        pass
    return None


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
    p = subprocess.Popen(
        ["xclip", "-selection", "clipboard"],
        stdin=subprocess.PIPE,
    )
    p.communicate(input=text.encode("utf-8"), timeout=10)
    if p.returncode != 0:
        fail("xclip 写入剪贴板失败")


def xclip_set_image_file(image_path):
    res = subprocess.run(
        ["xclip", "-selection", "clipboard", "-t", "image/png", "-i", image_path],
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
    """按需将目标窗口切到前台，避免常驻「聊天记录」弹窗遮挡主窗口点击。"""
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
    """单次遍历主窗口，一次收集登录态、会话列表、头像按钮、发送/聊天记录按钮和输入区候选。"""
    snap = {
        "has_login": False,
        "sessions_box": None,
        "send_btn": None,
        "history_btn": None,
        "avatar_btn": None,
        "search_entry": None,
        "sections": [],
    }
    if main_frame is None:
        return snap

    def pred(n):
        role = n.getRoleName()
        nm = (n.name or "").strip()
        if role == "button":
            if nm == "发送":
                snap["send_btn"] = n
            elif nm == "聊天记录":
                snap["history_btn"] = n
            elif nm.endswith("的头像") and snap["avatar_btn"] is None:
                snap["avatar_btn"] = n
            elif nm in ("登录", "注册账号", "其他登录方式"):
                snap["has_login"] = True
        elif role == "embedded" and nm == "会话列表":
            snap["sessions_box"] = n
        elif role == "entry" and nm == "搜索" and snap["search_entry"] is None:
            snap["search_entry"] = n
        elif role == "section" and nm:
            snap["sections"].append(n)
        return False

    walk(main_frame, pred)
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


def resolve_composer(snap):
    send_btn = snap["send_btn"]
    if send_btn is None:
        return None
    sx, sy, sw, sh = get_ext(send_btn)
    # 输入框 [section] 位于发送按钮上方同一右栏区域，其 name 即当前聊天对象名
    best = None
    best_dist = 10**9
    for sec in snap["sections"]:
        x, y, w, h = get_ext(sec)
        if w < 180 or h < 40:
            continue
        if y + h <= sy + 30 and x <= sx <= x + w + 80:
            dist = abs(sy - (y + h))
            if dist < best_dist:
                best_dist = dist
                best = sec
    return best


def get_active_chat(main_frame):
    sec = resolve_composer(scan_main(main_frame))
    return sec.name.strip() if sec is not None else None


def read_sessions_from_box(box):
    if box is None:
        return []
    items = []
    # 每个会话卡片是会话列表的直接子级 [section]（高度约 56-76）
    for i in range(box.childCount):
        row = box.getChildAtIndex(i)
        if not row:
            continue
        rx, ry, rw, rh = get_ext(row)
        if rw < 100 or rh < 30:
            continue
        leaves = walk(
            row,
            lambda n: n.getRoleName() == "static" and bool((n.name or "").strip()),
        )
        texts = []
        for leaf in leaves:
            lx, ly, lw, lh = get_ext(leaf)
            texts.append((ly, lx, leaf.name.strip()))
        if not texts:
            continue
        texts.sort()
        name = texts[0][2]
        text_x = texts[0][1]
        last_time = ""
        preview = ""
        rest = [t[2] for t in texts[1:]]
        for idx, t in enumerate(rest):
            if (
                not last_time
                and (":" in t or t in ("昨天", "前天") or "/" in t)
                and len(t) <= 10
            ):
                last_time = t
            elif not preview:
                preview = t
        # 会话行头像位于行左侧、文字起点左侧，垂直居中（如 64px 行高 -> 40x40 头像）
        avatar_rect = None
        avail_w = text_x - rx - 24
        if avail_w >= 24 and rh >= 36:
            size = min(44, max(24, rh - 24, avail_w if avail_w <= 44 else 40))
            avatar_rect = {
                "x": rx + 12,
                "y": ry + (rh - size) // 2,
                "w": size,
                "h": size,
            }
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


def search_contacts(main_frame, query, snap=None):
    search_entry = snap["search_entry"] if snap is not None else find_first(
        main_frame,
        lambda n: n.getRoleName() == "entry" and (n.name or "") == "搜索",
    )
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

    list_items = walk(
        main_frame,
        lambda n: n.getRoleName() == "list item" and bool((n.name or "").strip()),
    )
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
    # 已打开目标会话时直接返回，避免再次点击会话行反而将其折叠关闭
    sec = resolve_composer(snap)
    current_active = sec.name.strip() if sec is not None else None
    sessions = read_sessions_from_box(snap["sessions_box"])
    if current_active == query:
        return {
            "opened": True,
            "target": query,
            "activeChat": current_active,
            "candidates": [s["name"] for s in sessions],
        }

    # 先尝试在左侧可见会话列表中精确点击（更快，无需改剪贴板）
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
                # Linux QQ 再次点击已选中会话行会收起右栏，若为空则再点一次展开
                if active is not None:
                    break
            return {
                "opened": active == query,
                "target": item["name"],
                "activeChat": active,
                "candidates": [s["name"] for s in sessions],
            }

    # 回退到搜索框（支持未出现在可见会话列表的联系人或群）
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

    list_items = walk(
        main_frame,
        lambda n: n.getRoleName() == "list item" and bool((n.name or "").strip()),
    )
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
        has_all = find_first(
            f,
            lambda n: n.getRoleName() == "static" and (n.name or "") == "全部",
        )
        if has_all is None:
            continue
        has_media = find_first(
            f,
            lambda n: n.getRoleName() == "static" and (n.name or "") == "图片/视频",
        )
        if has_media is not None:
            if not chat_name:
                return f, None
            other = f
    return None, other


def read_history_tokens(history_frame):
    """单次遍历「聊天记录」窗口，同时定位「全部」标签底边并提取正文叶子节点。"""
    fx, fy, fw, fh = get_ext(history_frame)
    all_bottom = [None]
    raw = []

    def pred(n):
        if n.getRoleName() == "static" and (n.name or "") != "":
            x, y, w, h = get_ext(n)
            if n.name == "全部" and all_bottom[0] is None and y > 0:
                all_bottom[0] = y + h
            raw.append((n.name, x, y, w, h))
        return False

    walk(history_frame, pred)
    min_y = (all_bottom[0] + 6) if all_bottom[0] is not None else (fy + 90)
    return [
        {"text": text, "x": x, "y": y, "w": w, "h": h}
        for (text, x, y, w, h) in raw
        if y >= min_y and (fh <= 0 or y <= fy + fh)
    ]


def page_sig(tokens):
    return "".join(t["text"] for t in tokens)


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
                    "selfAvatarRect": None,
                    "activeChat": None,
                    "sessions": [],
                    "timingsMs": timings,
                }
            )
            return
        t0 = time.perf_counter()
        self_name, self_avatar_rect = resolve_self_avatar(snap)
        sec = resolve_composer(snap)
        active_chat = sec.name.strip() if sec is not None else None
        sessions = read_sessions_from_box(snap["sessions_box"])
        timings["readSessionsMs"] = ms_since(t0)
        timings["pythonTotalMs"] = ms_since(t_total)
        emit(
            {
                "stage": stage,
                "selfName": self_name,
                "selfAvatarRect": self_avatar_rect,
                "activeChat": active_chat,
                "sessions": sessions,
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
        emit(open_chat(main_frame, query, snap))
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

            sec = resolve_composer(snap)
            active = sec.name.strip() if sec is not None else None
            if active != target and auto_open:
                t0 = time.perf_counter()
                open_chat(main_frame, target, snap)
                time.sleep(0.15)
                snap = scan_main(main_frame)
                sec = resolve_composer(snap)
                active = sec.name.strip() if sec is not None else None
                timings["autoOpenMs"] = ms_since(t0)

            if sec is None or active != target:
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

            cx_box, cy_box, cw_box, ch_box = get_ext(sec)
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
            sec_check = resolve_composer(snap_check)
            active_check = sec_check.name.strip() if sec_check is not None else None
            timings["verifyScanMs"] = ms_since(t0)
            if active_check != target:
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

        sec = resolve_composer(snap)
        active = sec.name.strip() if sec is not None else None
        if requested_chat and active != requested_chat:
            t0 = time.perf_counter()
            opened = open_chat(main_frame, requested_chat, snap)
            if not opened.get("opened"):
                fail(f"未找到会话：{requested_chat}")
            time.sleep(0.2)
            snap = scan_main(main_frame)
            sec = resolve_composer(snap)
            active = sec.name.strip() if sec is not None else None
            timings["openChatMs"] = ms_since(t0)

        chat_name = active or requested_chat
        if not chat_name:
            fail("请先打开一个聊天窗口或指定联系人/群名称")

        t0 = time.perf_counter()
        history_frame, other_history_frame = find_history_frames(
            app, main_frame, chat_name
        )
        timings["findModalMs"] = ms_since(t0)

        # 若其他会话的「聊天记录」弹窗仍开着，仅在切换会话时关闭它
        if history_frame is None and other_history_frame is not None:
            other_close = find_first(
                other_history_frame,
                lambda n: n.getRoleName() == "button" and (n.name or "") == "关闭",
            )
            if other_close is not None:
                do_activate(other_close)
                time.sleep(0.15)

        reused_modal = history_frame is not None
        if history_frame is None:
            t0 = time.perf_counter()
            btn = snap["history_btn"]
            if btn is None:
                for attempt in range(18):
                    btn = find_first(
                        main_frame,
                        lambda n: n.getRoleName() == "button" and (n.name or "") == "聊天记录",
                    )
                    if btn is not None:
                        break
                    if attempt == 6 and requested_chat and get_active_chat(main_frame) != requested_chat:
                        open_chat(main_frame, requested_chat)
                    time.sleep(0.12)
            if btn is None:
                fail("未找到当前会话的「聊天记录」按钮")
            do_activate(btn)
            for _ in range(50):
                time.sleep(0.08)
                history_frame, _ = find_history_frames(app, main_frame, chat_name)
                if history_frame is not None:
                    break
            if history_frame is None:
                fail("打开「聊天记录」弹窗超时")
            time.sleep(0.25)
            timings["openModalMs"] = ms_since(t0)

        pages = []
        scrolls = 0
        reached_end = False
        closed_modal = False

        t0 = time.perf_counter()
        first_tokens = read_history_tokens(history_frame)
        if first_tokens:
            pages.append(first_tokens)
            prev_sig = page_sig(first_tokens)
        else:
            prev_sig = None
        timings["readPage0Ms"] = ms_since(t0)

        step_limit = max_scrolls if mode == "backfill" else min(max_scrolls, 5)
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
                tokens = read_history_tokens(history_frame)
                read_ms += (time.perf_counter() - tr) * 1000

                sig = page_sig(tokens)
                if not tokens:
                    continue
                if sig == prev_sig:
                    same_count += 1
                    if same_count >= 2:
                        reached_end = True
                        break
                    continue
                same_count = 0
                prev_sig = sig
                pages.append(tokens)
            timings["scrollTotalMs"] = round(scroll_ms, 1)
            timings["readMoreMs"] = round(read_ms, 1)

        # 保持当前会话「聊天记录」弹窗常开复用，不再每次同步后关窗
        timings["pythonTotalMs"] = ms_since(t_total)
        emit(
            {
                "chatName": chat_name,
                "scrolls": scrolls,
                "reachedEnd": reached_end,
                "closedModal": closed_modal,
                "reusedModal": reused_modal,
                "pages": pages,
                "timingsMs": timings,
            }
        )
        return

    fail(f"未知命令：{cmd}")


if __name__ == "__main__":
    main()
`
