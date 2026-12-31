import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type DockerContainer,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { describe, expect, it, vi } from "vitest"
import {
  DockerCommandError,
  dockerUnavailableMessage,
  mergeContainers,
  parseColimaStatus,
  parseContainerSizes,
  parseContainerStats,
  parseDiskUsage,
  parseImageLayers,
  parseInspectedContainers,
  parseRestartPolicy,
  parseVolumeSizes,
  resolveImageContainers,
  resolveImageParents,
  toCommandError,
} from "./cli"
import { createDockerApp } from "./handlers"
import { DockerMetaStore } from "./meta-store"
import { createDockerService, type DockerServiceCli } from "./service"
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
  labels: {},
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
        Config: {
          Image: "mlikiowa/napcat-docker:v4.18.42",
          Cmd: [],
          Labels: { "hostdeck.kind": "linux-qq" },
        },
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
    expect(inspected[0]?.labels).toEqual({ "hostdeck.kind": "linux-qq" })

    const merged = mergeContainers(inspected, [])
    expect(merged[0]?.restartPolicy).toBe("unless-stopped")
    expect(merged[0]?.labels).toEqual({ "hostdeck.kind": "linux-qq" })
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

describe("resolveImageParents 与 parseImageLayers", () => {
  it("按 RootFS.Layers 严格前缀匹配推导最近父镜像，忽略同层别名", () => {
    const layers = parseImageLayers(
      JSON.stringify([
        {
          Id: "sha256:aaa111222333444",
          RootFS: { Layers: ["sha256:l1", "sha256:l2"] },
        },
        {
          Id: "sha256:bbb111222333444",
          RootFS: { Layers: ["sha256:l1", "sha256:l2", "sha256:l3"] },
        },
        {
          Id: "sha256:ccc111222333444",
          RootFS: {
            Layers: ["sha256:l1", "sha256:l2", "sha256:l3", "sha256:l4"],
          },
        },
        {
          Id: "sha256:ddd111222333444",
          RootFS: { Layers: ["sha256:x1"] },
        },
      ])
    )
    const images = [
      {
        id: "aaa111222333",
        repository: "freewind/linux-qq",
        tag: "base",
        sizeBytes: 100,
        createdAt: 0,
        containers: 0,
        usedByContainers: [],
        parentId: null,
      },
      {
        id: "aaa111222333",
        repository: "freewind/linux-qq",
        tag: "latest",
        sizeBytes: 100,
        createdAt: 0,
        containers: 1,
        usedByContainers: [],
        parentId: null,
      },
      {
        id: "bbb111222333",
        repository: "freewind/linux-qq",
        tag: "snap-1",
        sizeBytes: 120,
        createdAt: 0,
        containers: 0,
        usedByContainers: [],
        parentId: null,
      },
      {
        id: "ccc111222333",
        repository: "freewind/linux-qq",
        tag: "snap-2",
        sizeBytes: 140,
        createdAt: 0,
        containers: 0,
        usedByContainers: [],
        parentId: null,
      },
      {
        id: "ddd111222333",
        repository: "alpine",
        tag: "latest",
        sizeBytes: 10,
        createdAt: 0,
        containers: 0,
        usedByContainers: [],
        parentId: null,
      },
    ]

    const resolved = resolveImageParents(images, layers)
    expect(resolved.map((item) => item.parentId)).toEqual([
      null,
      null,
      "aaa111222333",
      "bbb111222333",
      null,
    ])
  })
})

