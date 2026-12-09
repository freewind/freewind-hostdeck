import type { AuthStatus } from "./auth-types"
import { createDomainClient, readApiResult } from "./client"

const authApi = createDomainClient<"auth">()

export const fetchAuthStatus = async (): Promise<AuthStatus> => {
  const result = await readApiResult(await authApi.api.auth.status.$get())
  if (result.status !== 200) throw new Error("无法检查登录状态")
  return result.body as AuthStatus
}

export const login = async (password: string): Promise<void> => {
  const result = await readApiResult(
    await authApi.api.auth.login.$post({ json: { password } })
  )
  if (result.status !== 200) {
    const body = result.body as { message?: string }
    throw new Error(body.message ?? "登录失败")
  }
}
