import path from "node:path"
import { gunzipSync } from "node:zlib"
import type { MiddlewareHandler } from "hono"

/** 相对 dist 根的文件路径 -> gzip 压缩后的 base64 内容。 */
export type EmbeddedWebAssetMap = Record<string, string>

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".map": "application/json; charset=utf-8",
}

const contentTypeOf = (name: string): string =>
  CONTENT_TYPES[path.extname(name).toLowerCase()] ?? "application/octet-stream"

/**
 * 单文件 bundle 部署时内嵌前端静态资源的响应中间件。
 * 未命中的路径交给后续路由处理，与 serveStatic 的 miss 行为一致。
 */
export const createEmbeddedStaticMiddleware = (
  assets: EmbeddedWebAssetMap
): MiddlewareHandler => {
  const decoded = new Map<string, Uint8Array<ArrayBuffer>>()
  const readAsset = (name: string): Uint8Array<ArrayBuffer> => {
    const cached = decoded.get(name)
    if (cached) return cached
    const raw = gunzipSync(Buffer.from(assets[name] ?? "", "base64"))
    const data = new Uint8Array(raw.byteLength)
    data.set(raw)
    decoded.set(name, data)
    return data
  }

  return async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      await next()
      return
    }
    let pathname: string
    try {
      pathname = decodeURIComponent(new URL(c.req.url).pathname)
    } catch {
      await next()
      return
    }
    const name = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "")
    if (!name || name.includes("..") || name.includes("\\")) {
      await next()
      return
    }
    if (!Object.hasOwn(assets, name)) {
      await next()
      return
    }
    const data = readAsset(name)
    const headers = {
      "content-type": contentTypeOf(name),
      "content-length": String(data.byteLength),
      "cache-control": name.startsWith("assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    }
    if (c.req.method === "HEAD") {
      return c.newResponse(null, 200, headers)
    }
    return c.newResponse(data, 200, headers)
  }
}
