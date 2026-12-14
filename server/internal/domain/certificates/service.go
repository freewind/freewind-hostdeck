package certificates

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/httpx"
)

const (
	securityBin    = "/usr/bin/security"
	opensslBin     = "/usr/bin/openssl"
	osascriptBin   = "/usr/bin/osascript"
	maxImportBytes = 2 * 1024 * 1024
)

type execResult struct {
	exitCode int
	stdout   string
	stderr   string
	timedOut bool
}

type Service struct {
	homeDir string
}

func NewService() *Service {
	home, _ := os.UserHomeDir()
	return &Service{homeDir: home}
}

func (s *Service) Close() error { return nil }

func runBin(ctx context.Context, timeout time.Duration, bin string, args ...string) execResult {
	if timeout <= 0 {
		timeout = 20 * time.Second
	}
	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.CommandContext(cctx, bin, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	res := execResult{
		stdout: stdout.String(),
		stderr: stderr.String(),
	}
	if err != nil {
		if errors.Is(cctx.Err(), context.DeadlineExceeded) {
			res.timedOut = true
		}
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			res.exitCode = exitErr.ExitCode()
		} else {
			res.exitCode = 1
		}
		if strings.TrimSpace(res.stderr) == "" {
			res.stderr = err.Error()
		}
	}
	return res
}

func (s *Service) resolveKeychainPath(scope string) string {
	switch scope {
	case "login":
		return filepath.Join(s.homeDir, "Library/Keychains/login.keychain-db")
	case "system":
		return "/Library/Keychains/System.keychain"
	case "system-roots":
		return "/System/Library/Keychains/SystemRootCertificates.keychain"
	default:
		return ""
	}
}

func assertMacOS() error {
	if runtime.GOOS != "darwin" {
		return httpx.BadRequest("本机证书管理仅支持 macOS 钥匙串")
	}
	return nil
}

func formatCommandLine(bin string, args []string) string {
	parts := make([]string, 0, len(args)+1)
	parts = append(parts, bin)
	for _, a := range args {
		parts = append(parts, shellQuote(a))
	}
	return strings.Join(parts, " ")
}

func runPrivilegedShell(ctx context.Context, shellCommand string) execResult {
	script := fmt.Sprintf(`do shell script "%s" with administrator privileges`, escapeAppleScriptString(shellCommand))
	return runBin(ctx, 60*time.Second, osascriptBin, "-e", script)
}

var (
	reUserCanceled  = regexp.MustCompile(`(?i)(-128|User canceled|用户已取消|canceled|authorization was denied)`)
	reAlreadyExists = regexp.MustCompile(`(?i)(already exists|CSSMERR_DL_INVALID)`)
	reWrongPass     = regexp.MustCompile(`(?i)(wrong password|MAC verify error|Passphrase)`)
	reBadCN         = regexp.MustCompile(`[\r\n\x00/\\="]`)
	reBadDNS        = regexp.MustCompile(`[\s\r\n\x00,=]`)
)

func explainSecurityError(res execResult, actionLabel, manualCommand string) string {
	var parts []string
	if strings.TrimSpace(res.stderr) != "" {
		parts = append(parts, strings.TrimSpace(res.stderr))
	}
	if strings.TrimSpace(res.stdout) != "" {
		parts = append(parts, strings.TrimSpace(res.stdout))
	}
	detail := strings.TrimSpace(strings.Join(parts, " "))
	cmdSuffix := ""
	if manualCommand != "" {
		cmdSuffix = "；可在本机终端执行：" + manualCommand
	}
	if res.timedOut {
		return actionLabel + "等待本机桌面授权超时" + cmdSuffix
	}
	if reUserCanceled.MatchString(detail) {
		return actionLabel + "未获桌面授权或已取消" + cmdSuffix
	}
	if detail != "" {
		return actionLabel + "失败：" + detail + cmdSuffix
	}
	return actionLabel + "失败" + cmdSuffix
}

func buildTrustArgs(action, domain string, isCa bool, certFile string) []string {
	isAdmin := domain == "admin"
	if action == "reset" {
		args := []string{"remove-trusted-cert"}
		if isAdmin {
			args = append(args, "-d")
		}
		return append(args, certFile)
	}
	resultType := "trustAsRoot"
	if action == "deny" {
		resultType = "deny"
	} else if isCa {
		resultType = "trustRoot"
	}
	args := []string{"add-trusted-cert"}
	if isAdmin {
		args = append(args, "-d")
	}
	args = append(args, "-r", resultType)
	if action == "trust_ssl" {
		args = append(args, "-p", "ssl")
	} else if action == "trust_codesign" {
		args = append(args, "-p", "codeSign")
	}
	return append(args, certFile)
}

