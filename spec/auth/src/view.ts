/**
 * Auth 模块无副作用视图派生函数（SSOT）。
 *
 * 从权威状态推导每个语义组件的可见性、禁用态、文案与辅助标志，
 * 绝不修改状态或产生任何副作用。
 */

import { AUTH_MESSAGES, validateLoginPassword } from "./protocol"
import type { AuthState } from "./types"

export type AuthView = {
  readonly AuthCheckingScreen: {
    readonly visible: boolean
    readonly text: string
  }
  readonly AuthCheckErrorBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly LoginMainRegion: {
    readonly visible: boolean
  }
  readonly PasswordInput: {
    readonly visible: boolean
    readonly disabled: boolean
    readonly value: string
  }
  readonly RememberPasswordCheckbox: {
    readonly visible: boolean
    readonly disabled: boolean
    readonly checked: boolean
  }
  readonly UnconfiguredAlert: {
    readonly visible: boolean
    readonly message: string
  }
  readonly LoginErrorAlert: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly LoginSubmitButton: {
    readonly visible: boolean
    readonly disabled: boolean
    readonly loading: boolean
    readonly label: string
  }
  readonly AuthenticatedAppShell: {
    readonly visible: boolean
  }
  readonly SignOutButton: {
    readonly visible: boolean
    readonly disabled: boolean
    readonly label: string
  }
  readonly meta: {
    readonly canSilentRefresh: boolean
    readonly shouldAttachBearer: boolean
  }
}

export const deriveAuthView = (state: AuthState): AuthView => {
  const isLoginGate =
    state.phase === "unauthenticated" || state.phase === "submitting_login"
  const isConfigured = state.configured === true
  const isSubmitting = state.phase === "submitting_login"
  const showFormFields = isLoginGate && isConfigured
  const passwordValid = validateLoginPassword(state.passwordDraft).ok

  return {
    AuthCheckingScreen: {
      visible: state.phase === "checking",
      text: AUTH_MESSAGES.checkingLabel,
    },
    AuthCheckErrorBanner: {
      visible: state.phase === "check_error" && state.checkError !== null,
      message: state.phase === "check_error" ? state.checkError : null,
    },
    LoginMainRegion: {
      visible: isLoginGate,
    },
    PasswordInput: {
      visible: showFormFields,
      disabled: !showFormFields || isSubmitting,
      value: state.passwordDraft,
    },
    RememberPasswordCheckbox: {
      visible: showFormFields,
      disabled: !showFormFields || isSubmitting,
      checked: state.remember,
    },
    UnconfiguredAlert: {
      visible: isLoginGate && state.configured === false,
      message: AUTH_MESSAGES.unconfiguredPageNotice,
    },
    LoginErrorAlert: {
      visible: isLoginGate && state.loginError !== null,
      message: isLoginGate ? state.loginError : null,
    },
    LoginSubmitButton: {
      visible: showFormFields,
      disabled: !showFormFields || isSubmitting || !passwordValid,
      loading: isSubmitting,
      label: isSubmitting ? "正在登录…" : "登录",
    },
    AuthenticatedAppShell: {
      visible: state.phase === "authenticated",
    },
    SignOutButton: {
      visible: state.phase === "authenticated",
      disabled: state.phase !== "authenticated",
      label: "退出登录",
    },
    meta: {
      canSilentRefresh:
        state.visible &&
        state.online &&
        !state.backgroundRefreshInFlight &&
        (state.phase === "authenticated" || state.phase === "unauthenticated"),
      shouldAttachBearer: state.cookiePresent,
    },
  }
}
