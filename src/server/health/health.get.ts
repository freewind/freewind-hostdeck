import { APP_BUILT_AT, APP_VERSION } from "@server/env"

export const getHealth = async () => ({
  status: 200 as const,
  body: { ok: true, version: APP_VERSION, builtAt: APP_BUILT_AT },
})
