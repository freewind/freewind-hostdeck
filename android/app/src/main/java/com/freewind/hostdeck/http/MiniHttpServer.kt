package com.freewind.hostdeck.http

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class HttpRequest(
    val method: String,
    val path: String,
    val rawQuery: String,
    val queryParams: Map<String, List<String>>,
    val headers: Map<String, String>,
    val bodyStream: InputStream,
    val contentLength: Long,
) {
    fun query(name: String): String? = queryParams[name]?.firstOrNull()
    fun queryList(name: String): List<String> = queryParams[name].orEmpty()
    fun header(name: String): String? = headers[name.lowercase(Locale.ROOT)]

    fun readBodyBytes(maxBytes: Int = 8 * 1024 * 1024): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val n = bodyStream.read(buf)
            if (n <= 0) break
            total += n
            if (total > maxBytes) {
                throw HttpApiException(413, "请求体超出大小限制")
            }
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    fun readBodyText(maxBytes: Int = 4 * 1024 * 1024): String =
        readBodyBytes(maxBytes).toString(Charsets.UTF_8)

    fun readJsonObject(maxBytes: Int = 4 * 1024 * 1024): JSONObject {
        val text = readBodyText(maxBytes).trim()
        if (text.isEmpty()) return JSONObject()
        return runCatching { JSONObject(text) }
            .getOrElse { throw HttpApiException(400, "JSON 请求体格式错误") }
    }
}

sealed class HttpResponse(
    val status: Int,
    val headers: MutableMap<String, String> = linkedMapOf(),
) {
    class Bytes(
        status: Int,
        val contentType: String,
        val body: ByteArray,
        extraHeaders: Map<String, String> = emptyMap(),
    ) : HttpResponse(status, extraHeaders.toMutableMap())

    class Stream(
        status: Int,
        val contentType: String,
        val stream: InputStream,
        val contentLength: Long? = null,
        extraHeaders: Map<String, String> = emptyMap(),
        val onClose: (() -> Unit)? = null,
    ) : HttpResponse(status, extraHeaders.toMutableMap())

    companion object {
        fun json(obj: JSONObject, status: Int = 200): Bytes = Bytes(
            status = status,
            contentType = "application/json; charset=utf-8",
            body = obj.toString().toByteArray(Charsets.UTF_8),
        )

        fun json(arr: JSONArray, status: Int = 200): Bytes = Bytes(
            status = status,
            contentType = "application/json; charset=utf-8",
            body = arr.toString().toByteArray(Charsets.UTF_8),
        )

        fun error(status: Int, message: String): Bytes =
            json(JSONObject().put("message", message), status)

        fun action(message: String, status: Int = 200): Bytes =
            json(JSONObject().put("message", message), status)

        fun empty(status: Int = 204): Bytes =
            Bytes(status, "text/plain; charset=utf-8", ByteArray(0))
    }
}

class HttpApiException(val status: Int, override val message: String) : RuntimeException(message)

/**
 * 轻量流式 HTTP/1.1 服务端：零外部依赖，完整支持 Content-Length / chunked 上传、
 * 流式下载与 HTTP Range 206。
 */
