import { Button } from "@freewind-ui/primitives/button"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import type { FlClashClientKind } from "@shared/api-contract"
import { describeError, formatTimestamp } from "@shared/format"
import { Copy } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { SAMPLE_FLCLASH_CONFIG } from "./flclash-config-sample"
import { GeoDatabasesPanel } from "./GeoDatabasesPanel"
import { bytesText } from "./geo-shared"
import { useFlClashRuntimeConfigQuery } from "./queries"
import { PlainYaml, YamlHighlight } from "./yaml-highlight"

const RuntimeConfigView = () => {
  const query = useFlClashRuntimeConfigQuery()
  const [highlight, setHighlight] = useState(false)

  const copyConfig = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content)
      toast.success("已复制脱敏后的运行时 config.yaml")
    } catch {
      toast.error("复制失败：浏览器拒绝了剪贴板访问")
    }
  }

  return (
    <section className="space-y-3 pt-3" aria-label="当前运行时配置">
      <div>
        <h3 className="text-sm font-medium">当前生效 config.yaml（已脱敏）</h3>
        <p className="text-xs text-muted-foreground">
          只读展示当前生效的完整 config.yaml，secret 字段已在服务端脱敏替换
        </p>
      </div>
      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>读取运行时配置失败</AlertTitle>
          <AlertDescription>{describeError(query.error)}</AlertDescription>
        </Alert>
      ) : query.data === undefined ? (
        <p className="text-sm text-muted-foreground">正在读取 config.yaml…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs break-all text-muted-foreground">
              {`${query.data.path} · ${bytesText(query.data.size)} · 更新于 ${formatTimestamp(query.data.modified)}`}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              {!highlight ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setHighlight(true)}
                >
                  添加高亮
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void copyConfig(query.data.content)}
              >
                <Copy aria-hidden="true" />
                复制
              </Button>
            </div>
          </div>
          {highlight ? (
            <YamlHighlight
              content={query.data.content}
              fileName="config.yaml"
            />
          ) : (
            <PlainYaml content={query.data.content} />
          )}
        </>
      )}
    </section>
  )
}

export const ResourcesPanel = (props: { clientKind?: FlClashClientKind }) => {
  const [subTab, setSubTab] = useState<
    "geo" | "runtimeConfig" | "referenceConfig"
  >("geo")

  return (
    <Tabs
      value={subTab}
      onValueChange={(next) =>
        setSubTab(next as "geo" | "runtimeConfig" | "referenceConfig")
      }
    >
      <TabsList>
        <TabsTrigger value="geo">规则数据库（GEO）</TabsTrigger>
        <TabsTrigger value="runtimeConfig">
          运行时配置（config.yaml）
        </TabsTrigger>
        <TabsTrigger value="referenceConfig">配置字段参考</TabsTrigger>
      </TabsList>

      <TabsContent value="geo" className="pt-3">
        <GeoDatabasesPanel clientKind={props.clientKind} />
      </TabsContent>

      <TabsContent value="runtimeConfig">
        <RuntimeConfigView />
      </TabsContent>

      <TabsContent value="referenceConfig" className="space-y-3 pt-3">
        <div>
          <h3 className="text-sm font-medium">FlClash / Mihomo 配置参考</h3>
          <p className="text-xs text-muted-foreground">
            精简示例配置，重点说明 proxy-providers、rule-providers 与 TUN
            的常见字段含义，不参与实际运行
          </p>
        </div>
        <YamlHighlight
          content={SAMPLE_FLCLASH_CONFIG}
          fileName="flclash-reference.yaml"
        />
      </TabsContent>
    </Tabs>
  )
}
