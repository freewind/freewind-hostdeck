import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Badge } from "@freewind-ui/primitives/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Input } from "@freewind-ui/primitives/input"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { Activity, ExternalLink, Globe, KeyRound } from "lucide-react"
import { useState } from "react"
import { GoogleAccountsPanel } from "./GoogleAccountsPanel"
import { GoogleLiveTab } from "./GoogleLiveTab"
import { useGoogleCredentials, useGoogleLiveSnapshot } from "./queries"

type GoogleLinkItem = {
  title: string
  url: string
  description: string
  tag?: string
}

type GoogleLinkGroup = {
  id: string
  title: string
  description: string
  items: GoogleLinkItem[]
}

const GOOGLE_LINK_GROUPS: GoogleLinkGroup[] = [
  {
    id: "ai-studio",
    title: "AI Studio 控制台",
    description: "管理 API Key、免费额度、配额与请求日志。",
    items: [
      {
        title: "AI Studio 首页",
        url: "https://aistudio.google.com",
        description: "在线试模型、管理提示词与快速入口。",
      },
      {
        title: "API Keys 管理",
        url: "https://aistudio.google.com/api-keys",
        description: "创建、查看 Key，确认项目是 Free Tier 还是付费。",
        tag: "常用",
      },
      {
        title: "配额与速率限制",
        url: "https://aistudio.google.com/rate-limit",
        description: "查看 RPM / TPM / RPD 实际限额与当前消耗。",
        tag: "常用",
      },
      {
        title: "用量统计",
        url: "https://aistudio.google.com/usage",
        description: "按 API Key 与模型查看请求和 token 统计。",
      },
      {
        title: "项目管理",
        url: "https://aistudio.google.com/projects",
        description: "导入与管理关联的 Google Cloud 项目。",
      },
      {
        title: "请求日志",
        url: "https://aistudio.google.com/logs",
        description: "排查 API 请求与响应记录。",
      },
      {
        title: "结算与充值",
        url: "https://aistudio.google.com/billing",
        description: "切换 Free Tier 或管理预付费额度。",
      },
    ],
  },
  {
    id: "gemini-docs",
    title: "Gemini API 文档",
    description: "模型能力、接口规范、计费规则与 CLI 手册。",
    items: [
      {
        title: "快速开始",
        url: "https://aistudio.google.com/docs/get-started",
        description: "获取 Key、安装 SDK 与发起首次请求。",
      },
      {
        title: "Decisions API",
        url: "https://aistudio.google.com/docs/decisions-api",
        description: "gemini-decision-1/2 概率判定（0 输出 token）。",
        tag: "新功能",
      },
      {
        title: "模型列表与规格",
        url: "https://aistudio.google.com/docs/models",
        description: "所有模型 ID、上下文上限与支持能力。",
      },
      {
        title: "价格与免费额度",
        url: "https://aistudio.google.com/docs/pricing",
        description: "各模型输入/输出价格与 Free Tier 说明。",
        tag: "常用",
      },
      {
        title: "速率限制说明",
        url: "https://aistudio.google.com/docs/rate-limits",
        description: "RPM / TPM / RPD 规则与各 Tier 限额表。",
      },
      {
        title: "结算与 Tier 规则",
        url: "https://aistudio.google.com/docs/billing",
        description: "预付费归零停服规则与 Tier 升级条件。",
      },
      {
        title: "API Key 类型与安全",
        url: "https://aistudio.google.com/docs/api-key",
        description: "Authorization Key 与标准 Key 差异说明。",
      },
      {
        title: "Interactions API",
        url: "https://aistudio.google.com/docs/interactions-overview",
        description: "新一代多轮对话、工具与 Agent 接口。",
      },
      {
        title: "CLI 参考文档",
        url: "https://aistudio.google.com/docs/cli",
        description: "gemini-api 命令行调用与 media/decide 子命令。",
      },
      {
        title: "变更日志",
        url: "https://aistudio.google.com/docs/changelog",
        description: "跟踪新模型发布、新特性与弃用通知。",
      },
    ],
  },
  {
    id: "ai-products",
    title: "Google AI 产品与实验",
    description: "日常对话、知识库、实验工具与云端算力。",
    items: [
      {
        title: "Gemini 网页版",
        url: "https://gemini.google.com",
        description: "官方对话界面。",
        tag: "常用",
      },
      {
        title: "NotebookLM",
        url: "https://notebooklm.google.com",
        description: "基于文档/音频/视频的 AI 知识库与播客。",
      },
      {
        title: "Google Labs",
        url: "https://labs.google",
        description: "谷歌最新 AI 实验产品总入口。",
      },
      {
        title: "Google Colab",
        url: "https://colab.research.google.com",
        description: "免配置的云端 Python 与 GPU 笔记本。",
      },
      {
        title: "Kaggle",
        url: "https://www.kaggle.com",
        description: "公开数据集、模型与免费 GPU 配额。",
      },
      {
        title: "Google DeepMind",
        url: "https://deepmind.google",
        description: "研究动态与最新模型发布说明。",
      },
    ],
  },
  {
    id: "cloud-console",
    title: "Google Cloud 控制台",
    description: "项目、结算停用、IAM 权限与 Vertex AI。",
    items: [
      {
        title: "Cloud 控制台首页",
        url: "https://console.cloud.google.com",
        description: "管理全部 GCP 资源与项目总览。",
      },
      {
        title: "项目管理",
        url: "https://console.cloud.google.com/projectselector2/home/dashboard",
        description: "新建、切换或清理 GCP 项目。",
      },
      {
        title: "结算管理",
        url: "https://console.cloud.google.com/billing",
        description: "停用项目结算以退回 Free Tier、查看账单。",
        tag: "常用",
      },
      {
        title: "API 与服务",
        url: "https://console.cloud.google.com/apis/dashboard",
        description: "启停 API 与查看错误率、延迟指标。",
      },
      {
        title: "IAM 与权限",
        url: "https://console.cloud.google.com/iam-admin/iam",
        description: "排查创建 Key 报错或配置服务账号角色。",
      },
      {
        title: "凭据管理",
        url: "https://console.cloud.google.com/apis/credentials",
        description: "管理 OAuth 客户端、API Key 与调用限制。",
      },
      {
        title: "Vertex AI Studio",
        url: "https://console.cloud.google.com/vertex-ai/studio",
        description: "企业级 Gemini 模型与区域部署控制台。",
      },
    ],
  },
  {
    id: "account",
    title: "账号与订阅",
    description: "Google 账号安全、授权应用与订阅管理。",
    items: [
      {
        title: "Google 账号管理",
        url: "https://myaccount.google.com",
        description: "个人信息、安全与隐私设置。",
      },
      {
        title: "Google One / AI 订阅",
        url: "https://one.google.com",
        description: "查看 AI Pro / Ultra 套餐与云盘空间。",
      },
      {
        title: "已授权的第三方应用",
        url: "https://myaccount.google.com/permissions",
        description: "查看与撤销第三方 OAuth 授权。",
      },
      {
        title: "支付方式与账单",
        url: "https://payments.google.com",
        description: "管理银行卡、账单地址与扣款记录。",
      },
    ],
  },
  {
    id: "developers",
    title: "开发者与开源仓库",
    description: "官方 SDK、CLI、示例集与发布博客。",
    items: [
      {
        title: "Google AI 开发者博客",
        url: "https://developers.googleblog.com",
        description: "开发者技术更新与实战文章。",
      },
      {
        title: "Google 官方 AI 博客",
        url: "https://blog.google/technology/ai/",
        description: "新模型与重要产品发布公告。",
      },
      {
        title: "google-genai (Python)",
        url: "https://github.com/googleapis/python-genai",
        description: "官方 Python SDK 仓库。",
      },
      {
        title: "@google/genai (JS/TS)",
        url: "https://github.com/googleapis/js-genai",
        description: "官方 TypeScript / JavaScript SDK 仓库。",
      },
      {
        title: "gemini-api-cli",
        url: "https://github.com/google-gemini/gemini-api-cli",
        description: "官方命令行客户端（含 decide / media 等）。",
      },
      {
        title: "Gemini API Cookbook",
        url: "https://github.com/google-gemini/cookbook",
        description: "官方示例与多模态玩法合集。",
      },
    ],
  },
]