describe("containerCommit 任务", () => {
  it("拒绝非法镜像引用和多余字段", () => {
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "containerCommit",
        containerId: "linux-qq-1",
        image: "freewind/linux-qq:snap-1",
        comment: "快照",
        pause: false,
      }).success
    ).toBe(true)
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "containerCommit",
        containerId: "linux-qq-1",
        image: "--bad",
      }).success
    ).toBe(false)
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "containerCommit",
        containerId: "linux-qq-1",
        image: "freewind/linux-qq:snap-1",
        extra: true,
      }).success
    ).toBe(false)
  })

  it("提交后通过 imageExists 核实镜像已落地", async () => {
    const commitContainer = vi.fn().mockResolvedValue("sha256:newimg")
    const imageExists = vi.fn().mockResolvedValue(true)
    const inspectContainer = vi
      .fn()
      .mockResolvedValue(makeContainer({ name: "linux-qq-1" }))
    const cli = {
      commitContainer,
      imageExists,
      inspectContainer,
    } as unknown as DockerActionCli

    const outcome = await runDockerActionTask({
      payload: {
        action: "containerCommit",
        containerId: "linux-qq-1",
        image: "freewind/linux-qq:snap-1",
        comment: "backup",
        pause: false,
      },
      report: () => {},
      cli,
    })

    expect(commitContainer).toHaveBeenCalledWith("linux-qq-1", {
      image: "freewind/linux-qq:snap-1",
      comment: "backup",
      pause: false,
    })
    expect(imageExists).toHaveBeenCalledWith("freewind/linux-qq:snap-1")
    expect(outcome.message).toBe(
      "已从 linux-qq-1 生成镜像 freewind/linux-qq:snap-1"
    )
  })

  it("提交后本地查不到镜像时如实报错", async () => {
    const cli = {
      commitContainer: vi.fn().mockResolvedValue("sha256:newimg"),
      imageExists: vi.fn().mockResolvedValue(false),
      inspectContainer: vi
        .fn()
        .mockResolvedValue(makeContainer({ name: "linux-qq-1" })),
    } as unknown as DockerActionCli

    await expect(
      runDockerActionTask({
        payload: {
          action: "containerCommit",
          containerId: "linux-qq-1",
          image: "freewind/linux-qq:snap-1",
        },
        report: () => {},
        cli,
      })
    ).rejects.toThrow("本地查不到该镜像")
  })
})

describe("imageTag 任务", () => {
  it("拒绝非法镜像引用和多余字段", () => {
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "imageTag",
        source: "mlikiowa/napcat-docker:napcat-1-snapshot",
        target: "local/napcat-1:20261230",
        removeSource: true,
      }).success
    ).toBe(true)
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "imageTag",
        source: "--bad",
        target: "local/napcat-1:20261230",
      }).success
    ).toBe(false)
    expect(
      DockerActionPayloadSchema.safeParse({
        action: "imageTag",
        source: "local/a:1",
        target: "local/b:1",
        extra: true,
      }).success
    ).toBe(false)
  })

  it("核实新标签后移除原 repo:tag，且不传 force", async () => {
    const tagImage = vi.fn().mockResolvedValue(undefined)
    const imageExists = vi.fn().mockResolvedValue(true)
    const removeImage = vi.fn().mockResolvedValue(undefined)
    const cli = {
      tagImage,
      imageExists,
      removeImage,
    } as unknown as DockerActionCli

    const outcome = await runDockerActionTask({
      payload: {
        action: "imageTag",
        source: "mlikiowa/napcat-docker:napcat-1-snapshot",
        target: "local/napcat-1:20261230",
        removeSource: true,
      },
      report: () => {},
      cli,
    })

    expect(tagImage).toHaveBeenCalledWith(
      "mlikiowa/napcat-docker:napcat-1-snapshot",
      "local/napcat-1:20261230"
    )
    expect(imageExists).toHaveBeenCalledWith("local/napcat-1:20261230")
    expect(removeImage).toHaveBeenCalledWith(
      "mlikiowa/napcat-docker:napcat-1-snapshot"
    )
    expect(outcome.message).toBe(
      "已将镜像 mlikiowa/napcat-docker:napcat-1-snapshot 改名为 local/napcat-1:20261230"
    )
  })

  it("保留原标签或原值为裸镜像 ID 时不调用 removeImage", async () => {
    const tagImage = vi.fn().mockResolvedValue(undefined)
    const imageExists = vi.fn().mockResolvedValue(true)
    const removeImage = vi.fn().mockResolvedValue(undefined)
    const cli = {
      tagImage,
      imageExists,
      removeImage,
    } as unknown as DockerActionCli

    const keepOutcome = await runDockerActionTask({
      payload: {
        action: "imageTag",
        source: "local/napcat-1:v1",
        target: "local/napcat-1:v2",
        removeSource: false,
      },
      report: () => {},
      cli,
    })
    expect(removeImage).not.toHaveBeenCalled()
    expect(keepOutcome.message).toBe(
      "已为镜像 local/napcat-1:v1 添加标签 local/napcat-1:v2"
    )

    await runDockerActionTask({
      payload: {
        action: "imageTag",
        source: "aaa111222333",
        target: "local/untagged:20261230",
        removeSource: true,
      },
      report: () => {},
      cli,
    })
    expect(removeImage).not.toHaveBeenCalled()
  })

  it("打标签后查不到新标签时不移除原标签并如实报错", async () => {
    const removeImage = vi.fn()
    const cli = {
      tagImage: vi.fn().mockResolvedValue(undefined),
      imageExists: vi.fn().mockResolvedValue(false),
      removeImage,
    } as unknown as DockerActionCli

    await expect(
      runDockerActionTask({
        payload: {
          action: "imageTag",
          source: "local/a:1",
          target: "local/b:1",
          removeSource: true,
        },
        report: () => {},
        cli,
      })
    ).rejects.toThrow("本地查不到该标签")
    expect(removeImage).not.toHaveBeenCalled()
  })
})

