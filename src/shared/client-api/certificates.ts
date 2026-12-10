import type {
  ActionResponse,
  CertificatesListResponse,
  DeleteCertificateInput,
  GenerateCertificateInput,
  GenerateCertificateResponse,
  ImportCertificateInput,
  ImportCertificateResponse,
  UpdateCertificateTrustInput,
  VerifyCertificateInput,
  VerifyCertificateResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import type { CertificateKeychain } from "@shared/certificates"
import { createDomainClient, unwrapResponse } from "./client"
import { resolveTargetApiPath } from "./host-target"

const certificatesApi = createDomainClient<"certificates">()

/** 读取本机钥匙串证书（默认登录 + 系统，可选附带系统自带根证书）。 */
export const fetchCertificates = async (
  includeSystemRoots: boolean
): Promise<CertificatesListResponse> =>
  unwrapResponse<CertificatesListResponse>(
    await certificatesApi.api.certificates.$get({
      query: { includeSystemRoots: includeSystemRoots ? "true" : "false" },
    })
  )

/** 用 macOS `security verify-cert` 检查单张证书的信任链是否通过。 */
export const verifyCertificate = async (
  input: VerifyCertificateInput
): Promise<VerifyCertificateResponse> =>
  unwrapResponse<VerifyCertificateResponse>(
    await certificatesApi.api.certificates.verify.$post({ json: input })
  )

/** 导入证书或 `.p12`（含私钥）到登录/系统钥匙串，可选立即设置信任。 */
export const importCertificate = async (
  input: ImportCertificateInput
): Promise<ImportCertificateResponse> =>
  unwrapResponse<ImportCertificateResponse>(
    await certificatesApi.api.certificates.import.$post({ json: input })
  )

/** 用本机 OpenSSL 生成自签 HTTPS/代码签名证书并导入钥匙串。 */
export const generateCertificate = async (
  input: GenerateCertificateInput
): Promise<GenerateCertificateResponse> =>
  unwrapResponse<GenerateCertificateResponse>(
    await certificatesApi.api.certificates.generate.$post({ json: input })
  )

/** 设置或移除单张证书的用户/系统信任策略。 */
export const updateCertificateTrust = async (
  input: UpdateCertificateTrustInput
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await certificatesApi.api.certificates.trust.$post({ json: input })
  )

/** 从登录或系统钥匙串删除指定证书。 */
export const deleteCertificate = async (
  input: DeleteCertificateInput
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await certificatesApi.api.certificates.delete.$post({ json: input })
  )

/** 构造经当前激活主机代理路由的证书下载链接，供浏览器或 iOS 安装描述文件。 */
export const buildCertificateDownloadUrl = (
  keychain: CertificateKeychain,
  sha256: string
): string => {
  const query = new URLSearchParams({ keychain, sha256 })
  return resolveTargetApiPath(`${ApiPath.certificatesDownload}?${query}`)
}
