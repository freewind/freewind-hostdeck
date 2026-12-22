import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import type { FlClashClientKind } from "@shared/api-contract"
import { describeError, formatTimestamp } from "@shared/format"
import {
  TABLE_PAGE_SIZE,
  TablePagination,
} from "@web/components/custom/TablePagination"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { X } from "lucide-react"
import { type ReactNode, useState } from "react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { bytesText, GeoIntro, HeaderHelp } from "./geo-shared"
import {
  useFlClashAsnQuery,
  useFlClashGeoipDbQuery,
  useFlClashGeoipQuery,
  useFlClashGeositeQuery,
} from "./queries"

const DOMAIN_TYPE_LABEL: Record<string, string> = {
  plain: "域名",
  rootdomain: "根域",
  full: "全匹配",
  regex: "正则",
}

const GeoSiteView = (props: { clientKind?: FlClashClientKind }) => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const query = useFlClashGeositeQuery()
  const data = query.data
  const [keyword, setKeyword] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(TABLE_PAGE_SIZE)

  const needle = keyword.trim().toLowerCase()
  const filtered =
    data === undefined
      ? []
      : needle === ""
        ? data.categories
        : data.categories.filter((item) =>
            item.code.toLowerCase().includes(needle)
          )
  const sorted = [...filtered].sort((left, right) => right.count - left.count)
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const pageRows = sorted.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )

  return (
    <section className="space-y-3 pt-3" aria-label="GeoSite.dat">
      <GeoIntro>
        <p>
          GeoSite.dat 是域名分类库（如
          cn、ads、openai、google）。在可复用规则集里写 GEOSITE
          规则时，会自动对照这里的分类名校验。
          {props.clientKind === "mihomo"
            ? "数据由 Mihomo 在运行目录中维护。"
            : "数据由 FlClash / Mihomo 在运行目录中维护。"}
        </p>
      </GeoIntro>
      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>读取 GeoSite.dat 失败</AlertTitle>
          <AlertDescription>{describeError(query.error)}</AlertDescription>
        </Alert>
      ) : data === undefined ? (
        <p className="text-sm text-muted-foreground">正在解析 GeoSite.dat…</p>
      ) : (
        <>
          <p className="text-xs break-all text-muted-foreground">
            {`${data.path} · ${bytesText(data.size)} · 更新于 ${formatTimestamp(data.modified)} · 共 ${data.totalCategories} 个分类、${data.totalDomains} 条域名`}
          </p>
          <InputGroup className="max-w-sm">
            <InputGroupInput
              autoFocus={autoFocusSearch}
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value)
                setPage(1)
              }}
              placeholder="按分类名过滤，如 cn、openai、google"
              aria-label="按分类名过滤"
            />
            {keyword === "" ? null : (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="清除搜索"
                  onClick={() => {
                    setKeyword("")
                    setPage(1)
                  }}
                >
                  <X aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <div className="max-h-[65vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[80px]">分类</TableHead>
                  <TableHead className="min-w-[60px]">条数</TableHead>
                  <TableHead className="w-full min-w-[120px]">
                    域名预览
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((category) => (
                  <TableRow key={category.code}>
                    <TableCell className="px-2 py-1 align-top text-left font-mono text-xs">
                      {category.code}
                    </TableCell>
                    <TableCell className="px-2 py-1 align-top text-left text-muted-foreground tabular-nums">
                      {category.count}
                    </TableCell>
                    <TableCell className="w-full px-2 py-1 align-top text-left">
                      <span className="flex flex-wrap gap-1">
                        {category.preview.map((domain) => (
                          <span
                            key={`${domain.type}-${domain.value}`}
                            className="inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs break-all"
                          >
                            <span className="shrink-0 text-[10px] text-muted-foreground">
                              {DOMAIN_TYPE_LABEL[domain.type] ?? domain.type}
                            </span>
                            {domain.value}
                          </span>
                        ))}
                        {category.count > category.preview.length ? (
                          <span className="inline-flex items-center rounded-md border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground">
                            {`还有 ${category.count - category.preview.length} 条`}
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {`共 ${sorted.length} 个分类`}
            </span>
            <TablePagination
              page={currentPage}
              pageCount={totalPages}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next)
                setPage(1)
              }}
            />
          </div>
        </>
      )}
    </section>
  )
}