func applyTrustWithFile(ctx context.Context, action, domain string, isCa bool, certFile string) (ok bool, errMsg *string, manualCmd string) {
	args := buildTrustArgs(action, domain, isCa, certFile)
	displayArgs := buildTrustArgs(action, domain, isCa, "<cert.crt>")
	manualCmd = formatCommandLine(securityBin, displayArgs)
	if domain == "admin" {
		manualCmd = "sudo " + manualCmd
		res := runPrivilegedShell(ctx, formatCommandLine(securityBin, args))
		if res.exitCode == 0 {
			return true, nil, manualCmd
		}
		msg := explainSecurityError(res, "写入系统信任设置", manualCmd)
		return false, &msg, manualCmd
	}
	res := runBin(ctx, 45*time.Second, securityBin, args...)
	if res.exitCode == 0 {
		return true, nil, manualCmd
	}
	msg := explainSecurityError(res, "更新用户信任设置", manualCmd)
	return false, &msg, manualCmd
}

func findMatchingTrustEntry(entries []parsedTrustEntry, label, commonName string) *parsedTrustEntry {
	for i := range entries {
		if entries[i].label == label {
			return &entries[i]
		}
	}
	for i := range entries {
		if entries[i].label == commonName {
			return &entries[i]
		}
	}
	return nil
}

func buildMachineCertificate(
	scope, kcPath string,
	entry parsedPemEntry,
	cert *x509.Certificate,
	labelMap map[string]string,
	userTrustEntries, adminTrustEntries []parsedTrustEntry,
	identityMap map[string]*parsedIdentityEntry,
	now time.Time,
) MachineCertificate {
	sha256Val := entry.sha256
	if sha256Val == "" {
		sha256Val = certSha256Hex(cert)
	}
	sha1Val := entry.sha1
	if sha1Val == "" {
		sha1Val = certSha1Hex(cert)
	}
	commonName := strings.TrimSpace(cert.Subject.CommonName)
	if commonName == "" {
		commonName = labelMap[sha256Val]
	}
	if commonName == "" {
		if len(sha256Val) >= 12 {
			commonName = sha256Val[:12]
		} else {
			commonName = "未命名证书"
		}
	}
	label := labelMap[sha256Val]
	if label == "" {
		label = commonName
	}
	var issuerCN *string
	if icn := strings.TrimSpace(cert.Issuer.CommonName); icn != "" {
		issuerCN = &icn
	}
	var validFrom, validTo *string
	if !cert.NotBefore.IsZero() {
		s := cert.NotBefore.UTC().Format("2006-01-02T15:04:05.000Z")
		validFrom = &s
	}
	if !cert.NotAfter.IsZero() {
		s := cert.NotAfter.UTC().Format("2006-01-02T15:04:05.000Z")
		validTo = &s
	}
	daysRemaining, expiryStatus := computeExpiryStatus(cert.NotAfter, now)

	identity := identityMap[sha1Val]
	hasPrivateKey := identity != nil
	identityIssues := []string{}
	if identity != nil && len(identity.issues) > 0 {
		identityIssues = append(identityIssues, identity.issues...)
	}
	serial := ""
	if cert.SerialNumber != nil {
		serial = strings.ToUpper(cert.SerialNumber.Text(16))
	}

	return MachineCertificate{
		ID:               scope + ":" + sha256Val,
		Keychain:         scope,
		KeychainLabel:    KeychainLabels[scope],
		KeychainPath:     kcPath,
		Writable:         isWritableKeychain(scope),
		Label:            label,
		CommonName:       commonName,
		Subject:          cert.Subject.String(),
		Issuer:           cert.Issuer.String(),
		IssuerCommonName: issuerCN,
		SerialNumber:     serial,
		Sha256:           sha256Val,
		Sha1:             sha1Val,
		Fingerprint256:   certFingerprint256(cert),
		SubjectAltNames:  certSubjectAltNames(cert),
		ValidFrom:        validFrom,
		ValidTo:          validTo,
		DaysRemaining:    daysRemaining,
		ExpiryStatus:     expiryStatus,
		IsCa:             cert.IsCA,
		IsSelfSigned:     cert.CheckSignatureFrom(cert) == nil,
		KeyUsage:         certKeyUsageList(cert),
		HasPrivateKey:    hasPrivateKey,
		IdentityIssues:   identityIssues,
		UserTrust:        summarizeTrustEntry(findMatchingTrustEntry(userTrustEntries, label, commonName)),
		AdminTrust:       summarizeTrustEntry(findMatchingTrustEntry(adminTrustEntries, label, commonName)),
		Pem:              entry.pem,
	}
}

