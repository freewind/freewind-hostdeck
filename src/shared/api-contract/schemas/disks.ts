import { z } from "zod"

export const DISK_ACTIONS = ["mount", "unmount", "eject"] as const

export const ManagedDiskVolumeSchema = z.object({
  id: z.string(),
  name: z.string(),
  device: z.string(),
  mountPoint: z.string().nullable(),
  fileSystem: z.string().nullable(),
  totalBytes: z.number().nullable(),
  usedBytes: z.number().nullable(),
  availableBytes: z.number().nullable(),
  capacityPercent: z.number().nullable(),
  removable: z.boolean(),
  internal: z.boolean().nullable(),
  canMount: z.boolean(),
  canUnmount: z.boolean(),
  canEject: z.boolean(),
})

export const ManagedDiskDeviceSchema = z.object({
  id: z.string(),
  device: z.string(),
  name: z.string().nullable(),
  model: z.string().nullable(),
  serial: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  type: z.string().nullable(),
  fileSystem: z.string().nullable(),
  label: z.string().nullable(),
  mountPoints: z.array(z.string()),
  removable: z.boolean(),
  internal: z.boolean().nullable(),
})

export const DisksOverviewSchema = z.object({
  platform: z.string(),
  sampledAt: z.number(),
  volumes: z.array(ManagedDiskVolumeSchema),
  devices: z.array(ManagedDiskDeviceSchema),
  note: z.string().nullable(),
})

export const DiskActionBodySchema = z.object({
  action: z.enum(DISK_ACTIONS),
  id: z.string().min(1),
})

export const DiskActionResponseSchema = z.object({ message: z.string() })
