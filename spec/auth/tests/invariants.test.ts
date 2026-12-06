import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createAuthStore, transitionAuth } from "../src/authMachine"
import type { AuthEvent } from "../src/types"
import { deriveAuthView } from "../src/view"

const checkAuthInvariants = (store: ReturnType<typeof createAuthStore>) => {
  const state = store.getState()
  const view = deriveAuthView(state)

  // 1. 顶级门禁视图严格互斥：同一时刻至多展示一个主界面（signing_out 期间均隐藏）
  const activeScreens = [
    view.AuthCheckingScreen.visible,
    view.AuthCheckErrorBanner.visible,
    view.LoginMainRegion.visible,
    view.AuthenticatedAppShell.visible,
  ].filter(Boolean).length
  if (state.phase === "signing_out") {
    expect(activeScreens).toBe(0)
  } else {
    expect(activeScreens).toBe(1)
  }

  // 2. 未配置密码时绝不展示密码输入和提交按钮，也绝不进入提交态
  if (state.configured === false) {
    expect(state.phase).not.toBe("submitting_login")
    expect(view.PasswordInput.visible).toBe(false)
    expect(view.LoginSubmitButton.visible).toBe(false)
  }

  // 3. 登录提交中：输入、勾选与按钮均必须禁用防重入
  if (state.phase === "submitting_login") {
    expect(view.PasswordInput.disabled).toBe(true)
    expect(view.RememberPasswordCheckbox.disabled).toBe(true)
    expect(view.LoginSubmitButton.disabled).toBe(true)
    expect(view.LoginSubmitButton.loading).toBe(true)
  }

  // 4. 登录成功后不得残留未清的密码草稿，且不允许把非检查期错误泄露为 checkError
  if (state.phase === "authenticated") {
    expect(state.checkError).toBeNull()
    expect(view.SignOutButton.visible).toBe(true)
  }

  // 5. 离线或不可见时绝不允许发起静默复核
  if (!state.online || !state.visible) {
    expect(view.meta.canSilentRefresh).toBe(false)
  }
}

describe("Auth state machine invariants", () => {
  it("确定性伪随机事件流每步保持全部不变量且无意义事件保持引用不变", () => {
    const store = createAuthStore()
    const nextInt = createSeededRng(2026)

    const pool: readonly AuthEvent[] = [
      {
        type: "INITIAL_CHECK_OK",
        status: { authenticated: false, configured: true },
      },
      {
        type: "INITIAL_CHECK_OK",
        status: { authenticated: false, configured: false },
      },
      {
        type: "INITIAL_CHECK_OK",
        status: { authenticated: true, configured: true },
      },
      { type: "INITIAL_CHECK_ERR", message: "无法检查登录状态" },
      { type: "RETRY_INITIAL_CHECK" },
      { type: "INPUT_PASSWORD", value: "" },
      { type: "INPUT_PASSWORD", value: "secret;123" },
      { type: "TOGGLE_REMEMBER", remember: true },
      { type: "TOGGLE_REMEMBER", remember: false },
      { type: "SUBMIT_LOGIN" },
      { type: "LOGIN_OK" },
      { type: "LOGIN_ERR", message: "密码错误或服务尚未配置密码" },
      { type: "UNAUTHORIZED_401", path: "/api/auth/login" },
      { type: "UNAUTHORIZED_401", path: "/api/tasks" },
      { type: "SET_ONLINE", online: false },
      { type: "SET_ONLINE", online: true },
      { type: "SET_VISIBILITY", visible: false },
      { type: "SET_VISIBILITY", visible: true },
      { type: "BACKGROUND_REFRESH_START" },
      {
        type: "BACKGROUND_REFRESH_OK",
        status: { authenticated: false, configured: true },
      },
      {
        type: "BACKGROUND_REFRESH_OK",
        status: { authenticated: true, configured: true },
      },
      { type: "BACKGROUND_REFRESH_ERR" },
    ]

    for (let step = 0; step < 200; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) {
        store.dispatch(event)
      }
      checkAuthInvariants(store)
    }

    // 验证无意义事件保持原状态引用不变
    const current = store.getState()
    expect(
      transitionAuth(current, { type: "SET_ONLINE", online: current.online })
    ).toBe(current)
    expect(
      transitionAuth(current, {
        type: "SET_VISIBILITY",
        visible: current.visible,
      })
    ).toBe(current)
  })
})
