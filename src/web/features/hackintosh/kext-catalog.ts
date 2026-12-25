/**
 * 常见黑苹果 / macOS 第三方内核扩展（Kext）通用说明对照表。
 *
 * Kext 列表本身仍完全实时来自 `kmutil showloaded`；本表仅用于按 `bundleId`
 * 补充通用的功能说明（不绑定特定主机型号）。未收录的扩展直接留空，不推测或编造。
 */
const EXACT_KEXT_DESCRIPTIONS: Readonly<Record<string, string>> = {
  // 核心框架与补丁
  "as.vit9696.Lilu": "通用内核与用户态补丁框架",
  "as.vit9696.VirtualSMC": "Apple SMC 硬件传感器模拟",
  "as.vit9696.SMCProcessor": "Intel CPU 温度与频率传感器",
  "as.vit9696.SMCSuperIO": "主板风扇与电压传感器监控",
  "as.vit9696.SMCBatteryManager": "笔记本电池状态与电量管理",
  "as.vit9696.SMCDellSensors": "Dell 主板传感器支持",
  "as.vit9696.SMCLightSensor": "环境光传感器支持",
  "org.netkas.driver.FakeSMC": "旧版 SMC 模拟框架",
  "as.vit9696.WhateverGreen": "显卡驱动修补与 HDMI/DP 输出修正",
  "ChefKissInc.NootedRed": "AMD 核显驱动（Vega / RDNA）",
  "ChefKissInc.NootRX": "AMD RDNA 2 独显驱动",
  "as.vit9696.AppleALC": "板载 HDA 声卡驱动补丁",
  "as.vit9696.RestrictEvents": "CPU 命名、内存提示与系统更新补丁",
  "com.dhinakg.AMFIPass": "AMFI 验证兼容补丁（无需全局关闭）",
  "as.vit9696.FeatureUnlock": "解锁 Sidecar / AirPlay 等系统特性",
  "as.vit9696.HibernationFixup": "睡眠与休眠唤醒流程修补",
  "as.vit9696.NVMeFix": "NVMe 固态电源管理与兼容性修复",
  "as.vit9696.CPUFriend": "CPU 电源管理与变频曲线注入",
  "com.1Revenger1.ECEnabler": "笔记本嵌入式控制器（EC）读取补丁",
  "com.1Revenger1.BrightnessKeys": "笔记本屏幕亮度快捷键支持",
  "org.acidanthera.NVMeFix": "NVMe 固态电源管理与兼容性修复",
  "org.hnan.VoodooHDA": "通用 HDA 声卡替代驱动",

  // AMD 平台与虚拟化
  "org.ChefKiss.ForgedInvariant": "AMD TSC 时间戳同步修正",
  "com.github.whatdahopper.IntelMKLFixup": "AMD CPU 下 Intel MKL 指令集兼容",
  "com.liamhnam.AMDVirt": "AMD SVM 硬件虚拟化（Hypervisor.Framework）",
  "com.overlord.RyzenHV": "AMD SVM 硬件虚拟化（Hypervisor.Framework）",
  "com.apple.driver.AppleMCEReporterDisabler": "禁用不兼容的 MCE 错误报告",
  "org.vanilla.driver.AmdTscSync": "AMD 多核 TSC 同步驱动",
  "ru.joedm.SMCAMDProcessor": "AMD CPU 温度传感器",
  "trulyspinach.SMCAMDProcessor": "AMD CPU 温度传感器",

  // 网卡与无线
  "com.insanelymac.LucyRTL8125Ethernet": "Realtek RTL8125 2.5G 有线网卡驱动",
  "com.insanelymac.RealtekRTL8111": "Realtek RTL8111/8168 千兆有线网卡驱动",
  "as.acidanthera.mieze.IntelMausi": "Intel 以太网有线网卡驱动",
  "com.songxiao.AppleIGC": "Intel I225/I226 2.5G 有线网卡驱动",
  "com.smalltree.driver.SmallTreeIntel82576":
    "Intel I211/82576 千兆有线网卡驱动",
  "com.insanelymac.AtherosE2200Ethernet": "Atheros/Killer 有线网卡驱动",
  "com.zxystd.AirportItlwm": "Intel Wi-Fi 原生 IO80211 驱动",
  "com.zxystd.itlwm": "Intel Wi-Fi 驱动（配合 HeliPort）",
  "com.rtw89.driver": "Realtek RTW89 系列 Wi-Fi 6 核心驱动",
  "com.rtw89.front": "Realtek RTW89 系列 Wi-Fi 前端接口层",
  "com.apple.iokit.IOSkywalkFamily": "OCLP 旧版网络协议兼容栈",
  "com.apple.iokit.IO80211FamilyLegacy": "OCLP 旧版 Wi-Fi 驱动框架兼容栈",

  // 蓝牙
  "as.acidanthera.BlueToolFixup": "macOS 12+ 第三方蓝牙协议栈修复",
  "com.realtek.RealtekBluetoothFirmware": "Realtek USB 蓝牙固件加载器",
  "com.realtek.RealtekBTPatcher": "Realtek 蓝牙 HCI 协议兼容补丁",
  "com.zxystd.IntelBluetoothFirmware": "Intel USB 蓝牙固件加载器",
  "com.zxystd.IntelBTPatcher": "Intel 蓝牙协议兼容补丁",
  "as.acidanthera.BrcmPatchRAM3": "Broadcom 蓝牙固件加载补丁",
  "as.acidanthera.BrcmFirmwareData": "Broadcom 蓝牙固件数据包",

  // USB / 输入 / 其他
  "com.dhinakg.USBToolBox.kext": "自定义 USB 端口映射驱动",
  "com.corpnewt.USBInjectAll": "通用 USB 端口注入工具",
  "org.acidanthera.driver.VoodooPS2Controller": "PS/2 键盘与触控板驱动",
  "com.alexandred.VoodooI2C": "I2C 总线与触控板驱动框架",
  "com.alexandred.VoodooI2CHID": "I2C HID 触控板/触屏驱动",
  "org.voodoo.VoodooSMBus": "SMBus 触控板与输入驱动",
}