const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

type GoogleTab = "accounts" | "live" | "links"

export const GooglePage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const [activeTab, setActiveTab] = useState<GoogleTab>("accounts")
  const [keyword, setKeyword] = useState("")
  const credentialsQuery = useGoogleCredentials()
  const liveSnapshot = useGoogleLiveSnapshot()
  const normalized = keyword.trim().toLowerCase()

  const visibleGroups = GOOGLE_LINK_GROUPS.map((group) => {
    if (!normalized) return group
    const groupMatched =
      group.title.toLowerCase().includes(normalized) ||
      group.description.toLowerCase().includes(normalized)
    if (groupMatched) return group
    return {
      ...group,
      items: group.items.filter((item) =>
        [item.title, item.description, item.url, item.tag ?? ""]
          .join("\n")
          .toLowerCase()
          .includes(normalized)
      ),
    }
  }).filter((group) => group.items.length > 0)

  const totalLinks = GOOGLE_LINK_GROUPS.reduce(
    (sum, group) => sum + group.items.length,
    0
  )
  const chromeAccountCount =
    credentialsQuery.data?.chrome.uniqueAccountCount ?? 0
  const toolAccountCount =
    credentialsQuery.data?.antigravityTools.accounts.length ?? 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Globe className="size-4" />
        <PageHeader title="Google 导航" />
        <Badge variant="outline">{totalLinks} 个链接</Badge>
        {chromeAccountCount > 0 ? (
          <Badge variant="secondary">{chromeAccountCount} 个 Chrome 账号</Badge>
        ) : toolAccountCount > 0 ? (
          <Badge variant="secondary">{toolAccountCount} 个本地账号</Badge>
        ) : null}
        <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
          <Input
            className="min-w-0 flex-1 sm:w-64"
            autoFocus={autoFocusSearch}
            placeholder={
              activeTab === "links"
                ? "搜索功能、文档或域名"
                : "搜索邮箱、Profile 或 scope"
            }
            aria-label={
              activeTab === "links"
                ? "搜索 Google 常用链接"
                : "搜索 Google 账号与在线数据"
            }
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
          {activeTab === "accounts" ? (
            <RefreshButton
              onRefresh={() => void credentialsQuery.refetch()}
              loading={credentialsQuery.isFetching}
              disabled={credentialsQuery.isFetching}
            />
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        <Tabs
          value={activeTab}
          onValueChange={(next) => setActiveTab(next as GoogleTab)}
          className="space-y-4"
        >
          <TabsList>
            <TabsTrigger value="accounts" className="gap-1.5">
              <KeyRound className="size-3.5" />
              账号与 Token
              {chromeAccountCount > 0 ? (
                <Badge variant="secondary" className="text-[10px]">
                  {chromeAccountCount}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="live" className="gap-1.5">
              <Activity className="size-3.5" />
              在线数据
              {liveSnapshot.data ? (
                <Badge variant="secondary" className="text-[10px]">
                  {liveSnapshot.data.summary.chromeAccountsValid}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="links" className="gap-1.5">
              <Globe className="size-3.5" />
              常用导航
              <Badge variant="secondary" className="text-[10px]">
                {totalLinks}
              </Badge>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="accounts" className="min-w-0">
            <GoogleAccountsPanel
              overview={credentialsQuery.data}
              isLoading={credentialsQuery.isLoading}
              isError={credentialsQuery.isError}
              error={credentialsQuery.error}
              keyword={keyword}
            />
          </TabsContent>

          <TabsContent value="live" className="min-w-0">
            <GoogleLiveTab
              snapshot={liveSnapshot.data}
              isPending={liveSnapshot.isPending}
              isError={liveSnapshot.isError}
              error={liveSnapshot.error}
              keyword={keyword}
              onRefresh={liveSnapshot.refresh}
            />
          </TabsContent>

          <TabsContent value="links" className="min-w-0">
            {visibleGroups.length === 0 ? (
              <p className="text-sm text-muted-foreground">没有匹配的链接。</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {visibleGroups.map((group) => (
                  <Card key={group.id} className="flex flex-col">
                    <CardHeader>
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-sm">{group.title}</CardTitle>
                        <Badge variant="secondary">{group.items.length}</Badge>
                      </div>
                      <CardDescription>{group.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1.5">
                      {group.items.map((item) => (
                        <a
                          key={item.url}
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-start justify-between gap-2 rounded-md border border-transparent px-2.5 py-2 transition-colors hover:border-border hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-medium">
                                {item.title}
                              </span>
                              {item.tag ? (
                                <Badge
                                  variant="outline"
                                  className="text-[11px]"
                                >
                                  {item.tag}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {item.description}
                            </p>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground/80">
                              {hostOf(item.url)}
                            </p>
                          </div>
                          <ExternalLink className="mt-0.5 size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground" />
                        </a>
                      ))}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
