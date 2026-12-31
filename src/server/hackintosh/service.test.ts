import { describe, expect, it } from "vitest"
import { parseHackintoshProfilerJson } from "./service"

describe("parseHackintoshProfilerJson", () => {
  it("解析 system_profiler -json 的 Wi-Fi、蓝牙与音频设备信息", () => {
    const raw = JSON.stringify({
      SPAirPortDataType: [
        {
          spairport_airport_interfaces: [
            {
              _name: "en1",
              spairport_wireless_card_type:
                "spairport_wireless_card_type_third_party",
              spairport_wireless_firmware_version:
                "RTL8852CE (AirPort_RTW89 0.8.5)",
              spairport_status_information: "spairport_status_connected",
              spairport_current_network_information: {
                spairport_network_phymode: "802.11ax",
                spairport_network_channel: "36 (5GHz, 80MHz)",
                spairport_network_rate: 1200,
                spairport_signal_noise: "-52 dBm / -91 dBm",
              },
            },
          ],
        },
      ],
      SPBluetoothDataType: [
        {
          controller_properties: {
            controller_state: "attrib_on",
            controller_chipset: "THIRD_PARTY_DONGLE",
            controller_firmwareVersion: "v29221 c1037",
            controller_transport: "USB",
            controller_address: "AA:BB:CC:DD:EE:FF",
          },
        },
      ],
      SPAudioDataType: [
        {
          _items: [
            {
              _name: "DELL U2723QX",
              coreaudio_device_transport: "coreaudio_device_type_hdmi",
            },
            {
              _name: "Built-in Output",
              coreaudio_device_transport: "coreaudio_device_type_builtin",
              coreaudio_default_audio_output_device: "spaudio_yes",
            },
            {
              _name: "Built-in Input",
              coreaudio_device_transport: "coreaudio_device_type_builtin",
              coreaudio_default_audio_input_device: "spaudio_yes",
            },
          ],
        },
      ],
    })

    const parsed = parseHackintoshProfilerJson(raw)
    expect(parsed.wifi).toEqual({
      interfaceName: "en1",
      cardType: "Third-Party Wireless Card",
      firmware: "RTL8852CE (AirPort_RTW89 0.8.5)",
      status: "Connected",
      phyMode: "802.11ax",
      channel: "36 (5GHz, 80MHz)",
      transmitRate: "1200 Mbps",
      signalNoise: "-52 dBm / -91 dBm",
    })
    expect(parsed.bluetooth).toEqual({
      state: "On",
      chipset: "THIRD_PARTY_DONGLE",
      firmware: "v29221 c1037",
      transport: "USB",
      address: "AA:BB:CC:DD:EE:FF",
    })
    expect(parsed.audio).toEqual({
      defaultOutput: "Built-in Output",
      defaultInput: "Built-in Input",
      hasBuiltInOutput: true,
      hasHdmiOutput: true,
      devices: [
        {
          name: "DELL U2723QX",
          transport: "HDMI",
          isDefaultOutput: false,
          isDefaultInput: false,
        },
        {
          name: "Built-in Output",
          transport: "Built-in",
          isDefaultOutput: true,
          isDefaultInput: false,
        },
        {
          name: "Built-in Input",
          transport: "Built-in",
          isDefaultOutput: false,
          isDefaultInput: true,
        },
      ],
    })
  })
})
