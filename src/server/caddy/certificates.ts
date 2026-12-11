import { X509Certificate } from "node:crypto"
import { readFile } from "node:fs/promises"
import type { CaddyCertificate } from "@shared/api-contract"
import type { CaddyTlsBinding } from "@shared/caddy-format"
import { describeError } from "@shared/format"

const parseSubjectAltNames = (raw: string | undefined): string[] => {
  if (!raw) return []
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

/** 读取并解析 Caddyfile 绑定的 X.509 证书详情；读不到时把原因如实放在 error 字段。 */
export const readCaddyCertificateDetails = async (
  bindings: CaddyTlsBinding[]
): Promise<CaddyCertificate[]> =>
  Promise.all(
    bindings.map(async (binding): Promise<CaddyCertificate> => {
      try {
        const pem = await readFile(binding.certFile)
        const cert = new X509Certificate(pem)
        return {
          listen: binding.listen,
          certFile: binding.certFile,
          keyFile: binding.keyFile,
          subject: cert.subject || null,
          issuer: cert.issuer || null,
          subjectAltNames: parseSubjectAltNames(cert.subjectAltName),
          validFrom: cert.validFrom || null,
          validTo: cert.validTo || null,
          fingerprint256: cert.fingerprint256 || null,
          serialNumber: cert.serialNumber || null,
          error: null,
        }
      } catch (error) {
        return {
          listen: binding.listen,
          certFile: binding.certFile,
          keyFile: binding.keyFile,
          subject: null,
          issuer: null,
          subjectAltNames: [],
          validFrom: null,
          validTo: null,
          fingerprint256: null,
          serialNumber: null,
          error: `读取或解析证书失败（${binding.certFile}）：${describeError(error)}`,
        }
      }
    })
  )
