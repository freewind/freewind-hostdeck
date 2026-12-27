# freewind-hostdeck/android

`freewind-hostdeck` 的 Android 端节点 Agent 子工程（单 APK，三级自适应权限引擎），让任意安卓手机作为一等主机接入 HostDeck：

- **Tier 3 — Root（Magisk / KernelSU / APatch，UID 0）**：持久化 Root Shell 通道（< 5ms），解锁全机进程/端口/磁盘挂载/全文件系统（含 `/data` 与 `/`）/`iptables` 防火墙/Magisk 模块/静默装卸冻结 APK/截屏触控与 Magisk `service.d` 开机守护。
- **Tier 2 — Shizuku（免 Root，无线调试，UID 2000）**：通过 Shizuku `UserService` 解锁系统进程/端口/静默应用管理/截屏/触控按键/系统设置/Logcat/ADB 级 Shell。
- **Tier 1 — Standard（零 Root、零 Shizuku，装上即用）**：原生 Android SDK + `MANAGE_EXTERNAL_STORAGE`，提供 `/sdcard` 完整文件管理与流式预览传输、硬件/电池/网络概览、完整应用清单、剪贴板/音量/亮度/震动/通知控制。

## 构建与签名

- Release 与 Debug 均统一使用本机共享 keystore（路径来自 `/Users/peng.li/.agents/skills/android/assets/android-keystore.properties`，别名 `freewind-dev`），不复制 keystore 到仓库，不在脚本中写密码。
- 使用 Gradle 8.13 + AGP 8.13.2 + Kotlin 2.1.21，JDK 17，Compile/Target SDK 35。

```bash
gradle assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```
