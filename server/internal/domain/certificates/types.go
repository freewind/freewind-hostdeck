package certificates

import (
	"crypto/sha1"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var KeychainLabels = map[string]string{
	"login":        "登录钥匙串",
	"system":       "系统钥匙串",
	"system-roots": "系统自带根证书",
}

var (
	reSha256          = regexp.MustCompile(`^[0-9A-Fa-f]{64}$`)
	reSha256Line      = regexp.MustCompile(`^SHA-256 hash:\s*([0-9A-Fa-f]{64})\s*$`)
	reSha1Line        = regexp.MustCompile(`^SHA-1 hash:\s*([0-9A-Fa-f]{40})\s*$`)
	reLablLine        = regexp.MustCompile(`^\s*"labl"<blob>="(.*)"\s*$`)
	reCertTrustLine   = regexp.MustCompile(`^Cert\s+\d+:\s*(.+?)\s*$`)
	reTrustSetting    = regexp.MustCompile(`^\s*Trust Setting\s+\d+:`)
	reTrustKV         = regexp.MustCompile(`^\s*([^:]+?)\s*:\s*(.+?)\s*$`)
	reIdentityLine    = regexp.MustCompile(`^\s*\d+\)\s*([0-9A-Fa-f]{40})\s+"([^"]*)"(?:\s+\(([^)]+)\))?\s*$`)
	rePemBlock        = regexp.MustCompile(`-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----`)
	reDotRun          = regexp.MustCompile(`\.{2,}`)
	reUnsafeFileChars = regexp.MustCompile(`[^\w.\-\p{Han}]+`)
	reTrimFileEdge    = regexp.MustCompile(`^[._-]+|[._-]+$`)
)

func isValidKeychain(s string) bool {
	return s == "login" || s == "system" || s == "system-roots"
}

func isWritableKeychain(s string) bool {
	return s == "login" || s == "system"
}

func isValidTrustAction(s string) bool {
	switch s {
	case "trust_all", "trust_ssl", "trust_codesign", "deny", "reset":
		return true
	}
	return false
}

func isValidImportTrustAction(s string) bool {
	switch s {
	case "none", "trust_all", "trust_ssl", "trust_codesign":
		return true
	}
	return false
}

func isValidVerifyPolicy(s string) bool {
	return s == "basic" || s == "ssl" || s == "codeSign"
}

func isValidPurpose(s string) bool {
	return s == "https" || s == "codesign"
}

func isValidTrustDomain(s string) bool {
	return s == "user" || s == "admin"
}

func isValidSha256(s string) bool {
	return reSha256.MatchString(s)
}

type CertificateTrustPolicy struct {
	Policy        *string  `json:"policy"`
	ResultType    *string  `json:"resultType"`
	AllowedErrors []string `json:"allowedErrors"`
}

type CertificateTrustDomain struct {
	Configured bool                     `json:"configured"`
	Summary    string                   `json:"summary"`
	Policies   []CertificateTrustPolicy `json:"policies"`
}

type MachineCertificate struct {
	ID               string                 `json:"id"`
	Keychain         string                 `json:"keychain"`
	KeychainLabel    string                 `json:"keychainLabel"`
	KeychainPath     string                 `json:"keychainPath"`
	Writable         bool                   `json:"writable"`
	Label            string                 `json:"label"`
	CommonName       string                 `json:"commonName"`
	Subject          string                 `json:"subject"`
	Issuer           string                 `json:"issuer"`
	IssuerCommonName *string                `json:"issuerCommonName"`
	SerialNumber     string                 `json:"serialNumber"`
	Sha256           string                 `json:"sha256"`
	Sha1             string                 `json:"sha1"`
	Fingerprint256   string                 `json:"fingerprint256"`
	SubjectAltNames  []string               `json:"subjectAltNames"`
	ValidFrom        *string                `json:"validFrom"`
	ValidTo          *string                `json:"validTo"`
	DaysRemaining    *int                   `json:"daysRemaining"`
	ExpiryStatus     string                 `json:"expiryStatus"`
	IsCa             bool                   `json:"isCa"`
	IsSelfSigned     bool                   `json:"isSelfSigned"`
	KeyUsage         []string               `json:"keyUsage"`
	HasPrivateKey    bool                   `json:"hasPrivateKey"`
	IdentityIssues   []string               `json:"identityIssues"`
	UserTrust        CertificateTrustDomain `json:"userTrust"`
	AdminTrust       CertificateTrustDomain `json:"adminTrust"`
	Pem              string                 `json:"pem"`
}

type KeychainSummaryItem struct {
	Scope    string `json:"scope"`
	Label    string `json:"label"`
	Path     string `json:"path"`
	Writable bool   `json:"writable"`
	Count    int    `json:"count"`
	Loaded   bool   `json:"loaded"`
}

type CertificatesSummary struct {
	Total               int `json:"total"`
	LoginCount          int `json:"loginCount"`
	SystemCount         int `json:"systemCount"`
	SystemRootsCount    int `json:"systemRootsCount"`
	ExpiredCount        int `json:"expiredCount"`
	ExpiringSoonCount   int `json:"expiringSoonCount"`
	WithPrivateKeyCount int `json:"withPrivateKeyCount"`
	TrustedCount        int `json:"trustedCount"`
}

type CertificatesListResponse struct {
	Supported          bool                  `json:"supported"`
	UnsupportedReason  *string               `json:"unsupportedReason"`
	ReadAt             int64                 `json:"readAt"`
	IncludeSystemRoots bool                  `json:"includeSystemRoots"`
	Keychains          []KeychainSummaryItem `json:"keychains"`
	Summary            CertificatesSummary   `json:"summary"`
	Certificates       []MachineCertificate  `json:"certificates"`
}

type VerifyCertificateBody struct {
	Keychain string `json:"keychain"`
	Sha256   string `json:"sha256"`
	Policy   string `json:"policy"`
	HostName string `json:"hostName"`
}

type VerifyCertificateResponse struct {
	Valid         bool    `json:"valid"`
	ExitCode      int     `json:"exitCode"`
	Policy        string  `json:"policy"`
	HostName      *string `json:"hostName"`
	Output        string  `json:"output"`
	ManualCommand string  `json:"manualCommand"`
}

type ImportCertificateBody struct {
	ContentBase64  string `json:"contentBase64"`
	PemText        string `json:"pemText"`
	Format         string `json:"format"`
	Passphrase     string `json:"passphrase"`
	TargetKeychain string `json:"targetKeychain"`
	TrustAction    string `json:"trustAction"`
	TrustDomain    string `json:"trustDomain"`
}

type ImportCertificateResponse struct {
	Message            string   `json:"message"`
	ImportedCount      int      `json:"importedCount"`
	TargetKeychain     string   `json:"targetKeychain"`
	Sha256List         []string `json:"sha256List"`
	TrustApplied       bool     `json:"trustApplied"`
	TrustError         *string  `json:"trustError"`
	ManualTrustCommand *string  `json:"manualTrustCommand"`
}

type GenerateCertificateBody struct {
	CommonName     string   `json:"commonName"`
	Purpose        string   `json:"purpose"`
	DNSNames       []string `json:"dnsNames"`
	IPAddresses    []string `json:"ipAddresses"`
	ValidityDays   *int     `json:"validityDays"`
	TargetKeychain string   `json:"targetKeychain"`
	TrustAction    string   `json:"trustAction"`
	TrustDomain    string   `json:"trustDomain"`
}

type GenerateCertificateResponse struct {
	Message            string  `json:"message"`
	CommonName         string  `json:"commonName"`
	Sha256             *string `json:"sha256"`
	TargetKeychain     string  `json:"targetKeychain"`
	TrustApplied       bool    `json:"trustApplied"`
	TrustError         *string `json:"trustError"`
	ManualTrustCommand *string `json:"manualTrustCommand"`
}

type UpdateCertificateTrustBody struct {
	Keychain string `json:"keychain"`
	Sha256   string `json:"sha256"`
	Domain   string `json:"domain"`
	Action   string `json:"action"`
}

type DeleteCertificateBody struct {
	Keychain        string `json:"keychain"`
	Sha256          string `json:"sha256"`
	AlsoRemoveTrust *bool  `json:"alsoRemoveTrust"`
}

type parsedPemEntry struct {
	sha256 string
	sha1   string
	pem    string
}

type parsedTrustEntry struct {
	label    string
	policies []CertificateTrustPolicy
}

type parsedIdentityEntry struct {
	sha1   string
	label  string
	issues []string
}

func decodeSecurityBlobString(raw string) string {
	var out []byte
	for i := 0; i < len(raw); i++ {
		if raw[i] == '\\' && i+3 < len(raw) {
			oct := raw[i+1 : i+4]
			if oct[0] >= '0' && oct[0] <= '7' && oct[1] >= '0' && oct[1] <= '7' && oct[2] >= '0' && oct[2] <= '7' {
				if v, err := strconv.ParseUint(oct, 8, 8); err == nil {
					out = append(out, byte(v))
					i += 3
					continue
				}
			}
		}
		out = append(out, raw[i])
	}
	return string(out)
}

func parseSecurityPemDump(raw string) []parsedPemEntry {
	var entries []parsedPemEntry
	var curSha256, curSha1 string
	var pemLines []string
	inPem := false

	for _, rawLine := range strings.Split(raw, "\n") {
		line := strings.TrimRight(rawLine, "\r\t ")
		if inPem {
			pemLines = append(pemLines, line)
			if strings.TrimSpace(line) == "-----END CERTIFICATE-----" {
				entries = append(entries, parsedPemEntry{
					sha256: curSha256,
					sha1:   curSha1,
					pem:    strings.Join(pemLines, "\n") + "\n",
				})
				curSha256 = ""
				curSha1 = ""
				pemLines = nil
				inPem = false
			}
			continue
		}
		if m := reSha256Line.FindStringSubmatch(line); len(m) == 2 {
			curSha256 = strings.ToUpper(m[1])
			continue
		}
		if m := reSha1Line.FindStringSubmatch(line); len(m) == 2 {
			curSha1 = strings.ToUpper(m[1])
			continue
		}
		if strings.TrimSpace(line) == "-----BEGIN CERTIFICATE-----" {
			inPem = true
			pemLines = []string{"-----BEGIN CERTIFICATE-----"}
		}
	}
	return entries
}

func parseSecurityAttrLabels(raw string) map[string]string {
	m := make(map[string]string)
	curSha256 := ""
	for _, rawLine := range strings.Split(raw, "\n") {
		line := strings.TrimRight(rawLine, "\r")
		if match := reSha256Line.FindStringSubmatch(line); len(match) == 2 {
			curSha256 = strings.ToUpper(match[1])
			continue
		}
		if curSha256 == "" {
			continue
		}
		if match := reLablLine.FindStringSubmatch(line); len(match) == 2 {
			decoded := strings.TrimSpace(decodeSecurityBlobString(match[1]))
			if decoded != "" {
				if _, exists := m[curSha256]; !exists {
					m[curSha256] = decoded
				}
			}
		}
	}
	return m
}

func parseDumpTrustSettings(raw string) []parsedTrustEntry {
	var entries []parsedTrustEntry
	var curEntry *parsedTrustEntry
	var curPolicy *CertificateTrustPolicy

	flushPolicy := func() {
		if curEntry != nil && curPolicy != nil {
			curEntry.policies = append(curEntry.policies, *curPolicy)
			curPolicy = nil
		}
	}
	flushEntry := func() {
		flushPolicy()
		if curEntry != nil {
			entries = append(entries, *curEntry)
			curEntry = nil
		}
	}

	for _, rawLine := range strings.Split(raw, "\n") {
		line := strings.TrimRight(rawLine, "\r")
		if m := reCertTrustLine.FindStringSubmatch(line); len(m) == 2 {
			flushEntry()
			curEntry = &parsedTrustEntry{
				label:    decodeSecurityBlobString(m[1]),
				policies: []CertificateTrustPolicy{},
			}
			continue
		}
		if curEntry == nil {
			continue
		}
		if reTrustSetting.MatchString(line) {
			flushPolicy()
			curPolicy = &CertificateTrustPolicy{AllowedErrors: []string{}}
			continue
		}
		if curPolicy == nil {
			continue
		}
		m := reTrustKV.FindStringSubmatch(line)
		if len(m) != 3 {
			continue
		}
		key := strings.TrimSpace(m[1])
		val := strings.TrimSpace(m[2])
		switch key {
		case "Policy OID":
			v := val
			curPolicy.Policy = &v
		case "Result Type":
			v := val
			curPolicy.ResultType = &v
		case "Allowed Error":
			if val != "" {
				curPolicy.AllowedErrors = append(curPolicy.AllowedErrors, val)
			}
		}
	}
	flushEntry()
	return entries
}

func summarizeTrustEntry(entry *parsedTrustEntry) CertificateTrustDomain {
	if entry == nil {
		return CertificateTrustDomain{
			Configured: false,
			Summary:    "none",
			Policies:   []CertificateTrustPolicy{},
		}
	}
	if len(entry.policies) == 0 {
		return CertificateTrustDomain{
			Configured: true,
			Summary:    "always_trust",
			Policies:   []CertificateTrustPolicy{},
		}
	}
	summary := "custom"
	for _, p := range entry.policies {
		if p.ResultType != nil && *p.ResultType == "deny" {
			summary = "deny"
			break
		}
	}
	return CertificateTrustDomain{
		Configured: true,
		Summary:    summary,
		Policies:   entry.policies,
	}
}

func parseFindIdentityOutput(raw string) map[string]*parsedIdentityEntry {
	m := make(map[string]*parsedIdentityEntry)
	for _, rawLine := range strings.Split(raw, "\n") {
		line := strings.TrimRight(rawLine, "\r")
		match := reIdentityLine.FindStringSubmatch(line)
		if len(match) < 3 {
			continue
		}
		sha1Hex := strings.ToUpper(match[1])
		label := decodeSecurityBlobString(match[2])
		issue := ""
		if len(match) >= 4 {
			issue = strings.TrimSpace(match[3])
		}
		if prev, ok := m[sha1Hex]; ok {
			if issue != "" {
				found := false
				for _, x := range prev.issues {
					if x == issue {
						found = true
						break
					}
				}
				if !found {
					prev.issues = append(prev.issues, issue)
				}
			}
		} else {
			issues := []string{}
			if issue != "" {
				issues = append(issues, issue)
			}
			m[sha1Hex] = &parsedIdentityEntry{
				sha1:   sha1Hex,
				label:  label,
				issues: issues,
			}
		}
	}
	return m
}

func computeExpiryStatus(notAfter time.Time, now time.Time) (*int, string) {
	if notAfter.IsZero() {
		return nil, "unknown"
	}
	days := int(math.Floor(notAfter.Sub(now).Hours() / 24.0))
	if !notAfter.After(now) {
		return &days, "expired"
	}
	if days <= 30 {
		return &days, "expiring_soon"
	}
	return &days, "valid"
}

func parseX509FromPEM(pemText string) (*x509.Certificate, error) {
	block, _ := pem.Decode([]byte(pemText))
	if block == nil {
		return nil, x509.CertificateInvalidError{}
	}
	return x509.ParseCertificate(block.Bytes)
}

func certSha256Hex(cert *x509.Certificate) string {
	sum := sha256.Sum256(cert.Raw)
	return strings.ToUpper(hex.EncodeToString(sum[:]))
}

func certFingerprint256(cert *x509.Certificate) string {
	sum := sha256.Sum256(cert.Raw)
	parts := make([]string, len(sum))
	for i, b := range sum {
		parts[i] = strings.ToUpper(hex.EncodeToString([]byte{b}))
	}
	return strings.Join(parts, ":")
}

func certSha1Hex(cert *x509.Certificate) string {
	sum := sha1.Sum(cert.Raw)
	return strings.ToUpper(hex.EncodeToString(sum[:]))
}

func certSubjectAltNames(cert *x509.Certificate) []string {
	sans := []string{}
	for _, d := range cert.DNSNames {
		sans = append(sans, "DNS:"+d)
	}
	for _, ip := range cert.IPAddresses {
		sans = append(sans, "IP Address:"+ip.String())
	}
	for _, email := range cert.EmailAddresses {
		sans = append(sans, "email:"+email)
	}
	for _, u := range cert.URIs {
		sans = append(sans, "URI:"+u.String())
	}
	return sans
}

var extKeyUsageOIDs = map[x509.ExtKeyUsage]string{
	x509.ExtKeyUsageAny:                        "2.5.29.37.0",
	x509.ExtKeyUsageServerAuth:                 "1.3.6.1.5.5.7.3.1",
	x509.ExtKeyUsageClientAuth:                 "1.3.6.1.5.5.7.3.2",
	x509.ExtKeyUsageCodeSigning:                "1.3.6.1.5.5.7.3.3",
	x509.ExtKeyUsageEmailProtection:            "1.3.6.1.5.5.7.3.4",
	x509.ExtKeyUsageIPSECEndSystem:             "1.3.6.1.5.5.7.3.5",
	x509.ExtKeyUsageIPSECTunnel:                "1.3.6.1.5.5.7.3.6",
	x509.ExtKeyUsageIPSECUser:                  "1.3.6.1.5.5.7.3.7",
	x509.ExtKeyUsageTimeStamping:               "1.3.6.1.5.5.7.3.8",
	x509.ExtKeyUsageOCSPSigning:                "1.3.6.1.5.5.7.3.9",
	x509.ExtKeyUsageMicrosoftServerGatedCrypto: "1.3.6.1.4.1.311.10.3.3",
	x509.ExtKeyUsageNetscapeServerGatedCrypto:  "2.16.840.1.113730.4.1",
}

func certKeyUsageList(cert *x509.Certificate) []string {
	out := []string{}
	for _, u := range cert.ExtKeyUsage {
		if oid, ok := extKeyUsageOIDs[u]; ok {
			out = append(out, oid)
		}
	}
	for _, oid := range cert.UnknownExtKeyUsage {
		out = append(out, oid.String())
	}
	return out
}

func shellQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", `'\''`) + "'"
}

func escapeAppleScriptString(value string) string {
	s := strings.ReplaceAll(value, `\`, `\\`)
	return strings.ReplaceAll(s, `"`, `\"`)
}

func sanitizeDownloadFilename(name string) string {
	cleaned := strings.TrimSpace(name)
	cleaned = reDotRun.ReplaceAllString(cleaned, "_")
	cleaned = reUnsafeFileChars.ReplaceAllString(cleaned, "_")
	cleaned = reTrimFileEdge.ReplaceAllString(cleaned, "")
	if cleaned == "" {
		cleaned = "certificate"
	}
	return cleaned + ".crt"
}
