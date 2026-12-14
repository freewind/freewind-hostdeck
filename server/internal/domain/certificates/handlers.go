package certificates

import (
	"fmt"
	"net/http"
	"strings"

	"hostdeck/server/internal/httpx"
)

func RegisterRoutes(mux *http.ServeMux, svc *Service) {
	mux.HandleFunc("GET /api/certificates", func(w http.ResponseWriter, r *http.Request) {
		raw := r.URL.Query().Get("includeSystemRoots")
		if raw != "" && raw != "true" && raw != "false" {
			httpx.WriteError(w, httpx.BadRequest("includeSystemRoots 只能为 true 或 false"))
			return
		}
		res := svc.ListCertificates(r.Context(), raw == "true")
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/certificates/verify", func(w http.ResponseWriter, r *http.Request) {
		var body VerifyCertificateBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if !isValidKeychain(body.Keychain) {
			httpx.WriteError(w, httpx.BadRequest("无效的 keychain 参数"))
			return
		}
		if !isValidSha256(body.Sha256) {
			httpx.WriteError(w, httpx.BadRequest("SHA-256 指纹格式无效"))
			return
		}
		if body.Policy == "" {
			body.Policy = "basic"
		}
		if !isValidVerifyPolicy(body.Policy) {
			httpx.WriteError(w, httpx.BadRequest("无效的验证策略："+body.Policy))
			return
		}
		if len(strings.TrimSpace(body.HostName)) > 253 {
			httpx.WriteError(w, httpx.BadRequest("hostName 长度不能超过 253"))
			return
		}
		res, err := svc.VerifyCertificate(r.Context(), body)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/certificates/import", func(w http.ResponseWriter, r *http.Request) {
		var body ImportCertificateBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if strings.TrimSpace(body.ContentBase64) == "" && strings.TrimSpace(body.PemText) == "" {
			httpx.WriteError(w, httpx.BadRequest("请上传证书文件或粘贴 PEM 内容"))
			return
		}
		if len(body.ContentBase64) > 3*1024*1024 || len(body.PemText) > 1024*1024 {
			httpx.WriteError(w, httpx.BadRequest("证书内容超出大小限制"))
			return
		}
		if len(body.Passphrase) > 512 {
			httpx.WriteError(w, httpx.BadRequest("密码长度不能超过 512"))
			return
		}
		if body.Format == "" {
			body.Format = "auto"
		}
		if body.Format != "auto" && body.Format != "pem" && body.Format != "der" && body.Format != "p12" {
			httpx.WriteError(w, httpx.BadRequest("无效的证书格式："+body.Format))
			return
		}
		if body.TargetKeychain == "" {
			body.TargetKeychain = "login"
		}
		if !isWritableKeychain(body.TargetKeychain) {
			httpx.WriteError(w, httpx.BadRequest("目标钥匙串只能为 login 或 system"))
			return
		}
		if body.TrustAction == "" {
			body.TrustAction = "none"
		}
		if !isValidImportTrustAction(body.TrustAction) {
			httpx.WriteError(w, httpx.BadRequest("无效的信任动作："+body.TrustAction))
			return
		}
		if body.TrustDomain == "" {
			body.TrustDomain = "user"
		}
		if !isValidTrustDomain(body.TrustDomain) {
			httpx.WriteError(w, httpx.BadRequest("无效的信任域："+body.TrustDomain))
			return
		}
		res, err := svc.ImportCertificate(r.Context(), body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/certificates/generate", func(w http.ResponseWriter, r *http.Request) {
		var body GenerateCertificateBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		body.CommonName = strings.TrimSpace(body.CommonName)
		if body.CommonName == "" || len(body.CommonName) > 120 {
			httpx.WriteError(w, httpx.BadRequest("请填写证书通用名（CN）"))
			return
		}
		if body.Purpose == "" {
			body.Purpose = "https"
		}
		if !isValidPurpose(body.Purpose) {
			httpx.WriteError(w, httpx.BadRequest("无效的证书用途："+body.Purpose))
			return
		}
		if len(body.DNSNames) > 32 || len(body.IPAddresses) > 16 {
			httpx.WriteError(w, httpx.BadRequest("SAN 数量超出限制"))
			return
		}
		if body.ValidityDays != nil && (*body.ValidityDays < 1 || *body.ValidityDays > 36500) {
			httpx.WriteError(w, httpx.BadRequest("有效期天数必须在 1 到 36500 之间"))
			return
		}
		if body.TargetKeychain == "" {
			body.TargetKeychain = "login"
		}
		if !isWritableKeychain(body.TargetKeychain) {
			httpx.WriteError(w, httpx.BadRequest("目标钥匙串只能为 login 或 system"))
			return
		}
		if body.TrustAction == "" {
			body.TrustAction = "trust_ssl"
		}
		if !isValidImportTrustAction(body.TrustAction) {
			httpx.WriteError(w, httpx.BadRequest("无效的信任动作："+body.TrustAction))
			return
		}
		if body.TrustDomain == "" {
			body.TrustDomain = "user"
		}
		if !isValidTrustDomain(body.TrustDomain) {
			httpx.WriteError(w, httpx.BadRequest("无效的信任域："+body.TrustDomain))
			return
		}
		res, err := svc.GenerateCertificate(r.Context(), body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/certificates/trust", func(w http.ResponseWriter, r *http.Request) {
		var body UpdateCertificateTrustBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if !isValidKeychain(body.Keychain) {
			httpx.WriteError(w, httpx.BadRequest("无效的 keychain 参数"))
			return
		}
		if !isValidSha256(body.Sha256) {
			httpx.WriteError(w, httpx.BadRequest("SHA-256 指纹格式无效"))
			return
		}
		if body.Domain == "" {
			body.Domain = "user"
		}
		if !isValidTrustDomain(body.Domain) {
			httpx.WriteError(w, httpx.BadRequest("无效的信任域："+body.Domain))
			return
		}
		if !isValidTrustAction(body.Action) {
			httpx.WriteError(w, httpx.BadRequest("无效的信任动作："+body.Action))
			return
		}
		msg, err := svc.UpdateCertificateTrust(r.Context(), body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("POST /api/certificates/delete", func(w http.ResponseWriter, r *http.Request) {
		var body DeleteCertificateBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if !isValidKeychain(body.Keychain) {
			httpx.WriteError(w, httpx.BadRequest("无效的 keychain 参数"))
			return
		}
		if !isValidSha256(body.Sha256) {
			httpx.WriteError(w, httpx.BadRequest("SHA-256 指纹格式无效"))
			return
		}
		msg, err := svc.DeleteCertificate(r.Context(), body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("GET /api/certificates/download", func(w http.ResponseWriter, r *http.Request) {
		keychain := r.URL.Query().Get("keychain")
		if !isValidKeychain(keychain) {
			httpx.WriteError(w, httpx.BadRequest("缺少或无效的 keychain 参数"))
			return
		}
		sha256Hex := strings.TrimSpace(r.URL.Query().Get("sha256"))
		pemText, filename, err := svc.ExportCertificate(r.Context(), keychain, sha256Hex)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/x-x509-ca-cert; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(pemText))
	})
}