describe("resolveImageContainers", () => {
  it("按真实镜像 ID 匹配容器（含 <none> 旧镜像），修正 images 返回 N/A 导致的 0 计数", () => {
    const images = [
      {
        id: "545506ae9efa",
        repository: "freewind/linux-qq",
        tag: "latest",
        sizeBytes: 100,
        createdAt: 0,
        containers: 0,
        usedByContainers: [],
        parentId: null,
      },
      {
        id: "7950e79d5b69",
        repository: "<none>",
        tag: "<none>",
        sizeBytes: 100,
        createdAt: 0,
        containers: 0,
        usedByContainers: [],
        parentId: null,
      },
      {
        id: "c1af2a85488e",
        repository: "<none>",
        tag: "<none>",
        sizeBytes: 100,
        createdAt: 0,
        containers: 0,
        usedByContainers: [],
        parentId: null,
      },
    ]
    const resolved = resolveImageContainers(images, [
      {
        id: "ed33196767e9",
        name: "linux-qq-2",
        imageId:
          "sha256:545506ae9efae811d12e67e0f92bf625942e9b42b8f76547c4289b639926f447",
        state: "running",
      },
      {
        id: "2894d5ef5c27",
        name: "linux-qq-1",
        imageId:
          "sha256:7950e79d5b696d974765641292fe63bbfb19cdf06318ee3baf742677f6271e1c",
        state: "exited",
      },
    ])

    expect(resolved[0]?.containers).toBe(1)
    expect(resolved[0]?.usedByContainers).toEqual([
      { id: "ed33196767e9", name: "linux-qq-2", state: "running" },
    ])
    expect(resolved[1]?.containers).toBe(1)
    expect(resolved[1]?.usedByContainers).toEqual([
      { id: "2894d5ef5c27", name: "linux-qq-1", state: "exited" },
    ])
    expect(resolved[2]?.containers).toBe(0)
    expect(resolved[2]?.usedByContainers).toEqual([])
  })
})