func (s *Service) readKeychainEntries(
	ctx context.Context,
	scope string,
	userTrustEntries, adminTrustEntries []parsedTrustEntry,
	identityMap map[string]*parsedIdentityEntry,
) (bool, []MachineCertificate) {
	kcPath := s.resolveKeychainPath(scope)
	if _, err := os.Stat(kcPath); err != nil {
		return false, []MachineCertificate{}
	}
	var pemDumpRes, attrDumpRes execResult
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		pemDumpRes = runBin(ctx, 20*time.Second, securityBin, "find-certificate", "-a", "-Z", "-p", kcPath)
	}()
	go func() {
		defer wg.Done()
		attrDumpRes = runBin(ctx, 20*time.Second, securityBin, "find-certificate", "-a", "-Z", kcPath)
	}()
	wg.Wait()

	if pemDumpRes.exitCode != 0 && strings.TrimSpace(pemDumpRes.stdout) == "" {
		return false, []MachineCertificate{}
	}
	pemEntries := parseSecurityPemDump(pemDumpRes.stdout)
	labelMap := parseSecurityAttrLabels(attrDumpRes.stdout)
	now := time.Now()
	items := make([]MachineCertificate, 0, len(pemEntries))
	for _, entry := range pemEntries {
		cert, err := parseX509FromPEM(entry.pem)
		if err != nil {
			continue
		}
		items = append(items, buildMachineCertificate(scope, kcPath, entry, cert, labelMap, userTrustEntries, adminTrustEntries, identityMap, now))
	}
	return true, items
}

func (s *Service) findSingleCertificate(ctx context.Context, scope, sha256Hex string) (MachineCertificate, error) {
	if err := assertMacOS(); err != nil {
		return MachineCertificate{}, err
	}
	if !isValidSha256(sha256Hex) {
		return MachineCertificate{}, httpx.BadRequest("证书 SHA-256 指纹格式无效")
	}
	kcPath := s.resolveKeychainPath(scope)
	if _, err := os.Stat(kcPath); err != nil {
		return MachineCertificate{}, httpx.NotFound("目标钥匙串文件不存在")
	}

	var pemDumpRes, attrDumpRes, userTrustRes, adminTrustRes, basicIdRes execResult
	var wg sync.WaitGroup
	wg.Add(5)
	go func() { defer wg.Done(); pemDumpRes = runBin(ctx, 20*time.Second, securityBin, "find-certificate", "-a", "-Z", "-p", kcPath) }()
	go func() { defer wg.Done(); attrDumpRes = runBin(ctx, 20*time.Second, securityBin, "find-certificate", "-a", "-Z", kcPath) }()
	go func() { defer wg.Done(); userTrustRes = runBin(ctx, 20*time.Second, securityBin, "dump-trust-settings") }()
	go func() { defer wg.Done(); adminTrustRes = runBin(ctx, 20*time.Second, securityBin, "dump-trust-settings", "-d") }()
	go func() { defer wg.Done(); basicIdRes = runBin(ctx, 20*time.Second, securityBin, "find-identity") }()
	wg.Wait()

	targetSha := strings.ToUpper(sha256Hex)
	var matchedEntry *parsedPemEntry
	var matchedCert *x509.Certificate
	for _, item := range parseSecurityPemDump(pemDumpRes.stdout) {
		if strings.EqualFold(item.sha256, targetSha) {
			if c, err := parseX509FromPEM(item.pem); err == nil {
				cp := item
				matchedEntry = &cp
				matchedCert = c
				break
			}
		}
		if c, err := parseX509FromPEM(item.pem); err == nil && certSha256Hex(c) == targetSha {
			cp := item
			matchedEntry = &cp
			matchedCert = c
			break
		}
	}
	if matchedEntry == nil || matchedCert == nil {
		return MachineCertificate{}, httpx.NotFound("在指定钥匙串中找不到该证书")
	}

	labelMap := parseSecurityAttrLabels(attrDumpRes.stdout)
	var userTrustEntries, adminTrustEntries []parsedTrustEntry
	if userTrustRes.exitCode == 0 {
		userTrustEntries = parseDumpTrustSettings(userTrustRes.stdout)
	}
	if adminTrustRes.exitCode == 0 {
		adminTrustEntries = parseDumpTrustSettings(adminTrustRes.stdout)
	}
	identityMap := parseFindIdentityOutput(basicIdRes.stdout)

	return buildMachineCertificate(scope, kcPath, *matchedEntry, matchedCert, labelMap, userTrustEntries, adminTrustEntries, identityMap, time.Now()), nil
}

