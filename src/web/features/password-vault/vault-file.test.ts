import { describe, expect, it } from "vitest"
import {
  compareVaultEtag,
  ENCRYPTED_VAULT_FORMAT_ID,
  extractConflictEtag,
  formatShortEtag,
  validateEncryptedVaultText,
} from "./vault-file"

const validVaultJson = (overrides?: Record<string, unknown>) =>
  JSON.stringify({
    format: ENCRYPTED_VAULT_FORMAT_ID,
    version: 1,
    cipher: "xchacha20-poly1305",
    payload: { nonce: "n1", ciphertext: "c1" },
    ...overrides,
  })

describe("password-vault helpers", () => {
  it("validates encrypted vault JSON and rejects plaintext", () => {
    expect(validateEncryptedVaultText("   ").ok).toBe(false)
    expect(validateEncryptedVaultText("not-json").ok).toBe(false)
    expect(validateEncryptedVaultText(JSON.stringify({ entries: [] })).ok).toBe(
      false
    )
    expect(validateEncryptedVaultText(validVaultJson({ version: 2 })).ok).toBe(
      false
    )
    expect(
      validateEncryptedVaultText(validVaultJson({ payload: null })).ok
    ).toBe(false)

    const ok = validateEncryptedVaultText(validVaultJson())
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.cipher).toBe("xchacha20-poly1305")
      expect(ok.byteSize).toBeGreaterThan(0)
    }
  })

  it("compares ETags across hosts", () => {
    expect(
      compareVaultEtag({
        isActive: true,
        activeEtag: "aaa",
        activeLoaded: true,
        targetLoaded: true,
        targetExists: true,
        targetEtag: "aaa",
      })
    ).toBe("base")

    expect(
      compareVaultEtag({
        isActive: false,
        activeEtag: "aaa",
        activeLoaded: true,
        targetLoaded: true,
        targetExists: true,
        targetEtag: "aaa",
      })
    ).toBe("match")

    expect(
      compareVaultEtag({
        isActive: false,
        activeEtag: "aaa",
        activeLoaded: true,
        targetLoaded: true,
        targetExists: true,
        targetEtag: "bbb",
      })
    ).toBe("diff")

    expect(
      compareVaultEtag({
        isActive: false,
        activeEtag: null,
        activeLoaded: true,
        targetLoaded: true,
        targetExists: true,
        targetEtag: "bbb",
      })
    ).toBe("remote-only")

    expect(
      compareVaultEtag({
        isActive: false,
        activeEtag: "aaa",
        activeLoaded: true,
        targetLoaded: true,
        targetExists: false,
        targetEtag: null,
      })
    ).toBe("missing")

    expect(
      compareVaultEtag({
        isActive: false,
        activeEtag: "aaa",
        activeLoaded: true,
        targetLoaded: false,
        targetExists: false,
        targetEtag: null,
      })
    ).toBe("unreachable")
  })

  it("formats short ETags and extracts conflict ETag", () => {
    expect(formatShortEtag(null)).toBe("—")
    expect(formatShortEtag("short")).toBe("short")
    expect(formatShortEtag("0123456789abcdef0123456789abcdef")).toBe(
      "0123456789ab…89abcdef"
    )
    expect(extractConflictEtag({ etag: "abc123" })).toBe("abc123")
    expect(extractConflictEtag({ message: "conflict" })).toBeNull()
  })
})
