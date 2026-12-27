package com.freewind.hostdeck.shizuku;

interface IShizukuShellService {
    /** Execute shell command via /system/bin/sh -c and return JSON {exitCode, stdout, stderr, durationMs, truncated}. */
    String exec(String command, long timeoutMs, int maxBytes) = 1;

    /** Execute shell command and return raw stdout bytes (for screencap / binary reads). */
    byte[] execBytes(String command, long timeoutMs, int maxBytes) = 2;

    /** Return current UID/GID of this UserService process (2000 for ADB Shizuku, 0 for Root Shizuku). */
    int getUid() = 3;

    /** Gracefully terminate this UserService process (Shizuku standard transaction code). */
    void destroy() = 16777114;
}
