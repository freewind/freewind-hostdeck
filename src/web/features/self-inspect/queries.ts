import type {
  SelfInspectLogduck,
  SelfInspectOverview,
} from "@shared/api-contract"
import {
  fetchSelfInspectLogduck,
  fetchSelfInspectOverview,
} from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"

export type SelfInspectHours = 1 | 6 | 24 | 72 | 168
export type SelfInspectLevel = "all" | "warn" | "error"

export const selfInspectKeys = {
  all: ["self-inspect"] as const,
  overview: ["self-inspect", "overview"] as const,
  logduck: (hours: SelfInspectHours, level: SelfInspectLevel) =>
    ["self-inspect", "logduck", hours, level] as const,
}

export const useSelfInspectOverview = () =>
  useQuery({
    queryKey: selfInspectKeys.overview,
    queryFn: async (): Promise<SelfInspectOverview> =>
      fetchSelfInspectOverview(),
  })

export const useSelfInspectLogduck = (
  hours: SelfInspectHours,
  level: SelfInspectLevel
) =>
  useQuery({
    queryKey: selfInspectKeys.logduck(hours, level),
    queryFn: async (): Promise<SelfInspectLogduck> =>
      fetchSelfInspectLogduck({ hours, level }),
  })
