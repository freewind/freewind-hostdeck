import { Pagination } from "@freewind-ui/primitives/pagination"

/** 每页条数的可选值：给到大跨度，规则表动辄上千行。 */
export const TABLE_PAGE_SIZES = [10, 50, 100, 500] as const

/** 默认每页条数：所有表格用同一个值，切来切去不刺眼。 */
export const TABLE_PAGE_SIZE = 10

/**
 * 表格分页条：直接复用 Freewind UI Pagination（内置每页条数选择器与稳定 7 槽位页码窗口）。
 */
export const TablePagination = (props: {
  page: number
  pageCount: number
  pageSize: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
  className?: string
}) => (
  <Pagination
    page={props.page}
    totalPages={Math.max(1, props.pageCount)}
    pageSize={props.pageSize}
    pageSizeOptions={TABLE_PAGE_SIZES}
    onPageChange={props.onPageChange}
    onPageSizeChange={props.onPageSizeChange}
    className={props.className}
  />
)