func (s *Service) ListCertificates(ctx context.Context, includeSystemRoots bool) CertificatesListResponse {
	readAt := time.Now().Unix()
	if runtime.GOOS != "darwin" {
		reason := "本机证书管理仅支持 macOS（读取系统钥匙串）"
		return CertificatesListResponse{
			Supported:          false,
			UnsupportedReason:  &reason,
			ReadAt:             readAt,
			IncludeSystemRoots: includeSystemRoots,
			Keychains:          []KeychainSummaryItem{},
			Summary:            CertificatesSummary{},
			Certificates:       []MachineCertificate{},
		}
	}

	var userTrustRes, adminTrustRes, basicIdRes, codesignIdRes execResult
	var wg sync.WaitGroup
	wg.Add(4)
	go func() { defer wg.Done(); userTrustRes = runBin(ctx, 20*time.Second, securityBin, "dump-trust-settings") }()
	go func() { defer wg.Done(); adminTrustRes = runBin(ctx, 20*time.Second, securityBin, "dump-trust-settings", "-d") }()
	go func() { defer wg.Done(); basicIdRes = runBin(ctx, 20*time.Second, securityBin, "find-identity") }()
	go func() { defer wg.Done(); codesignIdRes = runBin(ctx, 20*time.Second, securityBin, "find-identity", "-p", "codesigning") }()
	wg.Wait()

	var userTrustEntries, adminTrustEntries []parsedTrustEntry
	if userTrustRes.exitCode == 0 {
		userTrustEntries = parseDumpTrustSettings(userTrustRes.stdout)
	}
	if adminTrustRes.exitCode == 0 {
		adminTrustEntries = parseDumpTrustSettings(adminTrustRes.stdout)
	}
	identityMap := parseFindIdentityOutput(basicIdRes.stdout)
	for sha1Val, csEntry := range parseFindIdentityOutput(codesignIdRes.stdout) {
		if existing, ok := identityMap[sha1Val]; ok {
			for _, issue := range csEntry.issues {
				found := false
				for _, x := range existing.issues {
					if x == issue {
						found = true
						break
					}
				}
				if !found {
					existing.issues = append(existing.issues, issue)
				}
			}
		} else {
			identityMap[sha1Val] = csEntry
		}
	}

	scopes := []string{"login", "system"}
	if includeSystemRoots {
		scopes = append(scopes, "system-roots")
	}

	type kcRead struct {
		scope  string
		loaded bool
		items  []MachineCertificate
	}
	reads := make([]kcRead, len(scopes))
	var rwg sync.WaitGroup
	for i, sc := range scopes {
		rwg.Add(1)
		go func(idx int, scope string) {
			defer rwg.Done()
			loaded, items := s.readKeychainEntries(ctx, scope, userTrustEntries, adminTrustEntries, identityMap)
			reads[idx] = kcRead{scope: scope, loaded: loaded, items: items}
		}(i, sc)
	}
	rwg.Wait()

	certificates := []MachineCertificate{}
	keychains := make([]KeychainSummaryItem, 0, len(reads))
	var summary CertificatesSummary

	for _, r := range reads {
		certificates = append(certificates, r.items...)
		keychains = append(keychains, KeychainSummaryItem{
			Scope:    r.scope,
			Label:    KeychainLabels[r.scope],
			Path:     s.resolveKeychainPath(r.scope),
			Writable: isWritableKeychain(r.scope),
			Count:    len(r.items),
			Loaded:   r.loaded,
		})
		switch r.scope {
		case "login":
			summary.LoginCount = len(r.items)
		case "system":
			summary.SystemCount = len(r.items)
		case "system-roots":
			summary.SystemRootsCount = len(r.items)
		}
	}

	scopeRank := func(sc string) int {
		switch sc {
		case "login":
			return 0
		case "system":
			return 1
		default:
			return 2
		}
	}
	expiryRank := func(e string) int {
		switch e {
		case "expired":
			return 0
		case "expiring_soon":
			return 1
		default:
			return 2
		}
	}
	sort.Slice(certificates, func(i, j int) bool {
		a, b := certificates[i], certificates[j]
		if sr := scopeRank(a.Keychain) - scopeRank(b.Keychain); sr != 0 {
			return sr < 0
		}
		if er := expiryRank(a.ExpiryStatus) - expiryRank(b.ExpiryStatus); er != 0 {
			return er < 0
		}
		if a.HasPrivateKey != b.HasPrivateKey {
			return a.HasPrivateKey
		}
		return strings.ToLower(a.CommonName) < strings.ToLower(b.CommonName)
	})

	summary.Total = len(certificates)
	for _, c := range certificates {
		if c.ExpiryStatus == "expired" {
			summary.ExpiredCount++
		} else if c.ExpiryStatus == "expiring_soon" {
			summary.ExpiringSoonCount++
		}
		if c.HasPrivateKey {
			summary.WithPrivateKeyCount++
		}
		if c.Keychain != "system-roots" {
			if c.UserTrust.Summary == "always_trust" || c.UserTrust.Summary == "custom" ||
				c.AdminTrust.Summary == "always_trust" || c.AdminTrust.Summary == "custom" {
				summary.TrustedCount++
			}
		}
	}

	return CertificatesListResponse{
		Supported:          true,
		UnsupportedReason:  nil,
		ReadAt:             readAt,
		IncludeSystemRoots: includeSystemRoots,
		Keychains:          keychains,
		Summary:            summary,
		Certificates:       certificates,
	}
}

