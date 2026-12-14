package permissions

import (
	"regexp"
	"sort"
	"strings"
)

type PermDefinition struct {
	ID             string
	ShortTitle     string
	FullTitle      string
	EnglishTitle   string
	Anchor         string
	Services       []string
	TccutilName    string
	CanSelfRequest bool
	PlistKeys      []string
}

var PermDefinitions = []PermDefinition{
	{ID: "fullDisk", ShortTitle: "全盘", FullTitle: "完全磁盘访问", EnglishTitle: "Full Disk Access", Anchor: "Privacy_AllFiles", Services: []string{"kTCCServiceSystemPolicyAllFiles"}, TccutilName: "SystemPolicyAllFiles", CanSelfRequest: false},
	{ID: "accessibility", ShortTitle: "辅助", FullTitle: "辅助功能", EnglishTitle: "Accessibility", Anchor: "Privacy_Accessibility", Services: []string{"kTCCServiceAccessibility"}, TccutilName: "Accessibility", CanSelfRequest: true},
	{ID: "screenRecording", ShortTitle: "屏幕", FullTitle: "屏幕录制", EnglishTitle: "Screen Recording", Anchor: "Privacy_ScreenCapture", Services: []string{"kTCCServiceScreenCapture"}, TccutilName: "ScreenCapture", CanSelfRequest: true},
	{ID: "microphone", ShortTitle: "麦克", FullTitle: "麦克风", EnglishTitle: "Microphone", Anchor: "Privacy_Microphone", Services: []string{"kTCCServiceMicrophone"}, TccutilName: "Microphone", CanSelfRequest: true, PlistKeys: []string{"NSMicrophoneUsageDescription"}},
	{ID: "camera", ShortTitle: "摄像", FullTitle: "摄像头", EnglishTitle: "Camera", Anchor: "Privacy_Camera", Services: []string{"kTCCServiceCamera"}, TccutilName: "Camera", CanSelfRequest: true, PlistKeys: []string{"NSCameraUsageDescription"}},
	{ID: "audioCapture", ShortTitle: "音频", FullTitle: "系统音频录制", EnglishTitle: "System Audio", Anchor: "Privacy_AudioCapture", Services: []string{"kTCCServiceAudioCapture"}, TccutilName: "AudioCapture", CanSelfRequest: true, PlistKeys: []string{"NSAudioCaptureUsageDescription"}},
	{ID: "bluetooth", ShortTitle: "蓝牙", FullTitle: "蓝牙", EnglishTitle: "Bluetooth", Anchor: "Privacy_Bluetooth", Services: []string{"kTCCServiceBluetoothAlways", "kTCCServiceBluetoothPeripheral"}, TccutilName: "BluetoothAlways", CanSelfRequest: true, PlistKeys: []string{"NSBluetoothAlwaysUsageDescription", "NSBluetoothPeripheralUsageDescription"}},
	{ID: "inputMonitoring", ShortTitle: "输入", FullTitle: "输入监控", EnglishTitle: "Input Monitoring", Anchor: "Privacy_ListenEvent", Services: []string{"kTCCServiceListenEvent"}, TccutilName: "ListenEvent", CanSelfRequest: false},
	{ID: "automation", ShortTitle: "自动", FullTitle: "自动化", EnglishTitle: "Automation", Anchor: "Privacy_Automation", Services: []string{"kTCCServiceAppleEvents"}, TccutilName: "AppleEvents", CanSelfRequest: true, PlistKeys: []string{"NSAppleEventsUsageDescription"}},
	{ID: "desktopFolder", ShortTitle: "桌面", FullTitle: "桌面文件夹", EnglishTitle: "Desktop Folder", Anchor: "Privacy_DesktopFolder", Services: []string{"kTCCServiceSystemPolicyDesktopFolder"}, TccutilName: "SystemPolicyDesktopFolder", CanSelfRequest: true, PlistKeys: []string{"NSDesktopFolderUsageDescription"}},
	{ID: "documentsFolder", ShortTitle: "文稿", FullTitle: "文稿文件夹", EnglishTitle: "Documents Folder", Anchor: "Privacy_DocumentsFolder", Services: []string{"kTCCServiceSystemPolicyDocumentsFolder"}, TccutilName: "SystemPolicyDocumentsFolder", CanSelfRequest: true, PlistKeys: []string{"NSDocumentsFolderUsageDescription"}},
	{ID: "downloadsFolder", ShortTitle: "下载", FullTitle: "下载文件夹", EnglishTitle: "Downloads Folder", Anchor: "Privacy_DownloadsFolder", Services: []string{"kTCCServiceSystemPolicyDownloadsFolder"}, TccutilName: "SystemPolicyDownloadsFolder", CanSelfRequest: true, PlistKeys: []string{"NSDownloadsFolderUsageDescription"}},
	{ID: "removableVolumes", ShortTitle: "外卷", FullTitle: "可移除卷", EnglishTitle: "Removable Volumes", Anchor: "Privacy_RemovableVolume", Services: []string{"kTCCServiceSystemPolicyRemovableVolumes"}, TccutilName: "SystemPolicyRemovableVolumes", CanSelfRequest: true, PlistKeys: []string{"NSRemovableVolumesUsageDescription"}},
	{ID: "networkVolumes", ShortTitle: "网卷", FullTitle: "网络卷", EnglishTitle: "Network Volumes", Anchor: "Privacy_NetworkVolume", Services: []string{"kTCCServiceSystemPolicyNetworkVolumes"}, TccutilName: "SystemPolicyNetworkVolumes", CanSelfRequest: true, PlistKeys: []string{"NSNetworkVolumesUsageDescription"}},
	{ID: "photos", ShortTitle: "照片", FullTitle: "照片", EnglishTitle: "Photos", Anchor: "Privacy_Photos", Services: []string{"kTCCServicePhotos", "kTCCServicePhotosAdd"}, TccutilName: "Photos", CanSelfRequest: true, PlistKeys: []string{"NSPhotoLibraryUsageDescription", "NSPhotoLibraryAddUsageDescription"}},
	{ID: "calendar", ShortTitle: "日历", FullTitle: "日历", EnglishTitle: "Calendars", Anchor: "Privacy_Calendars", Services: []string{"kTCCServiceCalendar"}, TccutilName: "Calendar", CanSelfRequest: true, PlistKeys: []string{"NSCalendarsUsageDescription"}},
	{ID: "reminders", ShortTitle: "提醒", FullTitle: "提醒事项", EnglishTitle: "Reminders", Anchor: "Privacy_Reminders", Services: []string{"kTCCServiceReminders"}, TccutilName: "Reminders", CanSelfRequest: true, PlistKeys: []string{"NSRemindersUsageDescription"}},
	{ID: "contacts", ShortTitle: "通讯", FullTitle: "通讯录", EnglishTitle: "Contacts", Anchor: "Privacy_Contacts", Services: []string{"kTCCServiceAddressBook"}, TccutilName: "AddressBook", CanSelfRequest: true, PlistKeys: []string{"NSContactsUsageDescription"}},
	{ID: "location", ShortTitle: "定位", FullTitle: "定位服务", EnglishTitle: "Location Services", Anchor: "Privacy_Location", Services: nil, TccutilName: "Location", CanSelfRequest: false, PlistKeys: []string{"NSLocationUsageDescription", "NSLocationWhenInUseUsageDescription", "NSLocationAlwaysUsageDescription"}},
	{ID: "speechRecognition", ShortTitle: "语音", FullTitle: "语音识别", EnglishTitle: "Speech Recognition", Anchor: "Privacy_SpeechRecognition", Services: []string{"kTCCServiceSpeechRecognition"}, TccutilName: "SpeechRecognition", CanSelfRequest: true, PlistKeys: []string{"NSSpeechRecognitionUsageDescription"}},
	{ID: "devTools", ShortTitle: "开发", FullTitle: "开发者工具", EnglishTitle: "Developer Tools", Anchor: "Privacy_DevTools", Services: []string{"kTCCServiceDeveloperTool"}, TccutilName: "DeveloperTool", CanSelfRequest: false},
	{ID: "appManagement", ShortTitle: "管理", FullTitle: "应用管理", EnglishTitle: "App Management", Anchor: "Privacy_AppBundles", Services: []string{"kTCCServiceSystemPolicyAppBundles"}, TccutilName: "SystemPolicyAppBundles", CanSelfRequest: false},
}

