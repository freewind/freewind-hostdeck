import { z } from "zod"

export const HealthSchema = z.object({
  ok: z.boolean(),
  /** 应用版本（package.json 版本 + git short sha）；旧版服务可能不返回。 */
  version: z.string().optional(),
  /** 构建时间戳（毫秒）；用于判断两个不同版本哪个更新。 */
  builtAt: z.number().int().nullable().optional(),
})
