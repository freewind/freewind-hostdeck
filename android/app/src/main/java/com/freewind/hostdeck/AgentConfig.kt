package com.freewind.hostdeck

import android.content.Context
import android.os.Build
import org.json.JSONArray
import java.util.UUID

class AgentConfig(context: Context) {
    private val prefs = context.getSharedPreferences("hostdeck_agent", Context.MODE_PRIVATE)

    val instanceId: String
        get() {
            val existing = prefs.getString(KEY_INSTANCE_ID, null)
            if (!existing.isNullOrBlank()) return existing
            val created = "android-" + UUID.randomUUID().toString()
            prefs.edit().putString(KEY_INSTANCE_ID, created).apply()
            return created
        }

    val runtimeToken: String = UUID.randomUUID().toString().replace("-", "")

    var displayName: String
        get() = prefs.getString(KEY_DISPLAY_NAME, null)?.takeIf { it.isNotBlank() }
            ?: defaultDeviceName()
        set(value) {
            prefs.edit().putString(KEY_DISPLAY_NAME, value.trim()).apply()
        }

    var port: Int
        get() = prefs.getInt(KEY_PORT, DEFAULT_PORT)
        set(value) {
            prefs.edit().putInt(KEY_PORT, value.coerceIn(1024, 65535)).apply()
        }

    var filesRootPath: String
        get() = prefs.getString(KEY_FILES_ROOT, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_FILES_ROOT, value.trim()).apply()
        }

    var filesDefaultPath: String
        get() = prefs.getString(KEY_FILES_DEFAULT, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_FILES_DEFAULT, value.trim()).apply()
        }

    var disabledFeatures: Set<String>
        get() {
            val raw = prefs.getString(KEY_DISABLED_FEATURES, "[]") ?: "[]"
            return runCatching {
                val arr = JSONArray(raw)
                buildSet {
                    for (i in 0 until arr.length()) {
                        val v = arr.optString(i)
                        if (v.isNotBlank()) add(v)
                    }
                }
            }.getOrDefault(emptySet())
        }
        set(value) {
            val arr = JSONArray()
            value.sorted().forEach { arr.put(it) }
            prefs.edit().putString(KEY_DISABLED_FEATURES, arr.toString()).apply()
        }

    var keepWakeLock: Boolean
        get() = prefs.getBoolean(KEY_WAKE_LOCK, true)
        set(value) {
            prefs.edit().putBoolean(KEY_WAKE_LOCK, value).apply()
        }

    var keepAdbWifiEnabled: Boolean
        get() = prefs.getBoolean(KEY_KEEP_ADB_WIFI, false)
        set(value) {
            prefs.edit().putBoolean(KEY_KEEP_ADB_WIFI, value).apply()
        }

    var storeSourceUrl: String
        get() = (prefs.getString(KEY_STORE_SOURCE_URL, "") ?: "").trim().trimEnd('/')
        set(value) {
            prefs.edit().putString(KEY_STORE_SOURCE_URL, value.trim().trimEnd('/')).apply()
        }

    var previousImeId: String
        get() = prefs.getString(KEY_PREVIOUS_IME_ID, "")?.trim().orEmpty()
        set(value) {
            prefs.edit().putString(KEY_PREVIOUS_IME_ID, value.trim()).apply()
        }

    companion object {
        const val DEFAULT_PORT = 51510
        private const val KEY_INSTANCE_ID = "instance_id"
        private const val KEY_DISPLAY_NAME = "display_name"
        private const val KEY_PORT = "port"
        private const val KEY_FILES_ROOT = "files_root"
        private const val KEY_FILES_DEFAULT = "files_default"
        private const val KEY_DISABLED_FEATURES = "disabled_features"
        private const val KEY_WAKE_LOCK = "wake_lock"
        private const val KEY_KEEP_ADB_WIFI = "keep_adb_wifi"
        private const val KEY_STORE_SOURCE_URL = "store_source_url"
        private const val KEY_PREVIOUS_IME_ID = "previous_ime_id"

        fun defaultDeviceName(): String {
            val brand = Build.BRAND.orEmpty().trim()
            val model = Build.MODEL.orEmpty().trim()
            return when {
                model.isBlank() -> "Android"
                brand.isNotBlank() && !model.startsWith(brand, ignoreCase = true) ->
                    "${brand.replaceFirstChar { it.uppercase() }} $model"
                else -> model
            }
        }
    }
}
