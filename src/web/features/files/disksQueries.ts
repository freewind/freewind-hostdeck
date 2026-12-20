import { fetchDisksOverview, runDiskAction } from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { filesKeys } from "./queries"

export const disksKeys = {
  overview: ["disks", "overview"] as const,
}

/**
 * 磁盘概览与挂载/卸载/推出动作；走当前 scopedQueryClient，
 * 因此切换主机时自动对应到该主机的磁盘。
 */
export const useDisks = () => {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: disksKeys.overview,
    queryFn: fetchDisksOverview,
    staleTime: 5_000,
  })
  const action = useMutation({
    mutationFn: runDiskAction,
    onSuccess: (result) => {
      toast.success(result.message)
      // 挂载状态变化会影响文件目录可读性，同步失效文件查询。
      void queryClient.invalidateQueries({ queryKey: filesKeys.all })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: disksKeys.overview })
    },
  })
  return {
    query,
    action,
    refresh: () => {
      void queryClient.invalidateQueries({ queryKey: disksKeys.overview })
    },
  }
}
