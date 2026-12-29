import type { DockerContainer } from "@shared/api-contract"
import { describe, expect, it, vi } from "vitest"
import {
  mergeContainers,
  parseInspectedContainers,
  parseRestartPolicy,
} from "./cli"
import {
  type DockerActionCli,
  DockerActionPayloadSchema,
  runDockerActionTask,
} from "./task"

const makeContainer = (
  overrides: Partial<DockerContainer> = {}
): DockerContainer => ({
  id: "abc123def456",
  name: "napcat-1",
  image: "mlikiowa/napcat-docker:v4.18.42",
  command: "",
  state: "running",
  status: "Up 1 hour",
  createdAt: 0,
  startedAt: null,
  ports: [],
  mounts: [],
  restartPolicy: "no",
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
