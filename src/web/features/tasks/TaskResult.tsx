import type { TaskRecord } from "@shared/api-contract"
import { formatBytes } from "@shared/format"

/** 任务结果按业务语义展示，保留失败对象与原因供用户核实。 */
export const TaskResult = ({ task }: { task: TaskRecord }) => {
  const result = task.result
  if (!result) return null
  if ("reclaimedBytes" in result) {
    return (
      <section className="flex flex-col gap-1 break-all" aria-label="清理结果">
        <p>
          {result.mode === "trash" ? "已移到废纸篓" : "已永久删除"}{" "}
          {result.completed.length} 项，跳过 {result.skipped.length} 项，失败{" "}
          {result.failed.length} 项
          {result.reclaimedBytes > 0
            ? `，释放 ${formatBytes(result.reclaimedBytes)}`
            : ""}
        </p>
        {result.failed.map((item) => (
          <p key={`cleanup-failed:${item.path}`} className="text-destructive">
            失败：{item.path}，{item.message}
          </p>
        ))}
      </section>
    )
  }
  if ("completed" in result) {
    return (
      <section className="flex flex-col gap-1 break-all" aria-label="操作结果">
        <p>
          完成 {result.completed.length} 项，失败 {result.failed.length} 项，
          部分完成 {result.partial?.length ?? 0} 项，跳过{" "}
          {result.skipped.length} 项
        </p>
        {result.completed.map((path) => (
          <p key={`completed:${path}`}>已完成：{path}</p>
        ))}
        {result.failed.map((item) => (
          <p key={`failed:${item.path}`} className="text-destructive">
            失败：{item.path}，{item.message}
          </p>
        ))}
        {result.partial?.map((item) => (
          <p key={`partial:${item.path}`} className="text-destructive">
            部分完成：{item.path}，{item.message}
            {item.destination ? `；目标：${item.destination}` : ""}
          </p>
        ))}
        {result.skipped.map((path) => (
          <p key={`skipped:${path}`}>未执行：{path}</p>
        ))}
      </section>
    )
  }
  if ("scope" in result && "fileCount" in result) {
    return (
      <p>
        {result.scope === "full"
          ? "全盘索引重建完成"
          : result.scope === "incremental"
            ? "全盘索引增量更新完成"
            : `目录索引更新完成（${result.roots[0] ?? "/"}）`}
        ：{result.fileCount} 个文件、{result.dirCount} 个目录，共{" "}
        {formatBytes(result.totalSize)}（索引{" "}
        {formatBytes(result.indexSizeBytes)}）
      </p>
    )
  }
  if ("totalVideos" in result && "createdImages" in result) {
    return (
      <section className="flex flex-col gap-1 break-all" aria-label="样图结果">
        <p>{result.message}</p>
        {result.errors.map((item) => (
          <p
            key={`video-sample-error:${item.videoPath}`}
            className="text-destructive"
          >
            异常：{item.videoPath}，{item.message}
          </p>
        ))}
      </section>
    )
  }
  if ("rangeText" in result) return <p>已保存快照：{result.rangeText}</p>
  if ("snapshotIds" in result) {
    return <p>操作后保留 {result.snapshotIds.length} 份快照</p>
  }
  return task.message === result.message ? null : <p>{result.message}</p>
}
