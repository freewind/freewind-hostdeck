import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  LinuxQqClipboardBodySchema,
  LinuxQqCreateBodySchema,
  LinuxQqInputBodySchema,
  LinuxQqInstanceNameSchema,
} from "@shared/api-contract"
import { buildLinuxQqVncWsUrl, setActiveHostId } from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { LinuxQqStore } from "./store"

const tempDirs: string[] = []

const createTempDb = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-linux-qq-test-"))
  tempDirs.push(dir)
  return path.join(dir, "settings.db")
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("LinuxQqStore", () => {
  it("supports upsert, read, list and delete for instance metadata", () => {
    const store = new LinuxQqStore(createTempDb())
    expect(store.getMeta("linux-qq-1").displayName).toBe("")

    const saved = store.upsertMeta("linux-qq-1", {
      displayName: "测试小号",
      aiPersonaId: "persona-1",
      aiProviderId: "openai",
      aiModelId: "gpt-4o-mini",
      aiThinkingLevel: "low",
      notes: "先不登录",
    })
    expect(saved.displayName).toBe("测试小号")
    expect(saved.aiPersonaId).toBe("persona-1")
    expect(store.getAllMeta().get("linux-qq-1")?.notes).toBe("先不登录")

    store.deleteMeta("linux-qq-1")
    expect(store.getMeta("linux-qq-1").displayName).toBe("")
    expect(store.getAllMeta().size).toBe(0)
  })
})

describe("linux-qq schemas", () => {
  it("validates instance names and rejects path traversal or shell chars", () => {
    expect(LinuxQqInstanceNameSchema.safeParse("linux-qq-1").success).toBe(true)
    expect(LinuxQqInstanceNameSchema.safeParse("../etc").success).toBe(false)
    expect(LinuxQqInstanceNameSchema.safeParse("a;rm -rf /").success).toBe(
      false
    )
  })

  it("applies lightweight defaults when creating a container", () => {
    const parsed = LinuxQqCreateBodySchema.parse({})
    expect(parsed).toMatchInlineSnapshot(`
      {
        "autoStart": true,
        "cpus": 1,
        "depth": 16,
        "displayName": "",
        "geometry": "1024x768",
        "maxOldSpaceMb": 256,
        "memoryLimitMb": 768,
        "proxyUrl": "",
        "restartPolicy": "unless-stopped",
        "shmSizeMb": 128,
      }
    `)
  })

  it("validates clipboard and input payloads", () => {
    expect(
      LinuxQqClipboardBodySchema.parse({
        kind: "text",
        text: "你好",
        mode: "paste",
      })
    ).toEqual({ kind: "text", text: "你好", mode: "paste" })

    expect(
      LinuxQqInputBodySchema.parse({
        action: "click",
        x: 120,
        y: 240,
      })
    ).toEqual({ action: "click", x: 120, y: 240, button: 1, double: false })

    expect(
      LinuxQqCreateBodySchema.safeParse({ proxyUrl: "ftp://bad" }).success
    ).toBe(false)
  })

  it("builds local and remote-proxied WebSocket URLs based on activeHostId", () => {
    vi.stubGlobal("window", {
      location: { protocol: "http:", host: "192.168.1.59:51510" },
    })
    try {
      setActiveHostId(LOCAL_HOST_ID)
      expect(buildLinuxQqVncWsUrl("linux-qq-1")).toBe(
        "ws://192.168.1.59:51510/api/linux-qq/instances/linux-qq-1/vnc-ws"
      )

      setActiveHostId("e3-uuid")
      expect(buildLinuxQqVncWsUrl("linux-qq-1")).toBe(
        "ws://192.168.1.59:51510/api/hosts/e3-uuid/proxy/api/linux-qq/instances/linux-qq-1/vnc-ws"
      )
    } finally {
      setActiveHostId(LOCAL_HOST_ID)
      vi.unstubAllGlobals()
    }
  })
})
