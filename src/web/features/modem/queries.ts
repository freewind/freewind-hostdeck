import {
  addModemDhcpStatic,
  deleteModemDhcpStatic,
  fetchModemConfig,
  fetchModemOverview,
  rebootModem,
  setModemLed,
  setModemSecurity,
  testModemConnection,
  updateModemConfig,
  updateModemDhcpStatic,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const modemKeys = {
  overview: ["modem", "overview"] as const,
  config: ["modem", "config"] as const,
}

export const useModem = () => {
  const queryClient = useQueryClient()

  const overviewQuery = useQuery({
    queryKey: modemKeys.overview,
    queryFn: fetchModemOverview,
    staleTime: 10_000,
    // 避免光猫失败登录计数因自动重试递增并触发锁定。
    retry: false,
  })

  const configQuery = useQuery({
    queryKey: modemKeys.config,
    queryFn: fetchModemConfig,
    staleTime: 30_000,
  })

  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: modemKeys.overview })
    void queryClient.invalidateQueries({ queryKey: modemKeys.config })
  }

  const updateConfigMutation = useMutation({
    mutationFn: updateModemConfig,
    onSuccess: () => {
      toast.success("已保存光猫连接配置")
      refresh()
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const testMutation = useMutation({
    mutationFn: testModemConnection,
    onSuccess: (result) => {
      if (result.ok) {
        toast.success(result.message)
      } else {
        toast.error(result.message)
      }
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const securityMutation = useMutation({
    mutationFn: setModemSecurity,
    onSuccess: (result) => {
      toast.success(result.message)
      void queryClient.invalidateQueries({ queryKey: modemKeys.overview })
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const ledMutation = useMutation({
    mutationFn: setModemLed,
    onSuccess: (result) => {
      toast.success(result.message)
      void queryClient.invalidateQueries({ queryKey: modemKeys.overview })
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const rebootMutation = useMutation({
    mutationFn: rebootModem,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
  })

  const addDhcpStaticMutation = useMutation({
    mutationFn: addModemDhcpStatic,
    onSuccess: (result) => {
      toast.success(result.message)
      void queryClient.invalidateQueries({ queryKey: modemKeys.overview })
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const updateDhcpStaticMutation = useMutation({
    mutationFn: updateModemDhcpStatic,
    onSuccess: (result) => {
      toast.success(result.message)
      void queryClient.invalidateQueries({ queryKey: modemKeys.overview })
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const deleteDhcpStaticMutation = useMutation({
    mutationFn: deleteModemDhcpStatic,
    onSuccess: (result) => {
      toast.success(result.message)
      void queryClient.invalidateQueries({ queryKey: modemKeys.overview })
    },
    onError: (error) => toast.error(describeError(error)),
  })

  return {
    overviewQuery,
    configQuery,
    updateConfigMutation,
    testMutation,
    securityMutation,
    ledMutation,
    rebootMutation,
    addDhcpStaticMutation,
    updateDhcpStaticMutation,
    deleteDhcpStaticMutation,
    refresh,
  }
}
