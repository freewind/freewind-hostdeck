import { fetchCleanupScan } from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"

export const cleanupKeys = {
  all: ["cleanup"] as const,
  scan: () => ["cleanup", "scan"] as const,
}

export const useCleanupScanQuery = () =>
  useQuery({
    queryKey: cleanupKeys.scan(),
    queryFn: fetchCleanupScan,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })
