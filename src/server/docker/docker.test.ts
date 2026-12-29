import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { DockerContainer } from "@shared/api-contract"
import { describe, expect, it, vi } from "vitest"
import {
  mergeContainers,
  parseContainerSizes,
  parseContainerStats,
  parseInspectedContainers,
  parseRestartPolicy,
} from "./cli"
import { DockerMetaStore } from "./meta-store"
import {
  type DockerActionCli,
  DockerActionPayloadSchema,
  ensureNapcatOnebotTemplate,
  runDockerActionTask,
} from "./task"

const makeContainer = (
  overrides: Partial<DockerContainer> = {}
): DockerContainer => ({
  id: "abc123def456",
  name: "napcat-1",
  displayName: null,
  image: "mlikiowa/napcat-docker:v4.18.42",
  command: "",
  state: "running",
  status: "Up 1 hour",
  createdAt: 0,
  startedAt: null,
  ports: [],
  mounts: [],
  restartPolicy: "no",
  cpuPercent: null,
  memoryUsage: null,
  diskSize: null,
  ...overrides,
})

describe("parseRestartPolicy", () => {
  it("识别合法的 Docker 重启策略并把空值或未知值归为 no", () => {
    expect(parseRestartPolicy("always")).toBe("always")
    expect(parseRestartPolicy("unless-stopped")).toBe("unless-stopped")
    expect(parseRestartPolicy("on-failure")).toBe("on-failure")
    expect(parseRestartPolicy("no")).toBe("no")
    expect(parseRestartPolicy("")).toBe("no")
    expect(parseRestartPolicy(undefined)).toBe("no")
    expect(parseRestartPolicy("invalid-policy")).toBe("no")
  })
})

describe("parseInspectedContainers 与 mergeContainers", () => {
  it("从 HostConfig.RestartPolicy.Name 提取容器自启策略", () => {
    const raw = JSON.stringify([
      {
        Id: "abc123def456",
        Name: "/napcat-1",
        Config: { Image: "mlikiowa/napcat-docker:v4.18.42", Cmd: [] },
        State: { Status: "running", StartedAt: "2026-12-29T04:57:57Z" },
        Created: "2026-12-28T16:03:20Z",
        HostConfig: { RestartPolicy: { Name: "unless-stopped" } },
        NetworkSettings: { Ports: {} },
        Mounts: [],
      },
    ])
    const inspected = parseInspectedContainers(raw)
    expect(inspected).toHaveLength(1)
    expect(inspected[0]?.restartPolicy).toBe("unless-stopped")

    const merged = mergeContainers(inspected, [])
    expect(merged[0]?.restartPolicy).toBe("unless-stopped")
    expect(merged[0]?.cpuPercent).toBeNull()
    expect(merged[0]?.memoryUsage).toBeNull()
    expect(merged[0]?.diskSize).toBeNull()
  })

  it("解析 docker stats 与 ps -s 并合并 CPU/内存/可写层磁盘", () => {
    const stats = parseContainerStats(
      JSON.stringify({
        ID: "abc123",
        Name: "napcat-1",
        CPUPerc: "1.60%",
        MemUsage: "186MiB / 1.92GiB",
      })
    )
    const sizes = parseContainerSizes(
      JSON.stringify({
        ID: "abc123",
        Names: "napcat-1",
        Size: "155MB (virtual 1.71GB)",
      })
    )
    const inspected = parseInspectedContainers(
      JSON.stringify([
        {
          Id: "abc123def456",
          Name: "/napcat-1",
          Config: { Image: "mlikiowa/napcat-docker:v4.18.42", Cmd: [] },
          State: { Status: "running", StartedAt: "2026-12-29T04:57:57Z" },
          Created: "2026-12-28T16:03:20Z",
          HostConfig: { RestartPolicy: { Name: "unless-stopped" } },
          NetworkSettings: { Ports: {} },
          Mounts: [],
        },
      ])
    )
    const merged = mergeContainers(inspected, [], stats, sizes)
    expect(merged[0]?.cpuPercent).toBe("1.60%")
    expect(merged[0]?.memoryUsage).toBe("186MiB / 1.92GiB")
    expect(merged[0]?.diskSize).toBe("155MB")
  })
})

