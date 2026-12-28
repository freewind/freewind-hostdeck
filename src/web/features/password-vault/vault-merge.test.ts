import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { argon2idAsync } from "@noble/hashes/argon2.js"
import { describe, expect, it } from "vitest"
import {
  decryptAndMergeEncryptedVaults,
  type EncryptedVaultFile,
  mergeVaults,
  parseEncryptedVaultFile,
  unlockVaultWithPassword,
} from "./vault-merge"

const encoder = new TextEncoder()

const b64url = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64url")

const createEncryptedFixture = async (
  password: string,
  entries: Array<Record<string, unknown>>,
  dekSeed = 7
): Promise<string> => {
  const salt = new Uint8Array(16).fill(3)
  const kdf = {
    algorithm: "argon2id",
    mem_kib: 8192,
    iterations: 1,
    parallelism: 1,
    salt: b64url(salt),
  }
  const kek = await argon2idAsync(encoder.encode(password), salt, {
    t: kdf.iterations,
    m: kdf.mem_kib,
    p: kdf.parallelism,
    dkLen: 32,
    version: 0x13,
  })
  const dek = new Uint8Array(32).fill(dekSeed)
  const wrapNonce = new Uint8Array(24).fill(11)
  const wrappedDek = xchacha20poly1305(
    kek,
    wrapNonce,
    encoder.encode("fwpw-v1-wrap-password")
  ).encrypt(dek)

  const payloadNonce = new Uint8Array(24).fill(22)
  const payload = xchacha20poly1305(
    dek,
    payloadNonce,
    encoder.encode("fwpw-v1-payload")
  ).encrypt(encoder.encode(JSON.stringify({ version: 1, entries })))

  const file: EncryptedVaultFile = {
    format: "freewind-password-encrypted-vault",
    version: 1,
    kdf,
    cipher: "xchacha20-poly1305",
    wrapped_dek_by_password: {
      nonce: b64url(wrapNonce),
      ciphertext: b64url(wrappedDek),
    },
    wrapped_dek_by_recovery: {
      nonce: b64url(wrapNonce),
      ciphertext: b64url(wrappedDek),
    },
    payload: {
      nonce: b64url(payloadNonce),
      ciphertext: b64url(payload),
    },
  }
  return JSON.stringify(file)
}

describe("vault-merge", () => {
  it("merges entries by updated_at, deletion tie-break, and keeps history", () => {
    const res = mergeVaults(
      {
        version: 1,
        entries: [
          {
            id: "a",
            title: "A old",
            updated_at: 10,
            password_history: [
              { password: "p1", last_used_date: "2026-12-01" },
            ],
          },
          { id: "b", title: "B keep", updated_at: 20 },
          { id: "c", title: "C alive", updated_at: 30, deleted_at: null },
        ],
      },
      {
        version: 1,
        entries: [
          {
            id: "a",
            title: "A new",
            updated_at: 15,
            password_history: [
              { password: "p2", last_used_date: "2026-12-10" },
            ],
          },
          { id: "b", title: "B stale", updated_at: 5 },
          { id: "c", title: "C del", updated_at: 30, deleted_at: 30 },
          { id: "d", title: "D added", updated_at: 40 },
        ],
      }
    )

    expect(res.stats).toEqual({
      added: 1,
      updated: 1,
      deleted: 1,
      unchanged: 1,
    })
    const byId = new Map(res.vault.entries.map((e) => [e.id, e]))
    expect(byId.get("a")?.title).toBe("A new")
    expect(byId.get("a")?.password_history).toEqual([
      { password: "p2", last_used_date: "2026-12-10" },
      { password: "p1", last_used_date: "2026-12-01" },
    ])
    expect(byId.get("b")?.title).toBe("B keep")
    expect(byId.get("c")?.deleted_at).toBe(30)
    expect(byId.get("d")?.title).toBe("D added")
  })

  it("decrypts diverged vaults with a one-time password, merges entries, and re-encrypts cleanly", async () => {
    const pw = "test-master-password"
    const v1 = await createEncryptedFixture(pw, [
      { id: "1", title: "from host A", updated_at: 10 },
    ])
    const v2 = await createEncryptedFixture(
      pw,
      [{ id: "2", title: "from host B", updated_at: 20 }],
      9
    )

    const { mergedText, stats } = await decryptAndMergeEncryptedVaults(
      [v1, v2],
      pw
    )
    expect(stats.added).toBe(1)

    const unlocked = await unlockVaultWithPassword(
      parseEncryptedVaultFile(mergedText),
      pw
    )
    expect(unlocked.vault.entries.map((e) => e.id).sort()).toEqual(["1", "2"])

    await expect(
      decryptAndMergeEncryptedVaults([v1, v2], "wrong-password")
    ).rejects.toThrow("主密码错误")
  })
})
