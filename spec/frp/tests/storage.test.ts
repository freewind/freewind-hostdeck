import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  configSignature,
  type FrpConfigInput,
  filterFrpProxies,
  isValidTaskRequestId,
  mergeFrpcDocument,
  parseFrpcDocument,
  serializeFrpcToml,
  validateFrpProxyForm,
} from "../src/protocol"
import { FRP_DB_DDL, FRP_TOML_WRITE_POLICY } from "../src/storage"

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures"
)

const readFixture = <T>(name: string): T =>
  JSON.parse(readFileSync(path.join(fixturesDir, name), "utf8")) as T

describe("FRP storage & protocol fixtures", () => {
  it("保留未建模根级键、auth 扩展键与同名 proxy 扩展键", () => {
    const sample = readFixture<{
      baseDocument: Record<string, unknown>
      updatedInput: FrpConfigInput
    }>("frpc-config-sample.json")

    expect(FRP_DB_DDL).toEqual([])
    expect(FRP_TOML_WRITE_POLICY.preserveUnmodeledProxyKeysByName).toBe(true)

    const parsedBase = parseFrpcDocument(sample.baseDocument)
    expect(parsedBase.server.serverAddr).toBe("1.2.3.4")
    expect(parsedBase.proxies).toHaveLength(1)

    const merged = mergeFrpcDocument(sample.updatedInput, sample.baseDocument)
    expect(merged.loginFailExit).toBe(false)
    expect(merged.transport).toEqual({ poolCount: 5 })
    expect((merged.auth as Record<string, unknown>).additionalScopes).toEqual([
      "HeartBeats",
    ])
    const proxies = merged.proxies as Record<string, unknown>[]
    expect(proxies[0]?.bandwidthLimit).toBe("2MB")
    expect(proxies[0]?.remotePort).toBe(34083)
    expect(proxies[1]?.name).toBe("ssh-tun")

    const toml = serializeFrpcToml(sample.updatedInput, sample.baseDocument)
    expect(toml).toContain("loginFailExit = false")
    expect(toml).toContain('bandwidthLimit = "2MB"')
    expect(toml).toContain("[transport]")
  })

  it("非法 TOML 文档或缺失必要字段直接抛错而不静默跳过", () => {
    expect(() => parseFrpcDocument({ serverPort: 7000 })).toThrow(
      "缺少 serverAddr"
    )
    expect(() =>
      parseFrpcDocument({
        serverAddr: "1.2.3.4",
        serverPort: 7000,
        proxies: [{ name: "bad", type: "ws", localPort: 80, remotePort: 80 }],
      })
    ).toThrow("type 不是")
  })

  it("校验隧道表单、搜索筛选、签名与请求 ID 规则", () => {
    const dup = validateFrpProxyForm(
      {
        name: "web",
        type: "tcp",
        localIP: "127.0.0.1",
        localPort: "80",
        remotePort: "8080",
      },
      ["web"],
      null
    )
    expect(dup).toEqual({ ok: false, error: "隧道名 web 已存在" })

    const selfEdit = validateFrpProxyForm(
      {
        name: "web",
        type: "https",
        localIP: "127.0.0.1",
        localPort: "443",
        remotePort: "8443",
      },
      ["web"],
      "web"
    )
    expect(selfEdit.ok).toBe(true)

    const filtered = filterFrpProxies(
      [
        {
          name: "mac-web",
          type: "http",
          localIP: "127.0.0.1",
          localPort: 51510,
          remotePort: 34082,
        },
        {
          name: "ssh",
          type: "tcp",
          localIP: "127.0.0.1",
          localPort: 22,
          remotePort: 22022,
        },
      ],
      "34082",
      "http"
    )
    expect(filtered.map((p) => p.name)).toEqual(["mac-web"])

    const sig = configSignature({
      server: {
        serverAddr: "1.2.3.4",
        serverPort: 7000,
        authMethod: "token",
        authToken: "t",
      },
      proxies: [],
    })
    expect(sig).toContain('"serverPort":7000')
    expect(isValidTaskRequestId("req_frp_1234567890")).toBe(true)
    expect(isValidTaskRequestId("short")).toBe(false)
  })
})