func (s *Service) VerifyCertificate(ctx context.Context, input VerifyCertificateBody) (VerifyCertificateResponse, error) {
	cert, err := s.findSingleCertificate(ctx, input.Keychain, input.Sha256)
	if err != nil {
		return VerifyCertificateResponse{}, err
	}
	var hostName *string
	if trimmed := strings.TrimSpace(input.HostName); trimmed != "" {
		if strings.ContainsAny(trimmed, "\r\n\x00") {
			return VerifyCertificateResponse{}, httpx.BadRequest("主机名不能包含控制字符")
		}
		hostName = &trimmed
	}

	dir, err := os.MkdirTemp("", "hostdeck-cert-verify-*")
	if err != nil {
		return VerifyCertificateResponse{}, err
	}
	defer os.RemoveAll(dir)

	certFile := filepath.Join(dir, "cert.pem")
	if err := os.WriteFile(certFile, []byte(cert.Pem), 0o600); err != nil {
		return VerifyCertificateResponse{}, err
	}
	buildArgs := func(f string) []string {
		args := []string{"verify-cert", "-c", f}
		if cert.IsCa {
			args = append(args, "-l")
		}
		args = append(args, "-p", input.Policy)
		if hostName != nil {
			args = append(args, "-n", *hostName)
		}
		return append(args, "-v")
	}

	res := runBin(ctx, 15*time.Second, securityBin, buildArgs(certFile)...)
	var outParts []string
	if strings.TrimSpace(res.stdout) != "" {
		outParts = append(outParts, strings.TrimSpace(res.stdout))
	}
	if strings.TrimSpace(res.stderr) != "" {
		outParts = append(outParts, strings.TrimSpace(res.stderr))
	}
	output := strings.Join(outParts, "\n")
	if output == "" {
		if res.exitCode == 0 {
			output = "验证通过"
		} else {
			output = "验证未通过"
		}
	}
	return VerifyCertificateResponse{
		Valid:         res.exitCode == 0,
		ExitCode:      res.exitCode,
		Policy:        input.Policy,
		HostName:      hostName,
		Output:        output,
		ManualCommand: formatCommandLine(securityBin, buildArgs("<cert.crt>")),
	}, nil
}

func importIntoKeychain(ctx context.Context, targetKeychain string, args, manualArgs []string, actionLabel string) error {
	if targetKeychain == "system" {
		cmd := formatCommandLine(securityBin, args)
		manual := "sudo " + formatCommandLine(securityBin, manualArgs)
		res := runPrivilegedShell(ctx, cmd)
		if res.exitCode != 0 {
			detail := res.stderr + "\n" + res.stdout
			if reAlreadyExists.MatchString(detail) {
				return httpx.Conflict("该证书已存在于系统钥匙串中")
			}
			return httpx.Forbidden(explainSecurityError(res, actionLabel, manual))
		}
		return nil
	}
	res := runBin(ctx, 30*time.Second, securityBin, args...)
	if res.exitCode != 0 {
		detail := res.stderr + "\n" + res.stdout
		if strings.Contains(strings.ToLower(detail), "already exists") {
			return httpx.Conflict("该证书已存在于登录钥匙串中")
		}
		if reWrongPass.MatchString(detail) {
			return httpx.BadRequest("证书包密码错误或格式无效")
		}
		return httpx.Internal(explainSecurityError(res, actionLabel, formatCommandLine(securityBin, manualArgs)))
	}
	return nil
}

