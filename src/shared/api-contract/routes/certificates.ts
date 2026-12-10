import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  CertificatesListQuerySchema,
  CertificatesListResponseSchema,
  DeleteCertificateBodySchema,
  GenerateCertificateBodySchema,
  GenerateCertificateResponseSchema,
  ImportCertificateBodySchema,
  ImportCertificateResponseSchema,
  UpdateCertificateTrustBodySchema,
  VerifyCertificateBodySchema,
  VerifyCertificateResponseSchema,
} from "../schemas/certificates"
import { ActionResponseSchema } from "../schemas/common"

const conflictError = errorResponses(409)

export const certificatesRoutes = {
  listCertificates: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.certificates),
    request: { query: CertificatesListQuerySchema },
    responses: {
      200: jsonContent(CertificatesListResponseSchema, "本机钥匙串证书列表"),
      ...commonErrorResponses,
    },
  }),
  verifyCertificate: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.certificatesVerify),
    request: { body: jsonBody(VerifyCertificateBodySchema) },
    responses: {
      200: jsonContent(VerifyCertificateResponseSchema, "证书信任链验证结果"),
      ...commonErrorResponses,
    },
  }),
  importCertificate: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.certificatesImport),
    request: { body: jsonBody(ImportCertificateBodySchema) },
    responses: {
      200: jsonContent(ImportCertificateResponseSchema, "证书导入结果"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
  generateCertificate: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.certificatesGenerate),
    request: { body: jsonBody(GenerateCertificateBodySchema) },
    responses: {
      200: jsonContent(GenerateCertificateResponseSchema, "自签证书生成结果"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
  updateCertificateTrust: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.certificatesTrust),
    request: { body: jsonBody(UpdateCertificateTrustBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "信任设置更新完成"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
  deleteCertificate: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.certificatesDelete),
    request: { body: jsonBody(DeleteCertificateBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "已从钥匙串删除证书"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
} as const
