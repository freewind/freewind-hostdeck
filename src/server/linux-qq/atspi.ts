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
}

export type AtspiHistoryRawPayload = {
  chatName: string
  scrolls: number
  reachedEnd: boolean
  closedModal: boolean
  pages: AtspiStaticToken[][]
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
import subprocess
import sys
import time
import pyatspi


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
    best = None
    best_area = -1
    for i in range(app.childCount):
        f = app.getChildAtIndex(i)
        if not f:
            continue
        x, y, w, h = get_ext(f)
        area = w * h
        if area > best_area:
            best = f
            best_area = area
    return best


def detect_stage(main_frame):
    if main_frame is None:
        return "unknown"
    has_login = find_first(
        main_frame,
        lambda n: n.getRoleName() == "button" and (n.name or "") in ("登录", "注册账号", "其他登录方式"),
    )
    has_sessions = find_first(
        main_frame,
        lambda n: n.getRoleName() == "embedded" and (n.name or "") == "会话列表",
    )
    if has_sessions is not None:
        return "main"
    if has_login is not None:
        return "login"
    return "unknown"


def get_self_avatar_info(main_frame):
    if main_frame is None:
        return None, None
    avatar_btn = find_first(
        main_frame,
        lambda n: n.getRoleName() == "button" and (n.name or "").strip().endswith("的头像"),
    )
    if avatar_btn is None:
        return None, None
    label = (avatar_btn.name or "").strip()
    self_name = label[:-3].strip() or None if label.endswith("的头像") and len(label) > 3 else None
    ax, ay, aw, ah = get_ext(avatar_btn)
    rect = {"x": ax, "y": ay, "w": aw, "h": ah} if aw >= 16 and ah >= 16 else None
    return self_name, rect


def get_composer_section(main_frame):
    if main_frame is None:
        return None
    send_btn = find_first(
        main_frame,
        lambda n: n.getRoleName() == "button" and (n.name or "") == "发送",
    )
    if send_btn is None:
        return None
    sx, sy, sw, sh = get_ext(send_btn)
    # 输入框 [section] 位于发送按钮上方同一右栏区域，其 name 即当前聊天对象名
    sections = walk(
        main_frame,
        lambda n: n.getRoleName() == "section" and bool((n.name or "").strip()),
    )
    best = None
    best_dist = 10**9
    for sec in sections:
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
    sec = get_composer_section(main_frame)
    return sec.name.strip() if sec is not None else None


def read_sessions(main_frame):
    box = find_first(
        main_frame,
        lambda n: n.getRoleName() == "embedded" and (n.name or "") == "会话列表",
    )
    if box is None:
        return []
    bx, by, bw, bh = get_ext(box)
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


def search_contacts(main_frame, query):
    search_entry = find_first(
        main_frame,
        lambda n: n.getRoleName() == "entry" and (n.name or "") == "搜索",
    )
    if search_entry is None:
        fail("未找到主界面搜索框，请确认已登录并处于消息页")

    do_activate(search_entry)
    time.sleep(0.15)
    xclip_set_text(query)
    xdotool_key("ctrl+a")
    time.sleep(0.05)
    xdotool_key("ctrl+v")
    time.sleep(0.6)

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


def open_chat(main_frame, query):
    # 已打开目标会话时直接返回，避免再次点击会话行反而将其折叠关闭
    current_active = get_active_chat(main_frame)
    if current_active == query:
        sessions = read_sessions(main_frame)
        return {
            "opened": True,
            "target": query,
            "activeChat": current_active,
            "candidates": [s["name"] for s in sessions],
        }

    # 先尝试在左侧可见会话列表中精确点击（更快，无需改剪贴板）
    sessions = read_sessions(main_frame)
    for item in sessions:
        if item["name"] == query:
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
                    time.sleep(0.15)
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
    search_entry = find_first(
        main_frame,
        lambda n: n.getRoleName() == "entry" and (n.name or "") == "搜索",
    )
    if search_entry is None:
        fail("未找到主界面搜索框，请确认已登录并处于消息页")

    do_activate(search_entry)
    time.sleep(0.15)
    xclip_set_text(query)
    xdotool_key("ctrl+a")
    time.sleep(0.05)
    xdotool_key("ctrl+v")
    time.sleep(0.6)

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
        time.sleep(0.15)
        active = get_active_chat(main_frame)
        if active:
            break
    return {
        "opened": True,
        "target": target_name,
        "activeChat": active,
        "candidates": candidates,
    }


def find_history_frame(app, main_frame, chat_name):
    for i in range(app.childCount):
        f = app.getChildAtIndex(i)
        if not f or f == main_frame:
            continue
        fname = (f.name or "").strip()
        if fname and fname != "QQ":
            if not chat_name or fname == chat_name:
                return f
        has_all = find_first(
            f,
            lambda n: n.getRoleName() == "static" and (n.name or "") == "全部",
        )
        has_media = find_first(
            f,
            lambda n: n.getRoleName() == "static" and (n.name or "") == "图片/视频",
        )
        if has_all is not None and has_media is not None:
            return f
    return None


def read_history_tokens(history_frame):
    fx, fy, fw, fh = get_ext(history_frame)
    # 过滤掉顶部标题栏与分类标签行（找到「全部」的底部 y）
    all_tab = find_first(
        history_frame,
        lambda n: n.getRoleName() == "static" and (n.name or "") == "全部",
    )
    min_y = fy + 90
    if all_tab is not None:
        _, ty, _, th = get_ext(all_tab)
        if ty > 0:
            min_y = ty + th + 6

    leaves = walk(
        history_frame,
        lambda n: n.getRoleName() == "static" and (n.name or "") != "",
    )
    tokens = []
    for leaf in leaves:
        x, y, w, h = get_ext(leaf)
        if y < min_y:
            continue
        if fh > 0 and y > fy + fh:
            continue
        tokens.append({"text": leaf.name, "x": x, "y": y, "w": w, "h": h})
    return tokens


def page_sig(tokens):
    return "".join(t["text"] for t in tokens)


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    raw_in = sys.argv[2].strip() if len(sys.argv) > 2 else ""
    payload = json.loads(raw_in) if raw_in else {}

    app = find_qq_app()
    if app is None:
        fail("未在 AT-SPI 总线上检测到 QQ 进程，请确认容器已启用无障碍服务")

    main_frame = get_main_frame(app)
    if main_frame is None:
        fail("未找到 QQ 主窗口")

    if cmd == "sessions":
        stage = detect_stage(main_frame)
        if stage != "main":
            emit(
                {
                    "stage": stage,
                    "selfName": None,
                    "selfAvatarRect": None,
                    "activeChat": None,
                    "sessions": [],
                }
            )
            return
        self_name, self_avatar_rect = get_self_avatar_info(main_frame)
        emit(
            {
                "stage": stage,
                "selfName": self_name,
                "selfAvatarRect": self_avatar_rect,
                "activeChat": get_active_chat(main_frame),
                "sessions": read_sessions(main_frame),
            }
        )
        return

    if cmd == "search":
        if detect_stage(main_frame) != "main":
            fail("当前 QQ 未登录或不在主界面")
        query = str(payload.get("query", "")).strip()
        if not query:
            fail("请输入要搜索的联系人或群名称")
        emit(search_contacts(main_frame, query))
        return

    if cmd == "open":
        if detect_stage(main_frame) != "main":
            fail("当前 QQ 未登录或不在主界面")
        query = str(payload.get("query", "")).strip()
        if not query:
            fail("请输入要打开的联系人或群名称")
        emit(open_chat(main_frame, query))
        return

    if cmd == "send":
        if detect_stage(main_frame) != "main":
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

            sec = get_composer_section(main_frame)
            active = sec.name.strip() if sec is not None else None
            if active != target and auto_open:
                open_chat(main_frame, target)
                time.sleep(0.25)
                sec = get_composer_section(main_frame)
                active = sec.name.strip() if sec is not None else None

            if sec is None or active != target:
                fail(
                    f"目标核对失败：当前会话为「{active or '未打开'}」，与发送目标「{target}」不一致，已中止发送"
                )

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
            time.sleep(0.1)
            xdotool_key("ctrl+v")
            time.sleep(0.2)

            # 粘贴后再次核对输入框目标名，防止期间窗口切换误发
            sec_check = get_composer_section(main_frame)
            active_check = sec_check.name.strip() if sec_check is not None else None
            if active_check != target:
                fail(
                    f"发送前二次核对失败：当前会话已变为「{active_check or '未知'}」，已中止发送"
                )

            send_btn = find_first(
                main_frame,
                lambda n: n.getRoleName() == "button" and (n.name or "") == "发送",
            )
            if send_btn is None:
                fail("未找到「发送」按钮")
            do_activate(send_btn)
            emit(
                {
                    "sent": True,
                    "target": target,
                    "activeChat": active_check,
                    "kind": kind,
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
        if detect_stage(main_frame) != "main":
            fail("当前 QQ 未登录或不在主界面")
        mode = str(payload.get("mode", "incremental"))
        requested_chat = str(payload.get("chatName", "")).strip()
        max_scrolls = int(payload.get("maxScrolls", 20))
        max_scrolls = max(0, min(max_scrolls, 300))

        if requested_chat:
            active = get_active_chat(main_frame)
            if active != requested_chat:
                opened = open_chat(main_frame, requested_chat)
                if not opened.get("opened"):
                    fail(f"未找到会话：{requested_chat}")
                time.sleep(0.3)

        chat_name = get_active_chat(main_frame) or requested_chat
        if not chat_name:
            fail("请先打开一个聊天窗口或指定联系人/群名称")

        history_frame = find_history_frame(app, main_frame, chat_name)
        opened_by_us = False
        if history_frame is None:
            btn = None
            for attempt in range(18):
                btn = find_first(
                    main_frame,
                    lambda n: n.getRoleName() == "button" and (n.name or "") == "聊天记录",
                )
                if btn is not None:
                    break
                if attempt == 6 and requested_chat and get_active_chat(main_frame) != requested_chat:
                    open_chat(main_frame, requested_chat)
                time.sleep(0.15)
            if btn is None:
                fail("未找到当前会话的「聊天记录」按钮")
            do_activate(btn)
            opened_by_us = True
            for _ in range(25):
                time.sleep(0.15)
                history_frame = find_history_frame(app, main_frame, chat_name)
                if history_frame is not None:
                    break
            if history_frame is None:
                fail("打开「聊天记录」弹窗超时")
            time.sleep(0.35)

        pages = []
        scrolls = 0
        reached_end = False
        closed_modal = False
        try:
            fx, fy, fw, fh = get_ext(history_frame)
            scroll_x = int(fx + fw / 2)
            scroll_y = int(fy + max(200, fh * 0.55))

            prev_sig = None
            same_count = 0

            first_tokens = read_history_tokens(history_frame)
            if first_tokens:
                pages.append(first_tokens)
                prev_sig = page_sig(first_tokens)

            step_limit = max_scrolls if mode == "backfill" else min(max_scrolls, 5)
            for _ in range(step_limit):
                subprocess.run(
                    [
                        "xdotool",
                        "mousemove",
                        str(scroll_x),
                        str(scroll_y),
                        "click",
                        "--repeat",
                        "6",
                        "5",
                    ],
                    check=False,
                    timeout=5,
                )
                scrolls += 1
                time.sleep(0.35)
                tokens = read_history_tokens(history_frame)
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
        finally:
            if opened_by_us:
                close_btn = find_first(
                    history_frame,
                    lambda n: n.getRoleName() == "button" and (n.name or "") == "关闭",
                )
                if close_btn is not None:
                    closed_modal = do_activate(close_btn)

        emit(
            {
                "chatName": chat_name,
                "scrolls": scrolls,
                "reachedEnd": reached_end,
                "closedModal": closed_modal,
                "pages": pages,
            }
        )
        return

    fail(f"未知命令：{cmd}")


if __name__ == "__main__":
    main()
`