func (s *Service) ImportCertificate(ctx context.Context, input ImportCertificateBody) (ImportCertificateResponse, error) {
	if err := assertMacOS(); err != nil {
		return ImportCertificateResponse{}, err
	}
	targetPath := s.resolveKeychainPath(input.TargetKeychain)
	if _, err := os.Stat(targetPath); err != nil {
		return ImportCertificateResponse{}, httpx.NotFound("目标钥匙串文件不存在")
	}
	if strings.ContainsRune(input.Passphrase, 0) {
		return ImportCertificateResponse{}, httpx.BadRequest("密码不能包含空字符")
	}

	var rawBuf []byte
	if b64 := strings.TrimSpace(input.ContentBase64); b64 != "" {
		decoded, err := base64.StdEncoding.DecodeString(b64)
		if err != nil {
			return ImportCertificateResponse{}, httpx.BadRequest("Base64 证书内容解码失败")
		}
		rawBuf = decoded
	} else {
		rawBuf = []byte(input.PemText)
	}
	if len(rawBuf) == 0 {
		return ImportCertificateResponse{}, httpx.BadRequest("证书内容为空")
	}
	if len(rawBuf) > maxImportBytes {
		return ImportCertificateResponse{}, httpx.BadRequest("证书文件不能超过 2 MB")
	}

	pemBlocks := rePemBlock.FindAllString(string(rawBuf), -1)
	detectedFormat := input.Format
	if detectedFormat == "auto" {
		if len(pemBlocks) > 0 {
			detectedFormat = "pem"
		} else if _, err := x509.ParseCertificate(rawBuf); err == nil {
			detectedFormat = "der"
		} else {
			detectedFormat = "p12"
		}
	}

	dir, err := os.MkdirTemp("", "hostdeck-cert-import-*")
	if err != nil {
		return ImportCertificateResponse{}, err
	}
	defer os.RemoveAll(dir)

	sha256List := []string{}
	var trustPem string
	var trustIsCa bool

	if detectedFormat == "pem" || detectedFormat == "der" {
		var blocks []string
		if detectedFormat == "pem" {
			blocks = pemBlocks
		} else {
			c, err := x509.ParseCertificate(rawBuf)
			if err != nil {
				return ImportCertificateResponse{}, httpx.BadRequest("未在内容中找到有效的 X.509 证书")
			}
			blocks = []string{string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: c.Raw}))}
		}
		if len(blocks) == 0 {
			return ImportCertificateResponse{}, httpx.BadRequest("未在内容中找到有效的 X.509 证书")
		}
		firstCert, err := parseX509FromPEM(blocks[0])
		if err != nil {
			return ImportCertificateResponse{}, httpx.BadRequest("未在内容中找到有效的 X.509 证书")
		}
		trustPem = blocks[0]
		trustIsCa = firstCert.IsCA
		for _, blk := range blocks {
			c, err := parseX509FromPEM(blk)
			if err != nil {
				return ImportCertificateResponse{}, httpx.BadRequest("PEM 中包含无效的 X.509 证书")
			}
			sha256List = append(sha256List, certSha256Hex(c))
		}
		certFile := filepath.Join(dir, "import.pem")
		if err := os.WriteFile(certFile, []byte(strings.Join(blocks, "\n")+"\n"), 0o600); err != nil {
			return ImportCertificateResponse{}, err
		}
		args := []string{"add-certificates", "-k", targetPath, certFile}
		manualArgs := []string{"add-certificates", "-k", targetPath, "<cert.crt>"}
		if err := importIntoKeychain(ctx, input.TargetKeychain, args, manualArgs, "导入证书到"+KeychainLabels[input.TargetKeychain]); err != nil {
			return ImportCertificateResponse{}, err
		}
	} else {
		p12File := filepath.Join(dir, "bundle.p12")
		passFile := filepath.Join(dir, "pass.txt")
		if err := os.WriteFile(p12File, rawBuf, 0o600); err != nil {
			return ImportCertificateResponse{}, err
		}
		if err := os.WriteFile(passFile, []byte(input.Passphrase), 0o600); err != nil {
			return ImportCertificateResponse{}, err
		}
		inspectRes := runBin(ctx, 20*time.Second, opensslBin, "pkcs12", "-in", p12File, "-nokeys", "-passin", "file:"+passFile)
		if inspectRes.exitCode != 0 {
			return ImportCertificateResponse{}, httpx.BadRequest("PKCS#12 证书包密码错误或无法解析（若为传统加密算法请确认可用）")
		}
		blocks := rePemBlock.FindAllString(inspectRes.stdout, -1)
		for idx, blk := range blocks {
			if c, err := parseX509FromPEM(blk); err == nil {
				sha256List = append(sha256List, certSha256Hex(c))
				if idx == 0 {
					trustPem = blk
					trustIsCa = c.IsCA
				}
			}
		}
		args := []string{"import", p12File, "-k", targetPath, "-f", "pkcs12", "-P", input.Passphrase, "-T", "/usr/bin/codesign", "-T", securityBin, "-A"}
		manualArgs := []string{"import", "<bundle.p12>", "-k", targetPath, "-f", "pkcs12", "-P", "<passphrase>", "-A"}
		if err := importIntoKeychain(ctx, input.TargetKeychain, args, manualArgs, "导入 PKCS#12 证书包到"+KeychainLabels[input.TargetKeychain]); err != nil {
			return ImportCertificateResponse{}, err
		}
	}

	trustApplied := false
	var trustError *string
	var manualTrustCmd *string
	if input.TrustAction != "none" && trustPem != "" {
		trustFile := filepath.Join(dir, "trust.pem")
		if err := os.WriteFile(trustFile, []byte(trustPem), 0o600); err == nil {
			ok, errMsg, manual := applyTrustWithFile(ctx, input.TrustAction, input.TrustDomain, trustIsCa, trustFile)
			trustApplied = ok
			trustError = errMsg
			manualTrustCmd = &manual
		}
	}

	importedCount := len(sha256List)
	if importedCount < 1 {
		importedCount = 1
	}
	msg := fmt.Sprintf("已导入 %d 张证书到%s", importedCount, KeychainLabels[input.TargetKeychain])
	if input.TrustAction != "none" {
		if trustApplied {
			msg = fmt.Sprintf("已导入 %d 张证书并设置信任", importedCount)
		} else {
			msg = fmt.Sprintf("证书已导入%s，但信任设置未完成", KeychainLabels[input.TargetKeychain])
		}
	}

	return ImportCertificateResponse{
		Message:            msg,
		ImportedCount:      importedCount,
		TargetKeychain:     input.TargetKeychain,
		Sha256List:         sha256List,
		TrustApplied:       trustApplied,
		TrustError:         trustError,
		ManualTrustCommand: manualTrustCmd,
	}, nil
}

