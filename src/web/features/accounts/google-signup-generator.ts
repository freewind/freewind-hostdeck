const FIRST_NAMES = [
  "Alex",
  "Casey",
  "Drew",
  "Jordan",
  "Morgan",
  "Riley",
  "Taylor",
  "Jamie",
  "Quinn",
  "Avery",
] as const

const LAST_NAMES = [
  "Hayes",
  "Lane",
  "Parker",
  "Reed",
  "Stone",
  "Wells",
  "Young",
  "Brooks",
  "Grant",
  "Miller",
] as const

const MONTHS = [
  "1 月 (January)",
  "2 月 (February)",
  "3 月 (March)",
  "4 月 (April)",
  "5 月 (May)",
  "6 月 (June)",
  "7 月 (July)",
  "8 月 (August)",
  "9 月 (September)",
  "10 月 (October)",
  "11 月 (November)",
  "12 月 (December)",
] as const

export type GeneratedGoogleIdentity = {
  firstName: string
  lastName: string
  username: string
  password: string
  birthYear: number
  birthMonth: string
  birthDay: number
}

const pick = <T>(items: readonly T[], rng: () => number): T =>
  items[Math.floor(rng() * items.length) % items.length] as T

const randomChars = (alphabet: string, count: number, rng: () => number) => {
  let out = ""
  for (let i = 0; i < count; i += 1) {
    out += alphabet[Math.floor(rng() * alphabet.length) % alphabet.length]
  }
  return out
}

/** 参考 reg-factory/gmail_android 生成自然的英文姓名、生日、用户名与强密码。 */
export const generateGoogleIdentity = (
  prefix = "",
  rng: () => number = Math.random
): GeneratedGoogleIdentity => {
  const firstName = pick(FIRST_NAMES, rng)
  const lastName = pick(LAST_NAMES, rng)
  const cleanPrefix = prefix
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
  const stem =
    cleanPrefix ||
    `${firstName.toLowerCase()}${lastName.toLowerCase()}`.slice(0, 14)
  const suffix = randomChars("abcdefghijklmnopqrstuvwxyz0123456789", 6, rng)
  const username = `${stem}${suffix}`.slice(0, 28)
  const password =
    randomChars("ABCDEFGHJKLMNPQRSTUVWXYZ", 1, rng) +
    randomChars("abcdefghijkmnopqrstuvwxyz", 6, rng) +
    randomChars("23456789", 4, rng) +
    randomChars("!@#", 1, rng)
  const birthYear = 1986 + Math.floor(rng() * 15)
  const birthMonth = pick(MONTHS, rng)
  const birthDay = 1 + Math.floor(rng() * 28)
  return {
    firstName,
    lastName,
    username,
    password,
    birthYear,
    birthMonth,
    birthDay,
  }
}

export const buildGoogleSignupEmail = (username: string): string => {
  const trimmed = username.trim().toLowerCase()
  if (!trimmed) return ""
  return trimmed.includes("@") ? trimmed : `${trimmed}@gmail.com`
}
