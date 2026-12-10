import { cn } from "cn";
import {
	type ComponentProps,
	createContext,
	type ReactNode,
	useContext,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import type { Density } from "./density";
import { FileIcon } from "./file-icon";
import { FilePath, type FilePathStatus } from "./file-path";
import { FW_FOCUS_RING, FW_ITEM_RADIUS } from "./style-variants";

type FileListOptions = { density: Density; fileTypeIcons: boolean };
const FileListContext = createContext<FileListOptions>({
	density: "normal",
	fileTypeIcons: false,
});

export type FileListProps = ComponentProps<"div"> & Partial<FileListOptions>;

// 破例：新增无分隔线的通用文件列表及密度接口。原因：文件树、变更及搜索列表应共享正式组件。用户要求：Normal/Compact 两种模式，不打内部样式补丁。
export function FileList({
	density = "normal",
	fileTypeIcons = false,
	className,
	children,
	...props
}: FileListProps) {
	return (
		<FileListContext.Provider value={{ density, fileTypeIcons }}>
			<div
				data-slot="file-list"
				data-density={density}
				className={cn("min-h-0", className)}
				{...props}
			>
				{children}
			</div>
		</FileListContext.Provider>
	);
}

export type FileRowProps = {
	path: string;
	label?: ReactNode;
	kind?: "file" | "directory";
	expanded?: boolean;
	depth?: number;
	selected?: boolean;
	indented?: boolean;
	showDirectory?: boolean;
	status?: FilePathStatus;
	leading?: ReactNode;
	details?: ReactNode;
	actions?: ReactNode;
	additions?: number | null;
	deletions?: number | null;
	onOpen: () => void;
};

// 破例：统一文件行、目录图标及字号行高。原因：各面板共用同一套公开布局接口。用户要求：仅用开闭文件夹图标，默认通用文件图标，紧凑显示。
export function FileRow({
	path,
	label,
	kind = "file",
	expanded,
	depth = 0,
	selected,
	indented,
	showDirectory = !indented,
	status,
	leading,
	details,
	actions,
	additions,
	deletions,
	onOpen,
}: FileRowProps) {
	const { density, fileTypeIcons } = useContext(FileListContext);
	const compact = density === "compact";
	const slash = path.lastIndexOf("/");
	const name = path.slice(slash + 1);
	const directory = slash < 0 ? "" : path.slice(0, slash);
	const iconSize = compact ? 14 : 16;

	return (
		<div
			data-slot="file-row"
			data-density={density}
			className={cn(
				"group flex w-full items-center transition-colors",
				FW_ITEM_RADIUS,
				compact
					? "h-6 gap-1.5 pr-2 text-[11px] leading-4"
					: "h-8 gap-2 pr-2.5 text-sm leading-5 style-lyra:text-xs style-lyra:leading-4 style-mira:text-xs style-mira:leading-4",
				selected ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
			)}
			style={{ paddingLeft: (compact ? 8 : 10) + depth * (compact ? 16 : 20) }}
		>
			<button
				type="button"
				aria-expanded={kind === "directory" ? expanded : undefined}
				aria-current={selected ? "true" : undefined}
				onClick={onOpen}
				className={cn(
					"flex h-full min-w-0 flex-1 items-center text-left outline-none",
					FW_ITEM_RADIUS,
					FW_FOCUS_RING,
					compact ? "gap-1.5" : "gap-2",
					indented && "pl-3",
				)}
			>
				{leading}
				{kind === "directory" ? (
					expanded ? (
						<IconPlaceholder
							lucide="FolderOpenIcon"
							tabler="IconFolderOpen"
							hugeicons="FolderOpenIcon"
							phosphor="FolderOpenIcon"
							remixicon="RiFolderOpenLine"
							width={iconSize}
							height={iconSize}
							className="shrink-0 text-muted-foreground"
						/>
					) : (
						<IconPlaceholder
							lucide="FolderIcon"
							tabler="IconFolder"
							hugeicons="Folder01Icon"
							phosphor="FolderIcon"
							remixicon="RiFolderLine"
							width={iconSize}
							height={iconSize}
							className="shrink-0 text-muted-foreground"
						/>
					)
				) : (
					<FileIcon
						fileName={name}
						fileTypeIcons={fileTypeIcons}
						size={iconSize}
					/>
				)}
				<FilePath
					path={path}
					density={density}
					status={status}
					className={showDirectory && directory ? "flex-initial" : undefined}
				>
					{label ?? name}
				</FilePath>
				{showDirectory && directory ? (
					<span
						title={directory}
						className="min-w-0 flex-1 truncate text-right font-mono text-muted-foreground"
					>
						{directory}
					</span>
				) : null}
			</button>
			{details}
			{(additions != null || deletions != null) && (
				<span
					className={cn(
						"shrink-0 font-mono tabular-nums text-muted-foreground",
						compact ? "text-[10px]" : "text-xs",
					)}
				>
					{Boolean(additions) && (
						<span className="text-diff-add">+{additions}</span>
					)}
					{Boolean(additions && deletions) && " "}
					{Boolean(deletions) && (
						<span className="text-diff-remove">-{deletions}</span>
					)}
				</span>
			)}
			{actions}
		</div>
	);
}