func (s *Service) GenerateCertificate(ctx context.Context, input GenerateCertificateBody) (GenerateCertificateResponse, error) {
	if err := assertMacOS(); err != nil {
		return GenerateCertificateResponse{}, err
	}
	cn := strings.TrimSpace(input.CommonName)
	if cn == "" || len(cn) > 120 {
		return GenerateCertificateResponse{}, httpx.BadRequest("请填写合法的证书通用名（CN）")
	}
	if reBadCN.MatchString(cn) {
		return GenerateCertificateResponse{}, httpx.BadRequest("证书通用名不能包含换行、斜杠、等号或引号")
	}
	targetPath := s.resolveKeychainPath(input.TargetKeychain)
	if _, err := os.Stat(targetPath); err != nil {
		return GenerateCertificateResponse{}, httpx.NotFound("目标钥匙串文件不存在")
	}

	var dnsList, ipList []string
	if input.Purpose == "https" {
		for _, raw := range input.DNSNames {
			trimmed := strings.TrimSpace(raw)
			if trimmed == "" {
				continue
			}
			if reBadDNS.MatchString(trimmed) {
				return GenerateCertificateResponse{}, httpx.BadRequest("无效域名 SAN：" + trimmed)
			}
			dnsList = append(dnsList, trimmed)
		}
		for _, raw := range input.IPAddresses {
			trimmed := strings.TrimSpace(raw)
			if trimmed == "" {
				continue
			}
			if net.ParseIP(trimmed) == nil {
				return GenerateCertificateResponse{}, httpx.BadRequest("无效 IP 地址 SAN：" + trimmed)
			}
			ipList = append(ipList, trimmed)
		}
		if len(dnsList) == 0 && len(ipList) == 0 {
			if net.ParseIP(cn) != nil {
				ipList = append(ipList, cn)
			} else {
				dnsList = append(dnsList, cn)
			}
		}
	}

	cnfLines := []string{
		"[req]",
		"prompt = no",
		"distinguished_name = dn",
		"x509_extensions = v3_ext",
		"",
		"[dn]",
		"CN = " + cn,
		"",
		"[v3_ext]",
		"subjectKeyIdentifier = hash",
		"basicConstraints = critical, CA:FALSE",
	}
	if input.Purpose == "codesign" {
		cnfLines = append(cnfLines,
			"keyUsage = critical, digitalSignature",
			"extendedKeyUsage = codeSigning",
		)
	} else {
		cnfLines = append(cnfLines,
			"keyUsage = critical, digitalSignature, keyEncipherment",
			"extendedKeyUsage = serverAuth",
			"subjectAltName = @alt_names",
			"",
			"[alt_names]",
		)
		for i, d := range dnsList {
			cnfLines = append(cnfLines, fmt.Sprintf("DNS.%d = %s", i+1, d))
		}
		for i, ip := range ipList {
			cnfLines = append(cnfLines, fmt.Sprintf("IP.%d = %s", i+1, ip))
		}
	}
	cnfLines = append(cnfLines, "")

	dir, err := os.MkdirTemp("", "hostdeck-cert-gen-*")
	if err != nil {
		return GenerateCertificateResponse{}, err
	}
	defer os.RemoveAll(dir)

	cnfFile := filepath.Join(dir, "openssl.cnf")
	keyFile := filepath.Join(dir, "key.pem")
	certFile := filepath.Join(dir, "cert.pem")
	p12File := filepath.Join(dir, "cert.p12")
	passFile := filepath.Join(dir, "pass.txt")
	const ephemeralPass = "hostdeck-ephemeral"

	if err := os.WriteFile(cnfFile, []byte(strings.Join(cnfLines, "\n")), 0o600); err != nil {
		return GenerateCertificateResponse{}, err
	}
	if err := os.WriteFile(passFile, []byte(ephemeralPass), 0o600); err != nil {
		return GenerateCertificateResponse{}, err
	}

	validityDays := 825
	if input.ValidityDays != nil {
		validityDays = *input.ValidityDays
	}

	genRes := runBin(ctx, 20*time.Second, opensslBin,
		"req", "-x509", "-newkey", "rsa:2048", "-nodes",
		"-keyout", keyFile, "-out", certFile,
		"-days", strconv.Itoa(validityDays), "-config", cnfFile,
	)
	if genRes.exitCode != 0 {
		detail := strings.TrimSpace(genRes.stderr)
		if detail == "" {
			detail = "openssl 异常"
		}
		return GenerateCertificateResponse{}, httpx.Internal("生成自签证书失败：" + detail)
	}

	p12Res := runBin(ctx, 20*time.Second, opensslBin,
		"pkcs12", "-export", "-out", p12File, "-inkey", keyFile,
		"-in", certFile, "-name", cn, "-passout", "file:"+passFile,
	)
	if p12Res.exitCode != 0 {
		detail := strings.TrimSpace(p12Res.stderr)
		if detail == "" {
			detail = "openssl 异常"
		}
		return GenerateCertificateResponse{}, httpx.Internal("打包 PKCS#12 失败：" + detail)
	}

	certPemBytes, err := os.ReadFile(certFile)
	if err != nil {
		return GenerateCertificateResponse{}, err
	}
	parsedCert, err := parseX509FromPEM(string(certPemBytes))
	if err != nil {
		return GenerateCertificateResponse{}, err
	}
	sha256Val := certSha256Hex(parsedCert)

	args := []string{"import", p12File, "-k", targetPath, "-f", "pkcs12", "-P", ephemeralPass, "-T", "/usr/bin/codesign", "-T", securityBin, "-A"}
	manualArgs := []string{"import", "<cert.p12>", "-k", targetPath, "-f", "pkcs12", "-A"}
	if err := importIntoKeychain(ctx, input.TargetKeychain, args, manualArgs, "导入新生成证书到"+KeychainLabels[input.TargetKeychain]); err != nil {
		return GenerateCertificateResponse{}, err
	}

	trustApplied := false
	var trustError *string
	var manualTrustCmd *string
	if input.TrustAction != "none" {
		ok, errMsg, manual := applyTrustWithFile(ctx, input.TrustAction, input.TrustDomain, false, certFile)
		trustApplied = ok
		trustError = errMsg
		manualTrustCmd = &manual
	}

	msg := fmt.Sprintf("已生成并导入「%s」到%s", cn, KeychainLabels[input.TargetKeychain])
	if input.TrustAction != "none" {
		if trustApplied {
			msg = fmt.Sprintf("已生成「%s」、导入钥匙串并完成信任设置", cn)
		} else {
			msg = fmt.Sprintf("已生成并导入「%s」，但信任设置未完成", cn)
		}
	}

	return GenerateCertificateResponse{
		Message:            msg,
		CommonName:         cn,
		Sha256:             &sha256Val,
		TargetKeychain:     input.TargetKeychain,
		TrustApplied:       trustApplied,
		TrustError:         trustError,
		ManualTrustCommand: manualTrustCmd,
	}, nil
}