var permDefByID = func() map[string]PermDefinition {
	m := make(map[string]PermDefinition, len(PermDefinitions))
	for _, d := range PermDefinitions {
		m[d.ID] = d
	}
	return m
}()

func getPermDefinition(id string) (PermDefinition, bool) {
	d, ok := permDefByID[id]
	return d, ok
}

var reBundleID = regexp.MustCompile(`^[a-zA-Z0-9.-]+$`)

func isValidBundleID(bundleID string) bool {
	return len(bundleID) > 0 && len(bundleID) <= 255 && reBundleID.MatchString(bundleID)
}

func buildSystemPreferencesURL(def PermDefinition) string {
	return "x-apple.systempreferences:com.apple.preference.security?" + def.Anchor
}

func hasTccRecord(state string) bool {
	return state == "allowed" || state == "denied" || state == "limited"
}

func authStateFromTccValue(val int) string {
	if val == 2 {
		return "allowed"
	}
	if val == 3 {
		return "limited"
	}
	return "denied"
}

// PermissionAppRow matches PermissionAppRowSchema.
type PermissionAppRow struct {
	ID          string            `json:"id"`
	Path        string            `json:"path"`
	DisplayPath string            `json:"displayPath"`
	Name        string            `json:"name"`
	BundleID    *string           `json:"bundleId"`
	Declared    []string          `json:"declared"`
	States      map[string]string `json:"states"`
	Outdated    []string          `json:"outdated"`
	IsExternal  bool              `json:"isExternal"`
	Command     *string           `json:"command"`
	CommandLine string            `json:"commandLine"`
}

