import { cn } from "cn";
import type { FC, ReactNode } from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import type { DiffLineKind, DiffSegment } from "./diff-core";
import { FW_LABEL_CASE, FW_SHARP_IF_STRICT } from "./style-variants";

export const DIFF_MARKER: Record<DiffLineKind, string> = {
	context: " ",
	remove: "-",
	add: "+",
};

export const DIFF_ROW_BG: Record<DiffLineKind, string | undefined> = {
	context: undefined,
	remove: "bg-diff-remove-bg",
	add: "bg-diff-add-bg",
};

export const DIFF_GUTTER_TEXT: Record<DiffLineKind, string> = {
	context: "text-muted-foreground",
	remove: "text-diff-remove",
	add: "text-diff-add",
};

export const DIFF_HIGHLIGHT_CLASS: Record<"add" | "remove", string> = {
	add: "bg-diff-add-highlight text-diff-add",
	remove: "bg-diff-remove-highlight text-diff-remove",
};

export interface DiffHeaderProps {
	path?: string;
	actions?: ReactNode;
	className?: string;
}

/** 共享的 diff 文件路径栏，供 InlineDiff / BlockDiff / CodeDiff 复用。 */
export const DiffHeader: FC<DiffHeaderProps> = ({
	path,
	actions,
	className,
}) => (
	<div
		data-slot="diff-header"
		className={cn(
			"flex items-center justify-between gap-2 border-b border-border bg-muted px-3 py-2 text-xs text-muted-foreground style-lyra:px-2.5 style-lyra:py-1.5 style-mira:px-2.5 style-mira:py-1.5 style-luma:px-3.5 style-luma:py-2.5",
			FW_LABEL_CASE,
			className,
		)}
	>
		{path ? (
			<div className="flex min-w-0 items-center gap-2">
				<IconPlaceholder
					lucide="FileCodeIcon"
					tabler="IconFileCode"
					hugeicons="CodeIcon"
					phosphor="FileCodeIcon"
					remixicon="RiFileCodeLine"
					className="size-4 shrink-0"
				/>
				<span className="truncate">{path}</span>
			</div>
		) : (
			<div />
		)}
		{actions ? (
			<div className="flex shrink-0 items-center gap-1.5">{actions}</div>
		) : null}
	</div>
);

export interface DiffSegmentTextProps {
	segment: DiffSegment;
	/** 内联对比（无整行底色）时，删除片段加删除线以便一眼区分。 */
	strikeRemoved?: boolean;
	/** 行级对比已给未配对整行加底色时，内部分段不再重复包 span。 */
	inlineHighlight?: boolean;
}

/** 渲染单段 diff 词元：共享 InlineDiff、BlockDiff 与 CodeDiff 的高亮样式。 */
export const DiffSegmentText: FC<DiffSegmentTextProps> = ({
	segment,
	strikeRemoved = false,
	inlineHighlight = true,
}) => {
	if (segment.type === "equal" || !inlineHighlight) {
		return <>{segment.text}</>;
	}
	return (
		<span
			className={cn(
				"rounded-[3px] px-0.5 box-decoration-clone",
				FW_SHARP_IF_STRICT,
				DIFF_HIGHLIGHT_CLASS[segment.type],
				strikeRemoved && segment.type === "remove" && "line-through",
			)}
		>
			{segment.text}
		</span>
	);
};
