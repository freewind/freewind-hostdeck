package com.freewind.hostdeck

import com.freewind.hostdeck.collectors.AppsCollector
import com.freewind.hostdeck.http.HttpResponse
import com.freewind.hostdeck.http.MiniHttpServer
import com.freewind.hostdeck.http.jsonObj
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.HttpURLConnection
import java.net.ServerSocket
import java.net.URL

class MiniHttpServerTest {
    @Test
    fun handlesGetQueryAndPostJson() {
        val port = ServerSocket(0).use { it.localPort }
        val server = MiniHttpServer(port) { req ->
            when {
                req.method == "GET" && req.path == "/api/echo" -> HttpResponse.json(jsonObj {
                    put("multi", req.queryList("p").joinToString(","))
                })
                req.method == "POST" && req.path == "/api/upload" -> {
                    val bytes = req.readBodyBytes()
                    HttpResponse.json(jsonObj {
                        put("size", bytes.size)
                        put("text", bytes.toString(Charsets.UTF_8))
                    })
                }
                else -> HttpResponse.error(404, "not found")
            }
        }
        server.start()
        try {
            val getConn = URL("http://127.0.0.1:$port/api/echo?p=a&p=b%20c").openConnection() as HttpURLConnection
            assertEquals(200, getConn.responseCode)
            val getBody = getConn.inputStream.bufferedReader().readText()
            assertTrue(getBody.contains("a,b c"))

            val postConn = URL("http://127.0.0.1:$port/api/upload").openConnection() as HttpURLConnection
            postConn.requestMethod = "POST"
            postConn.doOutput = true
            postConn.setChunkedStreamingMode(4)
            postConn.outputStream.use { it.write("hello-chunked".toByteArray()) }
            assertEquals(200, postConn.responseCode)
            val postBody = postConn.inputStream.bufferedReader().readText()
            assertTrue(postBody.contains("hello-chunked"))
        } finally {
            server.stop()
        }
    }

    @Test
    fun parsesPmPackagesOutputWithDisabledFlags() {
        val sample = """
            @@USER@@
            package:/data/app/~~abc==/com.example.foo-1==/base.apk=com.example.foo
            package:/data/app/~~def==/com.example.bar-2==/base.apk=com.example.bar
            @@SYS@@
            package:/system/app/Settings/Settings.apk=com.android.settings
            @@DIS@@
            package:com.example.bar
        """.trimIndent()

        val parsed = AppsCollector.parsePmPackagesOutput(sample)
        assertEquals(3, parsed.size)
        val foo = parsed["com.example.foo"]!!
        assertEquals("/data/app/~~abc==/com.example.foo-1==/base.apk", foo.apkPath)
        assertFalse(foo.isSystem)
        assertFalse(foo.disabled)
        val bar = parsed["com.example.bar"]!!
        assertFalse(bar.isSystem)
        assertTrue(bar.disabled)
        val settings = parsed["com.android.settings"]!!
        assertTrue(settings.isSystem)
        assertFalse(settings.disabled)
    }
}
