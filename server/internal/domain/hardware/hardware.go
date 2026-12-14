package hardware

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
)

const cacheTTL = 5 * time.Minute

var profilerDataTypes = []string{
	"SPHardwareDataType",
	"SPDisplaysDataType",
	"SPMemoryDataType",
	"SPStorageDataType",
	"SPNVMeDataType",
	"SPPowerDataType",
	"SPNetworkDataType",
	"SPAirPortDataType",
	"SPUSBDataType",
	"SPAudioDataType",
	"SPBluetoothDataType",
	"SPCameraDataType",
	"SPCardReaderDataType",
}

type HardwareMachine struct {
	ModelName       *string  `json:"modelName"`
	ModelIdentifier *string  `json:"modelIdentifier"`
	ProcessorName   *string  `json:"processorName"`
	ProcessorSpeed  *string  `json:"processorSpeed"`
	PhysicalCores   *float64 `json:"physicalCores"`
	LogicalCores    *float64 `json:"logicalCores"`
	L2Cache         *string  `json:"l2Cache"`
	L3Cache         *string  `json:"l3Cache"`
	HyperThreading  *bool    `json:"hyperThreading"`
	MemoryTotal     *float64 `json:"memoryTotal"`
	FirmwareVersion *string  `json:"firmwareVersion"`
	OSLoaderVersion *string  `json:"osLoaderVersion"`
	UptimeSeconds   *float64 `json:"uptimeSeconds"`
	MacOSVersion    *string  `json:"macOSVersion"`
	Build           *string  `json:"build"`
	Architecture    *string  `json:"architecture"`
}

type HardwareCPU struct {
	Brand          *string  `json:"brand"`
	PhysicalCores  *float64 `json:"physicalCores"`
	LogicalCores   *float64 `json:"logicalCores"`
	Architecture   *string  `json:"architecture"`
	FrequencyMHz   *float64 `json:"frequencyMHz"`
	L2CachePerCore *string  `json:"l2CachePerCore"`
	L3Cache        *string  `json:"l3Cache"`
}

type HardwareMemorySlot struct {
	Name     *string  `json:"name"`
	Capacity *float64 `json:"capacity"`
	Type     *string  `json:"type"`
	Speed    *string  `json:"speed"`
	Status   *string  `json:"status"`
}

type HardwareMemory struct {
	Total     *float64             `json:"total"`
	Type      *string              `json:"type"`
	Speed     *string              `json:"speed"`
	Slots     []HardwareMemorySlot `json:"slots"`
	SwapTotal *float64             `json:"swapTotal"`
	SwapUsed  *float64             `json:"swapUsed"`
}

type HardwareVolume struct {
	Name       *string  `json:"name"`
	MountPoint *string  `json:"mountPoint"`
	FileSystem *string  `json:"fileSystem"`
	Total      *float64 `json:"total"`
	Used       *float64 `json:"used"`
	Available  *float64 `json:"available"`
	Writable   *bool    `json:"writable"`
}

type HardwareStorageDevice struct {
	Model        *string  `json:"model"`
	Capacity     *float64 `json:"capacity"`
	Trim         *bool    `json:"trim"`
	SerialNumber *string  `json:"serialNumber"`
	MediaName    *string  `json:"mediaName"`
	SmartStatus  *string  `json:"smartStatus"`
}

type HardwareStorage struct {
	Volumes []HardwareVolume        `json:"volumes"`
	Devices []HardwareStorageDevice `json:"devices"`
}

type HardwareGPU struct {
	Model     *string  `json:"model"`
	Vendor    *string  `json:"vendor"`
	DeviceID  *string  `json:"deviceId"`
	Memory    *float64 `json:"memory"`
	Bus       *string  `json:"bus"`
	PCIeWidth *float64 `json:"pcieWidth"`
	Cores     *float64 `json:"cores"`
}

type HardwareDisplay struct {
	Name          *string  `json:"name"`
	Resolution    *string  `json:"resolution"`
	RefreshRateHz *float64 `json:"refreshRateHz"`
	SizeInches    *float64 `json:"sizeInches"`
	Connection    *string  `json:"connection"`
	IsMain        *bool    `json:"isMain"`
}

type HardwareGraphics struct {
	GPUs     []HardwareGPU     `json:"gpus"`
	Displays []HardwareDisplay `json:"displays"`
}

type HardwareNetworkInterface struct {
	Name       *string  `json:"name"`
	Type       *string  `json:"type"`
	MacAddress *string  `json:"macAddress"`
	IPv4       []string `json:"ipv4"`
	IPv6       []string `json:"ipv6"`
	Status     *string  `json:"status"`
	Speed      *string  `json:"speed"`
	Duplex     *string  `json:"duplex"`
}

type HardwareWifi struct {
	Chipset     *string `json:"chipset"`
	Channel     *string `json:"channel"`
	PhyMode     *string `json:"phyMode"`
	CountryCode *string `json:"countryCode"`
	SignalNoise *string `json:"signalNoise"`
}

type HardwareBluetooth struct {
	Chipset  *string `json:"chipset"`
	Status   *string `json:"status"`
	Firmware *string `json:"firmware"`
	Address  *string `json:"address"`
}

type HardwareNetwork struct {
	Interfaces []HardwareNetworkInterface `json:"interfaces"`
	Wifi       HardwareWifi               `json:"wifi"`
	Bluetooth  HardwareBluetooth          `json:"bluetooth"`
}

type HardwareBattery struct {
	CycleCount      *float64 `json:"cycleCount"`
	Condition       *string  `json:"condition"`
	HealthPercent   *float64 `json:"healthPercent"`
	MaximumCapacity *float64 `json:"maximumCapacity"`
	CurrentCapacity *float64 `json:"currentCapacity"`
	IsCharging      *bool    `json:"isCharging"`
}

type HardwarePowerAdapter struct {
	Wattage   *float64 `json:"wattage"`
	Connected *bool    `json:"connected"`
}