const GeoIpDatView = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const query = useFlClashGeoipQuery()
  const data = query.data
  const [keyword, setKeyword] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(TABLE_PAGE_SIZE)

  const needle = keyword.trim().toLowerCase()
  const filtered =
    data === undefined
      ? []
      : needle === ""
        ? data.categories
        : data.categories.filter((item) =>
            item.code.toLowerCase().includes(needle)
          )
  const sorted = [...filtered].sort((left, right) => right.count - left.count)
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const pageRows = sorted.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )

  return (
    <section className="space-y-3 pt-3" aria-label="GeoIP.dat">
      <GeoIntro>
        <p>
          GeoIP.dat 是 v2ray protobuf 格式的国家/区域 IP 网段库，在开启
          geodata-mode 时由内核使用。
        </p>
      </GeoIntro>
      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>读取 GeoIP.dat 失败</AlertTitle>
          <AlertDescription>{describeError(query.error)}</AlertDescription>
        </Alert>
      ) : data === undefined ? (
        <p className="text-sm text-muted-foreground">正在解析 GeoIP.dat…</p>
      ) : (
        <>
          <p className="text-xs break-all text-muted-foreground">
            {`${data.path} · ${bytesText(data.size)} · 更新于 ${formatTimestamp(data.modified)} · 共 ${data.totalCategories} 个分类、${data.totalCidrs} 条网段`}
          </p>
          <InputGroup className="max-w-sm">
            <InputGroupInput
              autoFocus={autoFocusSearch}
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value)
                setPage(1)
              }}
              placeholder="按国家码过滤，如 cn、us、jp"
              aria-label="按国家码过滤"
            />
            {keyword === "" ? null : (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="清除搜索"
                  onClick={() => {
                    setKeyword("")
                    setPage(1)
                  }}
                >
                  <X aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <div className="max-h-[65vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[80px]">分类</TableHead>
                  <TableHead className="min-w-[60px]">网段数</TableHead>
                  <TableHead className="w-full min-w-[120px]">
                    网段预览
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((category) => (
                  <TableRow key={category.code}>
                    <TableCell className="px-2 py-1 align-top text-left font-mono text-xs">
                      {category.code}
                    </TableCell>
                    <TableCell className="px-2 py-1 align-top text-left text-muted-foreground tabular-nums">
                      {category.count}
                    </TableCell>
                    <TableCell className="w-full px-2 py-1 align-top text-left">
                      <span className="flex flex-wrap gap-1">
                        {category.preview.map((cidr) => (
                          <span
                            key={cidr}
                            className="inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 font-mono text-xs break-all"
                          >
                            {cidr}
                          </span>
                        ))}
                        {category.count > category.preview.length ? (
                          <span className="inline-flex items-center rounded-md border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground">
                            {`还有 ${category.count - category.preview.length} 条`}
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {`共 ${sorted.length} 个分类`}
            </span>
            <TablePagination
              page={currentPage}
              pageCount={totalPages}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next)
                setPage(1)
              }}
            />
          </div>
        </>
      )}
    </section>
  )
}