// PermissionMatrixResponse matches PermissionMatrixResponseSchema.
type PermissionMatrixResponse struct {
	TccAccess       string             `json:"tccAccess"`
	TccRecordCount  int                `json:"tccRecordCount"`
	OutdatedCount   int                `json:"outdatedCount"`
	HelperAvailable bool               `json:"helperAvailable"`
	ScannedAt       int64              `json:"scannedAt"`
	Rows            []PermissionAppRow `json:"rows"`
}

// OpenPermissionPanelResponse matches OpenPermissionPanelResponseSchema.
type OpenPermissionPanelResponse struct {
	Opened          bool   `json:"opened"`
	HelperMode      string `json:"helperMode"`
	ClipboardCopied bool   `json:"clipboardCopied"`
	Anchor          string `json:"anchor"`
	Message         string `json:"message"`
}

type ClearOutdatedTarget struct {
	Perm     string `json:"perm"`
	BundleID string `json:"bundleId"`
}

type ClearOutdatedFailed struct {
	Perm     string `json:"perm"`
	BundleID string `json:"bundleId"`
	Reason   string `json:"reason"`
}

// ClearOutdatedPermissionsResponse matches ClearOutdatedPermissionsResponseSchema.
type ClearOutdatedPermissionsResponse struct {
	Cleared []ClearOutdatedTarget `json:"cleared"`
	Failed  []ClearOutdatedFailed `json:"failed"`
	Message string                `json:"message"`
}

type collectedAppInput struct {
	path     string
	name     string
	bundleID *string
	declared []string
}

type tccAccessRowInput struct {
	service    string
	client     string
	authValue  int
	clientType int
	outdated   bool
}

func buildEmptyStates() map[string]string {
	m := make(map[string]string, len(PermDefinitions))
	for _, d := range PermDefinitions {
		m[d.ID] = "none"
	}
	return m
}

func stateFromRecords(records map[string]int, perm PermDefinition, declaredSet map[string]struct{}) string {
	for _, svc := range perm.Services {
		if val, ok := records[svc]; ok {
			return authStateFromTccValue(val)
		}
	}
	if _, ok := declaredSet[perm.ID]; ok {
		return "declared"
	}
	return "none"
}