type HardwarePower struct {
	HasBattery *bool                `json:"hasBattery"`
	Battery    *HardwareBattery     `json:"battery"`
	Adapter    HardwarePowerAdapter `json:"adapter"`
	Settings   []string             `json:"settings"`
}

type HardwareUSBDevice struct {
	Name         *string `json:"name"`
	Vendor       *string `json:"vendor"`
	ProductID    *string `json:"productId"`
	SerialNumber *string `json:"serialNumber"`
	Speed        *string `json:"speed"`
	Power        *string `json:"power"`
}

type HardwareAudioDevice struct {
	Name           *string  `json:"name"`
	Vendor         *string  `json:"vendor"`
	OutputChannels *float64 `json:"outputChannels"`
	SampleRate     *float64 `json:"sampleRate"`
	Transport      *string  `json:"transport"`
}

type HardwarePeripherals struct {
	USBDevices   []HardwareUSBDevice   `json:"usbDevices"`
	AudioDevices []HardwareAudioDevice `json:"audioDevices"`
	Cameras      []string              `json:"cameras"`
	CardReaders  []string              `json:"cardReaders"`
}

type HardwareIdentity struct {
	SerialNumber     *string `json:"serialNumber"`
	HardwareUUID     *string `json:"hardwareUuid"`
	ProvisioningUDID *string `json:"provisioningUdid"`
}

type HardwareOverview struct {
	SampledAt   int64               `json:"sampledAt"`
	Machine     HardwareMachine     `json:"machine"`
	CPU         HardwareCPU         `json:"cpu"`
	Memory      HardwareMemory      `json:"memory"`
	Storage     HardwareStorage     `json:"storage"`
	Graphics    HardwareGraphics    `json:"graphics"`
	Network     HardwareNetwork     `json:"network"`
	Power       HardwarePower       `json:"power"`
	Peripherals HardwarePeripherals `json:"peripherals"`
	Identity    HardwareIdentity    `json:"identity"`
}

var (
	reNumber      = regexp.MustCompile(`-?\d+(?:\.\d+)?`)
	reKB          = regexp.MustCompile(`(?i)\bKB\b`)
	reMB          = regexp.MustCompile(`(?i)\bMB\b`)
	reGB          = regexp.MustCompile(`(?i)\bGB\b`)
	reTB          = regexp.MustCompile(`(?i)\bTB\b`)
	reResolution  = regexp.MustCompile(`(?i)\d+\s*x\s*\d+`)
	reRefreshRate = regexp.MustCompile(`(?i)@\s*([\d.]+)\s*Hz`)
	reProdVer     = regexp.MustCompile(`ProductVersion:\s*(\S+)`)
	reBuildVer    = regexp.MustCompile(`BuildVersion:\s*(\S+)`)
	reHTT         = regexp.MustCompile(`\bHTT\b`)
	reDfDarwin    = regexp.MustCompile(`^\S+\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+\S+\s+\S+\s+\d+%\s+(.+)$`)
	reFreqGHz     = regexp.MustCompile(`(?i)([\d.]+)\s*GHz`)
	reBootSec     = regexp.MustCompile(`sec = (\d+)`)
	reSwapTotal   = regexp.MustCompile(`total = ([\d.]+)M`)
	reSwapUsed    = regexp.MustCompile(`used = ([\d.]+)M`)

	rePrettyName  = regexp.MustCompile(`(?m)^PRETTY_NAME=(?:"([^"]+)"|(\S+))`)
	reCPUModel    = regexp.MustCompile(`(?m)^model name\s*:\s*(.+)$`)
	reArch        = regexp.MustCompile(`(?m)^Architecture:\s*(.+)$`)
	reCPUs        = regexp.MustCompile(`(?m)^CPU\(s\):\s*(\d+)`)
	reCoresSock   = regexp.MustCompile(`(?m)^Core\(s\) per socket:\s*(\d+)`)
	reSockets     = regexp.MustCompile(`(?m)^Socket\(s\):\s*(\d+)`)
	reThreadsCore = regexp.MustCompile(`(?m)^Thread\(s\) per core:\s*(\d+)`)
	reMaxMHz      = regexp.MustCompile(`(?m)^CPU max MHz:\s*([\d.]+)`)
	reCPUMHz      = regexp.MustCompile(`(?m)^cpu MHz\s*:\s*([\d.]+)`)
	reL2          = regexp.MustCompile(`(?m)^L2 cache:\s*(.+)$`)
	reL3          = regexp.MustCompile(`(?m)^L3 cache:\s*(.+)$`)
	reMeminfo     = regexp.MustCompile(`(?i)^([^:]+):\s+(\d+)\s*kB`)
	reLinuxDf     = regexp.MustCompile(`^(\S+)\s+(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+(.+)$`)
	reLsusb       = regexp.MustCompile(`(?i)^Bus\s+\d+\s+Device\s+\d+:\s+ID\s+([0-9a-f]{4}):([0-9a-f]{4})\s*(.*)$`)
)

func strPtr(s string) *string    { return &s }
func f64Ptr(v float64) *float64  { return &v }
func boolPtr(b bool) *bool       { return &b }

func asRecord(v any) map[string]any {
	if m, ok := v.(map[string]any); ok && m != nil {
		return m
	}
	return map[string]any{}
}

func asText(v any) *string {
	switch val := v.(type) {
	case []any:
		var parts []string
		for _, item := range val {
			if t := asText(item); t != nil {
				parts = append(parts, *t)
			}
		}
		if len(parts) == 0 {
			return nil
		}
		return strPtr(strings.Join(parts, ", "))
	case string:
		trimmed := strings.TrimSpace(val)
		if trimmed == "" || trimmed == "empty" || trimmed == "NULL" {
			return nil
		}
		return &trimmed
	default:
		return nil
	}
}

func asStatusText(v any) *string {
	s, ok := v.(string)
	if !ok {
		return nil
	}
	trimmed := strings.TrimSpace(s)
	if trimmed == "" || trimmed == "NULL" {
		return nil
	}
	return &trimmed
}