const MmdbView = (props: {
  kind: "geoipDb" | "asn"
  intro: ReactNode
  query: ReturnType<typeof useFlClashGeoipDbQuery>
}) => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const data = props.query.data
  const [keyword, setKeyword] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(TABLE_PAGE_SIZE)

  const needle = keyword.trim().toLowerCase()
  const filtered =
    data === undefined
      ? []
      : needle === ""
        ? data.groups
        : data.groups.filter(
            (item) =>
              item.key.toLowerCase().includes(needle) ||
              item.label.toLowerCase().includes(needle)
          )
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const pageRows = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )

  const keyLabel = props.kind === "asn" ? "ASN" : "标签 / 国家码"
  const subLabel = props.kind === "asn" ? "组织" : "说明"

  return (
    <section className="space-y-3 pt-3">
      <GeoIntro>{props.intro}</GeoIntro>
      {props.query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>读取数据库失败</AlertTitle>
          <AlertDescription>
            {describeError(props.query.error)}
          </AlertDescription>
        </Alert>
      ) : data === undefined ? (
        <p className="text-sm text-muted-foreground">
          {props.kind === "asn"
            ? "正在遍历 ASN.mmdb（首次解析约需数秒）…"
            : "正在遍历 GEOIP.metadb…"}
        </p>
      ) : (
        <>
          <p className="text-xs break-all text-muted-foreground">
            {`${data.path} · ${bytesText(data.size)} · 更新于 ${formatTimestamp(data.modified)} · ${data.meta.databaseType} · 共 ${data.totalNetworks} 条网段、${data.totalGroups} 个分组（展示前 ${data.groups.length} 个）`}
          </p>
          <InputGroup className="max-w-sm">
            <InputGroupInput
              autoFocus={autoFocusSearch}
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value)
                setPage(1)
              }}
              placeholder={`按${keyLabel}或${subLabel}过滤`}
              aria-label={`按${keyLabel}或${subLabel}过滤`}
            />
            {keyword === "" ? null : (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="清除搜索"
                  onClick={() => {
                    setKeyword("")
                    setPage(1)
                  }}
                >
                  <X aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <div className="max-h-[65vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[90px]">
                    <HeaderHelp label={keyLabel}>
                      {props.kind === "asn"
                        ? "ASN 编号（如 AS4134）"
                        : "GEOIP.metadb 支持单段 IP 同时归属多个标签（如 CN、PRIVATE、NETFLIX）"}
                    </HeaderHelp>
                  </TableHead>
                  <TableHead className="min-w-[80px]">{subLabel}</TableHead>
                  <TableHead className="min-w-[60px]">网段数</TableHead>
                  <TableHead className="w-full min-w-[120px]">
                    网段预览
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((group) => (
                  <TableRow key={group.key}>
                    <TableCell className="px-2 py-1 align-top text-left font-mono text-xs">
                      {group.key}
                    </TableCell>
                    <TableCell className="px-2 py-1 align-top text-left text-xs">
                      {group.label || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="px-2 py-1 align-top text-left text-muted-foreground tabular-nums">
                      {group.count}
                    </TableCell>
                    <TableCell className="w-full px-2 py-1 align-top text-left">
                      <span className="flex flex-wrap gap-1">
                        {group.preview.map((cidr) => (
                          <span
                            key={cidr}
                            className="inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 font-mono text-xs break-all"
                          >
                            {cidr}
                          </span>
                        ))}
                        {group.count > group.preview.length ? (
                          <span className="inline-flex items-center rounded-md border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground">
                            {`还有 ${group.count - group.preview.length} 条`}
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {`共 ${filtered.length} 个分组`}
            </span>
            <TablePagination
              page={currentPage}
              pageCount={totalPages}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next)
                setPage(1)
              }}
            />
          </div>
        </>
      )}
    </section>
  )
}

export const GeoDatabasesPanel = (props: {
  clientKind?: FlClashClientKind
}) => {
  const [file, setFile] = useState<"geosite" | "geoip" | "geoipDb" | "asn">(
    "geosite"
  )
  const geoipDbQuery = useFlClashGeoipDbQuery()
  const asnQuery = useFlClashAsnQuery()

  return (
    <Tabs
      value={file}
      onValueChange={(next) =>
        setFile(next as "geosite" | "geoip" | "geoipDb" | "asn")
      }
    >
      <TabsList className="w-full">
        <TabsTrigger value="geosite">GeoSite.dat</TabsTrigger>
        <TabsTrigger value="geoip">GeoIP.dat</TabsTrigger>
        <TabsTrigger value="geoipDb">GEOIP.metadb</TabsTrigger>
        <TabsTrigger value="asn">ASN.mmdb</TabsTrigger>
      </TabsList>
      <TabsContent value="geosite">
        <GeoSiteView clientKind={props.clientKind} />
      </TabsContent>
      <TabsContent value="geoip">
        <GeoIpDatView />
      </TabsContent>
      <TabsContent value="geoipDb">
        <MmdbView
          kind="geoipDb"
          query={geoipDbQuery}
          intro={
            <p>
              FlClash / Mihomo 默认使用 MetaCubeX 的 GEOIP.metadb（MaxMind DB
              变体，支持多标签如 CN、PRIVATE、NETFLIX，同时兼容传统
              Country.mmdb）。
            </p>
          }
        />
      </TabsContent>
      <TabsContent value="asn">
        <MmdbView
          kind="asn"
          query={asnQuery}
          intro={
            <p>
              ASN.mmdb 是 IP 网段 → 自治系统（ASN）与运营组织的对照表，可用于
              IP-ASN 规则分流或核实节点归属运营商。
            </p>
          }
        />
      </TabsContent>
    </Tabs>
  )
}
