import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import type { CaddyCertificate } from "@shared/api-contract"
import { ShieldCheck } from "lucide-react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { Badge } from "@/registry-reui/bases/base/reui/badge"

type CertificatesCardProps = {
  certificates: CaddyCertificate[]
}

/** 展示 Caddyfile 中各监听站点绑定的 TLS 证书详情（含域名/IP SAN、颁发者、有效期与指纹）。 */
export const CertificatesCard = (props: CertificatesCardProps) => {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-sm">
          <ShieldCheck className="size-4" aria-hidden="true" />
          绑定证书信息
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-3 px-4">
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
                <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">
                      颁发对象（Subject）
                    </dt>
                    <dd className="font-mono break-all">
                      {cert.subject ?? "—"}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">颁发者（Issuer）</dt>
                    <dd className="font-mono break-all">
                      {cert.issuer ?? "—"}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:col-span-2">
                    <dt className="text-muted-foreground">
                      覆盖域名与 IP（SAN）
                    </dt>
                    <dd className="flex flex-wrap gap-1 pt-0.5">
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
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">生效时间</dt>
                    <dd className="font-mono">{cert.validFrom ?? "—"}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">到期时间</dt>
                    <dd className="font-mono">{cert.validTo ?? "—"}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:col-span-2">
                    <dt className="text-muted-foreground">证书与私钥路径</dt>
                    <dd className="font-mono break-all text-muted-foreground">
                      <div>crt: {cert.certFile}</div>
                      {cert.keyFile ? <div>key: {cert.keyFile}</div> : null}
                    </dd>
                  </div>
                  {cert.fingerprint256 ? (
                    <div className="flex flex-col gap-0.5 sm:col-span-2">
                      <dt className="text-muted-foreground">SHA-256 指纹</dt>
                      <dd className="font-mono break-all text-muted-foreground">
                        {cert.fingerprint256}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}