describe("containerUpdateRestartPolicy 任务", () => {
  it("拒绝非法重启策略和多余字段", () => {
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "containerUpdateRestartPolicy",
        containerId: "napcat-1",
        restartPolicy: "unless-stopped",
      }).success
    ).toBe(true)
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "containerUpdateRestartPolicy",
        containerId: "napcat-1",
        restartPolicy: "forever",
      }).success
    ).toBe(false)
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "containerUpdateRestartPolicy",
        containerId: "napcat-1",
        restartPolicy: "always",
        extra: "nope",
      }).success
    ).toBe(false)
  })

  it("更新后重新 inspect 核实策略确实生效", async () => {
    const updateContainerRestartPolicy = vi.fn().mockResolvedValue(undefined)
    const inspectContainer = vi
      .fn()
      .mockResolvedValue(makeContainer({ restartPolicy: "unless-stopped" }))

    const cli = {
      updateContainerRestartPolicy,
      inspectContainer,
    } as unknown as DockerActionCli

    const outcome = await runDockerActionTask({
      payload: {
        action: "containerUpdateRestartPolicy",
        containerId: "napcat-1",
        restartPolicy: "unless-stopped",
      },
      report: () => {},
      cli,
    })

    expect(updateContainerRestartPolicy).toHaveBeenCalledWith(
      "napcat-1",
      "unless-stopped"
    )
    expect(inspectContainer).toHaveBeenCalledWith("napcat-1")
    expect(outcome.message).toBe("已将 napcat-1 重启策略更新为 unless-stopped")
  })

  it("inspect 显示策略未生效时如实报错", async () => {
    const cli = {
      updateContainerRestartPolicy: vi.fn().mockResolvedValue(undefined),
      inspectContainer: vi
        .fn()
        .mockResolvedValue(makeContainer({ restartPolicy: "no" })),
    } as unknown as DockerActionCli

    await expect(
      runDockerActionTask({
        payload: {
          action: "containerUpdateRestartPolicy",
          containerId: "napcat-1",
          restartPolicy: "unless-stopped",
        },
        report: () => {},
        cli,
      })
    ).rejects.toThrow("当前策略仍为 no，修改未生效")
  })
})

