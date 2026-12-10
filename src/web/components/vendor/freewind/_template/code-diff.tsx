import { useVirtualizer } from "@tanstack/react-virtual";
import { cn } from "cn";
import {
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { Button } from "@/registry/bases/base/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/registry/bases/base/ui/popover";
import type { Density } from "./density";
import {
	buildCodeDiffRows,
	buildTextDiffHunks,
	type CodeDiffCell,
	type CodeDiffRow,
	type DiffGap,
	type DiffHunk,
	type DiffLineAnchor,
	type DiffSide,
	diffLineKey,
	expandTextDiffGap,
	parseUnifiedPatch,
} from "./diff-core";
import {
	DIFF_GUTTER_TEXT,
	DIFF_MARKER,
	DIFF_ROW_BG,
	DiffHeader,
} from "./diff-parts";
import { renderSyntaxDiffLine } from "./diff-syntax";
import { useTwoWayScrollSync } from "./scroll-sync";
import { FW_FRAME_SURFACE } from "./style-variants";

export type CodeDiffMode = "unified" | "split";

export interface CodeDiffHandle {
	scrollToLine: (
		line: number,
		options?: { side?: DiffSide; align?: "start" | "center" | "end" | "auto" },
	) => void;
}

export interface CodeDiffProps {
	/** 改动前全文（与 newText 成对使用，自动折叠上下文与展开缝隙）。 */
	oldText?: string;
	/** 改动后全文。 */
	newText?: string;
	/** 标准 Unified Patch（可选；未传 oldText/newText 时使用）。 */
	patch?: string;
	/** 展示在顶部路径栏的路径；不传时在 patch 模式下尝试自动取文件名。 */
	path?: string;
	/** 语法高亮语言（如 typescript / json / python / css）；不传则纯文本渲染。 */
	lang?: string;
	/** 展示模式：单栏 unified 或左右对照 split。 */
	mode?: CodeDiffMode;
	/** 是否折行；split 且不折行时默认按 `syncHorizontalScroll` 双向同步横向滚动。 */
	wrap?: boolean;
	/** Split 不折行模式下是否同步左右两栏的横向滚动，默认 `true`。 */
	syncHorizontalScroll?: boolean;
	/** `oldText + newText` 模式下每个 hunk 保留的上下文行数，默认 3。 */
	contextLines?: number;
	/** `oldText + newText` 模式下每次点击缝隙展开的行数，默认 20。 */
	expandChunkSize?: number;
	/** 外部控制的缝隙描述符（配合 patch 模式使用）。 */
	gaps?: DiffGap[];
	/** 外部展开缝隙回调；不传且使用 oldText+newText 时由组件内部自动展开。 */
	onExpandGap?: (gapIndex: number) => void;
	/** 头部右侧自定义操作区（如切换视图、全局按钮等）。 */
	headerActions?: ReactNode;
	/**
	 * 悬停扩展槽：仅在悬停行号时，浮现在行号右侧的内容。
	 * 组件只负责浮层定位与显隐，内部按钮/样式完全由外部自定义。
	 */
	renderLineHover?: (anchor: DiffLineAnchor) => ReactNode;
	/**
	 * 点击扩展槽：点击行号时在行号右侧弹出的浮层内容（可放菜单、表单或任意面板）。
	 * 调用 `helpers.close()` 可关闭当前浮层。
	 */
	renderLinePopover?: (
		anchor: DiffLineAnchor,
		helpers: { close: () => void },
	) => ReactNode;
	/** 未提供 `renderLinePopover` 时，点击行号的回调。 */
	onLineClick?: (anchor: DiffLineAnchor) => void;
	/** 嵌入在指定行下方的自定义内容（如评论、提示、编辑器等）；Split 模式下自动与对侧对齐高度。 */
	renderLineExtra?: (anchor: DiffLineAnchor) => ReactNode;
	// 破例：新增原生密度属性。原因：行号和代码应使用同一套字号行高。用户要求：Diff 支持 Normal/Compact，不打调用处样式补丁。
	density?: Density;
	/** 自定义行号栏宽度 class；默认按实际行号位数自适应，包含左右留白。 */
	gutterClassName?: string;
	/** 指定滚动容器最大高度（如 320 或 "60vh"），同时开启虚拟列表滚动。 */
	maxHeight?: number | string;
	/** 无变更时的占位文案。 */
	emptyText?: string;
	ref?: React.Ref<CodeDiffHandle>;
	className?: string;
}

type PaneSide = "both" | "left" | "right";

/**
 * Split 不折行时左右分属两张独立横滚表：
 * 扩展行只在一侧渲染实际内容，用 MutationObserver + ResizeObserver 把其真实高度同步给另一侧占位行。
 */
function useSyncedExtendHeights(
	leftRef: RefObject<HTMLTableElement | null>,
	rightRef: RefObject<HTMLTableElement | null>,
	enabled: boolean,
) {
	useEffect(() => {
		if (!enabled) return;
		const left = leftRef.current;
		const right = rightRef.current;
		if (!left || !right) return;

		const sync = () => {
			const leftRows = left.querySelectorAll<HTMLTableRowElement>(
				"tr[data-extend-key]",
			);
			const rightRows = right.querySelectorAll<HTMLTableRowElement>(
				"tr[data-extend-key]",
			);
			const rightMap = new Map<string, HTMLTableRowElement>();
			for (const r of rightRows) {
				const key = r.dataset.extendKey;
				if (key) rightMap.set(key, r);
			}

			for (const lRow of leftRows) {
				const key = lRow.dataset.extendKey;
				if (!key) continue;
				const rRow = rightMap.get(key);
				if (!rRow) continue;
				const lPlaceholder = lRow.dataset.extendPlaceholder === "true";
				const rPlaceholder = rRow.dataset.extendPlaceholder === "true";
				if (lPlaceholder === rPlaceholder) continue;
				const master = lPlaceholder ? rRow : lRow;
				const follower = lPlaceholder ? lRow : rRow;
				const height = Math.round(master.getBoundingClientRect().height);
				follower.style.height = height > 0 ? `${height}px` : "";
			}
		};

		const resizeObserver = new ResizeObserver(sync);
		const observeExtendRows = () => {
			resizeObserver.disconnect();
			for (const row of left.querySelectorAll("tr[data-extend-key]"))
				resizeObserver.observe(row);
			for (const row of right.querySelectorAll("tr[data-extend-key]"))
				resizeObserver.observe(row);
		};

		const mutationObserver = new MutationObserver(() => {
			observeExtendRows();
			sync();
		});
		mutationObserver.observe(left, { childList: true, subtree: true });
		mutationObserver.observe(right, { childList: true, subtree: true });

		observeExtendRows();
		sync();

		return () => {
			mutationObserver.disconnect();
			resizeObserver.disconnect();
			for (const table of [left, right]) {
				for (const row of table.querySelectorAll<HTMLTableRowElement>(
					'tr[data-extend-placeholder="true"]',
				)) {
					row.style.height = "";
				}
			}
		};
	}, [enabled, leftRef, rightRef]);
}

/**
 * 代码审查级 Diff 查看器：
 * 复用 `diff-core` 的 Myers + 词元语义对比与 `diff-parts` 共享视觉原语，
 * 内建 Unified / Split（独立横滚）、语法高亮叠加、上下文折叠展开与虚拟滚动，
 * 并通过 `headerActions` / `renderLineHover` / `renderLinePopover` / `renderLineExtra` 开放扩展槽。
 */
export function CodeDiff({
	oldText,
	newText,
	patch,
	path,
	lang,
	mode = "unified",
	wrap = false,
	syncHorizontalScroll = true,
	contextLines = 3,
	expandChunkSize = 20,
	gaps: externalGaps,
	onExpandGap,
	headerActions,
	renderLineHover,
	renderLinePopover,
	onLineClick,
	renderLineExtra,
	gutterClassName,
	density = "normal",
	maxHeight,
	emptyText = "暂无代码变更",
	ref,
	className,
}: CodeDiffProps) {
	const isSplit = mode === "split";
	const isDualPane = isSplit && !wrap;
	const useVirtual = maxHeight !== undefined;

	const parsedPatch = useMemo(
		() => (patch !== undefined ? parseUnifiedPatch(patch) : null),
		[patch],
	);
	const initialTextDiff = useMemo(
		() =>
			patch === undefined && oldText !== undefined && newText !== undefined
				? buildTextDiffHunks(oldText, newText, contextLines)
				: null,
		[patch, oldText, newText, contextLines],
	);

	const [textDiffState, setTextDiffState] = useState<{
		source: typeof initialTextDiff;
		hunks: DiffHunk[];
		gaps: DiffGap[];
	} | null>(null);

	const activeTextState =
		textDiffState && textDiffState.source === initialTextDiff
			? textDiffState
			: initialTextDiff;

	const hunks = parsedPatch
		? parsedPatch.hunks
		: (activeTextState?.hunks ?? []);
	const activeGaps =
		externalGaps ?? (parsedPatch ? [] : (activeTextState?.gaps ?? []));
	const resolvedPath = path ?? parsedPatch?.newFile ?? parsedPatch?.oldFile;

	const handleExpandGap = useCallback(
		(gapIndex: number) => {
			if (onExpandGap) {
				onExpandGap(gapIndex);
				return;
			}
			if (!initialTextDiff) return;
			setTextDiffState((prev) => {
				const current =
					prev && prev.source === initialTextDiff ? prev : initialTextDiff;
				const next = expandTextDiffGap(
					initialTextDiff.oldLines,
					initialTextDiff.newLines,
					current.hunks,
					current.gaps,
					gapIndex,
					expandChunkSize,
				);
				return { source: initialTextDiff, ...next };
			});
		},
		[expandChunkSize, initialTextDiff, onExpandGap],
	);

	const diffSource = parsedPatch ?? initialTextDiff;

	const extraCache = new Map<string, ReactNode>();
	const getLineExtra = (
		side: DiffSide,
		lineNumber: number,
		text: string,
	): ReactNode => {
		if (!renderLineExtra) return null;
		const key = diffLineKey(side, lineNumber);
		if (extraCache.has(key)) return extraCache.get(key);
		const node = renderLineExtra({ side, lineNumber, text });
		extraCache.set(key, node);
		return node;
	};

	const lineTextLookup = useMemo(() => {
		const map = new Map<string, string>();
		if (!renderLineExtra) return map;
		for (const hunk of hunks) {
			for (const line of hunk.lines) {
				if (line.oldLineNumber !== null)
					map.set(diffLineKey("old", line.oldLineNumber), line.text);
				if (line.newLineNumber !== null)
					map.set(diffLineKey("new", line.newLineNumber), line.text);
			}
		}
		return map;
	}, [hunks, renderLineExtra]);

	const hasRowExtend = (side: DiffSide, lineNumber: number): boolean => {
		if (!renderLineExtra) return false;
		const key = diffLineKey(side, lineNumber);
		return (
			getLineExtra(side, lineNumber, lineTextLookup.get(key) ?? "") != null
		);
	};

	const rows = buildCodeDiffRows(
		hunks,
		activeGaps,
		mode,
		renderLineExtra ? hasRowExtend : undefined,
	);

	const lineRowIndexMap = useMemo(() => {
		const oldMap = new Map<number, number>();
		const newMap = new Map<number, number>();
		rows.forEach((row, index) => {
			if (row.kind !== "line") return;
			for (const cell of row.cells) {
				if (cell.lineNumber === null) continue;
				if (cell.side === "old") oldMap.set(cell.lineNumber, index);
				else newMap.set(cell.lineNumber, index);
			}
		});
		return { old: oldMap, new: newMap };
	}, [rows]);

	const [popoverState, setPopoverState] = useState<{
		source: typeof diffSource;
		key: string | null;
	}>({ source: diffSource, key: null });
	const openPopoverKey =
		popoverState.source === diffSource ? popoverState.key : null;
	const setOpenPopoverKey = useCallback(
		(key: string | null) => setPopoverState({ source: diffSource, key }),
		[diffSource],
	);
	const closePopover = useCallback(
		() => setPopoverState({ source: diffSource, key: null }),
		[diffSource],
	);
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const leftTableRef = useRef<HTMLTableElement | null>(null);
	const rightTableRef = useRef<HTMLTableElement | null>(null);
	const leftPaneScrollRef = useRef<HTMLDivElement | null>(null);
	const rightPaneScrollRef = useRef<HTMLDivElement | null>(null);

	const syncLeftRightPixels = useCallback(
		(source: HTMLElement, target: HTMLElement) => {
			const targetMax = Math.max(0, target.scrollWidth - target.clientWidth);
			return Math.min(source.scrollLeft, targetMax);
		},
		[],
	);

	const { paneAProps: leftPaneScrollProps, paneBProps: rightPaneScrollProps } =
		useTwoWayScrollSync({
			paneARef: leftPaneScrollRef,
			paneBRef: rightPaneScrollRef,
			enabled: isDualPane && syncHorizontalScroll,
			axis: "x",
			mapPosition: syncLeftRightPixels,
		});

	const virtualizer = useVirtualizer({
		count: useVirtual ? rows.length : 0,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => (density === "compact" ? 20 : 24),
		overscan: 12,
		enabled: useVirtual,
	});

	useImperativeHandle(
		ref,
		() => ({
			scrollToLine: (line, options) => {
				const side = options?.side ?? "new";
				const idx = (
					side === "old" ? lineRowIndexMap.old : lineRowIndexMap.new
				).get(line);
				if (idx === undefined) return;
				if (useVirtual) {
					virtualizer.scrollToIndex(idx, { align: options?.align ?? "center" });
					return;
				}
				const el = scrollRef.current?.querySelector<HTMLElement>(
					`tr[data-row-index="${idx}"]`,
				);
				el?.scrollIntoView({ block: "center", behavior: "smooth" });
			},
		}),
		[lineRowIndexMap, useVirtual, virtualizer],
	);

	const virtualItems = useVirtual ? virtualizer.getVirtualItems() : [];
	const totalVirtualSize = useVirtual ? virtualizer.getTotalSize() : 0;
	const visibleSlice = useVirtual
		? virtualItems.map((vItem) => ({
				row: rows[vItem.index],
				index: vItem.index,
			}))
		: rows.map((row, index) => ({ row, index }));

	const padTop =
		useVirtual && virtualItems.length > 0 ? virtualItems[0].start : 0;
	// 首帧滚动容器尚在测量时（virtualItems 为空），用 totalVirtualSize 撑起占位，
	// 防止 maxHeight 容器高度塌为 0 导致虚拟列表永不触发首次测量。
	const padBottom = useVirtual
		? virtualItems.length > 0
			? Math.max(
					0,
					totalVirtualSize - virtualItems[virtualItems.length - 1].end,
				)
			: totalVirtualSize
		: 0;

	useSyncedExtendHeights(leftTableRef, rightTableRef, isDualPane);

	// 破例：按最大行号位数设置列宽，固定布局中预留真实宽度。原因：w-px 在折行模式下把行号列压到 1px。用户要求：源头修复行号显示不全，不依赖业务处 w-12 补丁。
	const gutterDigits = useMemo(() => {
		let maxLine = 1;
		for (const hunk of hunks) {
			for (const line of hunk.lines) {
				maxLine = Math.max(
					maxLine,
					line.oldLineNumber ?? 0,
					line.newLineNumber ?? 0,
				);
			}
		}
		return String(maxLine).length;
	}, [hunks]);
	const resolvedGutterClass = gutterClassName ?? "whitespace-nowrap";
	const gutterStyle =
		gutterClassName === undefined
			? { width: `calc(${gutterDigits}ch + 1rem)` }
			: undefined;
	const diffTextClass =
		density === "compact" ? "text-[11px] leading-4" : "text-xs leading-5";

	const numberButtonClass =
		"block w-full cursor-pointer px-2 py-0.5 text-right hover:underline focus-visible:outline-none";

	const renderNumberCell = (cell: CodeDiffCell, key: string) => {
		const lineNumber = cell.lineNumber;
		const cellKey =
			lineNumber !== null ? diffLineKey(cell.side, lineNumber) : null;
		const isPopoverOpen = cellKey !== null && openPopoverKey === cellKey;
		const anchor: DiffLineAnchor | null =
			lineNumber !== null
				? { side: cell.side, lineNumber, text: cell.text }
				: null;
		const hoverNode =
			anchor && renderLineHover ? renderLineHover(anchor) : null;
		const popoverNode =
			anchor && renderLinePopover
				? renderLinePopover(anchor, { close: closePopover })
				: null;

		return (
			<td
				key={key}
				data-line={lineNumber ?? undefined}
				data-side={lineNumber !== null ? cell.side : undefined}
				style={gutterStyle}
				className={cn(
					"group/line-number shrink-0 select-none border-r border-border/60 text-right font-mono tabular-nums align-top",
					diffTextClass,
					resolvedGutterClass,
					lineNumber === null
						? "bg-muted/30 px-2 py-0.5 text-transparent"
						: "p-0",
					lineNumber !== null && DIFF_GUTTER_TEXT[cell.kind],
					lineNumber !== null && DIFF_ROW_BG[cell.kind],
					isPopoverOpen && "bg-accent text-accent-foreground",
				)}
			>
				{lineNumber === null ? (
					"\u00a0"
				) : (
					<div className="relative flex items-center justify-end">
						{popoverNode ? (
							<Popover
								open={isPopoverOpen}
								onOpenChange={(nextOpen) =>
									setOpenPopoverKey(nextOpen ? cellKey : null)
								}
							>
								<PopoverTrigger
									render={
										<button type="button" className={numberButtonClass}>
											{lineNumber}
										</button>
									}
								/>
								<PopoverContent
									side="right"
									align="start"
									className="w-auto p-1.5"
								>
									{popoverNode}
								</PopoverContent>
							</Popover>
						) : onLineClick && anchor ? (
							<button
								type="button"
								onClick={() => onLineClick(anchor)}
								className={numberButtonClass}
							>
								{lineNumber}
							</button>
						) : (
							<span className="block w-full px-2 py-0.5 text-right">
								{lineNumber}
							</span>
						)}

						{!isPopoverOpen && hoverNode ? (
							<div className="pointer-events-none invisible absolute top-1/2 left-full z-20 pl-2 -translate-y-1/2 whitespace-nowrap group-hover/line-number:pointer-events-auto group-hover/line-number:visible">
								{hoverNode}
							</div>
						) : null}
					</div>
				)}
			</td>
		);
	};

	const renderContentCell = (cell: CodeDiffCell, key: string) => {
		const hasContent = cell.lineNumber !== null;

		return (
			<td
				key={key}
				className={cn(
					"relative px-2 py-0.5 font-mono align-top",
					diffTextClass,
					hasContent ? DIFF_ROW_BG[cell.kind] : "bg-muted/30",
					wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
				)}
			>
				{hasContent ? (
					<div className="flex items-start gap-1.5">
						<span
							aria-hidden="true"
							className={cn(
								"inline-block w-3 shrink-0 select-none text-center",
								DIFF_GUTTER_TEXT[cell.kind],
							)}
						>
							{DIFF_MARKER[cell.kind]}
						</span>
						<code
							className={cn(
								"min-w-0 flex-1",
								wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
							)}
						>
							{renderSyntaxDiffLine(
								cell.text,
								cell.segments,
								cell.paired,
								lang,
							)}
						</code>
					</div>
				) : (
					<span aria-hidden="true" className="inline-block select-none">
						{"\u00a0"}
					</span>
				)}
			</td>
		);
	};

	const colSpanForPane = (pane: PaneSide) =>
		pane === "both" ? (isSplit ? 4 : 2) : 2;

	const renderRow = (
		row: CodeDiffRow,
		rowIndex: number,
		pane: PaneSide,
	): ReactNode => {
		const measureProps =
			useVirtual && pane !== "right"
				? {
						"data-index": rowIndex,
						ref: virtualizer.measureElement,
					}
				: undefined;

		if (row.kind === "hunk") {
			return (
				<tr
					key={row.key}
					data-row-index={rowIndex}
					{...measureProps}
					className="bg-muted/60"
				>
					<td
						colSpan={colSpanForPane(pane)}
						className={cn(
							"border-y border-border/70 px-3 py-1 font-mono text-muted-foreground",
							diffTextClass,
							isDualPane && "whitespace-nowrap",
						)}
					>
						{row.header}
					</td>
				</tr>
			);
		}

		if (row.kind === "gap") {
			const canExpand = Boolean(onExpandGap) || Boolean(initialTextDiff);
			return (
				<tr
					key={row.key}
					data-row-index={rowIndex}
					{...measureProps}
					className="bg-muted/30"
				>
					<td
						colSpan={colSpanForPane(pane)}
						className="border-y border-border/60 p-0"
					>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={!canExpand}
							onClick={() => handleExpandGap(row.gapIndex)}
							className={cn(
								"w-full justify-start rounded-none px-3 font-mono text-muted-foreground hover:text-foreground",
								density === "compact" ? "h-6 text-[11px]" : "h-7 text-xs",
							)}
						>
							<IconPlaceholder
								lucide="ChevronsUpDownIcon"
								tabler="IconSelector"
								hugeicons="UnfoldMoreIcon"
								phosphor="CaretUpDownIcon"
								remixicon="RiArrowUpDownLine"
								className="size-3.5"
							/>
							<span>展开 {row.gap.remaining} 行上下文</span>
						</Button>
					</td>
				</tr>
			);
		}

		if (row.kind === "extend") {
			const key = diffLineKey(row.side, row.lineNumber);
			const ownsContent =
				pane === "both" || pane === (row.side === "old" ? "left" : "right");
			const content = ownsContent ? (
				<div
					className={cn(
						"whitespace-normal",
						!wrap && "sticky left-0 w-[100cqw] max-w-full",
					)}
				>
					{getLineExtra(row.side, row.lineNumber, row.text)}
				</div>
			) : null;
			return (
				<tr
					key={row.key}
					data-row-index={rowIndex}
					data-extend-key={key}
					data-extend-placeholder={ownsContent ? undefined : "true"}
					{...measureProps}
					className="bg-background"
				>
					<td
						colSpan={colSpanForPane(pane)}
						className="border-y border-border/60 p-0"
					>
						{content}
					</td>
				</tr>
			);
		}

		const cells =
			pane === "both"
				? row.cells
				: pane === "left"
					? [row.cells[0]]
					: [row.cells[1]];

		return (
			<tr key={row.key} data-row-index={rowIndex} {...measureProps}>
				{cells.map((cell) => (
					<FragmentCell
						key={`${row.key}-${pane}-${cell.side}`}
						cell={cell}
						renderNumber={renderNumberCell}
						renderContent={renderContentCell}
						suffix={`${row.key}-${pane}-${cell.side}`}
					/>
				))}
			</tr>
		);
	};

	const renderColgroup = (pane: PaneSide) => {
		if (pane === "both" && isSplit) {
			return (
				<colgroup>
					<col className={resolvedGutterClass} style={gutterStyle} />
					<col />
					<col className={resolvedGutterClass} style={gutterStyle} />
					<col />
				</colgroup>
			);
		}
		return (
			<colgroup>
				<col className={resolvedGutterClass} style={gutterStyle} />
				<col />
			</colgroup>
		);
	};

	const renderTableBody = (pane: PaneSide) => (
		<tbody>
			{padTop > 0 ? (
				<tr>
					<td colSpan={colSpanForPane(pane)} style={{ height: padTop }} />
				</tr>
			) : null}
			{visibleSlice.map(({ row, index }) => renderRow(row, index, pane))}
			{padBottom > 0 ? (
				<tr>
					<td colSpan={colSpanForPane(pane)} style={{ height: padBottom }} />
				</tr>
			) : null}
		</tbody>
	);

	return (
		<div
			data-slot="code-diff"
			data-density={density}
			className={cn(
				"overflow-hidden bg-background",
				FW_FRAME_SURFACE,
				className,
			)}
		>
			{resolvedPath || headerActions ? (
				<DiffHeader path={resolvedPath} actions={headerActions} />
			) : null}

			{rows.length === 0 ? (
				<div className="px-4 py-8 text-center text-sm text-muted-foreground">
					{emptyText}
				</div>
			) : (
				<div
					ref={scrollRef}
					style={maxHeight !== undefined ? { maxHeight } : undefined}
					className={cn(maxHeight !== undefined && "overflow-y-auto")}
				>
					{isDualPane ? (
						<div className="grid grid-cols-2 divide-x divide-border">
							<div
								ref={leftPaneScrollRef}
								{...leftPaneScrollProps}
								className="min-w-0 overflow-x-auto [container-type:inline-size]"
							>
								<table
									ref={leftTableRef}
									className={cn(
										"w-max min-w-full border-collapse font-mono",
										diffTextClass,
									)}
								>
									{renderColgroup("left")}
									{renderTableBody("left")}
								</table>
							</div>
							<div
								ref={rightPaneScrollRef}
								{...rightPaneScrollProps}
								className="min-w-0 overflow-x-auto [container-type:inline-size]"
							>
								<table
									ref={rightTableRef}
									className={cn(
										"w-max min-w-full border-collapse font-mono",
										diffTextClass,
									)}
								>
									{renderColgroup("right")}
									{renderTableBody("right")}
								</table>
							</div>
						</div>
					) : (
						<div
							className={cn(
								!wrap && "overflow-x-auto [container-type:inline-size]",
							)}
						>
							<table
								className={cn(
									"border-collapse font-mono",
									diffTextClass,
									wrap ? "w-full table-fixed" : "w-max min-w-full",
								)}
							>
								{renderColgroup("both")}
								{renderTableBody("both")}
							</table>
						</div>
					)}
				</div>
			)}
		</div>
	);
}

function FragmentCell({
	cell,
	renderNumber,
	renderContent,
	suffix,
}: {
	cell: CodeDiffCell;
	renderNumber: (cell: CodeDiffCell, key: string) => ReactNode;
	renderContent: (cell: CodeDiffCell, key: string) => ReactNode;
	suffix: string;
}) {
	return (
		<>
			{renderNumber(cell, `${suffix}-n`)}
			{renderContent(cell, `${suffix}-c`)}
		</>
	);
}
