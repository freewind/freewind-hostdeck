/**
 * Permissions 模块权限目录、TCC 归属合并与签名失效纯规则（SSOT）。
 */

export const PERM_IDS = [
  "fullDisk",
  "accessibility",
  "screenRecording",
  "microphone",
  "camera",
  "audioCapture",
  "bluetooth",
  "inputMonitoring",
  "automation",
  "desktopFolder",
  "documentsFolder",
  "downloadsFolder",
  "removableVolumes",
  "networkVolumes",
  "photos",
  "calendar",
  "reminders",
  "contacts",
  "location",
  "speechRecognition",
  "devTools",
  "appManagement",
] as const

export type PermId = (typeof PERM_IDS)[number]

export type AuthState = "allowed" | "denied" | "limited" | "declared" | "none"

export type PermDefinition = {
  readonly id: PermId
  readonly shortTitle: string
  readonly fullTitle: string
  readonly englishTitle: string
  readonly anchor: string
  readonly services: readonly string[]
  readonly tccutilName: string
  readonly canSelfRequest: boolean
  readonly plistKeys: readonly string[]
}

export const PERM_DEFINITIONS: readonly PermDefinition[] = [
  {
    id: "fullDisk",
    shortTitle: "全盘",
    fullTitle: "完全磁盘访问",
    englishTitle: "Full Disk Access",
    anchor: "Privacy_AllFiles",
    services: ["kTCCServiceSystemPolicyAllFiles"],
    tccutilName: "SystemPolicyAllFiles",
    canSelfRequest: false,
    plistKeys: [],
  },
  {
    id: "accessibility",
    shortTitle: "辅助",
    fullTitle: "辅助功能",
    englishTitle: "Accessibility",
    anchor: "Privacy_Accessibility",
    services: ["kTCCServiceAccessibility"],
    tccutilName: "Accessibility",
    canSelfRequest: true,
    plistKeys: [],
  },
  {
    id: "screenRecording",
    shortTitle: "屏幕",
    fullTitle: "屏幕录制",
    englishTitle: "Screen Recording",
    anchor: "Privacy_ScreenCapture",
    services: ["kTCCServiceScreenCapture"],
    tccutilName: "ScreenCapture",
    canSelfRequest: true,
    plistKeys: [],
  },
  {
    id: "microphone",
    shortTitle: "麦克",
    fullTitle: "麦克风",
    englishTitle: "Microphone",
    anchor: "Privacy_Microphone",
    services: ["kTCCServiceMicrophone"],
    tccutilName: "Microphone",
    canSelfRequest: true,
    plistKeys: ["NSMicrophoneUsageDescription"],
  },
  {
    id: "camera",
    shortTitle: "摄像",
    fullTitle: "摄像头",
    englishTitle: "Camera",
    anchor: "Privacy_Camera",
    services: ["kTCCServiceCamera"],
    tccutilName: "Camera",
    canSelfRequest: true,
    plistKeys: ["NSCameraUsageDescription"],
  },
  {
    id: "audioCapture",
    shortTitle: "音频",
    fullTitle: "系统音频录制",
    englishTitle: "System Audio",
    anchor: "Privacy_AudioCapture",
    services: ["kTCCServiceAudioCapture"],
    tccutilName: "AudioCapture",
    canSelfRequest: true,
    plistKeys: ["NSAudioCaptureUsageDescription"],
  },
  {
    id: "bluetooth",
    shortTitle: "蓝牙",
    fullTitle: "蓝牙",
    englishTitle: "Bluetooth",
    anchor: "Privacy_Bluetooth",
    services: ["kTCCServiceBluetoothAlways", "kTCCServiceBluetoothPeripheral"],
    tccutilName: "BluetoothAlways",
    canSelfRequest: true,
    plistKeys: [
      "NSBluetoothAlwaysUsageDescription",
      "NSBluetoothPeripheralUsageDescription",
    ],
  },
  {
    id: "inputMonitoring",
    shortTitle: "输入",
    fullTitle: "输入监控",
    englishTitle: "Input Monitoring",
    anchor: "Privacy_ListenEvent",
    services: ["kTCCServiceListenEvent"],
    tccutilName: "ListenEvent",
    canSelfRequest: false,
    plistKeys: [],
  },
  {
    id: "automation",
    shortTitle: "自动",
    fullTitle: "自动化",
    englishTitle: "Automation",
    anchor: "Privacy_Automation",
    services: ["kTCCServiceAppleEvents"],
    tccutilName: "AppleEvents",
    canSelfRequest: true,
    plistKeys: ["NSAppleEventsUsageDescription"],
  },
  {
    id: "desktopFolder",
    shortTitle: "桌面",
    fullTitle: "桌面文件夹",
    englishTitle: "Desktop Folder",
    anchor: "Privacy_DesktopFolder",
    services: ["kTCCServiceSystemPolicyDesktopFolder"],
    tccutilName: "SystemPolicyDesktopFolder",
    canSelfRequest: true,
    plistKeys: ["NSDesktopFolderUsageDescription"],
  },
  {
    id: "documentsFolder",
    shortTitle: "文稿",
    fullTitle: "文稿文件夹",
    englishTitle: "Documents Folder",
    anchor: "Privacy_DocumentsFolder",
    services: ["kTCCServiceSystemPolicyDocumentsFolder"],
    tccutilName: "SystemPolicyDocumentsFolder",
    canSelfRequest: true,
    plistKeys: ["NSDocumentsFolderUsageDescription"],
  },
  {
    id: "downloadsFolder",
    shortTitle: "下载",
    fullTitle: "下载文件夹",
    englishTitle: "Downloads Folder",
    anchor: "Privacy_DownloadsFolder",
    services: ["kTCCServiceSystemPolicyDownloadsFolder"],
    tccutilName: "SystemPolicyDownloadsFolder",
    canSelfRequest: true,
    plistKeys: ["NSDownloadsFolderUsageDescription"],
  },
  {
    id: "removableVolumes",
    shortTitle: "外卷",
    fullTitle: "可移除卷",
    englishTitle: "Removable Volumes",
    anchor: "Privacy_RemovableVolume",
    services: ["kTCCServiceSystemPolicyRemovableVolumes"],
    tccutilName: "SystemPolicyRemovableVolumes",
    canSelfRequest: true,
    plistKeys: ["NSRemovableVolumesUsageDescription"],
  },
  {
    id: "networkVolumes",
    shortTitle: "网卷",
    fullTitle: "网络卷",
    englishTitle: "Network Volumes",
    anchor: "Privacy_NetworkVolume",
    services: ["kTCCServiceSystemPolicyNetworkVolumes"],
    tccutilName: "SystemPolicyNetworkVolumes",
    canSelfRequest: true,
    plistKeys: ["NSNetworkVolumesUsageDescription"],
  },
  {
    id: "photos",
    shortTitle: "照片",
    fullTitle: "照片",
    englishTitle: "Photos",
    anchor: "Privacy_Photos",
    services: ["kTCCServicePhotos", "kTCCServicePhotosAdd"],
    tccutilName: "Photos",
    canSelfRequest: true,
    plistKeys: [
      "NSPhotoLibraryUsageDescription",
      "NSPhotoLibraryAddUsageDescription",
    ],
  },
  {
    id: "calendar",
    shortTitle: "日历",
    fullTitle: "日历",
    englishTitle: "Calendars",
    anchor: "Privacy_Calendars",
    services: ["kTCCServiceCalendar"],
    tccutilName: "Calendar",
    canSelfRequest: true,
    plistKeys: ["NSCalendarsUsageDescription"],
  },
  {
    id: "reminders",
    shortTitle: "提醒",
    fullTitle: "提醒事项",
    englishTitle: "Reminders",
    anchor: "Privacy_Reminders",
    services: ["kTCCServiceReminders"],
    tccutilName: "Reminders",
    canSelfRequest: true,
    plistKeys: ["NSRemindersUsageDescription"],
  },
  {
    id: "contacts",
    shortTitle: "通讯",
    fullTitle: "通讯录",
    englishTitle: "Contacts",
    anchor: "Privacy_Contacts",
    services: ["kTCCServiceAddressBook"],
    tccutilName: "AddressBook",
    canSelfRequest: true,
    plistKeys: ["NSContactsUsageDescription"],
  },
  {
    id: "location",
    shortTitle: "定位",
    fullTitle: "定位服务",
    englishTitle: "Location Services",
    anchor: "Privacy_Location",
    services: [],
    tccutilName: "Location",
    canSelfRequest: false,
    plistKeys: [
      "NSLocationUsageDescription",
      "NSLocationWhenInUseUsageDescription",
      "NSLocationAlwaysUsageDescription",
    ],
  },
  {
    id: "speechRecognition",
    shortTitle: "语音",
    fullTitle: "语音识别",
    englishTitle: "Speech Recognition",
    anchor: "Privacy_SpeechRecognition",
    services: ["kTCCServiceSpeechRecognition"],
    tccutilName: "SpeechRecognition",
    canSelfRequest: true,
    plistKeys: ["NSSpeechRecognitionUsageDescription"],
  },
  {
    id: "devTools",
    shortTitle: "开发",
    fullTitle: "开发者工具",
    englishTitle: "Developer Tools",
    anchor: "Privacy_DevTools",
    services: ["kTCCServiceDeveloperTool"],
    tccutilName: "DeveloperTool",
    canSelfRequest: false,
    plistKeys: [],
  },
  {
    id: "appManagement",
    shortTitle: "管理",
    fullTitle: "应用管理",
    englishTitle: "App Management",
    anchor: "Privacy_AppBundles",
    services: ["kTCCServiceSystemPolicyAppBundles"],
    tccutilName: "SystemPolicyAppBundles",
    canSelfRequest: false,
    plistKeys: [],
  },
] as const