class MiniHttpServer(
    val port: Int,
    private val handler: (HttpRequest) -> HttpResponse,
) {
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null
    private val workerPool: ExecutorService = Executors.newCachedThreadPool()

    fun isRunning(): Boolean = running.get()

    fun start() {
        if (!running.compareAndSet(false, true)) return
        val ss = ServerSocket()
        ss.reuseAddress = true
        ss.bind(InetSocketAddress("0.0.0.0", port))
        serverSocket = ss
        acceptThread = Thread({
            while (running.get()) {
                val socket = try {
                    ss.accept()
                } catch (_: Throwable) {
                    if (!running.get()) break
                    continue
                }
                workerPool.execute { handleConnection(socket) }
            }
        }, "hostdeck-http-accept").apply {
            isDaemon = true
            start()
        }
    }

    fun stop() {
        if (!running.compareAndSet(true, false)) return
        runCatching { serverSocket?.close() }
        serverSocket = null
        workerPool.shutdownNow()
    }

    private fun handleConnection(socket: Socket) {
        socket.use { sock ->
            sock.soTimeout = 120_000
            val input = BufferedInputStream(sock.getInputStream(), 64 * 1024)
            val output = BufferedOutputStream(sock.getOutputStream(), 64 * 1024)
            try {
                val requestLine = readAsciiLine(input) ?: return
                if (requestLine.isBlank()) return
                val parts = requestLine.split(' ')
                if (parts.size < 2) {
                    writeResponse(output, HttpResponse.error(400, "无效的 HTTP 请求行"), headOnly = false)
                    return
                }
                val method = parts[0].uppercase(Locale.ROOT)
                val rawTarget = parts[1]
                val qIdx = rawTarget.indexOf('?')
                val rawPath = if (qIdx >= 0) rawTarget.substring(0, qIdx) else rawTarget
                val rawQuery = if (qIdx >= 0) rawTarget.substring(qIdx + 1) else ""
                val path = decodePath(rawPath)
                val queryParams = parseQuery(rawQuery)

                val headers = linkedMapOf<String, String>()
                while (true) {
                    val line = readAsciiLine(input) ?: break
                    if (line.isEmpty()) break
                    val colon = line.indexOf(':')
                    if (colon <= 0) continue
                    val key = line.substring(0, colon).trim().lowercase(Locale.ROOT)
                    val value = line.substring(colon + 1).trim()
                    val prev = headers[key]
                    headers[key] = if (prev == null) value else "$prev, $value"
                }

                val transferEncoding = headers["transfer-encoding"].orEmpty().lowercase(Locale.ROOT)
                val contentLength = headers["content-length"]?.toLongOrNull() ?: -1L
                val bodyStream: InputStream = when {
                    transferEncoding.contains("chunked") -> ChunkedInputStream(input)
                    contentLength > 0L -> BoundedInputStream(input, contentLength)
                    else -> BoundedInputStream(input, 0L)
                }

                val req = HttpRequest(
                    method = method,
                    path = path,
                    rawQuery = rawQuery,
                    queryParams = queryParams,
                    headers = headers,
                    bodyStream = bodyStream,
                    contentLength = contentLength,
                )

                val response = try {
                    handler(req)
                } catch (apiEx: HttpApiException) {
                    HttpResponse.error(apiEx.status, apiEx.message)
                } catch (e: Throwable) {
                    HttpResponse.error(500, e.message ?: "内部服务异常")
                }

                writeResponse(output, response, headOnly = method == "HEAD")
            } catch (_: Throwable) {
                // 客户端提前断开或超时
            }
        }
    }

    private fun writeResponse(output: OutputStream, response: HttpResponse, headOnly: Boolean) {
        val reason = statusReason(response.status)
        val headers = linkedMapOf<String, String>()
        headers["Connection"] = "close"
        headers["Server"] = "HostDeck-Android"
        headers.putAll(response.headers)

        when (response) {
            is HttpResponse.Bytes -> {
                headers["Content-Type"] = response.contentType
                headers["Content-Length"] = response.body.size.toString()
                writeHeaderBlock(output, response.status, reason, headers)
                if (!headOnly && response.body.isNotEmpty()) {
                    output.write(response.body)
                }
                output.flush()
            }
            is HttpResponse.Stream -> {
                headers["Content-Type"] = response.contentType
                if (response.contentLength != null && response.contentLength >= 0) {
                    headers["Content-Length"] = response.contentLength.toString()
                }
                try {
                    writeHeaderBlock(output, response.status, reason, headers)
                    if (!headOnly) {
                        response.stream.use { src ->
                            val buf = ByteArray(64 * 1024)
                            while (true) {
                                val n = src.read(buf)
                                if (n <= 0) break
                                output.write(buf, 0, n)
                            }
                        }
                    } else {
                        runCatching { response.stream.close() }
                    }
                    output.flush()
                } finally {
                    runCatching { response.onClose?.invoke() }
                }
            }
        }
    }

    private fun writeHeaderBlock(
        output: OutputStream,
        status: Int,
        reason: String,
        headers: Map<String, String>,
    ) {
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
        for ((k, v) in headers) {
            sb.append(k).append(": ").append(v).append("\r\n")
        }
        sb.append("\r\n")
        output.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
    }

    companion object {
        private fun readAsciiLine(input: InputStream): String? {
            val out = ByteArrayOutputStream(128)
            var prev = -1
            var gotAny = false
            while (true) {
                val b = input.read()
                if (b == -1) {
                    return if (!gotAny) null else out.toString(Charsets.ISO_8859_1.name())
                }
                gotAny = true
                if (b == '\n'.code) {
                    val arr = out.toByteArray()
                    val len = if (prev == '\r'.code && arr.isNotEmpty()) arr.size - 1 else arr.size
                    return String(arr, 0, len, Charsets.ISO_8859_1)
                }
                out.write(b)
                prev = b
                if (out.size() > 64 * 1024) throw HttpApiException(431, "请求头过大")
            }
        }

        private fun decodePath(raw: String): String =
            runCatching { URLDecoder.decode(raw.replace("+", "%2B"), "UTF-8") }.getOrDefault(raw)

        private fun parseQuery(rawQuery: String): Map<String, List<String>> {
            if (rawQuery.isEmpty()) return emptyMap()
            val result = linkedMapOf<String, MutableList<String>>()
            for (pair in rawQuery.split('&')) {
                if (pair.isEmpty()) continue
                val eq = pair.indexOf('=')
                val rawKey = if (eq >= 0) pair.substring(0, eq) else pair
                val rawVal = if (eq >= 0) pair.substring(eq + 1) else ""
                val key = runCatching { URLDecoder.decode(rawKey, "UTF-8") }.getOrDefault(rawKey)
                val value = runCatching { URLDecoder.decode(rawVal, "UTF-8") }.getOrDefault(rawVal)
                result.getOrPut(key) { mutableListOf() }.add(value)
            }
            return result
        }

        private fun statusReason(code: Int): String = when (code) {
            200 -> "OK"
            201 -> "Created"
            202 -> "Accepted"
            204 -> "No Content"
            206 -> "Partial Content"
            400 -> "Bad Request"
            401 -> "Unauthorized"
            403 -> "Forbidden"
            404 -> "Not Found"
            405 -> "Method Not Allowed"
            409 -> "Conflict"
            413 -> "Payload Too Large"
            416 -> "Range Not Satisfiable"
            else -> "Internal Server Error"
        }
    }

    private class BoundedInputStream(
        private val delegate: InputStream,
        private var remaining: Long,
    ) : InputStream() {
        override fun read(): Int {
            if (remaining <= 0L) return -1
            val b = delegate.read()
            if (b >= 0) remaining--
            return b
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (remaining <= 0L) return -1
            val toRead = minOf(len.toLong(), remaining).toInt()
            val n = delegate.read(b, off, toRead)
            if (n > 0) remaining -= n.toLong()
            return n
        }
    }

    private class ChunkedInputStream(private val delegate: InputStream) : InputStream() {
        private var chunkRemaining = 0
        private var eof = false

        private fun nextChunk(): Boolean {
            if (eof) return false
            val sizeLine = readAsciiLine(delegate)?.trim() ?: throw EOFException("unexpected chunk EOF")
            val hex = sizeLine.substringBefore(';').trim()
            val size = hex.toIntOrNull(16) ?: throw IllegalStateException("invalid chunk size: $hex")
            if (size == 0) {
                // 跳过尾部 trailers 直到空行
                while (true) {
                    val trailer = readAsciiLine(delegate) ?: break
                    if (trailer.isEmpty()) break
                }
                eof = true
                return false
            }
            chunkRemaining = size
            return true
        }

        private fun consumeCrlf() {
            val a = delegate.read()
            if (a == '\r'.code) {
                delegate.read()
            }
        }

        override fun read(): Int {
            val single = ByteArray(1)
            val n = read(single, 0, 1)
            return if (n <= 0) -1 else single[0].toInt() and 0xFF
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (eof) return -1
            if (chunkRemaining == 0) {
                if (!nextChunk()) return -1
            }
            val n = delegate.read(b, off, minOf(len, chunkRemaining))
            if (n < 0) throw EOFException("truncated chunk body")
            chunkRemaining -= n
            if (chunkRemaining == 0) {
                consumeCrlf()
            }
            return n
        }
    }
}
