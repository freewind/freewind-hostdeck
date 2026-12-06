import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildCreateBody,
  colimaStateOf,
  commandArgvOf,
  containerCreateArgs,
  createPullProgressTracker,
  type DockerContainer,
  dockerActionTargetOf,
  emptyCreateForm,
  formatContainerPorts,
  isBuiltinNetwork,
  isValidImageReference,
  isValidTaskRequestId,
  normalizeDockerTab,
  parseColimaStatus,
  parseDockerSize,
  parseRfc3339Time,
  quickActionsFor,
} from "../src/protocol"
import {
  DOCKER_CACHE_BOUNDARY,
  DOCKER_DB_DDL,
  DOCKER_TIMEOUTS_MS,
  dockerColimaTaskTarget,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/docker-sample.json"
)
const sample = JSON.parse(readFileSync(fixturePath, "utf8")) as {
  containers: DockerContainer[]
  colimaRunningOutput: string
  pullLines: string[]
}

describe("Docker protocol & storage contracts", () => {
  it("校验存储边界、TTL 与超时常量、内置网络与 URL tab 规范化", () => {
    expect(DOCKER_DB_DDL).toEqual([])
    expect(DOCKER_CACHE_BOUNDARY.writeGraceMs).toBe(15_000)
    expect(DOCKER_TIMEOUTS_MS.pull).toBe(600_000)
    expect(dockerColimaTaskTarget()).toBe("docker:colima")

    expect(isBuiltinNetwork("bridge")).toBe(true)
    expect(isBuiltinNetwork("HOST")).toBe(true)
    expect(isBuiltinNetwork("none")).toBe(true)
    expect(isBuiltinNetwork("app-net")).toBe(false)

    expect(normalizeDockerTab("images")).toBe("images")
    expect(normalizeDockerTab("unknown")).toBe("containers")
    expect(normalizeDockerTab(undefined)).toBe("containers")
  })

  it("校验新建容器表单与安全 docker run 参数构造（禁止注入选项）", () => {
    expect(isValidImageReference("alpine:3.20")).toBe(true)
    expect(isValidImageReference("--rm")).toBe(false)
    expect(isValidTaskRequestId("req_docker_1234567890")).toBe(true)
    expect(isValidTaskRequestId("short")).toBe(false)

    const bad = buildCreateBody({
      ...emptyCreateForm(),
      image: "--privileged",
      name: "-bad",
      ports: [{ hostPort: "80", containerPort: "abc" }],
      volumes: [{ source: "v1", destination: "data" }],
      env: [{ name: "1BAD", value: "x" }],
    })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.errors.image).toBe("镜像地址格式不合法")
      expect(bad.errors.name).toContain("不能以连字符开头")
      expect(bad.errors.ports).toContain("1–65535")
      expect(bad.errors.volumes).toContain("绝对路径")
      expect(bad.errors.env).toContain("不能以数字开头")
    }

    const good = buildCreateBody({
      ...emptyCreateForm(),
      image: "redis:7-alpine",
      name: "cache",
      ports: [{ hostPort: "6379", containerPort: "6379" }],
      volumes: [{ source: "redis-data", destination: "/data" }],
      env: [{ name: "REDIS_PASSWORD", value: "s3cret" }],
      restartPolicy: "unless-stopped",
      command: "redis-server\n--appendonly\nyes",
    })
    expect(good.ok).toBe(true)
    if (good.ok) {
      expect(containerCreateArgs(good.body)).toEqual([
        "run",
        "--detach",
        "--name",
        "cache",
        "--env",
        "REDIS_PASSWORD=s3cret",
        "--publish",
        "6379:6379/tcp",
        "--volume",
        "redis-data:/data",
        "--restart",
        "unless-stopped",
        "redis:7-alpine",
        "redis-server",
        "--appendonly",
        "yes",
      ])
      expect(
        dockerActionTargetOf({
          action: "containerCreate",
          container: good.body,
        })
      ).toBe("docker:container:cache")
    }

    expect(commandArgvOf("  echo \n\n hello world  ")).toEqual([
      "echo",
      "hello world",
    ])
  })

  it("解析 docker 大小、零值时间、Colima 状态与按层去重拉取进度", () => {
    expect(parseDockerSize("187MB")).toBe(187_000_000)
    expect(parseDockerSize("1.5MiB")).toBe(Math.round(1.5 * 1024 * 1024))
    expect(parseDockerSize("N/A")).toBeNull()

    expect(parseRfc3339Time("0001-01-01T00:00:00Z")).toBeNull()
    expect(parseRfc3339Time("2026-10-11T07:25:40Z")).toBe(
      Date.parse("2026-10-11T07:25:40Z")
    )

    expect(parseColimaStatus(sample.colimaRunningOutput)).toEqual({
      running: true,
      runtime: "docker",
      arch: "aarch64",
    })

    const tracker = createPullProgressTracker()
    for (const line of sample.pullLines) {
      tracker.push(line)
    }
    expect(tracker.snapshot()).toEqual({
      layers: 2,
      completed: 2,
      bytesDone: 1_500_000,
      bytesTotal: 3_000_000,
    })

    const c0 = sample.containers[0]
    const c1 = sample.containers[1]
    expect(c0).toBeDefined()
    expect(c1).toBeDefined()
    if (c0 && c1) {
      expect(quickActionsFor(c0)).toEqual(["stop", "restart"])
      expect(quickActionsFor(c1)).toEqual(["start"])
      expect(formatContainerPorts(c0.ports)).toBe("127.0.0.1:8080→80/tcp")
      expect(formatContainerPorts(c1.ports)).toBe("无端口映射")
    }

    expect(
      colimaStateOf({
        installed: false,
        running: false,
        status: "未安装 colima",
        runtime: null,
        arch: null,
        cpus: null,
        memoryBytes: null,
        diskBytes: null,
        checkedAt: 0,
      })
    ).toBe("missing")
  })
})