describe("DockerMetaStore", () => {
  it("按容器名保存、覆盖并清空显示名", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-docker-meta-"))
    try {
      const store = new DockerMetaStore(path.join(dir, "settings.sqlite3"))
      expect(store.listDisplayNames().size).toBe(0)

      expect(store.setDisplayName("napcat-1", "  QQ 机器人 · 晚风  ")).toEqual({
        containerName: "napcat-1",
        displayName: "QQ 机器人 · 晚风",
      })
      expect(store.listDisplayNames().get("napcat-1")).toBe("QQ 机器人 · 晚风")

      expect(store.setDisplayName("napcat-1", "晚风主号")).toEqual({
        containerName: "napcat-1",
        displayName: "晚风主号",
      })
      expect(store.listDisplayNames().get("napcat-1")).toBe("晚风主号")

      expect(store.setDisplayName("napcat-1", "   ")).toEqual({
        containerName: "napcat-1",
        displayName: null,
      })
      expect(store.listDisplayNames().size).toBe(0)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("containerCreate 显示名持久化", () => {
  it("创建并核实成功后，按实际容器名写入裁剪后的显示名", async () => {
    const dir = fs.mkdtempSync(
      path.join(os.tmpdir(), "hostdeck-docker-create-")
    )
    try {
      const store = new DockerMetaStore(path.join(dir, "settings.sqlite3"))
      const cli = {
        createContainer: vi.fn().mockResolvedValue("cid-123"),
        inspectContainer: vi
          .fn()
          .mockResolvedValue(
            makeContainer({ id: "cid-123", name: "napcat-random" })
          ),
      } as unknown as DockerActionCli

      const outcome = await runDockerActionTask({
        payload: {
          action: "containerCreate",
          container: {
            image: "nginx:latest",
            displayName: "  糖有点多 3536087600  ",
          },
        },
        report: () => {},
        cli,
        metaStore: store,
      })

      expect(outcome.result.name).toBe("napcat-random")
      expect(store.listDisplayNames().get("napcat-random")).toBe(
        "糖有点多 3536087600"
      )
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("显示名为空或创建失败时不写入 metaStore", async () => {
    const setDisplayName = vi.fn()
    const cliOk = {
      createContainer: vi.fn().mockResolvedValue("cid-456"),
      inspectContainer: vi
        .fn()
        .mockResolvedValue(makeContainer({ id: "cid-456", name: "web-1" })),
    } as unknown as DockerActionCli

    await runDockerActionTask({
      payload: {
        action: "containerCreate",
        container: {
          image: "nginx:latest",
          name: "web-1",
          displayName: "   ",
        },
      },
      report: () => {},
      cli: cliOk,
      metaStore: { setDisplayName },
    })
    expect(setDisplayName).not.toHaveBeenCalled()

    const cliFail = {
      createContainer: vi.fn().mockRejectedValue(new Error("boom")),
      inspectContainer: vi.fn(),
    } as unknown as DockerActionCli

    await expect(
      runDockerActionTask({
        payload: {
          action: "containerCreate",
          container: {
            image: "nginx:latest",
            name: "web-2",
            displayName: "测试容器",
          },
        },
        report: () => {},
        cli: cliFail,
        metaStore: { setDisplayName },
      })
    ).rejects.toThrow("boom")
    expect(setDisplayName).not.toHaveBeenCalled()
  })
})

describe("ensureNapcatOnebotTemplate", () => {
  it("创建新 NapCat 容器时预写带 HTTP/WS 与随机 Token 的 onebot11.json", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-napcat-tpl-"))
    try {
      const configDir = path.join(dir, "instances", "3", "config")
      const created = ensureNapcatOnebotTemplate({
        image: "mlikiowa/napcat-docker:v4.18.42",
        name: "napcat-3",
        volumes: [{ source: configDir, destination: "/app/napcat/config" }],
      })
      expect(created).toBe(path.join(configDir, "onebot11.json"))
      const parsed = JSON.parse(fs.readFileSync(created ?? "", "utf8")) as {
        network: {
          httpServers: Array<{
            name: string
            enable: boolean
            host: string
            port: number
            token: string
          }>
          websocketServers: Array<{
            name: string
            enable: boolean
            host: string
            port: number
            token: string
          }>
        }
      }
      expect(parsed.network.httpServers).toHaveLength(1)
      expect(parsed.network.httpServers[0]).toMatchObject({
        name: "hostdeck-http",
        enable: true,
        host: "0.0.0.0",
        port: 3000,
      })
      expect(parsed.network.httpServers[0]?.token).toMatch(/^[a-f0-9]{32}$/)
      expect(parsed.network.websocketServers).toHaveLength(1)
      expect(parsed.network.websocketServers[0]).toMatchObject({
        name: "hostdeck-ws",
        enable: true,
        host: "0.0.0.0",
        port: 3001,
        token: parsed.network.httpServers[0]?.token,
      })

      // 已存在 onebot11.json 时不覆盖
      expect(
        ensureNapcatOnebotTemplate({
          image: "mlikiowa/napcat-docker:v4.18.42",
          name: "napcat-3",
          volumes: [{ source: configDir, destination: "/app/napcat/config" }],
        })
      ).toBeNull()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("已有 onebot11_*.json 或非 NapCat 容器时不写入模板", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-napcat-skip-"))
    try {
      const existingDir = path.join(dir, "existing")
      fs.mkdirSync(existingDir, { recursive: true })
      fs.writeFileSync(path.join(existingDir, "onebot11_12345.json"), "{}")
      expect(
        ensureNapcatOnebotTemplate({
          image: "mlikiowa/napcat-docker:v4.18.42",
          name: "napcat-4",
          volumes: [{ source: existingDir, destination: "/app/napcat/config" }],
        })
      ).toBeNull()
      expect(fs.existsSync(path.join(existingDir, "onebot11.json"))).toBe(false)

      const otherDir = path.join(dir, "other")
      expect(
        ensureNapcatOnebotTemplate({
          image: "nginx:latest",
          name: "web-1",
          volumes: [{ source: otherDir, destination: "/app/napcat/config" }],
        })
      ).toBeNull()
      expect(fs.existsSync(otherDir)).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
