import { cn } from "cn";
import { type FC, type ReactNode, useMemo } from "react";
import { buildBlockDiffLines } from "./diff-core";
import {
	DIFF_GUTTER_TEXT,
	DIFF_MARKER,
	DIFF_ROW_BG,
	DiffHeader,
	DiffSegmentText,
} from "./diff-parts";
import { FW_FRAME_SURFACE, FW_TEXT_BODY } from "./style-variants";

export interface BlockDiffProps {
	/** 改动前的整段文本，按行参与对齐。 */
	oldText: string;
	/** 改动后的整段文本，按行参与对齐。 */
	newText: string;
	/** 可选的文件路径，显示在顶部路径栏。 */
	path?: string;
	/** 是否自动折行（默认 true）；设为 false 时单行不折断，支持横向滚动。 */
	wrap?: boolean;
	className?: string;
}

/**
 * Git 风格的行级 diff：删除行带 `-`、新增行带 `+`，
 * 相似的删/增行配对后在各自的行内用深色高亮标出具体变动词元。
 */
export const BlockDiff: FC<BlockDiffProps> = ({
	oldText,
	newText,
	path,
	wrap = true,
	className,
}) => {
	const lines = useMemo(
		() => buildBlockDiffLines(oldText, newText),
		[oldText, newText],
	);

	return (
		<div
			data-slot="block-diff"
			className={cn(
				"overflow-hidden font-mono",
				FW_FRAME_SURFACE,
				FW_TEXT_BODY,
				className,
			)}
		>
			{path ? <DiffHeader path={path} /> : null}
			<div className={wrap ? undefined : "overflow-x-auto"}>
				<div className={cn("py-1.5", !wrap && "w-max min-w-full")}>
					{lines.map((line, index): ReactNode => {
						const rowClass = DIFF_ROW_BG[line.kind];
						const gutterClass = DIFF_GUTTER_TEXT[line.kind];
						const unpairedTextClass =
							line.kind === "remove"
								? "text-diff-remove"
								: line.kind === "add"
									? "text-diff-add"
									: undefined;

						return (
							<div
								// biome-ignore lint/suspicious/noArrayIndexKey: 行由 diff 实时切出，没有稳定 id，纯展示整段重建
								key={index}
								className={cn("flex leading-6", rowClass)}
							>
								<span
									className={cn(
										"w-9 shrink-0 select-none text-center",
										gutterClass,
									)}
								>
									{DIFF_MARKER[line.kind]}
								</span>
								<code
									className={cn(
										"min-h-6 flex-1 px-2",
										wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
										line.kind !== "context" &&
											!line.paired &&
											unpairedTextClass,
									)}
								>
									{line.kind === "context"
										? line.text
										: line.segments.map((segment, segmentIndex) => (
												<DiffSegmentText
													// biome-ignore lint/suspicious/noArrayIndexKey: 同上行内分段，纯展示
													key={segmentIndex}
													segment={segment}
													inlineHighlight={line.paired}
												/>
											))}
								</code>
							</div>
						);
					})}
				</div>
			</div>
		</div>
	);
};
