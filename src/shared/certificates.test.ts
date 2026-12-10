import {
  computeExpiryStatus,
  decodeSecurityBlobString,
  extractCnFromDistinguishedName,
  parseDumpTrustSettings,
  parseFindIdentityOutput,
  parseSecurityAttrLabels,
  parseSecurityPemDump,
  sanitizeDownloadFilename,
  shellQuote,
  summarizeTrustEntry,
} from "@shared/certificates"
import { describe, expect, it } from "vitest"

describe("shared/certificates pure parsers", () => {
  it("extracts CN from newline or slash DN formats", () => {
    expect(
      extractCnFromDistinguishedName("C=US\nO=Example\nCN=dev.local")
    ).toBe("dev.local")
    expect(
      extractCnFromDistinguishedName("/O=Freewind/CN=FreewindDev Local Dev")
    ).toBe("FreewindDev Local Dev")
    expect(extractCnFromDistinguishedName("O=NoCommonName")).toBeNull()
  })

  it("decodes octal UTF-8 sequences emitted by macOS security", () => {
    expect(decodeSecurityBlobString("\\346\\265\\213\\350\\257\\225 CA")).toBe(
      "测试 CA"
    )
  })

  it("parses find-certificate -a -Z -p and -a -Z outputs cleanly", () => {
    const pemDump = [
      "SHA-256 hash: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "SHA-1 hash: BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
      "-----BEGIN CERTIFICATE-----",
      "MIIB",
      "-----END CERTIFICATE-----",
      "SHA-256 hash: CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
      "SHA-1 hash: DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD",
      "-----BEGIN CERTIFICATE-----",
      "MIIC",
      "-----END CERTIFICATE-----",
    ].join("\n")

    expect(parseSecurityPemDump(pemDump)).toMatchInlineSnapshot(`
      [
        {
          "pem": "-----BEGIN CERTIFICATE-----
      MIIB
      -----END CERTIFICATE-----
      ",
          "sha1": "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
          "sha256": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        },
        {
          "pem": "-----BEGIN CERTIFICATE-----
      MIIC
      -----END CERTIFICATE-----
      ",
          "sha1": "DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD",
          "sha256": "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
        },
      ]
    `)

    const attrDump = [
      "SHA-256 hash: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      '    "labl"<blob>="Proxyman CA"',
      "SHA-256 hash: CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
      '    "labl"<blob>="\\346\\234\\254\\346\\234\\272\\350\\257\\201\\344\\271\\246"',
    ].join("\n")

    expect([
      ...parseSecurityAttrLabels(attrDump).entries(),
    ]).toMatchInlineSnapshot(`
      [
        [
          "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
          "Proxyman CA",
        ],
        [
          "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
          "本机证书",
        ],
      ]
    `)
  })

  it("parses dump-trust-settings and summarizes trust domains", () => {
    const raw = [
      "Number of trusted certs = 3",
      "Cert 0: Proxyman CA",
      "   Number of trust settings : 0",
      "Cert 1: FreewindDev Local Dev",
      "   Number of trust settings : 1",
      "   Trust Setting 0:",
      "      Policy OID            : Code Signing",
      "Cert 2: Blocked Root",
      "   Number of trust settings : 1",
      "   Trust Setting 0:",
      "      Policy OID            : SSL",
      "      Result Type           : deny",
    ].join("\n")

    const entries = parseDumpTrustSettings(raw)
    expect(
      entries.map((e) => ({ label: e.label, ...summarizeTrustEntry(e) }))
    ).toMatchInlineSnapshot(`
        [
          {
            "configured": true,
            "label": "Proxyman CA",
            "policies": [],
            "summary": "always_trust",
          },
          {
            "configured": true,
            "label": "FreewindDev Local Dev",
            "policies": [
              {
                "allowedErrors": [],
                "policy": "Code Signing",
                "resultType": null,
              },
            ],
            "summary": "custom",
          },
          {
            "configured": true,
            "label": "Blocked Root",
            "policies": [
              {
                "allowedErrors": [],
                "policy": "SSL",
                "resultType": "deny",
              },
            ],
            "summary": "deny",
          },
        ]
      `)
    expect(summarizeTrustEntry(null)).toEqual({
      configured: false,
      summary: "none",
      policies: [],
    })
  })

  it("parses find-identity issues cleanly", () => {
    const raw = [
      "Policy: X.509 Basic",
      "  Matching identities",
      '  1) D2000EEDFD3F891746B0B2ADCAA9E4F88FCCD379 "FreewindDev Local Dev" (CSSMERR_TP_NOT_TRUSTED)',
      "     1 identities found",
    ].join("\n")

    expect([...parseFindIdentityOutput(raw).entries()]).toMatchInlineSnapshot(`
      [
        [
          "D2000EEDFD3F891746B0B2ADCAA9E4F88FCCD379",
          {
            "issues": [
              "CSSMERR_TP_NOT_TRUSTED",
            ],
            "label": "FreewindDev Local Dev",
            "sha1": "D2000EEDFD3F891746B0B2ADCAA9E4F88FCCD379",
          },
        ],
      ]
    `)
  })

  it("computes expiry status, shell quoting, and safe filenames", () => {
    const now = Date.parse("2026-12-10T00:00:00Z")
    expect(computeExpiryStatus("2026-12-09T00:00:00Z", now)).toEqual({
      daysRemaining: -1,
      expiryStatus: "expired",
    })
    expect(computeExpiryStatus("2026-12-20T00:00:00Z", now)).toEqual({
      daysRemaining: 10,
      expiryStatus: "expiring_soon",
    })
    expect(computeExpiryStatus("2027-06-01T00:00:00Z", now)).toEqual({
      daysRemaining: 173,
      expiryStatus: "valid",
    })

    expect(shellQuote("a'b c")).toBe("'a'\\''b c'")
    expect(sanitizeDownloadFilename("../Freewind Dev:CA")).toBe(
      "Freewind_Dev_CA.crt"
    )
  })
})
