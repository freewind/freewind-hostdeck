/**
 * 磁盘增长复用统一文件系统索引底座的扫描器，不再维护第二套遍历实现。
 */
export type {
  ScanConfig,
  ScanProgress,
  ScanResult,
} from "@server/fs-index/scanner"
export {
  defaultScanConfig,
  scanFileSystem,
} from "@server/fs-index/scanner"
