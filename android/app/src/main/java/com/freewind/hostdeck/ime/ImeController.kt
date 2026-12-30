package com.freewind.hostdeck.ime

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings
import android.view.KeyEvent
import android.view.inputmethod.InputMethodManager
import com.freewind.hostdeck.AgentConfig
import com.freewind.hostdeck.http.HttpApiException
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PersistentRootShell
import com.freewind.hostdeck.privilege.PrivilegeEngine
import com.freewind.hostdeck.privilege.PrivilegeTier
import org.json.JSONObject

/**
 * 远程输入法控制器：负责状态查询、自动启用/切换/还原默认输入法，
 * 以及通过 HostDeckImeService 安全注入文本、按键与编辑器动作。
 */
class ImeController(
    private val context: Context,
    private val config: AgentConfig,
    private val privilege: PrivilegeEngine,
) {
    val imeId: String = "${context.packageName}/${HostDeckImeService::class.java.name}"

    init {
        HostDeckImeService.restoreCallback = {
            runCatching { restore() }.isSuccess
        }
    }

    private fun hasWriteSecureSettings(): Boolean =
        context.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    fun canAutoSwitch(): Boolean =
        hasWriteSecureSettings() || privilege.hasElevatedShell()

    private fun normalizeImeId(raw: String?): String? {
        val base = raw?.substringBefore(';')?.trim().orEmpty()
        if (base.isEmpty()) return null
        val cn = ComponentName.unflattenFromString(base) ?: return base
        return cn.flattenToString()
    }

    private fun isSameIme(a: String?, b: String?): Boolean {
        val na = normalizeImeId(a) ?: return false
        val nb = normalizeImeId(b) ?: return false
        return na == nb
    }

    private fun readCurrentImeId(): String? = runCatching {
        Settings.Secure.getString(context.contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
    }.getOrNull()

    private fun readEnabledImeList(): List<String> {
        val raw = runCatching {
            Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_INPUT_METHODS)
        }.getOrNull().orEmpty()
        return raw.split(':').map { it.trim() }.filter { it.isNotEmpty() }
    }

    private fun isImeEnabled(): Boolean {
        val fromSetting = readEnabledImeList().any { isSameIme(it, imeId) }
        if (fromSetting) return true
        val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        return runCatching {
            imm.enabledInputMethodList.any { isSameIme(it.id, imeId) }
        }.getOrDefault(false)
    }

    fun status(): JSONObject {
        val currentIme = readCurrentImeId()
        val service = HostDeckImeService.instance
        val previous = config.previousImeId.takeIf { it.isNotEmpty() && !isSameIme(it, imeId) }
        return jsonObj {
            put("available", true)
            put("imeId", imeId)
            put("enabled", isImeEnabled())
            put("active", isSameIme(currentIme, imeId))
            put("serviceConnected", service != null)
            put("inputReady", service?.isInputReady() == true)
            put("canAutoSwitch", canAutoSwitch())
            putNullable("currentImeId", currentIme)
            putNullable("previousImeId", previous)
            putNullable("focusedPackage", service?.focusedPackageName())
        }
    }

    private fun ensureEnabledAndDefault() {
        val current = readCurrentImeId()
        if (!current.isNullOrBlank() && !isSameIme(current, imeId)) {
            config.previousImeId = current
        }

        if (hasWriteSecureSettings()) {
            val enabled = readEnabledImeList().toMutableList()
            if (enabled.none { isSameIme(it, imeId) }) {
                enabled.add(imeId)
                val ok = Settings.Secure.putString(
                    context.contentResolver,
                    Settings.Secure.ENABLED_INPUT_METHODS,
                    enabled.joinToString(":")
                )
                if (!ok) throw HttpApiException(500, "写入 enabled_input_methods 失败")
            }
            val ok = Settings.Secure.putString(
                context.contentResolver,
                Settings.Secure.DEFAULT_INPUT_METHOD,
                imeId
            )
            if (!ok) throw HttpApiException(500, "切换 default_input_method 失败")
            return
        }

        if (privilege.hasElevatedShell()) {
            val qIme = PersistentRootShell.shellQuote(imeId)
            val res = privilege.exec(
                "ime enable $qIme && ime set $qIme",
                timeoutMs = 8_000,
                minTier = PrivilegeTier.SHIZUKU
            )
            if (!res.ok) {
                throw HttpApiException(500, res.stderr.ifBlank { res.stdout.ifBlank { "切换输入法失败" } })
            }
            return
        }

        throw HttpApiException(
            403,
            "自动切换输入法需要 WRITE_SECURE_SETTINGS、Shizuku 或 Root 权限；也可在手机「系统设置 → 输入法」中手动启用并切换到「HostDeck 远程输入」"
        )
    }

    private fun findFallbackImeId(): String? {
        val saved = config.previousImeId.takeIf { it.isNotEmpty() && !isSameIme(it, imeId) }
        if (saved != null) return saved
        val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        val fromImm = runCatching {
            imm.enabledInputMethodList.firstOrNull { !isSameIme(it.id, imeId) }?.id
        }.getOrNull()
        if (fromImm != null) return fromImm
        return readEnabledImeList()
            .map { it.substringBefore(';') }
            .firstOrNull { it.isNotEmpty() && !isSameIme(it, imeId) }
    }

    fun enableAndSelect(): JSONObject {
        val alreadyActive = isSameIme(readCurrentImeId(), imeId)
        if (!alreadyActive) {
            ensureEnabledAndDefault()
            waitForServiceReady(timeoutMs = 1_500L)
        }
        return jsonObj {
            put("message", if (alreadyActive) "HostDeck 远程输入法已处于激活状态" else "已切换到 HostDeck 远程输入法")
            put("switched", !alreadyActive)
            put("restored", false)
            put("status", status())
        }
    }

    fun restore(): JSONObject {
        val current = readCurrentImeId()
        if (!isSameIme(current, imeId)) {
            return jsonObj {
                put("message", "当前已不是 HostDeck 远程输入法")
                put("switched", false)
                put("restored", false)
                put("status", status())
            }
        }
        val target = findFallbackImeId()
            ?: throw HttpApiException(409, "未找到可切回的其他已启用输入法")

        if (hasWriteSecureSettings()) {
            val ok = Settings.Secure.putString(
                context.contentResolver,
                Settings.Secure.DEFAULT_INPUT_METHOD,
                target
            )
            if (!ok) throw HttpApiException(500, "切回原输入法失败")
        } else if (privilege.hasElevatedShell()) {
            val qTarget = PersistentRootShell.shellQuote(target)
            val res = privilege.exec(
                "ime set $qTarget",
                timeoutMs = 8_000,
                minTier = PrivilegeTier.SHIZUKU
            )
            if (!res.ok) {
                throw HttpApiException(500, res.stderr.ifBlank { res.stdout.ifBlank { "切回原输入法失败" } })
            }
        } else {
            throw HttpApiException(403, "自动切回输入法需要 WRITE_SECURE_SETTINGS、Shizuku 或 Root 权限")
        }
        config.previousImeId = ""
        return jsonObj {
            put("message", "已切回原输入法：$target")
            put("switched", false)
            put("restored", true)
            put("status", status())
        }
    }

    private fun waitForServiceReady(timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            val svc = HostDeckImeService.instance
            if (svc != null && svc.isInputReady()) return
            Thread.sleep(50)
        }
    }

    private fun parseKeyCode(body: JSONObject): Int? {
        if (!body.has("keycode") || body.isNull("keycode")) return null
        val raw = body.opt("keycode")
        return when (raw) {
            is Number -> raw.toInt().takeIf { it > 0 }
                ?: throw HttpApiException(400, "无效的 keycode：$raw")
            is String -> {
                val trimmed = raw.trim()
                if (trimmed.isEmpty()) return null
                trimmed.toIntOrNull()?.takeIf { it > 0 }
                    ?: run {
                        val normalized = if (trimmed.startsWith("KEYCODE_")) trimmed else "KEYCODE_$trimmed"
                        val code = KeyEvent.keyCodeFromString(normalized)
                        if (code == KeyEvent.KEYCODE_UNKNOWN) {
                            throw HttpApiException(400, "无法识别的按键名称：$trimmed")
                        }
                        code
                    }
            }
            else -> throw HttpApiException(400, "keycode 类型不合法")
        }
    }

    fun executeInput(body: JSONObject): JSONObject {
        val text = if (body.has("text") && !body.isNull("text")) body.optString("text") else ""
        val clearFirst = body.optBoolean("clearFirst", false)
        val deleteCount = body.optInt("deleteCount", 0).coerceIn(0, 500)
        val keycode = parseKeyCode(body)
        val metaState = body.optInt("metaState", 0)
        val editorAction = body.optString("editorAction").trim().takeIf { it.isNotEmpty() }
        val autoSwitch = body.optBoolean("autoSwitch", true)
        val restoreAfter = body.optBoolean("restoreAfter", false)

        if (!clearFirst && deleteCount == 0 && text.isEmpty() && keycode == null && editorAction == null) {
            throw HttpApiException(400, "请至少提供 text、clearFirst、deleteCount、keycode 或 editorAction 之一")
        }

        var switched = false
        val isActive = isSameIme(readCurrentImeId(), imeId)
        if (!isActive) {
            if (!autoSwitch) {
                throw HttpApiException(409, "HostDeck 远程输入法当前未激活，请先切换或开启 autoSwitch")
            }
            ensureEnabledAndDefault()
            switched = true
            waitForServiceReady(timeoutMs = 1_500L)
        } else if (HostDeckImeService.instance?.isInputReady() != true) {
            waitForServiceReady(timeoutMs = 600L)
        }

        val service = HostDeckImeService.instance
            ?: throw HttpApiException(409, "HostDeck 远程输入法尚未绑定，请先在手机上点一下任意输入框")
        if (!service.isInputReady()) {
            throw HttpApiException(409, "当前没有已聚焦的输入框，请先在手机上点击要输入的文本框")
        }

        if (clearFirst || text.isNotEmpty()) {
            service.commitText(text, clearFirst).getOrElse {
                throw HttpApiException(409, it.message ?: "提交文本失败")
            }
        }
        if (deleteCount > 0) {
            service.deleteBackward(deleteCount).getOrElse {
                throw HttpApiException(409, it.message ?: "删除字符失败")
            }
        }
        if (keycode != null) {
            service.sendKey(keycode, metaState).getOrElse {
                throw HttpApiException(409, it.message ?: "发送按键失败")
            }
        }
        if (editorAction != null) {
            service.performEditorAction(editorAction).getOrElse {
                throw HttpApiException(400, it.message ?: "执行编辑器动作失败")
            }
        }

        var restored = false
        if (restoreAfter && isSameIme(readCurrentImeId(), imeId)) {
            runCatching { restore() }.onSuccess { restored = it.optBoolean("restored", false) }
        }

        val parts = mutableListOf<String>()
        if (clearFirst) parts.add("清空")
        if (text.isNotEmpty()) parts.add("输入 ${text.length} 字符")
        if (deleteCount > 0) parts.add("删除 $deleteCount 字符")
        if (keycode != null) parts.add("按键 $keycode")
        if (editorAction != null) parts.add("动作 $editorAction")
        return jsonObj {
            put("message", "已${parts.joinToString("、")}")
            put("switched", switched)
            put("restored", restored)
            put("status", status())
        }
    }
}
