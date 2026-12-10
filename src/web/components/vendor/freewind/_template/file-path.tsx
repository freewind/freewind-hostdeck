import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import type { Density } from "./density";

export type FilePathStatus =
	| "added"
	| "deleted"
	| "modified"
	| "renamed"
	| "copied";

const STATUS_CLASS: Record<FilePathStatus, string> = {
	added: "text-diff-add",
	deleted: "text-diff-remove line-through",
	modified: "text-foreground",
	renamed: "text-muted-foreground",
	copied: "text-muted-foreground",
};

export interface FilePathProps
	extends Omit<ComponentProps<"span">, "children"> {
	/** 完整文件路径；同时作为默认 title 提示。 */
	path: string;
	/** 可选自定义内容（如包了 Highlight 高亮的路径片段），不传时直接展示 path。 */
	children?: ReactNode;
	/** 可选的变更状态语义色。 */
	status?: FilePathStatus;
	// 破例：增加正式密度属性。原因：文件行无需覆盖内部字号。用户要求：通用组件支持 Normal 和 Compact。
	density?: Density;
	/** 是否允许自然折行；默认 false（单行并在左侧显示省略号，优先保住文件名）。 */
	wrap?: boolean;
}

/**
 * 左侧省略的文件路径展示组件：
 * 窄容器中优先保留尾部目录与文件名（`.../components/Button.tsx`），
 * 通过外层 `dir="rtl"` 控制省略端 + 内层 `<bdi dir="ltr">` 隔离标点顺序。
 */
export function FilePath({
	path,
	children,
	status,
	density = "normal",
	wrap = false,
	title,
	className,
	...props
}: FilePathProps) {
	return (
		<span
			data-slot="file-path"
			data-density={density}
			dir={wrap ? undefined : "rtl"}
			title={title ?? path}
			className={cn(
				"block min-w-0 flex-1 text-left font-mono",
				density === "compact"
					? "text-[11px] leading-4"
					: "text-sm leading-5 style-lyra:text-xs style-lyra:leading-4 style-mira:text-xs style-mira:leading-4",
				wrap
					? "break-all whitespace-normal"
					: "overflow-hidden text-ellipsis whitespace-nowrap",
				status && STATUS_CLASS[status],
				className,
			)}
			{...props}
		>
			<bdi dir="ltr">{children ?? path}</bdi>
		</span>
	);
}
