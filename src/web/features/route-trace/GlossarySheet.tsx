import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@freewind-ui/primitives/drawer"
import {
  getRouteGlossaryEntry,
  ROUTE_GLOSSARY,
  ROUTE_GLOSSARY_CATEGORY_LABELS,
  type RouteGlossaryCategory,
  type RouteGlossaryEntry,
} from "@shared/route-trace-knowledge"
import { BookOpen } from "lucide-react"
import { useMemo, useState } from "react"

type GlossarySheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 若指定词条 ID，则优先聚焦展示该词条，并可切回全量目录。 */
  activeId: string | null
  onSelectId: (id: string | null) => void
}

const QUALITY_BADGE: Record<
  NonNullable<RouteGlossaryEntry["quality"]>,
  { label: string; className: string }
> = {
  premium: {
    label: "精品线",
    className:
      "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  optimized: {
    label: "优化线",
    className: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  standard: {
    label: "普通线",
    className:
      "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  neutral: {
    label: "概念 / 内网",
    className: "border-border bg-subtle text-muted-foreground",
  },
}

const CATEGORIES: readonly RouteGlossaryCategory[] = [
  "internal",
  "domestic",
  "international",
  "ix",
  "concept",
]

export const GlossarySheet = ({
  open,
  onOpenChange,
  activeId,
  onSelectId,
}: GlossarySheetProps) => {
  const [category, setCategory] = useState<RouteGlossaryCategory | "all">("all")
  const activeEntry = activeId ? getRouteGlossaryEntry(activeId) : undefined

  const filtered = useMemo(
    () =>
      category === "all"
        ? ROUTE_GLOSSARY
        : ROUTE_GLOSSARY.filter((item) => item.category === category),
    [category]
  )

  return (
    <Drawer open={open} onOpenChange={onOpenChange} direction="right">
      <DrawerContent className="flex w-full flex-col sm:max-w-lg">
        <DrawerHeader>
          <DrawerTitle className="flex items-center gap-2">
            <BookOpen className="size-4" aria-hidden="true" />
            线路百科速查
          </DrawerTitle>
          <DrawerDescription>
            用大白话解释常见的国内/国际骨干网、AS 号、交换中心与探测概念。
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-6">
          {activeEntry ? (
            <div className="space-y-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onSelectId(null)}
              >
                查看全部词条
              </Button>
              <Card size="sm">
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-base">
                      {activeEntry.title}
                    </CardTitle>
                    {activeEntry.asn ? (
                      <Badge variant="outline" className="font-mono">
                        {activeEntry.asn}
                      </Badge>
                    ) : null}
                    {activeEntry.quality ? (
                      <Badge
                        variant="outline"
                        className={QUALITY_BADGE[activeEntry.quality].className}
                      >
                        {QUALITY_BADGE[activeEntry.quality].label}
                      </Badge>
                    ) : null}
                  </div>
                  <CardDescription>{activeEntry.summary}</CardDescription>
                </CardHeader>
                <CardContent className="text-sm leading-relaxed text-muted-foreground">
                  {activeEntry.detail}
                </CardContent>
              </Card>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant={category === "all" ? "default" : "outline"}
                  onClick={() => setCategory("all")}
                >
                  全部（{ROUTE_GLOSSARY.length}）
                </Button>
                {CATEGORIES.map((cat) => (
                  <Button
                    key={cat}
                    size="sm"
                    variant={category === cat ? "default" : "outline"}
                    onClick={() => setCategory(cat)}
                  >
                    {ROUTE_GLOSSARY_CATEGORY_LABELS[cat]}
                  </Button>
                ))}
              </div>

              <div className="space-y-2">
                {filtered.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="w-full rounded-md border p-3 text-left transition-colors hover:bg-subtle/60"
                    onClick={() => onSelectId(entry.id)}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium">{entry.title}</span>
                      {entry.asn ? (
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px]"
                        >
                          {entry.asn}
                        </Badge>
                      ) : null}
                      {entry.quality ? (
                        <Badge
                          variant="outline"
                          className={`text-[11px] ${QUALITY_BADGE[entry.quality].className}`}
                        >
                          {QUALITY_BADGE[entry.quality].label}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {entry.summary}
                    </p>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  )
}