describe("imageRemove 冲突错误文案", () => {
  it("区分运行中容器占用（不可强删）与已停止容器占用（可强删）", async () => {
    const runningCli = {
      removeImage: vi
        .fn()
        .mockRejectedValue(
          new DockerCommandError(
            "conflict",
            "该镜像被容器使用中",
            "conflict: unable to delete 7950e79d5b69 (cannot be forced) - image is being used by running container 2894d5ef5c27"
          )
        ),
    } as unknown as DockerActionCli

    await expect(
      runDockerActionTask({
        payload: {
          action: "imageRemove",
          imageId: "7950e79d5b69",
        },
        report: () => {},
        cli: runningCli,
      })
    ).rejects.toThrow("无法强制删除")

    const stoppedCli = {
      removeImage: vi
        .fn()
        .mockRejectedValue(
          new DockerCommandError(
            "conflict",
            "该镜像被容器使用中",
            "conflict: unable to delete 7950e79d5b69 (must be forced) - image is being used by stopped container 2894d5ef5c27"
          )
        ),
    } as unknown as DockerActionCli

    await expect(
      runDockerActionTask({
        payload: {
          action: "imageRemove",
          imageId: "7950e79d5b69",
        },
        report: () => {},
        cli: stoppedCli,
      })
    ).rejects.toThrow("显式选择强制删除")
  })
})

