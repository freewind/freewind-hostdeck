package com.freewind.hostdeck.privilege

enum class PrivilegeTier(val key: String, val label: String, val rank: Int) {
    ROOT("root", "Root (UID 0)", 3),
    SHIZUKU("shizuku", "Shizuku (UID 2000)", 2),
    STANDARD("standard", "Standard (App)", 1),
}

data class ExecResult(
    val exitCode: Int,
    val stdout: String,
    val stderr: String,
    val durationMs: Long,
    val truncated: Boolean,
    val tierUsed: PrivilegeTier,
) {
    val ok: Boolean get() = exitCode == 0
}

data class PrivilegeSnapshot(
    val activeTier: PrivilegeTier,
    val rootAvailable: Boolean,
    val rootDetail: String?,
    val selinux: String?,
    val magiskVersion: String?,
    val bootScriptInstalled: Boolean,
    val shizukuInstalled: Boolean,
    val shizukuBinderAlive: Boolean,
    val shizukuPermissionGranted: Boolean,
    val shizukuConnected: Boolean,
    val shizukuUid: Int?,
)
