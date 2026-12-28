import { describe, expect, it } from "vitest"
import {
  buildGoogleSignupEmail,
  generateGoogleIdentity,
} from "./google-signup-generator"

describe("google-signup-generator", () => {
  it("生成符合 Google 约束的姓名、用户名、生日与强密码", () => {
    let seed = 0.25
    const rng = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }
    const identity = generateGoogleIdentity("fw", rng)
    expect(identity.username).toMatch(/^fw[a-z0-9]{6}$/)
    expect(identity.password.length).toBe(12)
    expect(identity.password).toMatch(/[A-Z]/)
    expect(identity.password).toMatch(/[a-z]/)
    expect(identity.password).toMatch(/[0-9]/)
    expect(identity.birthYear).toBeGreaterThanOrEqual(1986)
    expect(identity.birthYear).toBeLessThanOrEqual(2000)
    expect(identity.birthDay).toBeGreaterThanOrEqual(1)
    expect(identity.birthDay).toBeLessThanOrEqual(28)
    expect(buildGoogleSignupEmail(identity.username)).toBe(
      `${identity.username}@gmail.com`
    )
    expect(buildGoogleSignupEmail("abc@gmail.com")).toBe("abc@gmail.com")
  })
})