func buildPermissionMatrixRows(
	collectedApps []collectedAppInput,
	tccRows []tccAccessRowInput,
	commandsByPath map[string][]string,
) (rows []PermissionAppRow, tccRecordCount int, outdatedCount int) {
	byBundle := make(map[string]map[string]int)
	byPath := make(map[string]map[string]int)
	outdatedKeys := make(map[string]struct{})

	for _, entry := range tccRows {
		targetMap := byBundle
		if entry.clientType == 1 || strings.Contains(entry.client, "/") {
			targetMap = byPath
		}
		existing := targetMap[entry.client]
		if existing == nil {
			existing = make(map[string]int)
			targetMap[entry.client] = existing
		}
		if _, ok := existing[entry.service]; !ok {
			existing[entry.service] = entry.authValue
		}
		if entry.outdated {
			outdatedKeys[entry.service+"|"+entry.client] = struct{}{}
			outdatedCount++
		}
	}

	claimedBundles := make(map[string]struct{})
	claimedPaths := make(map[string]struct{})
	rows = []PermissionAppRow{}

	commandTextFor := func(p string) *string {
		list := commandsByPath[p]
		if len(list) == 0 {
			return nil
		}
		s := strings.Join(list, "；")
		return &s
	}

	for _, app := range collectedApps {
		records := make(map[string]int)
		var clients []string
		if app.bundleID != nil {
			if bundleRec, ok := byBundle[*app.bundleID]; ok {
				for k, v := range bundleRec {
					records[k] = v
				}
				clients = append(clients, *app.bundleID)
				claimedBundles[*app.bundleID] = struct{}{}
			}
		}
		if exactRec, ok := byPath[app.path]; ok {
			for k, v := range exactRec {
				if _, exists := records[k]; !exists {
					records[k] = v
				}
			}
			clients = append(clients, app.path)
			claimedPaths[app.path] = struct{}{}
		}
		prefix := app.path + "/"
		for clientPath, subRec := range byPath {
			if !strings.HasPrefix(clientPath, prefix) {
				continue
			}
			for k, v := range subRec {
				if _, exists := records[k]; !exists {
					records[k] = v
				}
			}
			clients = append(clients, clientPath)
			claimedPaths[clientPath] = struct{}{}
		}

		declaredSet := make(map[string]struct{}, len(app.declared))
		for _, d := range app.declared {
			declaredSet[d] = struct{}{}
		}
		states := buildEmptyStates()
		outdated := []string{}
		anyRecord := false

		for _, perm := range PermDefinitions {
			st := stateFromRecords(records, perm, declaredSet)
			states[perm.ID] = st
			if hasTccRecord(st) {
				anyRecord = true
			}
			isOutdated := false
			for _, svc := range perm.Services {
				for _, c := range clients {
					if _, ok := outdatedKeys[svc+"|"+c]; ok {
						isOutdated = true
						break
					}
				}
				if isOutdated {
					break
				}
			}
			if isOutdated {
				outdated = append(outdated, perm.ID)
			}
		}

		if len(app.declared) == 0 && !anyRecord {
			continue
		}

		id := app.path
		if app.bundleID != nil {
			id = *app.bundleID
		}
		cmd := commandTextFor(app.path)
		cmdLine := app.path
		if cmd != nil {
			cmdLine = app.path + " " + *cmd
		}
		decl := append([]string{}, app.declared...)
		if decl == nil {
			decl = []string{}
		}
		rows = append(rows, PermissionAppRow{
			ID:          id,
			Path:        app.path,
			DisplayPath: app.path,
			Name:        app.name,
			BundleID:    app.bundleID,
			Declared:    decl,
			States:      states,
			Outdated:    outdated,
			IsExternal:  false,
			Command:     cmd,
			CommandLine: cmdLine,
		})
	}

	pushExternal := func(client, clientPath string, bundleID *string, records map[string]int) {
		states := buildEmptyStates()
		outdated := []string{}
		relevant := false
		for _, perm := range PermDefinitions {
			st := stateFromRecords(records, perm, nil)
			states[perm.ID] = st
			if st != "none" {
				relevant = true
			}
			for _, svc := range perm.Services {
				if _, ok := outdatedKeys[svc+"|"+client]; ok {
					outdated = append(outdated, perm.ID)
					break
				}
			}
		}
		if !relevant {
			return
		}
		displayPath := clientPath
		if displayPath == "" {
			displayPath = client
		}
		cmd := commandTextFor(client)
		cmdLine := displayPath
		if cmd != nil {
			cmdLine = displayPath + " " + *cmd
		}
		rows = append(rows, PermissionAppRow{
			ID:          client,
			Path:        clientPath,
			DisplayPath: displayPath,
			Name:        client,
			BundleID:    bundleID,
			Declared:    []string{},
			States:      states,
			Outdated:    outdated,
			IsExternal:  true,
			Command:     cmd,
			CommandLine: cmdLine,
		})
	}

	for bundleID, records := range byBundle {
		if _, claimed := claimedBundles[bundleID]; !claimed {
			b := bundleID
			pushExternal(bundleID, "", &b, records)
		}
	}
	for clientPath, records := range byPath {
		if _, claimed := claimedPaths[clientPath]; !claimed {
			pushExternal(clientPath, clientPath, nil, records)
		}
	}

	sort.Slice(rows, func(i, j int) bool {
		return strings.ToLower(rows[i].Name) < strings.ToLower(rows[j].Name)
	})
	return rows, len(tccRows), outdatedCount
}