describe("Docker 可用性与错误语义", () => {
  it("区分 not_installed、permission_denied、daemon_unavailable 且权限不足优先于 daemon 错误", () => {
    expect(
      toCommandError(
        "docker",
        Object.assign(new Error("missing"), { code: "ENOENT" }),
        5000
      ).kind
    ).toBe("not_installed")
    expect(
      toCommandError(
        "docker",
        Object.assign(new Error("fail"), {
          stderr:
            "permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock",
        }),
        5000
      ).kind
    ).toBe("permission_denied")
    expect(
      toCommandError(
        "docker",
        Object.assign(new Error("fail"), {
          stderr:
            "Cannot connect to the Docker daemon at unix:///var/run/docker.sock.",
        }),
        5000
      ).kind
    ).toBe("daemon_unavailable")

    expect(dockerUnavailableMessage("not_installed", "darwin")).toContain(
      "Colima"
    )
    expect(dockerUnavailableMessage("not_installed", "linux")).not.toContain(
      "Colima"
    )
    expect(
      dockerUnavailableMessage("daemon_unavailable", "linux")
    ).not.toContain("Colima")
  })

  it("只读列表与概览遇到未安装/未运行/无权限返回 200+原因，超时仍返回 500", async () => {
    const noCache = <T>(_key: string, _ttl: number, load: () => Promise<T>) =>
      load()
    const metaStore = {
      listDisplayNames: () => new Map<string, string>(),
      setDisplayName: (containerName: string, displayName: string) => ({
        containerName,
        displayName: displayName || null,
      }),
    }
    const stubRuntime = {} as TaskRuntime

    for (const kind of [
      "not_installed",
      "daemon_unavailable",
      "permission_denied",
    ] as const) {
      const err = new DockerCommandError(kind, "unavailable")
      const cli = {
        getColimaStatus: vi
          .fn()
          .mockRejectedValue(
            new DockerCommandError("not_installed", "no colima")
          ),
        setColimaAutoStart: vi.fn(),
        getInfo: vi.fn().mockRejectedValue(err),
        getDiskUsage: vi.fn().mockResolvedValue(new Map()),
        listContainers: vi.fn().mockRejectedValue(err),
        listImages: vi.fn().mockRejectedValue(err),
        listVolumes: vi.fn().mockRejectedValue(err),
        listNetworks: vi.fn().mockRejectedValue(err),
        getContainerLogs: vi.fn().mockRejectedValue(err),
        inspectContainer: vi.fn().mockRejectedValue(err),
        imageExists: vi.fn().mockRejectedValue(err),
      } satisfies DockerServiceCli
      const service = createDockerService(cli, noCache, metaStore)
      const app = createDockerApp(service, stubRuntime)

      const containersRes = await app.request("/api/docker/containers")
      expect(containersRes.status).toBe(200)
      const containersBody = await containersRes.json()
      expect(containersBody).toMatchObject({
        available: false,
        unavailableReason: kind,
        containers: [],
        skipped: [],
      })
      expect(typeof containersBody.unavailableMessage).toBe("string")

      const overviewRes = await app.request("/api/docker/overview")
      expect(overviewRes.status).toBe(200)
      expect(await overviewRes.json()).toMatchObject({
        available: false,
        unavailableReason: kind,
      })

      const writeRes = await app.request("/api/docker/containers/action", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TASK_REQUEST_ID_HEADER]: "req_test_docker_0001",
        },
        body: JSON.stringify({ containerId: "napcat-1", action: "start" }),
      })
      expect(writeRes.status).toBe(kind === "permission_denied" ? 403 : 409)
    }

    const timeoutCli = {
      getColimaStatus: vi.fn().mockResolvedValue({
        installed: false,
        running: false,
        status: "none",
        runtime: null,
        arch: null,
        cpus: null,
        memoryBytes: null,
        diskBytes: null,
        autoStart: null,
        checkedAt: 0,
      }),
      setColimaAutoStart: vi.fn(),
      getInfo: vi
        .fn()
        .mockRejectedValue(new DockerCommandError("timeout", "timeout")),
      getDiskUsage: vi.fn().mockResolvedValue(new Map()),
      listContainers: vi
        .fn()
        .mockRejectedValue(new DockerCommandError("timeout", "timeout")),
      listImages: vi.fn().mockResolvedValue([]),
      listVolumes: vi.fn().mockResolvedValue([]),
      listNetworks: vi.fn().mockResolvedValue([]),
      getContainerLogs: vi.fn(),
      inspectContainer: vi.fn(),
      imageExists: vi.fn(),
    } satisfies DockerServiceCli
    const timeoutApp = createDockerApp(
      createDockerService(timeoutCli, noCache, metaStore),
      stubRuntime
    )
    const timeoutRes = await timeoutApp.request("/api/docker/containers")
    expect(timeoutRes.status).toBe(500)
  })

  it("parseColimaStatus 解析 colima status --json 输出并识别冲突错误", () => {
    expect(
      parseColimaStatus(
        JSON.stringify({
          display_name: "colima [profile=blood]",
          driver: "QEMU",
          arch: "x86_64",
          runtime: "docker",
          cpu: 8,
          memory: 17179869184,
          disk: 21474836480,
        })
      )
    ).toEqual({
      running: true,
      runtime: "docker",
      arch: "x86_64",
      cpus: 8,
      memoryBytes: 17179869184,
      diskBytes: 21474836480,
    })

    expect(parseColimaStatus("")).toEqual({
      running: false,
      runtime: null,
      arch: null,
      cpus: null,
      memoryBytes: null,
      diskBytes: null,
    })

    expect(
      toCommandError(
        "colima",
        Object.assign(new Error("fail"), {
          stderr: "FATA[0000] colima [profile=blood] is already running",
        }),
        5000
      ).kind
    ).toBe("conflict")

    expect(
      toCommandError(
        "colima",
        Object.assign(new Error("fail"), {
          stderr: "FATA[0000] colima [profile=blood] is not running",
        }),
        5000
      ).kind
    ).toBe("conflict")
  })

  it("parseDiskUsage 与 parseVolumeSizes 解析 docker system df JSON 输出", () => {
    const dfJsonLines = [
      JSON.stringify({ Type: "Images", Size: "5.292GB" }),
      JSON.stringify({ Type: "Containers", Size: "353.2kB" }),
      JSON.stringify({ Type: "Local Volumes", Size: "120MB" }),
    ].join("\n")
    const usage = parseDiskUsage(dfJsonLines)
    expect(usage.get("Images")).toBe(5_292_000_000)
    expect(usage.get("Containers")).toBe(353_200)
    expect(usage.get("Local Volumes")).toBe(120_000_000)

    const dfVerboseJson = JSON.stringify({
      Images: [],
      Containers: [],
      Volumes: [
        { Name: "pg_data", Size: "2.5GB" },
        { Name: "empty_vol", Size: "0B" },
        { Name: "bad_vol", Size: "N/A" },
      ],
      BuildCache: [],
    })
    const volumes = parseVolumeSizes(dfVerboseJson)
    expect(volumes.get("pg_data")).toBe(2_500_000_000)
    expect(volumes.get("empty_vol")).toBe(0)
    expect(volumes.has("bad_vol")).toBe(false)
  })
})