export const getPermDefinition = (id: PermId): PermDefinition => {
  const found = PERM_DEFINITIONS.find((item) => item.id === id)
  if (!found) throw new Error(`未知权限项：${id}`)
  return found
}

export const hasTccRecord = (state: AuthState): boolean =>
  state === "allowed" || state === "denied" || state === "limited"

export const authStateFromTccValue = (value: number): AuthState => {
  if (value === 2) return "allowed"
  if (value === 3) return "limited"
  return "denied"
}

export type CollectedAppInput = {
  readonly path: string
  readonly name: string
  readonly bundleId: string | null
  readonly declared: readonly PermId[]
}

export type TccAccessRowInput = {
  readonly service: string
  readonly client: string
  readonly authValue: number
  readonly clientType: number
  readonly outdated?: boolean
}

export type PermissionAppRow = {
  readonly id: string
  readonly path: string
  readonly displayPath: string
  readonly name: string
  readonly bundleId: string | null
  readonly declared: readonly PermId[]
  readonly states: Readonly<Record<PermId, AuthState>>
  readonly outdated: readonly PermId[]
  readonly isExternal: boolean
  readonly command: string | null
  readonly commandLine: string
}

const buildEmptyStates = (): Record<PermId, AuthState> => {
  const map: Partial<Record<PermId, AuthState>> = {}
  for (const id of PERM_IDS) {
    map[id] = "none"
  }
  return map as Record<PermId, AuthState>
}