func asNumber(v any) *float64 {
	switch val := v.(type) {
	case float64:
		if !math.IsNaN(val) && !math.IsInf(val, 0) {
			return &val
		}
	case int:
		f := float64(val)
		return &f
	case int64:
		f := float64(val)
		return &f
	case string:
		cleaned := strings.ReplaceAll(val, ",", "")
		if m := reNumber.FindString(cleaned); m != "" {
			if f, err := strconv.ParseFloat(m, 64); err == nil && !math.IsNaN(f) && !math.IsInf(f, 0) {
				return &f
			}
		}
	}
	return nil
}

func asBytes(v any) *float64 {
	direct := asNumber(v)
	if direct == nil {
		return nil
	}
	val := *direct
	if s, ok := v.(string); ok {
		switch {
		case reKB.MatchString(s):
			val *= 1024
		case reMB.MatchString(s):
			val *= 1024 * 1024
		case reGB.MatchString(s):
			val *= 1024 * 1024 * 1024
		case reTB.MatchString(s):
			val *= 1024 * 1024 * 1024 * 1024
		}
	}
	return &val
}

func asTruth(v any) *bool {
	switch val := v.(type) {
	case bool:
		return &val
	case string:
		switch val {
		case "Yes", "yes", "TRUE":
			return boolPtr(true)
		case "No", "no", "FALSE":
			return boolPtr(false)
		}
	}
	return nil
}

func asList(v any) []map[string]any {
	arr, ok := v.([]any)
	if !ok {
		return nil
	}
	res := make([]map[string]any, 0, len(arr))
	for _, item := range arr {
		res = append(res, asRecord(item))
	}
	return res
}

func deepItems(values []map[string]any) []map[string]any {
	var found []map[string]any
	var visit func(map[string]any)
	visit = func(v map[string]any) {
		found = append(found, v)
		for _, child := range asList(v["_items"]) {
			visit(child)
		}
	}
	for _, v := range values {
		visit(v)
	}
	return found
}

func coalesceStr(a, b *string) *string {
	if a != nil {
		return a
	}
	return b
}

func coalesceNum(a, b *float64) *float64 {
	if a != nil {
		return a
	}
	return b
}

func parseResolution(v any) *string {
	t := asText(v)
	if t == nil {
		return nil
	}
	if m := reResolution.FindString(*t); m != "" {
		return &m
	}
	return nil
}

func parseRefreshRate(v any) *float64 {
	t := asText(v)
	if t == nil {
		return nil
	}
	if m := reRefreshRate.FindStringSubmatch(*t); len(m) == 2 {
		if f, err := strconv.ParseFloat(m[1], 64); err == nil {
			return &f
		}
	}
	return nil
}

