/** SSE 帧解析：按空行分帧，返回已完整的帧与尚未结束的尾巴。 */
export type SseEvent = { event: string; data: string }

export const parseSseFrames = (
  buffer: string
): { events: SseEvent[]; rest: string } => {
  const chunks = buffer.replace(/\r\n/g, "\n").split("\n\n")
  const rest = chunks.pop() ?? ""
  const events: SseEvent[] = []
  for (const chunk of chunks) {
    if (!chunk.trim()) continue
    let event = "message"
    const dataLines: string[] = []
    for (const line of chunk.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim()
      else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).replace(/^ /, ""))
      }
    }
    events.push({ event, data: dataLines.join("\n") })
  }
  return { events, rest }
}
