import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { DetailItem, DetailList } from "@freewind-ui/primitives/detail-list"
import type { CaddyCertificate } from "@shared/api-contract"
import { ShieldCheck } from "lucide-react"

type CertificatesCardProps = {
  certificates: CaddyCertificate[]
}

/** 展示 Caddyfile 中各监听站点绑定的 TLS 证书详情（含域名/IP SAN、颁发者、有效期与指纹）。 */
export const CertificatesCard = (props: CertificatesCardProps) => {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <ShieldCheck className="size-4" aria-hidden="true" />
          绑定证书信息
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-3">
        {props.certificates.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            当前 Caddyfile 中未配置显式 TLS 证书文件（或仅使用 Caddy
            自动证书）。
          </p>
        ) : (
          props.certificates.map((cert) => (
            <div
              key={`${cert.certFile}:${cert.listen.join(",")}`}
              className="flex min-w-0 flex-col gap-2 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  绑定入口：
                </span>
                {cert.listen.length > 0 ? (
                  cert.listen.map((addr) => (
                    <Badge key={addr} variant="secondary" className="font-mono">
                      {addr}
                    </Badge>
                  ))
                ) : (
                  <Badge variant="outline">未匹配监听地址</Badge>
                )}
              </div>

              {cert.error ? (
                <Alert variant="destructive">
                  <AlertTitle>证书文件读取失败</AlertTitle>
                  <AlertDescription className="break-all">
                    {cert.certFile}：{cert.error}
                  </AlertDescription>
                </Alert>
              ) : (
                <DetailList columns={2} className="text-xs">
                  <DetailItem
                    label="颁发对象（Subject）"
                    mono
                    className="break-all"
                  >
                    {cert.subject ?? "—"}
                  </DetailItem>
                  <DetailItem
                    label="颁发者（Issuer）"
                    mono
                    className="break-all"
                  >
                    {cert.issuer ?? "—"}
                  </DetailItem>
                  <DetailItem label="覆盖域名与 IP（SAN）" fullWidth>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {cert.subjectAltNames.length > 0 ? (
                        cert.subjectAltNames.map((san) => (
                          <Badge
                            key={san}
                            variant="outline"
                            className="font-mono font-normal"
                          >
                            {san}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-muted-foreground">
                          无 SAN 扩展
                        </span>
                      )}
                    </div>
                  </DetailItem>
                  <DetailItem label="生效时间" mono>
                    {cert.validFrom ?? "—"}
                  </DetailItem>
                  <DetailItem label="到期时间" mono>
                    {cert.validTo ?? "—"}
                  </DetailItem>
                  <DetailItem label="证书与私钥路径" mono fullWidth>
                    <div className="break-all text-muted-foreground">
                      <div>crt: {cert.certFile}</div>
                      {cert.keyFile ? <div>key: {cert.keyFile}</div> : null}
                    </div>
                  </DetailItem>
                  {cert.fingerprint256 ? (
                    <DetailItem label="SHA-256 指纹" mono fullWidth>
                      <span className="break-all text-muted-foreground">
                        {cert.fingerprint256}
                      </span>
                    </DetailItem>
                  ) : null}
                </DetailList>
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}