func parseProfilerJSON(input any, sysctl map[string]string, swVers, df string) *HardwareOverview {
	data := asRecord(input)
	sec := func(k string) []map[string]any { return asList(data[k]) }

	var hw map[string]any
	if s := sec("SPHardwareDataType"); len(s) > 0 {
		hw = s[0]
	} else {
		hw = map[string]any{}
	}
	displays := sec("SPDisplaysDataType")
	memGroups := sec("SPMemoryDataType")
	storageEntries := sec("SPStorageDataType")

	var nvmeDevices []map[string]any
	for _, item := range deepItems(sec("SPNVMeDataType")) {
		if _, ok1 := item["device_model"]; ok1 {
			nvmeDevices = append(nvmeDevices, item)
		} else if _, ok2 := item["device_serial"]; ok2 {
			nvmeDevices = append(nvmeDevices, item)
		}
	}

	netEntries := sec("SPNetworkDataType")
	var wifiInfo map[string]any
	if s := sec("SPAirPortDataType"); len(s) > 0 {
		wifiInfo = asRecord(s[0]["spairport_airport_card_type"])
	} else {
		wifiInfo = map[string]any{}
	}
	var btCtrl map[string]any
	if s := sec("SPBluetoothDataType"); len(s) > 0 {
		btCtrl = asRecord(s[0]["controller_properties"])
	} else {
		btCtrl = map[string]any{}
	}
	powerEntries := sec("SPPowerDataType")
	powerRecord := map[string]any{}
	for _, item := range powerEntries {
		if ac, ok := item["AC Power"]; ok && ac != nil {
			powerRecord = asRecord(ac)
			break
		}
	}

	var version, build *string
	if m := reProdVer.FindStringSubmatch(swVers); len(m) == 2 {
		version = strPtr(m[1])
	}
	if m := reBuildVer.FindStringSubmatch(swVers); len(m) == 2 {
		build = strPtr(m[1])
	}
	arch := coalesceStr(asText(sysctl["hw.machine"]), strPtr(runtime.GOARCH))
	processor := asText(hw["cpu_type"])
	physCores := asNumber(sysctl["hw.physicalcpu"])
	logCores := asNumber(sysctl["hw.logicalcpu"])
	cpuFeatures := sysctl["machdep.cpu.features"]

	var displayRecords []map[string]any
	for _, gpu := range displays {
		displayRecords = append(displayRecords, asList(gpu["spdisplays_ndrvs"])...)
	}

	var memSlots []map[string]any
	for _, item := range deepItems(memGroups) {
		if _, ok1 := item["dimm_status"]; ok1 {
			memSlots = append(memSlots, item)
		} else if _, ok2 := item["dimm_size"]; ok2 {
			memSlots = append(memSlots, item)
		}
	}

	var usbDevices []map[string]any
	for _, item := range deepItems(sec("SPUSBDataType")) {
		if _, ok1 := item["product_id"]; ok1 {
			usbDevices = append(usbDevices, item)
		} else if _, ok2 := item["vendor_id"]; ok2 {
			usbDevices = append(usbDevices, item)
		}
	}

	var audioDevices []map[string]any
	for _, item := range deepItems(sec("SPAudioDataType")) {
		if _, ok := item["coreaudio_device_manufacturer"]; ok {
			audioDevices = append(audioDevices, item)
		}
	}

	type dfEntry struct{ total, used, available float64 }
	dfByMount := make(map[string]dfEntry)
	dfLines := strings.Split(df, "\n")
	for i := 1; i < len(dfLines); i++ {
		if m := reDfDarwin.FindStringSubmatch(strings.TrimSpace(dfLines[i])); len(m) == 5 {
			t, _ := strconv.ParseFloat(m[1], 64)
			u, _ := strconv.ParseFloat(m[2], 64)
			a, _ := strconv.ParseFloat(m[3], 64)
			dfByMount[m[4]] = dfEntry{total: t * 1024, used: u * 1024, available: a * 1024}
		}
	}

	volumes := make([]HardwareVolume, 0, len(storageEntries))
	for _, vol := range storageEntries {
		total := asNumber(vol["size_in_bytes"])
		avail := asNumber(vol["free_space_in_bytes"])
		var used *float64
		if total != nil && avail != nil {
			u := *total - *avail
			used = &u
		}
		mp := asText(vol["mount_point"])
		hv := HardwareVolume{
			Name:       asText(vol["_name"]),
			MountPoint: mp,
			FileSystem: asText(vol["file_system"]),
			Total:      total,
			Used:       used,
			Available:  avail,
			Writable:   asTruth(vol["writable"]),
		}
		if mp != nil {
			if d, ok := dfByMount[*mp]; ok {
				hv.Total = f64Ptr(d.total)
				hv.Used = f64Ptr(d.used)
				hv.Available = f64Ptr(d.available)
			}
		}
		volumes = append(volumes, hv)
	}

	interfaces := make([]HardwareNetworkInterface, 0, len(netEntries))
	for _, item := range netEntries {
		eth := asRecord(item["Ethernet"])
		ipv4Rec := asRecord(item["IPv4"])
		ipv6Rec := asRecord(item["IPv6"])

		ipv4List := []string{}
		if arr, ok := ipv4Rec["Addresses"].([]any); ok {
			for _, a := range arr {
				if t := asText(a); t != nil {
					ipv4List = append(ipv4List, *t)
				}
			}
		} else if arr, ok := item["ip_address"].([]any); ok {
			for _, a := range arr {
				if t := asText(a); t != nil {
					ipv4List = append(ipv4List, *t)
				}
			}
		}

		ipv6List := []string{}
		if arr, ok := ipv6Rec["Addresses"].([]any); ok {
			for _, a := range arr {
				if t := asText(a); t != nil {
					ipv6List = append(ipv6List, *t)
				}
			}
		}

		mediaOpts := asText(eth["MediaOptions"])
		mediaSub := asText(eth["MediaSubType"])
		status := mediaSub
		if mediaOpts != nil && strings.Contains(*mediaOpts, "full-duplex") {
			status = strPtr("已连接")
		}

		interfaces = append(interfaces, HardwareNetworkInterface{
			Name:       asText(item["interface"]),
			Type:       coalesceStr(asText(item["hardware"]), asText(item["type"])),
			MacAddress: asText(eth["MAC Address"]),
			IPv4:       ipv4List,
			IPv6:       ipv6List,
			Status:     status,
			Speed:      mediaSub,
			Duplex:     mediaOpts,
		})
	}

	gpuList := make([]HardwareGPU, 0, len(displays))
	for _, gpu := range displays {
		gpuList = append(gpuList, HardwareGPU{
			Model:     coalesceStr(asText(gpu["sppci_model"]), asText(gpu["_name"])),
			Vendor:    asText(gpu["spdisplays_vendor"]),
			DeviceID:  asText(gpu["spdisplays_device-id"]),
			Memory:    asBytes(gpu["spdisplays_vram"]),
			Bus:       asText(gpu["sppci_bus"]),
			PCIeWidth: asNumber(gpu["spdisplays_pcie_width"]),
			Cores:     nil,
		})
	}

	var battery *HardwareBattery
	batteryPresent := false
	for _, entry := range powerEntries {
		if rawBat, ok := entry["Battery"]; ok && rawBat != nil {
			batteryPresent = true
			bd := asRecord(rawBat)
			battery = &HardwareBattery{
				CycleCount:      asNumber(bd["cycle_count"]),
				Condition:       asText(bd["condition"]),
				HealthPercent:   asNumber(bd["health"]),
				MaximumCapacity: asBytes(bd["capacity"]),
				CurrentCapacity: asBytes(bd["charge"]),
				IsCharging:      asTruth(bd["charging"]),
			}
			break
		}
	}

	usbList := make([]HardwareUSBDevice, 0, len(usbDevices))
	for _, item := range usbDevices {
		usbList = append(usbList, HardwareUSBDevice{
			Name:         asText(item["_name"]),
			Vendor:       coalesceStr(asText(item["manufacturer"]), asText(item["vendor_id"])),
			ProductID:    asText(item["product_id"]),
			SerialNumber: asText(item["serial_num"]),
			Speed:        asText(item["device_speed"]),
			Power:        asText(item["bus_power_used"]),
		})
	}

	smartDevices := make([]HardwareStorageDevice, 0, len(nvmeDevices))
	for _, item := range nvmeDevices {
		model := coalesceStr(asText(item["device_model"]), asText(item["_name"]))
		var physDrive map[string]any
		if model != nil {
			for _, vol := range storageEntries {
				pd := asRecord(vol["physical_drive"])
				if dn := asText(pd["device_name"]); dn != nil && *dn == *model {
					physDrive = pd
					break
				}
			}
		}
		smartDevices = append(smartDevices, HardwareStorageDevice{
			Model:        model,
			Capacity:     coalesceNum(asBytes(item["size_in_bytes"]), asBytes(item["size"])),
			Trim:         asTruth(item["spnvme_trim_support"]),
			SerialNumber: asText(item["device_serial"]),
			MediaName:    coalesceStr(asText(physDrive["media_name"]), asText(item["_name"])),
			SmartStatus:  asText(item["smart_status"]),
		})
	}

	swap := sysctl["vm.swapusage"]
	cacheL2 := asText(hw["l2_cache_core"])
	if cacheL2 == nil {
		if b := asBytes(sysctl["hw.l2cachesize"]); b != nil {
			cacheL2 = strPtr(strconv.FormatFloat(*b, 'f', -1, 64))
		}
	}
	cacheL3 := asText(hw["l3_cache"])
	if cacheL3 == nil {
		if b := asBytes(sysctl["hw.l3cachesize"]); b != nil {
			cacheL3 = strPtr(strconv.FormatFloat(*b, 'f', -1, 64))
		}
	}

	freqText := asText(hw["current_processor_speed"])
	var freqMHz *float64
	if freqText != nil {
		if m := reFreqGHz.FindStringSubmatch(*freqText); len(m) == 2 {
			if f, err := strconv.ParseFloat(m[1], 64); err == nil {
				freqMHz = f64Ptr(f * 1000)
			}
		}
		if freqMHz == nil {
			freqMHz = asNumber(*freqText)
		}
	}

	var uptimeSec *float64
	if m := reBootSec.FindStringSubmatch(sysctl["kern.boottime"]); len(m) == 2 {
		if bootSec, err := strconv.ParseInt(m[1], 10, 64); err == nil {
			diff := float64(time.Now().Unix() - bootSec)
			if diff < 0 {
				diff = 0
			}
			uptimeSec = &diff
		}
	}

	var hyperThreading *bool
	if cpuFeatures != "" {
		hyperThreading = boolPtr(reHTT.MatchString(cpuFeatures))
	}

	var macOSVer *string
	if version != nil {
		macOSVer = strPtr("macOS " + *version)
	}

	brand := processor
	if b := strings.TrimSpace(sysctl["machdep.cpu.brand_string"]); b != "" {
		brand = &b
	}

	memTotal := coalesceNum(asBytes(hw["physical_memory"]), asNumber(sysctl["hw.memsize"]))
	var memType *string
	if len(memGroups) > 0 {
		memType = asText(memGroups[0]["global_name"])
	}
	var memSpeed *string
	slots := make([]HardwareMemorySlot, 0, len(memSlots))
	for _, slot := range memSlots {
		sp := asText(slot["dimm_speed"])
		if memSpeed == nil && sp != nil {
			memSpeed = sp
		}
		slots = append(slots, HardwareMemorySlot{
			Name:     asText(slot["_name"]),
			Capacity: asBytes(slot["dimm_size"]),
			Type:     asText(slot["dimm_type"]),
			Speed:    sp,
			Status:   asStatusText(slot["dimm_status"]),
		})
	}

	var swapTotal, swapUsed *float64
	if m := reSwapTotal.FindStringSubmatch(swap); len(m) == 2 {
		if f, err := strconv.ParseFloat(m[1], 64); err == nil {
			swapTotal = f64Ptr(f * 1024 * 1024)
		}
	}
	if m := reSwapUsed.FindStringSubmatch(swap); len(m) == 2 {
		if f, err := strconv.ParseFloat(m[1], 64); err == nil {
			swapUsed = f64Ptr(f * 1024 * 1024)
		}
	}

	displayList := make([]HardwareDisplay, 0, len(displayRecords))
	for _, d := range displayRecords {
		isMainVal := false
		if t := asText(d["spdisplays_main"]); t != nil && *t == "spdisplays_yes" {
			isMainVal = true
		}
		displayList = append(displayList, HardwareDisplay{
			Name:          asText(d["_name"]),
			Resolution:    parseResolution(d["spdisplays_resolution"]),
			RefreshRateHz: parseRefreshRate(d["spdisplays_resolution"]),
			SizeInches:    nil,
			Connection:    nil,
			IsMain:        &isMainVal,
		})
	}

	powerSettings := make([]string, 0, len(powerRecord))
	for k, v := range powerRecord {
		powerSettings = append(powerSettings, fmt.Sprintf("%s: %v", k, v))
	}

	audioList := make([]HardwareAudioDevice, 0, len(audioDevices))
	for _, item := range audioDevices {
		audioList = append(audioList, HardwareAudioDevice{
			Name:           asText(item["_name"]),
			Vendor:         asText(item["coreaudio_device_manufacturer"]),
			OutputChannels: asNumber(item["coreaudio_device_output"]),
			SampleRate:     asNumber(item["coreaudio_device_srate"]),
			Transport:      asText(item["coreaudio_device_transport"]),
		})
	}

	cameras := []string{}
	for _, item := range deepItems(sec("SPCameraDataType")) {
		if t := asText(item["_name"]); t != nil {
			cameras = append(cameras, *t)
		}
	}
	cardReaders := []string{}
	for _, item := range deepItems(sec("SPCardReaderDataType")) {
		if t := asText(item["_name"]); t != nil {
			cardReaders = append(cardReaders, *t)
		}
	}

	return &HardwareOverview{
		SampledAt: time.Now().UnixMilli(),
		Machine: HardwareMachine{
			ModelName:       asText(hw["machine_name"]),
			ModelIdentifier: asText(hw["machine_model"]),
			ProcessorName:   processor,
			ProcessorSpeed:  freqText,
			PhysicalCores:   physCores,
			LogicalCores:    logCores,
			L2Cache:         cacheL2,
			L3Cache:         cacheL3,
			HyperThreading:  hyperThreading,
			MemoryTotal:     memTotal,
			FirmwareVersion: asText(hw["boot_rom_version"]),
			OSLoaderVersion: asText(hw["os_loader_version"]),
			UptimeSeconds:   uptimeSec,
			MacOSVersion:    macOSVer,
			Build:           build,
			Architecture:    arch,
		},
		CPU: HardwareCPU{
			Brand:          brand,
			PhysicalCores:  physCores,
			LogicalCores:   logCores,
			Architecture:   arch,
			FrequencyMHz:   freqMHz,
			L2CachePerCore: cacheL2,
			L3Cache:        cacheL3,
		},
		Memory: HardwareMemory{
			Total:     memTotal,
			Type:      memType,
			Speed:     memSpeed,
			Slots:     slots,
			SwapTotal: swapTotal,
			SwapUsed:  swapUsed,
		},
		Storage: HardwareStorage{
			Volumes: volumes,
			Devices: smartDevices,
		},
		Graphics: HardwareGraphics{
			GPUs:     gpuList,
			Displays: displayList,
		},
		Network: HardwareNetwork{
			Interfaces: interfaces,
			Wifi: HardwareWifi{
				Chipset: asText(wifiInfo["Card Type"]),
			},
			Bluetooth: HardwareBluetooth{
				Chipset:  asText(btCtrl["controller_chipset"]),
				Status:   asText(btCtrl["controller_state"]),
				Firmware: asText(btCtrl["controller_firmwareVersion"]),
				Address:  asText(btCtrl["controller_address"]),
			},
		},
		Power: HardwarePower{
			HasBattery: &batteryPresent,
			Battery:    battery,
			Adapter: HardwarePowerAdapter{
				Wattage:   nil,
				Connected: asTruth(powerRecord["Current Power Source"]),
			},
			Settings: powerSettings,
		},
		Peripherals: HardwarePeripherals{
			USBDevices:   usbList,
			AudioDevices: audioList,
			Cameras:      cameras,
			CardReaders:  cardReaders,
		},
		Identity: HardwareIdentity{
			SerialNumber:     asText(hw["serial_number"]),
			HardwareUUID:     asText(hw["platform_UUID"]),
			ProvisioningUDID: asText(hw["provisioning_UDID"]),
		},
	}
}

