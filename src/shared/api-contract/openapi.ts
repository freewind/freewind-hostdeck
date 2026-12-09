import { createRoute, z } from "@hono/zod-openapi"
import { ApiErrorSchema } from "./schemas/common"

export { createRoute, z }

export const jsonContent = <T extends z.ZodType>(
  schema: T,
  description: string
) =>
  ({
    description,
    content: {
      "application/json": { schema },
    },
  }) as const

export const jsonBody = <T extends z.ZodType>(schema: T) =>
  ({
    required: true,
    content: {
      "application/json": { schema },
    },
  }) as const

export const noContent = (description = "成功，无响应体") =>
  ({ description }) as const

const ERROR_DESCRIPTIONS = {
  400: "请求参数错误",
  401: "未认证或密码错误",
  403: "没有操作权限",
  404: "目标不存在",
  409: "状态冲突",
  429: "请求过于频繁",
  500: "内部错误",
} as const

export type ErrorStatus = keyof typeof ERROR_DESCRIPTIONS

export const errorResponses = <const T extends readonly ErrorStatus[]>(
  ...statuses: T
): {
  [K in T[number]]: ReturnType<typeof jsonContent<typeof ApiErrorSchema>>
} => {
  const result: Record<
    number,
    ReturnType<typeof jsonContent<typeof ApiErrorSchema>>
  > = {}
  for (const status of statuses) {
    result[status] = jsonContent(ApiErrorSchema, ERROR_DESCRIPTIONS[status])
  }
  return result as {
    [K in T[number]]: ReturnType<typeof jsonContent<typeof ApiErrorSchema>>
  }
}

export const commonErrorResponses = errorResponses(400, 403, 404, 500)

export const publicErrorResponses = errorResponses(400, 403, 404, 409, 500)

export const fullErrorResponses = errorResponses(
  400,
  401,
  403,
  404,
  409,
  429,
  500
)

/**
 * Hono query 解析对单值给出 string、多值给出 string[]；
 * 统一归一化成数组后再走下游数组校验。
 */
export const stringArrayQuery = <T extends z.ZodType<string[], string[]>>(
  schema: T
) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((value) => (Array.isArray(value) ? value : [value]))
    .pipe(schema)

/**
 * 复杂数组 query（如数据库筛选/排序/复合主键）：
 * 既支持 JSON 字符串（Hono RPC 序列化），也支持直接传入数组对象。
 */
export const jsonArrayQuery = <T extends z.ZodType>(schema: T) =>
  z.union([
    schema,
    z
      .string()
      .transform((raw, ctx) => {
        try {
          return JSON.parse(raw) as unknown
        } catch {
          ctx.addIssue({ code: "custom", message: "查询参数 JSON 格式不合法" })
          return z.NEVER
        }
      })
      .pipe(schema),
  ])

/** 布尔 query 参数：兼容真实 boolean 与字符串 "true"/"false"/"1"/"0"。 */
export const booleanQuery = (defaultValue: boolean) =>
  z
    .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
    .transform((value) => value === true || value === "true" || value === "1")
    .default(defaultValue)
