import { cn } from "cn";
import { type FC, type ReactNode, useMemo } from "react";
import { diffInline } from "./diff-core";
import { DiffHeader, DiffSegmentText } from "./diff-parts";
import { FW_FRAME_SURFACE, FW_TEXT_BODY } from "./style-variants";

export interface InlineDiffProps {
	/** 改动前的文本。 */
	oldText: string;
	/** 改动后的文本。 */
	newText: string;
	/** 可选的文件路径；传入时在顶部显示路径栏并带边框。 */
	path?: string;
	/** 是否自动折行（默认 true）；设为 false 时单行横向滚动展示。 */
	wrap?: boolean;
	className?: string;
}

/**
 * 内联文字 diff：在单流文本里直接标出局部变动（无 Git +/- 两行）。
 * 按词元整体比较并做语义清理，既保留上下文，又避免硬凑无关字符。
 */
export const InlineDiff: FC<InlineDiffProps> = ({
	oldText,
	newText,
	path,
	wrap = true,
	className,
}) => {
	const segments = useMemo(
		() => diffInline(oldText, newText),
		[oldText, newText],
	);

	const content = segments.map(
		(segment, index): ReactNode => (
			<DiffSegmentText
				// biome-ignore lint/suspicious/noArrayIndexKey: 分段由 diff 实时切出，没有稳定 id，纯展示整段重建
				key={index}
				segment={segment}
				strikeRemoved
			/>
		),
	);

	if (path) {
		return (
			<div
				data-slot="inline-diff"
				className={cn("overflow-hidden", FW_FRAME_SURFACE, className)}
			>
				<DiffHeader path={path} />
				<div
					className={cn(
						"px-3 py-2.5 leading-relaxed",
						FW_TEXT_BODY,
						wrap
							? "whitespace-pre-wrap break-words"
							: "overflow-x-auto whitespace-pre",
					)}
				>
					{content}
				</div>
			</div>
		);
	}

	if (!wrap) {
		return (
			<div
				data-slot="inline-diff"
				className={cn("overflow-x-auto whitespace-pre", className)}
			>
				{content}
			</div>
		);
	}

	return (
		<span
			data-slot="inline-diff"
			className={cn("whitespace-pre-wrap break-words", className)}
		>
			{content}
		</span>
	);
};
