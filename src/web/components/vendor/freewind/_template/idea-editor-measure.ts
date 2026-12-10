import type { SelectionRange, TextRange } from "./idea-editor-types";

export const EDITOR_FONT_SIZE = 13;
export const EDITOR_LINE_HEIGHT = 21;
export const EDITOR_FONT_FAMILY =
	'ui-monospace, "SF Mono", Menlo, Monaco, "Cascadia Mono", Consolas, monospace';
export const EDITOR_SANS_FONT_FAMILY =
	'ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
export const DEFAULT_EDITOR_FONT_SPEC = `400 ${EDITOR_FONT_SIZE}px ${EDITOR_FONT_FAMILY}`;
export const EDITOR_PADDING_X = 12;
export const EDITOR_PADDING_Y = 10;

export function resolveEditorFontFamily(
	fontFamily: "mono" | "sans" | string | undefined,
): string {
	if (!fontFamily || fontFamily === "mono") return EDITOR_FONT_FAMILY;
	if (fontFamily === "sans") return EDITOR_SANS_FONT_FAMILY;
	return fontFamily;
}

export function buildEditorFontSpec(
	fontSize = EDITOR_FONT_SIZE,
	fontFamily?: "mono" | "sans" | string,
): string {
	return `400 ${fontSize}px ${resolveEditorFontFamily(fontFamily)}`;
}

let measureCtx: CanvasRenderingContext2D | null = null;

function getMeasureContext(fontSpec: string): CanvasRenderingContext2D | null {
	if (!measureCtx && typeof document !== "undefined") {
		const canvas = document.createElement("canvas");
		measureCtx = canvas.getContext("2d");
	}
	if (measureCtx) {
		measureCtx.font = fontSpec;
	}
	return measureCtx;
}

export function measurePrefixWidth(
	lineText: string,
	col: number,
	fontSpec: string,
): number {
	if (col <= 0 || lineText.length === 0) return 0;
	const slice = lineText.slice(0, Math.min(col, lineText.length));
	const ctx = getMeasureContext(fontSpec);
	if (!ctx) {
		return slice.length * 7.8;
	}
	return ctx.measureText(slice).width;
}

export function findColumnAtX(
	lineText: string,
	pixelX: number,
	fontSpec: string,
): number {
	if (pixelX <= 0 || lineText.length === 0) return 0;

	const totalWidth = measurePrefixWidth(lineText, lineText.length, fontSpec);
	if (pixelX >= totalWidth) return lineText.length;

	let low = 0;
	let high = lineText.length;

	while (low < high) {
		const mid = (low + high) >> 1;
		const midWidth = measurePrefixWidth(lineText, mid, fontSpec);
		if (midWidth < pixelX) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}

	if (low > 0) {
		const prevWidth = measurePrefixWidth(lineText, low - 1, fontSpec);
		const currWidth = measurePrefixWidth(lineText, low, fontSpec);
		if (Math.abs(pixelX - prevWidth) <= Math.abs(currWidth - pixelX)) {
			return low - 1;
		}
	}

	return low;
}

export interface LineHighlightRect {
	left: number;
	width: number;
}

export function computeLineRect(
	lineText: string,
	lineBound: TextRange,
	range: TextRange,
	fontSpec: string,
	allowCrossLinePadding = true,
): LineHighlightRect | null {
	if (range.end <= lineBound.start || range.start > lineBound.end) {
		return null;
	}
	if (range.start === range.end) {
		return null;
	}

	const startCol = Math.max(0, range.start - lineBound.start);
	const endCol = Math.min(lineText.length, range.end - lineBound.start);
	const crossesNextLine = allowCrossLinePadding && range.end > lineBound.end;

	const left = measurePrefixWidth(lineText, startCol, fontSpec);
	const endX = measurePrefixWidth(lineText, endCol, fontSpec);
	const newlinePadding = crossesNextLine ? 7 : 0;
	const width = Math.max(crossesNextLine ? 7 : 2, endX - left + newlinePadding);

	return { left, width };
}

export interface VisualLine {
	visualIndex: number;
	lineIndex: number;
	isFirstInLogicalLine: boolean;
	isLastInLogicalLine: boolean;
	text: string;
	startOffset: number;
	endOffset: number;
}

