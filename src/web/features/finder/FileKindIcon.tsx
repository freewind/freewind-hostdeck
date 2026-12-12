import { cn } from "@web/lib/utils"
import {
  AppWindow,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderArchive,
  Presentation,
} from "lucide-react"
import { getFileCategory } from "./domain"
import type { FinderItem } from "./types"

type Props = {
  item: Pick<FinderItem, "name" | "kind"> & { folded?: boolean }
  className?: string
}

/**
 * macOS Finder 风格的语义化着色图标：
 * 文件夹用经典天蓝色，不同文件类型用高辨识度色调，折叠目录用特殊文件夹图标区分。
 */
export const FileKindIcon = ({ item, className }: Props) => {
  const category = getFileCategory(item)
  const baseClass = cn("shrink-0", className ?? "size-4")

  switch (category) {
    case "folder":
      return item.folded ? (
        <FolderArchive
          className={cn(baseClass, "fill-sky-400/20 text-sky-500")}
        />
      ) : (
        <Folder className={cn(baseClass, "fill-sky-400/25 text-sky-500")} />
      )
    case "image":
      return <FileImage className={cn(baseClass, "text-pink-500")} />
    case "video":
      return <FileVideo className={cn(baseClass, "text-purple-500")} />
    case "audio":
      return <FileAudio className={cn(baseClass, "text-rose-500")} />
    case "pdf":
      return <FileText className={cn(baseClass, "text-red-500")} />
    case "document":
      return <FileText className={cn(baseClass, "text-blue-500")} />
    case "spreadsheet":
      return <FileSpreadsheet className={cn(baseClass, "text-emerald-500")} />
    case "presentation":
      return <Presentation className={cn(baseClass, "text-amber-500")} />
    case "code":
      return <FileCode2 className={cn(baseClass, "text-indigo-500")} />
    case "archive":
      return <FileArchive className={cn(baseClass, "text-yellow-600")} />
    case "app":
      return <AppWindow className={cn(baseClass, "text-cyan-500")} />
    default:
      return <File className={cn(baseClass, "text-muted-foreground")} />
  }
}