const PREFIX_KEXT_DESCRIPTIONS: readonly {
  prefix: string
  description: string
}[] = [
  {
    prefix: "io.macfuse.filesystems.macfuse.",
    description: "macFUSE 用户态文件系统内核扩展",
  },
  {
    prefix: "org.virtualbox.kext.",
    description: "VirtualBox 虚拟机内核驱动",
  },
  {
    prefix: "com.vmware.kext.",
    description: "VMware 虚拟机内核驱动",
  },
  {
    prefix: "com.parallels.kext.",
    description: "Parallels 虚拟机内核驱动",
  },
  {
    prefix: "com.paragon-software.filesystems.",
    description: "Paragon 文件系统驱动",
  },
  {
    prefix: "com.highpoint-tech.",
    description: "HighPoint 存储控制器驱动",
  },
]

/** 根据 bundleId 查询常见 Kext 的通用说明；未收录时返回 null。 */
export const lookupKextDescription = (bundleId: string): string | null => {
  const exact = EXACT_KEXT_DESCRIPTIONS[bundleId]
  if (exact) return exact
  for (const entry of PREFIX_KEXT_DESCRIPTIONS) {
    if (bundleId.startsWith(entry.prefix)) return entry.description
  }
  return null
}

/** 规范化显示名称：去除结尾无意义的 `.kext` 或纯数字版本后缀（如 `macfuse.23`）。 */
export const formatKextLabel = (bundleId: string, fallback: string): string => {
  const parts = bundleId.split(".").filter(Boolean)
  while (parts.length > 1) {
    const tail = parts[parts.length - 1] ?? ""
    if (tail.toLowerCase() === "kext" || /^\d+$/.test(tail)) {
      parts.pop()
      continue
    }
    break
  }
  return parts[parts.length - 1] || fallback
}
