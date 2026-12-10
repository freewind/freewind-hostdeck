import { execFile } from "node:child_process"
import { X509Certificate } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { createDomainApp } from "@server/common/hono"
import { ApiPath } from "@shared/api-path"
import { beforeAll, describe, expect, it } from "vitest"
import {
  createCertificatesApp,
  registerCertificateDownloadEndpoint,
} from "./handlers"
import {
  type CertificateCli,
  createCertificatesService,
  resolveKeychainPath,
} from "./service"

const execFileAsync = promisify(execFile)

let samplePem = ""
let sampleSha256 = ""
let sampleSha1 = ""

beforeAll(async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "hostdeck-cert-fixture-"))
  try {
    const cnf = path.join(dir, "openssl.cnf")
    const key = path.join(dir, "key.pem")
    const crt = path.join(dir, "cert.pem")
    await writeFile(
      cnf,
      [
        "[req]",
        "prompt = no",
        "distinguished_name = dn",
        "x509_extensions = v3_ext",
        "[dn]",
        "CN = hostdeck-test.local",
        "[v3_ext]",
        "basicConstraints = critical, CA:FALSE",
        "keyUsage = critical, digitalSignature, keyEncipherment",
        "extendedKeyUsage = serverAuth",
        "subjectAltName = DNS:hostdeck-test.local,IP:127.0.0.1",
      ].join("\n"),
      "utf8"
    )
    await execFileAsync("/usr/bin/openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      crt,
      "-days",
      "365",
      "-config",
      cnf,
    ])
    samplePem = await readFile(crt, "utf8")
    const x509 = new X509Certificate(samplePem)
    sampleSha256 = x509.fingerprint256.replace(/:/g, "").toUpperCase()
    sampleSha1 = x509.fingerprint.replace(/:/g, "").toUpperCase()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

