import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Badge } from "@freewind-ui/primitives/badge"
import { Input } from "@freewind-ui/primitives/input"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { KeyRound } from "lucide-react"
import { useState } from "react"
import { GoogleAccountsPanel } from "./GoogleAccountsPanel"
import { useGoogleCredentials } from "./queries"

export const GoogleAccountsPage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const [keyword, setKeyword] = useState("")
  const credentialsQuery = useGoogleCredentials()
  const chromeAccountCount =
    credentialsQuery.data?.chrome.uniqueAccountCount ?? 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <KeyRound className="size-4" />
        <PageHeader title="Google 账号" />
        {chromeAccountCount > 0 ? (
          <Badge variant="secondary">{chromeAccountCount} 个 Chrome 账号</Badge>
        ) : null}
        <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
          <Input
            className="min-w-0 flex-1 sm:w-64"
            autoFocus={autoFocusSearch}
            placeholder="搜索邮箱、Profile、项目或 SHA256"
            aria-label="搜索 Google 账号与 Token"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
          <RefreshButton
            onRefresh={() => void credentialsQuery.refetch()}
            loading={credentialsQuery.isFetching}
            disabled={credentialsQuery.isFetching}
          />
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        <GoogleAccountsPanel
          overview={credentialsQuery.data}
          isLoading={credentialsQuery.isLoading}
          isError={credentialsQuery.isError}
          error={credentialsQuery.error}
          keyword={keyword}
        />
      </div>
    </div>
  )
}
