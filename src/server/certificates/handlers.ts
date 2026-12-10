import {
  type AppHono,
  createDomainApp,
  respondCommonError,
  respondPublicError,
} from "@server/common/hono"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { certificatesRoutes } from "@shared/api-contract/routes/certificates"
import { ApiPath } from "@shared/api-path"
import {
  CERTIFICATE_KEYCHAINS,
  type CertificateKeychain,
} from "@shared/certificates"
import { type CertificatesService, createCertificatesService } from "./service"

const parseKeychainScope = (raw: string | undefined): CertificateKeychain => {
  if (raw && (CERTIFICATE_KEYCHAINS as readonly string[]).includes(raw)) {
    return raw as CertificateKeychain
  }
  throw new PublicOperationError(400, "缺少或无效的 keychain 参数")
}

export const createCertificatesApp = (
  service: CertificatesService = createCertificatesService()
) =>
  createDomainApp()
    .openapi(certificatesRoutes.listCertificates, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(
          await service.listCertificates(query.includeSystemRoots === "true"),
          200
        )
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(certificatesRoutes.verifyCertificate, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.verifyCertificate(body), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(certificatesRoutes.importCertificate, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.importCertificate(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(certificatesRoutes.generateCertificate, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.generateCertificate(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(certificatesRoutes.updateCertificateTrust, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.updateCertificateTrust(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(certificatesRoutes.deleteCertificate, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.deleteCertificate(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

/**
 * 传输例外端点：以 PEM `.crt` 附件形式下载单张证书（不进 OpenAPI JSON 契约），
 * 方便桌面保存或在 iPhone Safari 直接触发描述文件/证书安装。
 */
export const registerCertificateDownloadEndpoint = (
  app: AppHono,
  service: CertificatesService = createCertificatesService()
): void => {
  app.get(ApiPath.certificatesDownload, async (c) => {
    try {
      const keychain = parseKeychainScope(c.req.query("keychain"))
      const sha256 = (c.req.query("sha256") ?? "").trim()
      const result = await service.exportCertificate(keychain, sha256)
      return c.body(result.pem, 200, {
        "Content-Type": "application/x-x509-ca-cert; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
      })
    } catch (error) {
      const handled = publicSystemError(error)
      return c.json(handled.body, handled.status)
    }
  })
}
