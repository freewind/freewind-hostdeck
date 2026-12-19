import { z } from "zod"

export const TrafficTargetSourceSchema = z.enum(["proxy", "socket"])

/** 某个应用下的单个目标（网址/域名或直连 IP:端口）。 */
export const TrafficAppTargetSchema = z.object({
  target: z.string(),
  source: TrafficTargetSourceSchema,
  /** 当前下载速度（B/s，入站）。 */
  downloadRate: z.number().nonnegative(),
  /** 当前上传速度（B/s，出站）。 */
  uploadRate: z.number().nonnegative(),
  /** 当前活跃连接累计下载字节（入站）。 */
  downloadBytes: z.number().int().nonnegative(),
  /** 当前活跃连接累计上传字节（出站）。 */
  uploadBytes: z.number().int().nonnegative(),
  connections: z.number().int().nonnegative(),
})

/** 按应用聚合的实时流量（已将 Helper 子进程归并到主应用名）。 */
export const TrafficAppSchema = z.object({
  name: z.string(),
  pids: z.array(z.number().int().nonnegative()),
  downloadRate: z.number().nonnegative(),
  uploadRate: z.number().nonnegative(),
  downloadBytes: z.number().int().nonnegative(),
  uploadBytes: z.number().int().nonnegative(),
  connections: z.number().int().nonnegative(),
  targets: z.array(TrafficAppTargetSchema),
})

/** 按网址/目标聚合的实时流量。 */
export const TrafficTargetSchema = z.object({
  target: z.string(),
  source: TrafficTargetSourceSchema,
  downloadRate: z.number().nonnegative(),
  uploadRate: z.number().nonnegative(),
  downloadBytes: z.number().int().nonnegative(),
  uploadBytes: z.number().int().nonnegative(),
  connections: z.number().int().nonnegative(),
  apps: z.array(z.string()),
})

export const TrafficTotalsSchema = z.object({
  downloadRate: z.number().nonnegative(),
  uploadRate: z.number().nonnegative(),
  downloadBytes: z.number().int().nonnegative(),
  uploadBytes: z.number().int().nonnegative(),
  appCount: z.number().int().nonnegative(),
  targetCount: z.number().int().nonnegative(),
  connectionCount: z.number().int().nonnegative(),
})

export const TrafficLiveResponseSchema = z.object({
  /** 当前平台是否支持实时采集（macOS 支持；Linux 暂不支持）。 */
  supported: z.boolean(),
  /** 采样时间戳（毫秒）。 */
  sampledAt: z.number().int(),
  /** 是否已完成至少两次有效采样，速率字段可用。 */
  rateReady: z.boolean(),
  /** 两次采样的实际间隔（秒）；rateReady 为 false 时为 null。 */
  intervalSeconds: z.number().positive().nullable(),
  /** 是否已关联本地代理控制器（如 FlClash）识别真实域名。 */
  domainSourceAvailable: z.boolean(),
  /** 代理控制器来源说明；不可用时为 null。 */
  domainSourceLabel: z.string().nullable(),
  /** 建议轮询间隔（毫秒）。 */
  refreshIntervalMs: z.number().int().positive(),
  /** 平台不支持或域名来源不可用时的说明。 */
  notice: z.string().nullable(),
  totals: TrafficTotalsSchema,
  apps: z.array(TrafficAppSchema),
  targets: z.array(TrafficTargetSchema),
})