func readQuiet(p string) string {
	raw, err := os.ReadFile(p)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(raw))
}

func collectLinuxHardware(ctx context.Context) (*HardwareOverview, error) {
	osRelease := readQuiet("/etc/os-release")
	cpuinfo := readQuiet("/proc/cpuinfo")
	meminfo := readQuiet("/proc/meminfo")
	productName := readQuiet("/sys/class/dmi/id/product_name")
	boardName := readQuiet("/sys/class/dmi/id/board_name")
	biosVersion := readQuiet("/sys/class/dmi/id/bios_version")
	productUUID := readQuiet("/sys/class/dmi/id/product_uuid")
	productSerial := readQuiet("/sys/class/dmi/id/product_serial")

	var lscpuOut, lsblkOut, dfOut, lsusbOut string
	var wg sync.WaitGroup
	wg.Add(4)
	go func() { defer wg.Done(); r, _ := cli.Run(ctx, 10*time.Second, "lscpu"); lscpuOut = r.Stdout }()
	go func() {
		defer wg.Done()
		r, _ := cli.Run(ctx, 10*time.Second, "lsblk", "-J", "-b", "-o", "NAME,MODEL,SIZE,SERIAL,TRAN,ROTA,MOUNTPOINT,FSTYPE")
		lsblkOut = r.Stdout
	}()
	go func() { defer wg.Done(); r, _ := cli.Run(ctx, 10*time.Second, "df", "-kPT"); dfOut = r.Stdout }()
	go func() { defer wg.Done(); r, _ := cli.Run(ctx, 10*time.Second, "lsusb"); lsusbOut = r.Stdout }()
	wg.Wait()

	osPretty := "Linux"
	if m := rePrettyName.FindStringSubmatch(osRelease); len(m) >= 3 {
		if m[1] != "" {
			osPretty = m[1]
		} else if m[2] != "" {
			osPretty = m[2]
		}
	}
	var cpuModel *string
	if m := reCPUModel.FindStringSubmatch(cpuinfo); len(m) == 2 {
		if v := strings.TrimSpace(m[1]); v != "" {
			cpuModel = &v
		}
	}
	arch := runtime.GOARCH
	if m := reArch.FindStringSubmatch(lscpuOut); len(m) == 2 {
		if v := strings.TrimSpace(m[1]); v != "" {
			arch = v
		}
	}
	logicalCores := asNumber(match1(reCPUs, lscpuOut))
	if logicalCores == nil {
		logicalCores = f64Ptr(float64(runtime.NumCPU()))
	}
	coresPerSocket := asNumber(match1(reCoresSock, lscpuOut))
	sockets := asNumber(match1(reSockets, lscpuOut))
	sockVal := 1.0
	if sockets != nil {
		sockVal = *sockets
	}
	physicalCores := logicalCores
	if coresPerSocket != nil {
		physicalCores = f64Ptr(*coresPerSocket * sockVal)
	}
	threadsPerCore := asNumber(match1(reThreadsCore, lscpuOut))
	var hyperThreading *bool
	if threadsPerCore != nil {
		hyperThreading = boolPtr(*threadsPerCore > 1)
	}
	freqMHz := coalesceNum(asNumber(match1(reMaxMHz, lscpuOut)), asNumber(match1(reCPUMHz, cpuinfo)))
	var procSpeed *string
	if freqMHz != nil {
		procSpeed = strPtr(fmt.Sprintf("%.2f GHz", *freqMHz/1000))
	}
	l2Cache := strPtrOrNil(match1(reL2, lscpuOut))
	l3Cache := strPtrOrNil(match1(reL3, lscpuOut))

	memMap := make(map[string]float64)
	for _, line := range strings.Split(meminfo, "\n") {
		if m := reMeminfo.FindStringSubmatch(line); len(m) == 3 {
			v, _ := strconv.ParseFloat(m[2], 64)
			memMap[m[1]] = v * 1024
		}
	}
	memTotal := memMap["MemTotal"]
	swapTotal := memMap["SwapTotal"]
	swapFree := memMap["SwapFree"]

	skippedFS := map[string]bool{
		"devtmpfs": true, "tmpfs": true, "squashfs": true, "overlay": true,
		"efivarfs": true, "proc": true, "sysfs": true,
	}
	volumes := []HardwareVolume{}
	dfLines := strings.Split(dfOut, "\n")
	for i := 1; i < len(dfLines); i++ {
		m := reLinuxDf.FindStringSubmatch(strings.TrimSpace(dfLines[i]))
		if len(m) != 7 {
			continue
		}
		fsType := m[2]
		mp := strings.TrimSpace(m[6])
		if skippedFS[fsType] || strings.HasPrefix(mp, "/run/") {
			continue
		}
		name := filepath.Base(mp)
		if mp == "/" {
			name = "系统盘"
		} else if name == "" {
			name = mp
		}
		t, _ := strconv.ParseFloat(m[3], 64)
		u, _ := strconv.ParseFloat(m[4], 64)
		a, _ := strconv.ParseFloat(m[5], 64)
		volumes = append(volumes, HardwareVolume{
			Name:       strPtr(name),
			MountPoint: strPtr(mp),
			FileSystem: strPtr(fsType),
			Total:      f64Ptr(t * 1024),
			Used:       f64Ptr(u * 1024),
			Available:  f64Ptr(a * 1024),
			Writable:   boolPtr(true),
		})
	}

	devices := []HardwareStorageDevice{}
	var lsblkParsed struct {
		Blockdevices []struct {
			Name   string `json:"name"`
			Model  string `json:"model"`
			Size   any    `json:"size"`
			Serial string `json:"serial"`
			Tran   string `json:"tran"`
			Rota   *bool  `json:"rota"`
		} `json:"blockdevices"`
	}
	if json.Unmarshal([]byte(lsblkOut), &lsblkParsed) == nil {
		for _, dev := range lsblkParsed.Blockdevices {
			if dev.Name == "" || strings.HasPrefix(dev.Name, "loop") {
				continue
			}
			model := strings.TrimSpace(dev.Model)
			if model == "" {
				model = dev.Name
			}
			var trim *bool
			if dev.Rota != nil && !*dev.Rota {
				trim = boolPtr(true)
			}
			mediaName := dev.Name
			if dev.Tran != "" {
				mediaName = fmt.Sprintf("%s (%s)", dev.Name, dev.Tran)
			}
			devices = append(devices, HardwareStorageDevice{
				Model:        strPtr(model),
				Capacity:     asNumber(dev.Size),
				Trim:         trim,
				SerialNumber: strPtrOrNil(strings.TrimSpace(dev.Serial)),
				MediaName:    strPtr(mediaName),
				SmartStatus:  nil,
			})
		}
	}

	interfaces := []HardwareNetworkInterface{}
	if ifaces, err := net.Interfaces(); err == nil {
		for _, iface := range ifaces {
			if iface.Name == "lo" {
				continue
			}
			ipv4s := []string{}
			ipv6s := []string{}
			if addrs, err := iface.Addrs(); err == nil {
				for _, a := range addrs {
					if ipNet, ok := a.(*net.IPNet); ok {
						if ipNet.IP.To4() != nil {
							ipv4s = append(ipv4s, ipNet.IP.String())
						} else {
							ipv6s = append(ipv6s, ipNet.IP.String())
						}
					}
				}
			}
			operstate := readQuiet("/sys/class/net/" + iface.Name + "/operstate")
			speedRaw := readQuiet("/sys/class/net/" + iface.Name + "/speed")
			duplexRaw := readQuiet("/sys/class/net/" + iface.Name + "/duplex")
			macRaw := readQuiet("/sys/class/net/" + iface.Name + "/address")
			if macRaw == "" && len(iface.HardwareAddr) > 0 {
				macRaw = iface.HardwareAddr.String()
			}
			ifType := "Ethernet"
			if _, err := os.Stat("/sys/class/net/" + iface.Name + "/bridge"); err == nil {
				ifType = "Bridge"
			}
			var status *string
			if operstate == "up" {
				status = strPtr("已连接")
			} else if operstate != "" {
				status = strPtr(operstate)
			}
			var speed *string
			if sp, err := strconv.Atoi(speedRaw); err == nil && sp > 0 {
				speed = strPtr(fmt.Sprintf("%d Mbps", sp))
			}
			interfaces = append(interfaces, HardwareNetworkInterface{
				Name:       strPtr(iface.Name),
				Type:       strPtr(ifType),
				MacAddress: strPtrOrNil(macRaw),
				IPv4:       ipv4s,
				IPv6:       ipv6s,
				Status:     status,
				Speed:      speed,
				Duplex:     strPtrOrNil(duplexRaw),
			})
		}
	}

	usbDevices := []HardwareUSBDevice{}
	for _, line := range strings.Split(lsusbOut, "\n") {
		if m := reLsusb.FindStringSubmatch(strings.TrimSpace(line)); len(m) == 4 {
			name := strings.TrimSpace(m[3])
			if name == "" {
				name = m[1] + ":" + m[2]
			}
			usbDevices = append(usbDevices, HardwareUSBDevice{
				Name:      strPtr(name),
				Vendor:    strPtr(m[1]),
				ProductID: strPtr(m[2]),
			})
		}
	}

	hostname, _ := os.Hostname()
	modelName := productName
	if modelName == "" {
		modelName = boardName
	}
	if modelName == "" {
		modelName = hostname
	}
	modelID := boardName
	if modelID == "" {
		modelID = arch
	}
	var uptimeSec float64
	if raw := readQuiet("/proc/uptime"); raw != "" {
		if f := strings.Fields(raw); len(f) > 0 {
			uptimeSec, _ = strconv.ParseFloat(f[0], 64)
			uptimeSec = math.Round(uptimeSec)
		}
	}
	kernelRel := readQuiet("/proc/sys/kernel/osrelease")

	return &HardwareOverview{
		SampledAt: time.Now().UnixMilli(),
		Machine: HardwareMachine{
			ModelName:       strPtr(modelName),
			ModelIdentifier: strPtr(modelID),
			ProcessorName:   cpuModel,
			ProcessorSpeed:  procSpeed,
			PhysicalCores:   physicalCores,
			LogicalCores:    logicalCores,
			L2Cache:         l2Cache,
			L3Cache:         l3Cache,
			HyperThreading:  hyperThreading,
			MemoryTotal:     f64Ptr(memTotal),
			FirmwareVersion: strPtrOrNil(biosVersion),
			OSLoaderVersion: strPtrOrNil(kernelRel),
			UptimeSeconds:   f64Ptr(uptimeSec),
			MacOSVersion:    strPtr(osPretty),
			Build:           strPtrOrNil(kernelRel),
			Architecture:    strPtr(arch),
		},
		CPU: HardwareCPU{
			Brand:          cpuModel,
			PhysicalCores:  physicalCores,
			LogicalCores:   logicalCores,
			Architecture:   strPtr(arch),
			FrequencyMHz:   freqMHz,
			L2CachePerCore: l2Cache,
			L3Cache:        l3Cache,
		},
		Memory: HardwareMemory{
			Total:     f64Ptr(memTotal),
			Slots:     []HardwareMemorySlot{},
			SwapTotal: f64Ptr(swapTotal),
			SwapUsed:  f64Ptr(math.Max(0, swapTotal-swapFree)),
		},
		Storage: HardwareStorage{
			Volumes: volumes,
			Devices: devices,
		},
		Graphics: HardwareGraphics{
			GPUs:     []HardwareGPU{},
			Displays: []HardwareDisplay{},
		},
		Network: HardwareNetwork{
			Interfaces: interfaces,
		},
		Power: HardwarePower{
			HasBattery: boolPtr(false),
			Battery:    nil,
			Settings:   []string{},
		},
		Peripherals: HardwarePeripherals{
			USBDevices:   usbDevices,
			AudioDevices: []HardwareAudioDevice{},
			Cameras:      []string{},
			CardReaders:  []string{},
		},
		Identity: HardwareIdentity{
			SerialNumber: strPtrOrNil(productSerial),
			HardwareUUID: strPtrOrNil(productUUID),
		},
	}, nil
}