/** 按给定宽度将逻辑行切分为软折行后的视觉行列表；不折行或宽度无效时每行保持单行。 */
export function buildVisualLines(
	lines: string[],
	lineBounds: TextRange[],
	availableWidth: number,
	fontSpec: string,
	wordWrap: boolean,
): VisualLine[] {
	const result: VisualLine[] = [];

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
		const lineText = lines[lineIndex] ?? "";
		const bound = lineBounds[lineIndex] ?? { start: 0, end: 0 };

		if (
			!wordWrap ||
			availableWidth <= 0 ||
			lineText.length === 0 ||
			measurePrefixWidth(lineText, lineText.length, fontSpec) <= availableWidth
		) {
			result.push({
				visualIndex: result.length,
				lineIndex,
				isFirstInLogicalLine: true,
				isLastInLogicalLine: true,
				text: lineText,
				startOffset: bound.start,
				endOffset: bound.end,
			});
			continue;
		}

		let pos = 0;
		let isFirst = true;
		while (pos < lineText.length) {
			const remaining = lineText.slice(pos);
			if (
				measurePrefixWidth(remaining, remaining.length, fontSpec) <=
				availableWidth
			) {
				result.push({
					visualIndex: result.length,
					lineIndex,
					isFirstInLogicalLine: isFirst,
					isLastInLogicalLine: true,
					text: remaining,
					startOffset: bound.start + pos,
					endOffset: bound.start + lineText.length,
				});
				break;
			}

			let col = findColumnAtX(remaining, availableWidth, fontSpec);
			while (
				col > 1 &&
				measurePrefixWidth(remaining, col, fontSpec) > availableWidth
			) {
				col -= 1;
			}
			col = Math.max(1, col);

			if (col < remaining.length && !/\s/.test(remaining[col] ?? "")) {
				const minSearch = Math.max(1, Math.floor(col * 0.3));
				for (let k = col - 1; k >= minSearch; k -= 1) {
					if (/\s/.test(remaining[k] ?? "")) {
						col = k + 1;
						break;
					}
				}
			}

			const segment = remaining.slice(0, col);
			const isLast = pos + col >= lineText.length;
			result.push({
				visualIndex: result.length,
				lineIndex,
				isFirstInLogicalLine: isFirst,
				isLastInLogicalLine: isLast,
				text: segment,
				startOffset: bound.start + pos,
				endOffset: bound.start + pos + col,
			});
			pos += col;
			isFirst = false;
		}
	}

	return result;
}

export function findVisualLineIndex(
	visualLines: VisualLine[],
	offset: number,
): number {
	for (let i = 0; i < visualLines.length; i += 1) {
		const row = visualLines[i];
		if (
			offset < row.endOffset ||
			(row.isLastInLogicalLine && offset <= row.endOffset)
		) {
			return i;
		}
	}
	return Math.max(0, visualLines.length - 1);
}

export function moveVerticallyVisual(
	direction: "up" | "down",
	visualLines: VisualLine[],
	selections: SelectionRange[],
	extendSelection: boolean,
	fontSpec: string,
	textLength: number,
): SelectionRange[] {
	if (visualLines.length === 0) return selections;
	return selections.map((sel) => {
		const active = Math.max(0, Math.min(sel.active, textLength));
		const currentIdx = findVisualLineIndex(visualLines, active);
		const currentRow = visualLines[currentIdx];
		const nextIdx =
			direction === "up"
				? Math.max(0, currentIdx - 1)
				: Math.min(visualLines.length - 1, currentIdx + 1);

		let nextOffset: number;
		if (nextIdx === currentIdx) {
			nextOffset = direction === "up" ? 0 : textLength;
		} else {
			const nextRow = visualLines[nextIdx];
			const targetX = measurePrefixWidth(
				currentRow.text,
				active - currentRow.startOffset,
				fontSpec,
			);
			let targetCol = findColumnAtX(nextRow.text, targetX, fontSpec);
			// 非行末视觉行末尾偏移属于下一视觉行开头，避免上下跳转落到软折行边界歧义点
			if (!nextRow.isLastInLogicalLine && targetCol >= nextRow.text.length) {
				targetCol = Math.max(0, nextRow.text.length - 1);
			}
			nextOffset = nextRow.startOffset + targetCol;
		}

		return extendSelection
			? { anchor: sel.anchor, active: nextOffset }
			: { anchor: nextOffset, active: nextOffset };
	});
}
