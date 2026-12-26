import { PwaStatus as PwaStatusBanner } from "@freewind-ui/components/pwa-status"
import { activeWriteCount, subscribeWrites } from "@shared/client-api"
import { useIsMutating } from "@tanstack/react-query"
import { usePendingRequests } from "@web/features/tasks/pending-requests"
import { useActiveTasks } from "@web/features/tasks/queries"
import { useHasProtectedEdits } from "@web/hooks/use-edit-protection"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import { useSyncExternalStore } from "react"

export const PwaStatus = () => {
  const pending = usePendingRequests()
  const editing = useHasProtectedEdits()
  const { online, registrationFailed } = usePwaStatus()
  const mutations = useIsMutating()
  const writes = useSyncExternalStore(
    subscribeWrites,
    activeWriteCount,
    () => 0
  )
  // 未登录时不能发起这个请求：它的 401 会在登录成功后被派发，
  const tasks = useActiveTasks(online)
  const blocked =
    editing ||
    pending.length > 0 ||
    mutations > 0 ||
    writes > 0 ||
    tasks.isLoading ||
    tasks.isError ||
    (tasks.data?.tasks.length ?? 0) > 0
  const { updateAvailable, applyUpdate } = usePwaStatus(blocked)

  return (
    <PwaStatusBanner
      online={online}
      registrationFailed={registrationFailed}
      updateAvailable={updateAvailable}
      updateBlocked={blocked}
      onApplyUpdate={applyUpdate}
    />
  )
}