func match1(re *regexp.Regexp, text string) string {
	if m := re.FindStringSubmatch(text); len(m) >= 2 {
		return strings.TrimSpace(m[1])
	}
	return ""
}

func strPtrOrNil(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func collectDarwinHardware(ctx context.Context) (*HardwareOverview, error) {
	sysctlKeys := []string{
		"hw.machine",
		"hw.model",
		"hw.physicalcpu",
		"hw.logicalcpu",
		"hw.memsize",
		"hw.l2cachesize",
		"hw.l3cachesize",
		"kern.boottime",
		"vm.swapusage",
		"machdep.cpu.brand_string",
		"machdep.cpu.features",
	}

	var profilerText, swVers, dfOut string
	var profilerErr error
	sysctlMap := make(map[string]string, len(sysctlKeys))
	var sysctlMu sync.Mutex

	var wg sync.WaitGroup
	wg.Add(3 + len(sysctlKeys))
	go func() {
		defer wg.Done()
		args := append([]string{"-json"}, profilerDataTypes...)
		r, err := cli.Run(ctx, 15*time.Second, "/usr/sbin/system_profiler", args...)
		profilerText, profilerErr = r.Stdout, err
	}()
	go func() {
		defer wg.Done()
		if r, err := cli.Run(ctx, 5*time.Second, "/usr/bin/sw_vers"); err == nil {
			swVers = r.Stdout
		}
	}()
	go func() {
		defer wg.Done()
		if r, err := cli.Run(ctx, 10*time.Second, "/bin/df", "-k"); err == nil {
			dfOut = r.Stdout
		}
	}()
	for _, key := range sysctlKeys {
		k := key
		go func() {
			defer wg.Done()
			val := ""
			if r, err := cli.Run(ctx, 5*time.Second, "/usr/sbin/sysctl", "-n", k); err == nil {
				val = r.Stdout
			}
			sysctlMu.Lock()
			sysctlMap[k] = val
			sysctlMu.Unlock()
		}()
	}
	wg.Wait()
	if profilerErr != nil {
		return nil, profilerErr
	}

	var parsed any
	if err := json.Unmarshal([]byte(profilerText), &parsed); err != nil {
		parsed = map[string]any{}
	}
	return parseProfilerJSON(parsed, sysctlMap, swVers, dfOut), nil
}

type inflightCall struct {
	done chan struct{}
	val  *HardwareOverview
	err  error
}

var (
	hwMu       sync.Mutex
	hwCached   *HardwareOverview
	hwExpires  time.Time
	hwInflight *inflightCall
)

// CollectHardwareOverview collects and caches hardware overview for 5 minutes with singleflight deduplication.
func CollectHardwareOverview(ctx context.Context) (*HardwareOverview, error) {
	hwMu.Lock()
	if hwCached != nil && time.Now().Before(hwExpires) {
		val := hwCached
		hwMu.Unlock()
		return val, nil
	}
	if hwInflight != nil {
		call := hwInflight
		hwMu.Unlock()
		select {
		case <-call.done:
			return call.val, call.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &inflightCall{done: make(chan struct{})}
	hwInflight = call
	hwMu.Unlock()

	var val *HardwareOverview
	var err error
	if runtime.GOOS == "linux" {
		val, err = collectLinuxHardware(context.Background())
	} else {
		val, err = collectDarwinHardware(context.Background())
	}

	hwMu.Lock()
	call.val = val
	call.err = err
	if err == nil && val != nil {
		hwCached = val
		hwExpires = time.Now().Add(cacheTTL)
	}
	hwInflight = nil
	close(call.done)
	hwMu.Unlock()

	return val, err
}

// RegisterRoutes mounts GET /api/hardware/overview.
func RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/hardware/overview", func(w http.ResponseWriter, r *http.Request) {
		overview, err := CollectHardwareOverview(r.Context())
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, overview)
	})
}
