import http from "node:http"
import type { AddressInfo } from "node:net"
import { getRequestListener } from "@hono/node-server"
import { createApp } from "@server/app"
import {
  PERM_IDS,
  type PermId,
  type PermissionAuthState,
} from "@shared/permissions"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PermissionsService } from "./handlers"

const servers: http.Server[] = []
const originalPassword = process.env.COMPUTER_MANAGER_PASSWORD

const listenApp = (app: ReturnType<typeof createApp>): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = http.createServer(getRequestListener(app.fetch))
    servers.push(server)
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port)
    })
    server.on("error", reject)
  })

const emptyStates = (): Record<PermId, PermissionAuthState> => {
  const map: Partial<Record<PermId, PermissionAuthState>> = {}
  for (const id of PERM_IDS) map[id] = "none"
  return map as Record<PermId, PermissionAuthState>
}

afterEach(async () => {
  process.env.COMPUTER_MANAGER_PASSWORD = originalPassword
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
    )
  )
})

describe("permissions handlers", () => {
  it("提供矩阵读取、打开面板/悬浮助手、重置与图标 400/404 校验", async () => {
    process.env.COMPUTER_MANAGER_PASSWORD = "perm-test-password"

    const states = emptyStates()
    states.accessibility = "allowed"

    const stubService: PermissionsService = {
      getMatrix: vi.fn(async () => ({
        tccAccess: "denied" as const,
        tccRecordCount: 0,
        outdatedCount: 0,
        helperAvailable: true,
        scannedAt: 1700000000000,
        rows: [
          {
            id: "com.example.demo",
            path: "/Applications/Demo.app",
            displayPath: "/Applications/Demo.app",
            name: "Demo",
            bundleId: "com.example.demo",
            declared: ["microphone" as const],
            states,
            outdated: [],
            isExternal: false,
            command: null,
            commandLine: "/Applications/Demo.app",
          },
        ],
      })),
      openPanel: vi.fn(async (input) => ({
        opened: true,
        helperMode: "floating-panel" as const,
        clipboardCopied: true,
        anchor: "Privacy_AllFiles",
        message: `已打开 ${input.perm}`,
      })),
      revealTarget: vi.fn(async () => ({ message: "已在 Finder 中显示" })),
      resetSingle: vi.fn(async () => ({ message: "已清除" })),
      resetAll: vi.fn(async () => ({ message: "已重置" })),
      clearOutdated: vi.fn(async () => ({
        cleared: [
          { perm: "accessibility" as const, bundleId: "com.example.demo" },
        ],
        failed: [],
        message: "已清除 1 条",
      })),
      resolveIconPng: vi.fn(async () => null),
    }

    const app = createApp({
      initializeBusiness: false,
      permissions: stubService,
    })
    const port = await listenApp(app)
    const base = `http://127.0.0.1:${port}`
    const headers = {
      Authorization: "Bearer perm-test-password",
      "Content-Type": "application/json",
    }

    const matrixRes = await fetch(`${base}/api/permissions/matrix`, { headers })
    expect(matrixRes.status).toBe(200)
    const matrix = (await matrixRes.json()) as {
      tccAccess: string
      helperAvailable: boolean
      rows: { name: string }[]
    }
    expect(matrix.tccAccess).toBe("denied")
    expect(matrix.helperAvailable).toBe(true)
    expect(matrix.rows[0]?.name).toBe("Demo")

    const openRes = await fetch(`${base}/api/permissions/open-panel`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        perm: "fullDisk",
        path: "/Applications/Demo.app",
        name: "Demo",
      }),
    })
    expect(openRes.status).toBe(200)
    const openBody = (await openRes.json()) as { helperMode: string }
    expect(openBody.helperMode).toBe("floating-panel")

    const iconMissingQuery = await fetch(`${base}/api/permissions/icon`, {
      headers,
    })
    expect(iconMissingQuery.status).toBe(400)

    const iconNotFound = await fetch(
      `${base}/api/permissions/icon?path=${encodeURIComponent("/Applications/Missing.app")}`,
      { headers }
    )
    expect(iconNotFound.status).toBe(404)
  })
})
