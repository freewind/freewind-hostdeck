import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@web/components/ui/pagination"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Flex } from "@/components/freewind/flex"

/** 每页条数的可选值：给到大跨度，规则表动辄上千行。 */
export const TABLE_PAGE_SIZES = [10, 50, 100, 500] as const

/** 默认每页条数：所有表格用同一个值，切来切去不刺眼。 */
export const TABLE_PAGE_SIZE = 10

/** 页码槽位：首尾各一个、当前页前后各一个，间隔处用省略号。 */
const pageSlots = (page: number, pageCount: number): (number | "gap")[] => {
  if (pageCount <= 7) {
    return Array.from({ length: pageCount }, (_, index) => index + 1)
  }
  const picks = new Set(
    [1, page - 1, page, page + 1, pageCount].filter(
      (item) => item >= 1 && item <= pageCount
    )
  )
  const sorted = [...picks].sort((left, right) => left - right)
  const slots: (number | "gap")[] = []
  let previous = 0
  for (const item of sorted) {
    if (previous !== 0 && item - previous > 1) slots.push("gap")
    slots.push(item)
    previous = item
  }
  return slots
}

/**
 * 表格分页条：每页条数 + 上一页 / 页码 / 下一页。
 *
 * 使用官方 shadcn Pagination 与 Select 组合，受控于调用方。
 */
export const TablePagination = (props: {
  page: number
  pageCount: number
  pageSize: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
  className?: string
}) => {
  return (
    <Flex wrap align="center" gap={8} className={props.className}>
      <Select
        value={String(props.pageSize)}
        onValueChange={(next) => {
          if (next !== null) props.onPageSizeChange(Number(next))
        }}
      >
        <SelectTrigger aria-label="每页条数">
          <SelectValue>{`每页 ${props.pageSize}`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {TABLE_PAGE_SIZES.map((size) => (
            <SelectItem key={size} value={String(size)}>
              {`每页 ${size}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {props.pageCount <= 1 ? null : (
        <Pagination aria-label="分页">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                aria-disabled={props.page <= 1}
                onClick={(event) => {
                  event.preventDefault()
                  if (props.page > 1) props.onPageChange(props.page - 1)
                }}
              />
            </PaginationItem>
            {pageSlots(props.page, props.pageCount).map((slot, index, slots) =>
              slot === "gap" ? (
                <PaginationItem key={`gap-${slots[index - 1] ?? 0}`}>
                  <PaginationEllipsis />
                </PaginationItem>
              ) : (
                <PaginationItem key={slot}>
                  <PaginationLink
                    isActive={slot === props.page}
                    aria-label={`第 ${slot} 页`}
                    onClick={(event) => {
                      event.preventDefault()
                      props.onPageChange(slot)
                    }}
                  >
                    {slot}
                  </PaginationLink>
                </PaginationItem>
              )
            )}
            <PaginationItem>
              <PaginationNext
                aria-disabled={props.page >= props.pageCount}
                onClick={(event) => {
                  event.preventDefault()
                  if (props.page < props.pageCount) {
                    props.onPageChange(props.page + 1)
                  }
                }}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </Flex>
  )
}
