/**
 * protobuf 的最小读取工具：GeoSite.dat 与 GeoIP.dat 都是 v2ray 的
 * protobuf 格式，只需要 varint 与「跳过一段」这两件事，不引第三方库。
 */
export type Varint = { value: number; next: number }

export const readVarint = (buffer: Buffer, start: number): Varint => {
  let value = 0
  let shift = 0
  let offset = start
  while (offset < buffer.length) {
    const byte = buffer[offset] ?? 0
    offset += 1
    value += (byte & 0x7f) * 2 ** shift
    if ((byte & 0x80) === 0) break
    shift += 7
  }
  return { value, next: offset }
}

export const skipField = (
  buffer: Buffer,
  start: number,
  wire: number
): number => {
  if (wire === 0) return readVarint(buffer, start).next
  if (wire === 1) return start + 8
  if (wire === 5) return start + 4
  if (wire === 2) {
    const length = readVarint(buffer, start)
    return length.next + length.value
  }
  return buffer.length
}