const stateFromRecords = (
  records: Readonly<Record<string, number>>,
  perm: PermDefinition,
  declaredSet: ReadonlySet<PermId>
): AuthState => {
  for (const service of perm.services) {
    const val = records[service]
    if (val !== undefined) return authStateFromTccValue(val)
  }
  return declaredSet.has(perm.id) ? "declared" : "none"
}

export const buildPermissionMatrixRows = (input: {
  readonly collectedApps: readonly CollectedAppInput[]
  readonly tccRows: readonly TccAccessRowInput[]
  readonly commandsByPath?: Readonly<Record<string, readonly string[]>>
}): {
  readonly rows: readonly PermissionAppRow[]
  readonly tccRecordCount: number
  readonly outdatedCount: number
} => {
  const byBundle = new Map<string, Record<string, number>>()
  const byPath = new Map<string, Record<string, number>>()
  const outdatedKeys = new Set<string>()
  let outdatedCount = 0

  for (const entry of input.tccRows) {
    const targetMap =
      entry.clientType === 1 || entry.client.includes("/") ? byPath : byBundle
    const existing = targetMap.get(entry.client) ?? {}
    if (existing[entry.service] === undefined) {
      existing[entry.service] = entry.authValue
    }
    targetMap.set(entry.client, existing)
    if (entry.outdated) {
      outdatedKeys.add(`${entry.service}|${entry.client}`)
      outdatedCount += 1
    }
  }

  const claimedBundles = new Set<string>()
  const claimedPaths = new Set<string>()
  const commandsMap = input.commandsByPath ?? {}
  const rows: PermissionAppRow[] = []

  const commandTextFor = (clientPath: string): string | null => {
    const list = commandsMap[clientPath]
    return list && list.length > 0 ? list.join("；") : null
  }

  for (const app of input.collectedApps) {
    const records: Record<string, number> = {}
    const clients: string[] = []
    if (app.bundleId) {
      const bundleRec = byBundle.get(app.bundleId)
      if (bundleRec) {
        Object.assign(records, bundleRec)
        clients.push(app.bundleId)
        claimedBundles.add(app.bundleId)
      }
    }
    const exactRec = byPath.get(app.path)
    if (exactRec) {
      for (const [service, val] of Object.entries(exactRec)) {
        if (records[service] === undefined) records[service] = val
      }
      clients.push(app.path)
      claimedPaths.add(app.path)
    }
    const prefix = `${app.path}/`
    for (const [clientPath, subRec] of byPath.entries()) {
      if (!clientPath.startsWith(prefix)) continue
      for (const [service, val] of Object.entries(subRec)) {
        if (records[service] === undefined) records[service] = val
      }
      clients.push(clientPath)
      claimedPaths.add(clientPath)
    }

    const declaredSet = new Set(app.declared)
    const states = buildEmptyStates()
    const outdated: PermId[] = []
    let anyRecord = false

    for (const perm of PERM_DEFINITIONS) {
      const state = stateFromRecords(records, perm, declaredSet)
      states[perm.id] = state
      if (hasTccRecord(state)) anyRecord = true
      if (
        perm.services.some((svc) =>
          clients.some((c) => outdatedKeys.has(`${svc}|${c}`))
        )
      ) {
        outdated.push(perm.id)
      }
    }

    if (app.declared.length === 0 && !anyRecord) continue

    const command = commandTextFor(app.path)
    rows.push({
      id: app.bundleId ?? app.path,
      path: app.path,
      displayPath: app.path,
      name: app.name,
      bundleId: app.bundleId,
      declared: [...app.declared],
      states,
      outdated,
      isExternal: false,
      command,
      commandLine: command ? `${app.path} ${command}` : app.path,
    })
  }

  const pushExternal = (
    client: string,
    clientPath: string,
    bundleId: string | null,
    records: Readonly<Record<string, number>>
  ): void => {
    const emptySet = new Set<PermId>()
    const states = buildEmptyStates()
    const outdated: PermId[] = []
    let relevant = false

    for (const perm of PERM_DEFINITIONS) {
      const state = stateFromRecords(records, perm, emptySet)
      states[perm.id] = state
      if (state !== "none") relevant = true
      if (perm.services.some((svc) => outdatedKeys.has(`${svc}|${client}`))) {
        outdated.push(perm.id)
      }
    }
    if (!relevant) return

    const displayPath = clientPath || client
    const command = commandTextFor(client)
    rows.push({
      id: client,
      path: clientPath,
      displayPath,
      name: client,
      bundleId,
      declared: [],
      states,
      outdated,
      isExternal: true,
      command,
      commandLine: command ? `${displayPath} ${command}` : displayPath,
    })
  }

  for (const [bundleId, records] of byBundle.entries()) {
    if (!claimedBundles.has(bundleId)) {
      pushExternal(bundleId, "", bundleId, records)
    }
  }
  for (const [clientPath, records] of byPath.entries()) {
    if (!claimedPaths.has(clientPath)) {
      pushExternal(clientPath, clientPath, null, records)
    }
  }

  rows.sort((left, right) => left.name.localeCompare(right.name))
  return {
    rows,
    tccRecordCount: input.tccRows.length,
    outdatedCount,
  }
}