const makeMockCli = (
  calls: Array<{ bin: string; args: string[] }>,
  overrides?: Partial<CertificateCli>
): CertificateCli => {
  const homeDir = "/Users/tester"
  const loginKc = resolveKeychainPath("login", homeDir)
  const systemKc = resolveKeychainPath("system", homeDir)
  const rootsKc = resolveKeychainPath("system-roots", homeDir)

  return {
    platform: "darwin",
    homeDir,
    exists: () => true,
    exec: async (bin, args) => {
      calls.push({ bin, args })
      if (bin === "/usr/bin/openssl") {
        const { stdout, stderr } = await execFileAsync(bin, args, {
          encoding: "utf8",
        })
        return { exitCode: 0, stdout, stderr }
      }
      if (bin === "/usr/bin/security") {
        const sub = args[0]
        if (sub === "find-certificate") {
          const kc = args[args.length - 1]
          const includePem = args.includes("-p")
          if (kc === loginKc) {
            return {
              exitCode: 0,
              stdout: includePem
                ? `SHA-256 hash: ${sampleSha256}\nSHA-1 hash: ${sampleSha1}\n${samplePem}`
                : `SHA-256 hash: ${sampleSha256}\n    "labl"<blob>="hostdeck-test.local"`,
              stderr: "",
            }
          }
          if (kc === systemKc || kc === rootsKc) {
            return { exitCode: 0, stdout: "", stderr: "" }
          }
        }
        if (sub === "dump-trust-settings") {
          if (args.includes("-d")) {
            return { exitCode: 1, stdout: "", stderr: "not found" }
          }
          return {
            exitCode: 0,
            stdout:
              "Number of trusted certs = 1\nCert 0: hostdeck-test.local\n   Number of trust settings : 0\n",
            stderr: "",
          }
        }
        if (sub === "find-identity") {
          return {
            exitCode: 0,
            stdout: `  1) ${sampleSha1} "hostdeck-test.local" (CSSMERR_TP_NOT_TRUSTED)\n`,
            stderr: "",
          }
        }
        if (sub === "verify-cert") {
          return {
            exitCode: 0,
            stdout: "---\nTrust evaluation successful\n",
            stderr: "",
          }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      }
      if (bin === "/usr/bin/osascript") {
        return { exitCode: 0, stdout: "", stderr: "" }
      }
      return { exitCode: 1, stdout: "", stderr: "unexpected binary" }
    },
    ...overrides,
  }
}

describe("certificates service & HTTP handlers", () => {
  it("lists login + system certificates without system roots by default", async () => {
    const calls: Array<{ bin: string; args: string[] }> = []
    const service = createCertificatesService(makeMockCli(calls))

    const res = await service.listCertificates(false)
    expect(res.supported).toBe(true)
    expect(res.includeSystemRoots).toBe(false)
    expect(res.keychains.map((k) => k.scope)).toEqual(["login", "system"])
    expect(res.certificates).toHaveLength(1)

    const cert = res.certificates[0]
    expect(cert?.commonName).toBe("hostdeck-test.local")
    expect(cert?.sha256).toBe(sampleSha256)
    expect(cert?.hasPrivateKey).toBe(true)
    expect(cert?.identityIssues).toEqual(["CSSMERR_TP_NOT_TRUSTED"])
    expect(cert?.userTrust.summary).toBe("always_trust")
    expect(cert?.subjectAltNames).toEqual([
      "DNS:hostdeck-test.local",
      "IP Address:127.0.0.1",
    ])

    const queriedRoots = calls.some((c) =>
      c.args.includes(
        "/System/Library/Keychains/SystemRootCertificates.keychain"
      )
    )
    expect(queriedRoots).toBe(false)
  })

  it("includes system-roots keychain when includeSystemRoots=true", async () => {
    const calls: Array<{ bin: string; args: string[] }> = []
    const service = createCertificatesService(makeMockCli(calls))
    const res = await service.listCertificates(true)
    expect(res.includeSystemRoots).toBe(true)
    expect(res.keychains.map((k) => k.scope)).toEqual([
      "login",
      "system",
      "system-roots",
    ])
  })

  it("blocks deleting SIP-protected system-roots certificates", async () => {
    const service = createCertificatesService(makeMockCli([]))
    await expect(
      service.deleteCertificate({
        keychain: "system-roots",
        sha256: sampleSha256,
        alsoRemoveTrust: true,
      })
    ).rejects.toThrow("系统自带根证书受 macOS SIP 保护，无法删除")
  })

  it("generates a real self-signed certificate via openssl and imports into login keychain", async () => {
    const calls: Array<{ bin: string; args: string[] }> = []
    const service = createCertificatesService(makeMockCli(calls))

    const res = await service.generateCertificate({
      commonName: "local-api.test",
      purpose: "https",
      dnsNames: ["local-api.test", "*.local-api.test"],
      ipAddresses: ["127.0.0.1"],
      validityDays: 365,
      targetKeychain: "login",
      trustAction: "trust_ssl",
      trustDomain: "user",
    })

    expect(res.commonName).toBe("local-api.test")
    expect(res.sha256).toMatch(/^[0-9A-F]{64}$/)
    expect(res.trustApplied).toBe(true)
    expect(
      calls.some((c) => c.bin === "/usr/bin/security" && c.args[0] === "import")
    ).toBe(true)
    expect(
      calls.some(
        (c) =>
          c.bin === "/usr/bin/security" &&
          c.args[0] === "add-trusted-cert" &&
          c.args.includes("trustAsRoot") &&
          c.args.includes("ssl")
      )
    ).toBe(true)
  })

  it("serves download attachment and OpenAPI HTTP routes cleanly", async () => {
    const service = createCertificatesService(makeMockCli([]))
    const app = createDomainApp()
    app.route("/", createCertificatesApp(service))
    registerCertificateDownloadEndpoint(app, service)

    const listResp = await app.request(ApiPath.certificates)
    expect(listResp.status).toBe(200)
    const listJson = (await listResp.json()) as {
      certificates: Array<{ sha256: string }>
    }
    expect(listJson.certificates).toHaveLength(1)

    const dlResp = await app.request(
      `${ApiPath.certificatesDownload}?keychain=login&sha256=${sampleSha256}`
    )
    expect(dlResp.status).toBe(200)
    expect(dlResp.headers.get("content-disposition")).toBe(
      'attachment; filename="hostdeck-test.local.crt"'
    )
    const dlBody = await dlResp.text()
    expect(dlBody).toContain("-----BEGIN CERTIFICATE-----")

    const delRootResp = await app.request(ApiPath.certificatesDelete, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        keychain: "system-roots",
        sha256: sampleSha256,
        alsoRemoveTrust: true,
      }),
    })
    expect(delRootResp.status).toBe(403)
  })
})
