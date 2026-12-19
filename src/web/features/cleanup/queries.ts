import type { CleanupScanMode } from "@shared/api-contract"
import { fetchCleanupScan } from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"

export const cleanupKeys = {
  all: ["cleanup"] as const,
  scan: (mode: CleanupScanMode) => ["cleanup", "scan", mode] as const,
}

export const useCleanupScanQuery = (mode: CleanupScanMode) =>
  useQuery({
    queryKey: cleanupKeys.scan(mode),
    queryFn: () => fetchCleanupScan(mode),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })
