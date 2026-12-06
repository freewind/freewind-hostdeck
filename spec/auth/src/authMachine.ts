/**
 * Auth 模块纯函数状态机（SSOT）。
 *
 * 严格约束：
 * - 复用 spec/_shared/machine.ts 的 createStateTable 与 createStore；
 * - 无意义事件原样返回上一状态引用（nextState === prevState）；
 * - 忠实还原 src/web/App.tsx、src/web/hooks/use-auth-status.ts 与 LoginPage.tsx 行为。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import { shouldDispatchUnauthorized, validateLoginPassword } from "./protocol"
import { AUTH_COOKIE_POLICY } from "./storage"
import type { AuthEvent, AuthPhase, AuthState } from "./types"

export const createInitialAuthState = (
  overrides?: Partial<AuthState>
): AuthState => ({
  phase: "checking",
  overlay: { kind: "none" },
  configured: null,
  checkError: null,
  passwordDraft: "",
  remember: AUTH_COOKIE_POLICY.defaultRemember,
  loginError: null,
  cookiePresent: false,
  cookiePersistent: false,
  online: true,
  visible: true,
  backgroundRefreshInFlight: false,
  queryCacheGeneration: 0,
  ...overrides,
})

const applyStatusResponse = (
  state: AuthState,
  status: { readonly authenticated: boolean; readonly configured: boolean }
): AuthState => {
  const nextPhase: AuthPhase = status.authenticated
    ? "authenticated"
    : "unauthenticated"
  if (
    state.phase === nextPhase &&
    state.configured === status.configured &&
    state.checkError === null &&
    !state.backgroundRefreshInFlight
  ) {
    return state
  }
  return {
    ...state,
    phase: nextPhase,
    configured: status.configured,
    checkError: null,
    backgroundRefreshInFlight: false,
    loginError: nextPhase === "authenticated" ? null : state.loginError,
  }
}

export const transitionAuth = createStateTable<AuthState, AuthEvent, AuthPhase>(
  {
    getMode: (state) => state.phase,
    states: {
      checking: {
        INITIAL_CHECK_OK: (state, event) =>
          applyStatusResponse(state, event.status),
        INITIAL_CHECK_ERR: (state, event) => ({
          ...state,
          phase: "check_error",
          checkError: event.message,
          backgroundRefreshInFlight: false,
        }),
      },
      check_error: {
        RETRY_INITIAL_CHECK: (state) => ({
          ...state,
          phase: "checking",
          checkError: null,
        }),
        INITIAL_CHECK_OK: (state, event) =>
          applyStatusResponse(state, event.status),
      },
      unauthenticated: {
        INPUT_PASSWORD: (state, event) => {
          if (
            state.configured !== true ||
            state.passwordDraft === event.value
          ) {
            return state
          }
          return { ...state, passwordDraft: event.value }
        },
        TOGGLE_REMEMBER: (state, event) => {
          if (state.configured !== true || state.remember === event.remember) {
            return state
          }
          return { ...state, remember: event.remember }
        },
        SUBMIT_LOGIN: (state) => {
          if (state.configured !== true) return state
          if (!validateLoginPassword(state.passwordDraft).ok) return state
          return {
            ...state,
            phase: "submitting_login",
            loginError: null,
          }
        },
        BACKGROUND_REFRESH_START: (state) => {
          if (
            !state.visible ||
            !state.online ||
            state.backgroundRefreshInFlight
          ) {
            return state
          }
          return { ...state, backgroundRefreshInFlight: true }
        },
        BACKGROUND_REFRESH_OK: (state, event) =>
          applyStatusResponse(state, event.status),
        BACKGROUND_REFRESH_ERR: (state) =>
          state.backgroundRefreshInFlight
            ? { ...state, backgroundRefreshInFlight: false }
            : state,
      },
      submitting_login: {
        LOGIN_OK: (state) => ({
          ...state,
          phase: "authenticated",
          passwordDraft: "",
          loginError: null,
          cookiePresent: true,
          cookiePersistent: state.remember,
        }),
        LOGIN_ERR: (state, event) => ({
          ...state,
          phase: "unauthenticated",
          loginError: event.message,
        }),
      },
      authenticated: {
        UNAUTHORIZED_401: (state, event) => {
          if (!shouldDispatchUnauthorized(401, event.path)) return state
          return {
            ...state,
            phase: "unauthenticated",
            checkError: null,
            backgroundRefreshInFlight: false,
            queryCacheGeneration: state.queryCacheGeneration + 1,
          }
        },
        BACKGROUND_REFRESH_START: (state) => {
          if (
            !state.visible ||
            !state.online ||
            state.backgroundRefreshInFlight
          ) {
            return state
          }
          return { ...state, backgroundRefreshInFlight: true }
        },
        BACKGROUND_REFRESH_OK: (state, event) =>
          applyStatusResponse(state, event.status),
        BACKGROUND_REFRESH_ERR: (state) =>
          state.backgroundRefreshInFlight
            ? { ...state, backgroundRefreshInFlight: false }
            : state,
        SIGN_OUT: (state) => ({
          ...state,
          phase: "signing_out",
          passwordDraft: "",
          loginError: null,
          cookiePresent: false,
          cookiePersistent: false,
          backgroundRefreshInFlight: false,
        }),
      },
      signing_out: {},
    },
    onAny: {
      SET_ONLINE: (state, event) => {
        if (state.online === event.online) return state
        return { ...state, online: event.online }
      },
      SET_VISIBILITY: (state, event) => {
        if (state.visible === event.visible) return state
        return { ...state, visible: event.visible }
      },
    },
  }
)

export const createAuthStore = (
  initial?: Partial<AuthState>
): StateStore<AuthState, AuthEvent> =>
  createStore(createInitialAuthState(initial), transitionAuth)
