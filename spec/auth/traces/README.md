# Auth 行为验收 Traces

本目录中的 `*.spec.json` 是 Auth 登录门禁与无状态鉴权前端交互行为的语言无关唯一验收契约。
所有实现（`App.tsx`、`use-auth-status.ts`、`LoginPage.tsx` 与 `client.ts` 401 拦截）必须与这些 Trace 保持一致。