func (s *Service) UpdateCertificateTrust(ctx context.Context, input UpdateCertificateTrustBody) (string, error) {
	cert, err := s.findSingleCertificate(ctx, input.Keychain, input.Sha256)
	if err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp("", "hostdeck-cert-trust-*")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(dir)

	certFile := filepath.Join(dir, "cert.pem")
	if err := os.WriteFile(certFile, []byte(cert.Pem), 0o600); err != nil {
		return "", err
	}
	ok, errMsg, _ := applyTrustWithFile(ctx, input.Action, input.Domain, cert.IsCa, certFile)
	if !ok {
		msg := "修改证书信任设置未完成"
		if errMsg != nil && *errMsg != "" {
			msg = *errMsg
		}
		return "", httpx.Forbidden(msg)
	}
	actionNames := map[string]string{
		"trust_all":      "设为始终信任（全部策略）",
		"trust_ssl":      "设为始终信任（SSL/TLS）",
		"trust_codesign": "设为始终信任（代码签名）",
		"deny":           "设为永不信任",
		"reset":          "清除自定义信任设置",
	}
	domainLabel := "当前用户信任域"
	if input.Domain == "admin" {
		domainLabel = "系统信任域"
	}
	return fmt.Sprintf("已将「%s」在%s%s", cert.CommonName, domainLabel, actionNames[input.Action]), nil
}

func (s *Service) DeleteCertificate(ctx context.Context, input DeleteCertificateBody) (string, error) {
	if err := assertMacOS(); err != nil {
		return "", err
	}
	if input.Keychain == "system-roots" {
		return "", httpx.Forbidden("系统自带根证书受 macOS SIP 保护，无法删除")
	}
	cert, err := s.findSingleCertificate(ctx, input.Keychain, input.Sha256)
	if err != nil {
		return "", err
	}
	alsoRemoveTrust := true
	if input.AlsoRemoveTrust != nil {
		alsoRemoveTrust = *input.AlsoRemoveTrust
	}
	kcPath := s.resolveKeychainPath(input.Keychain)
	args := []string{"delete-certificate"}
	if alsoRemoveTrust {
		args = append(args, "-t")
	}
	args = append(args, "-Z", cert.Sha256, kcPath)
	cmd := formatCommandLine(securityBin, args)

	if input.Keychain == "system" {
		res := runPrivilegedShell(ctx, cmd)
		if res.exitCode != 0 {
			return "", httpx.Forbidden(explainSecurityError(res, "从系统钥匙串删除证书", "sudo "+cmd))
		}
	} else {
		res := runBin(ctx, 20*time.Second, securityBin, args...)
		if res.exitCode != 0 {
			return "", httpx.Internal(explainSecurityError(res, "从登录钥匙串删除证书", cmd))
		}
	}
	return fmt.Sprintf("已从%s删除「%s」", KeychainLabels[input.Keychain], cert.CommonName), nil
}

func (s *Service) ExportCertificate(ctx context.Context, scope, sha256Hex string) (pemText string, filename string, err error) {
	cert, err := s.findSingleCertificate(ctx, scope, sha256Hex)
	if err != nil {
		return "", "", err
	}
	return cert.Pem, sanitizeDownloadFilename(cert.CommonName), nil
}
