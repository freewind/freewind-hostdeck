import { findColumnAtX, measurePrefixWidth } from "./idea-editor-measure";
import type {
	CaretDirection,
	ColumnCaretAnchor,
	HorizontalDirection,
	SelectionRange,
	TextEditResult,
	TextRange,
} from "./idea-editor-types";

export function clampOffset(offset: number, limit: number): number {
	return Math.min(Math.max(offset, 0), Math.max(0, limit));
}

export function toOrderedRange(
	sel: SelectionRange,
	limit?: number,
): TextRange {
	const a = limit === undefined ? sel.anchor : clampOffset(sel.anchor, limit);
	const b = limit === undefined ? sel.active : clampOffset(sel.active, limit);
	return { start: Math.min(a, b), end: Math.max(a, b) };
}

export function collapsed(offset: number): SelectionRange {
	return { anchor: offset, active: offset };
}

export function normalizeSelections(
	selections: SelectionRange[],
	limit: number,
): SelectionRange[] {
	if (selections.length === 0) {
		return [collapsed(0)];
	}

	const clamped = selections
		.map((sel) => ({
			anchor: clampOffset(sel.anchor, limit),
			active: clampOffset(sel.active, limit),
		}))
		.sort((a, b) => {
			const ra = toOrderedRange(a);
			const rb = toOrderedRange(b);
			return ra.start !== rb.start ? ra.start - rb.start : ra.end - rb.end;
		});

	const merged: SelectionRange[] = [];
	for (const current of clamped) {
		const prev = merged[merged.length - 1];
		if (!prev) {
			merged.push(current);
			continue;
		}

		const prevRange = toOrderedRange(prev);
		const currRange = toOrderedRange(current);
		const isSameCaret =
			prevRange.start === prevRange.end &&
			currRange.start === currRange.end &&
			prevRange.start === currRange.start;
		const isOverlapping = currRange.start < prevRange.end;

		if (isSameCaret || isOverlapping) {
			const start = Math.min(prevRange.start, currRange.start);
			const end = Math.max(prevRange.end, currRange.end);
			const forward = current.active >= current.anchor;
			merged[merged.length - 1] = forward
				? { anchor: start, active: end }
				: { anchor: end, active: start };
		} else {
			merged.push(current);
		}
	}

	return merged;
}

export function computeLineBounds(text: string): TextRange[] {
	const bounds: TextRange[] = [];
	let lineStart = 0;

	for (let i = 0; i < text.length; i += 1) {
		if (text.charCodeAt(i) === 10) {
			bounds.push({ start: lineStart, end: i });
			lineStart = i + 1;
		}
	}

	bounds.push({ start: lineStart, end: text.length });
	return bounds;
}

export function lineAndColumn(
	offset: number,
	text: string,
): { line: number; column: number } {
	const safe = clampOffset(offset, text.length);
	let line = 0;
	let lineStart = 0;

	for (let i = 0; i < safe; i += 1) {
		if (text.charCodeAt(i) === 10) {
			line += 1;
			lineStart = i + 1;
		}
	}

	return { line, column: safe - lineStart };
}

export function offsetAt(line: number, column: number, text: string): number {
	const lines = computeLineBounds(text);
	const safeLine = clampOffset(line, lines.length - 1);
	const bound = lines[safeLine];
	const lineLength = bound.end - bound.start;
	return bound.start + clampOffset(column, lineLength);
}

function isWordCharCode(code: number): boolean {
	if (
		(code >= 48 && code <= 57) ||
		(code >= 65 && code <= 90) ||
		(code >= 97 && code <= 122) ||
		code === 95 ||
		code === 36
	) {
		return true;
	}
	return code >= 0x4e00 && code <= 0x9fff;
}

function isWhitespaceCode(code: number): boolean {
	return code === 32 || code === 9 || code === 10 || code === 13;
}

function charCategory(code: number): number {
	if (isWhitespaceCode(code)) return 0;
	if (isWordCharCode(code)) return 1;
	return 2;
}

export function wordRangeAt(offset: number, text: string): TextRange | null {
	if (text.length === 0) return null;

	const safe = clampOffset(offset, text.length);
	let anchor = Math.min(safe, text.length - 1);

	if (
		!isWordCharCode(text.charCodeAt(anchor)) &&
		anchor > 0 &&
		isWordCharCode(text.charCodeAt(anchor - 1))
	) {
		anchor -= 1;
	}

	if (!isWordCharCode(text.charCodeAt(anchor))) {
		return null;
	}

	let start = anchor;
	while (start > 0 && isWordCharCode(text.charCodeAt(start - 1))) {
		start -= 1;
	}

	let end = anchor + 1;
	while (end < text.length && isWordCharCode(text.charCodeAt(end))) {
		end += 1;
	}

	return { start, end };
}

function leadingIndentLength(text: string, bound: TextRange): number {
	let pos = bound.start;
	while (pos < bound.end && (text[pos] === " " || text[pos] === "\t")) {
		pos += 1;
	}
	return pos - bound.start;
}

function leadingIndentString(text: string, bound: TextRange): string {
	return text.slice(bound.start, bound.start + leadingIndentLength(text, bound));
}

export function moveToLineStart(
	text: string,
	selections: SelectionRange[],
	extendSelection = false,
): SelectionRange[] {
	const bounds = computeLineBounds(text);
	return normalizeSelections(selections, text.length).map((sel) => {
		const { line } = lineAndColumn(sel.active, text);
		const bound = bounds[line];
		const smartOffset = bound.start + leadingIndentLength(text, bound);
		const target = sel.active === smartOffset ? bound.start : smartOffset;
		return extendSelection
			? { anchor: sel.anchor, active: target }
			: collapsed(target);
	});
}

export function moveToLineEnd(
	text: string,
	selections: SelectionRange[],
	extendSelection = false,
): SelectionRange[] {
	const bounds = computeLineBounds(text);
	return normalizeSelections(selections, text.length).map((sel) => {
		const { line } = lineAndColumn(sel.active, text);
		const target = bounds[line].end;
		return extendSelection
			? { anchor: sel.anchor, active: target }
			: collapsed(target);
	});
}

export function moveToFileStart(
	text = "",
	selections: SelectionRange[] = [],
	extendSelection = false,
): SelectionRange[] {
	if (!extendSelection) {
		return [collapsed(0)];
	}
	const norm = normalizeSelections(selections, text.length);
	const anchor = norm[0]?.anchor ?? 0;
	return [{ anchor, active: 0 }];
}

export function moveToFileEnd(
	text: string,
	selections: SelectionRange[] = [],
	extendSelection = false,
): SelectionRange[] {
	if (!extendSelection) {
		return [collapsed(text.length)];
	}
	const norm = normalizeSelections(selections, text.length);
	const anchor = norm[norm.length - 1]?.anchor ?? 0;
	return [{ anchor, active: text.length }];
}

function stepWordLeft(text: string, offset: number): number {
	let pos = clampOffset(offset, text.length);
	while (pos > 0 && isWhitespaceCode(text.charCodeAt(pos - 1))) {
		pos -= 1;
	}
	if (pos > 0) {
		const cat = charCategory(text.charCodeAt(pos - 1));
		while (pos > 0 && charCategory(text.charCodeAt(pos - 1)) === cat) {
			pos -= 1;
		}
	}
	return pos;
}

function stepWordRight(text: string, offset: number): number {
	let pos = clampOffset(offset, text.length);
	while (pos < text.length && isWhitespaceCode(text.charCodeAt(pos))) {
		pos += 1;
	}
	if (pos < text.length) {
		const cat = charCategory(text.charCodeAt(pos));
		while (pos < text.length && charCategory(text.charCodeAt(pos)) === cat) {
			pos += 1;
		}
	}
	return pos;
}

export function moveWordLeft(
	text: string,
	selections: SelectionRange[],
	extendSelection = false,
): SelectionRange[] {
	return normalizeSelections(selections, text.length).map((sel) => {
		const next = stepWordLeft(text, sel.active);
		return extendSelection
			? { anchor: sel.anchor, active: next }
			: collapsed(next);
	});
}

export function moveWordRight(
	text: string,
	selections: SelectionRange[],
	extendSelection = false,
): SelectionRange[] {
	return normalizeSelections(selections, text.length).map((sel) => {
		const next = stepWordRight(text, sel.active);
		return extendSelection
			? { anchor: sel.anchor, active: next }
			: collapsed(next);
	});
}

export function moveHorizontally(
	direction: HorizontalDirection,
	text: string,
	selections: SelectionRange[],
	extendSelection: boolean,
): SelectionRange[] {
	const norm = normalizeSelections(selections, text.length).map((sel) => {
		const range = toOrderedRange(sel);
		if (!extendSelection && range.start !== range.end) {
			return collapsed(direction === "left" ? range.start : range.end);
		}
		const delta = direction === "left" ? -1 : 1;
		const nextActive = clampOffset(sel.active + delta, text.length);
		return extendSelection
			? { anchor: sel.anchor, active: nextActive }
			: collapsed(nextActive);
	});
	return normalizeSelections(norm, text.length);
}

export function moveVertically(
	direction: CaretDirection,
	text: string,
	selections: SelectionRange[],
	extendSelection: boolean,
	fontSpec: string,
): SelectionRange[] {
	const bounds = computeLineBounds(text);
	const lines = text.split("\n");
	const norm = normalizeSelections(selections, text.length).map((sel) => {
		const { line, column } = lineAndColumn(sel.active, text);
		const nextLine =
			direction === "up"
				? Math.max(0, line - 1)
				: Math.min(bounds.length - 1, line + 1);
		let nextOffset: number;
		if (nextLine === line) {
			nextOffset = direction === "up" ? 0 : text.length;
		} else {
			const targetX = measurePrefixWidth(lines[line] ?? "", column, fontSpec);
			const targetCol = findColumnAtX(
				lines[nextLine] ?? "",
				targetX,
				fontSpec,
			);
			nextOffset = bounds[nextLine].start + targetCol;
		}
		return extendSelection
			? { anchor: sel.anchor, active: nextOffset }
			: collapsed(nextOffset);
	});
	return normalizeSelections(norm, text.length);
}

function uniqueSelectedLines(
	text: string,
	selections: SelectionRange[],
): number[] {
	const norm = normalizeSelections(selections, text.length);
	const lineSet = new Set<number>();

	for (const sel of norm) {
		const range = toOrderedRange(sel);
		const startLine = lineAndColumn(range.start, text).line;
		let endLine = lineAndColumn(range.end, text).line;
		if (
			range.end > range.start &&
			lineAndColumn(range.end, text).column === 0
		) {
			endLine = Math.max(startLine, endLine - 1);
		}
		for (let l = startLine; l <= endLine; l += 1) {
			lineSet.add(l);
		}
	}

	return Array.from(lineSet).sort((a, b) => a - b);
}

export function deleteLines(
	text: string,
	selections: SelectionRange[],
): TextEditResult {
	const lines = text.split("\n");
	const targetLines = uniqueSelectedLines(text, selections);
	const norm = normalizeSelections(selections, text.length);
	const primaryCol = lineAndColumn(norm[0].active, text).column;

	for (let i = targetLines.length - 1; i >= 0; i -= 1) {
		const lineIdx = targetLines[i];
		if (lines.length === 1) {
			lines[0] = "";
		} else {
			lines.splice(lineIdx, 1);
		}
	}

	const newText = lines.join("\n");
	let removedBefore = 0;
	const nextSelections = targetLines.map((origLine) => {
		const adjustedLine = Math.min(origLine - removedBefore, lines.length - 1);
		removedBefore += 1;
		return collapsed(offsetAt(adjustedLine, primaryCol, newText));
	});

	return {
		text: newText,
		selections: normalizeSelections(nextSelections, newText.length),
	};
}

export function duplicateLines(
	text: string,
	selections: SelectionRange[],
): TextEditResult {
	const lines = text.split("\n");
	const norm = normalizeSelections(selections, text.length);
	const targetLines = uniqueSelectedLines(text, norm);
	let insertedCount = 0;
	const nextCarets: { line: number; column: number }[] = [];

	for (const origLine of targetLines) {
		const currentIdx = origLine + insertedCount;
		const matching = norm.find(
			(sel) => lineAndColumn(sel.active, text).line === origLine,
		);
		const col = matching ? lineAndColumn(matching.active, text).column : 0;
		lines.splice(currentIdx + 1, 0, lines[currentIdx]);
		insertedCount += 1;
		nextCarets.push({ line: currentIdx + 1, column: col });
	}

	const newText = lines.join("\n");
	const nextSelections = nextCarets.map((c) =>
		collapsed(offsetAt(c.line, c.column, newText)),
	);
	return {
		text: newText,
		selections: normalizeSelections(nextSelections, newText.length),
	};
}

export function splitLines(
	text: string,
	selections: SelectionRange[],
): TextEditResult {
	const norm = normalizeSelections(selections, text.length);
	const bounds = computeLineBounds(text);
	let resultText = "";
	let cursorPos = 0;
	const newCarets: number[] = [];

	for (const sel of norm) {
		const range = toOrderedRange(sel);
		const { line } = lineAndColumn(range.start, text);
		const indent = leadingIndentString(text, bounds[line]);
		resultText += text.slice(cursorPos, range.start);
		newCarets.push(resultText.length);
		resultText += `\n${indent}`;
		cursorPos = range.end;
	}

	resultText += text.slice(cursorPos);
	return {
		text: resultText,
		selections: newCarets.map(collapsed),
	};
}

export function joinLines(
	text: string,
	selections: SelectionRange[],
): TextEditResult {
	const lines = text.split("\n");
	const targetLines = uniqueSelectedLines(text, selections);
	const newCarets: { line: number; column: number }[] = [];
	let mergedCount = 0;

	for (const origLine of targetLines) {
		const idx = origLine - mergedCount;
		if (idx < 0 || idx >= lines.length - 1) {
			const safeIdx = Math.max(0, Math.min(idx, lines.length - 1));
			newCarets.push({ line: safeIdx, column: lines[safeIdx].length });
			continue;
		}

		const first = lines[idx].replace(/\s+$/, "");
		const second = lines[idx + 1].trimStart();
		const separator = first.length > 0 && second.length > 0 ? " " : "";
		const caretCol = first.length;
		lines.splice(idx, 2, first + separator + second);
		mergedCount += 1;
		newCarets.push({ line: idx, column: caretCol });
	}

	const newText = lines.join("\n");
	const nextSelections = newCarets.map((c) =>
		collapsed(offsetAt(c.line, c.column, newText)),
	);
	return {
		text: newText,
		selections: normalizeSelections(nextSelections, newText.length),
	};
}

export function insertLineBelow(
	text: string,
	selections: SelectionRange[],
): TextEditResult {
	const lines = text.split("\n");
	const targetLines = uniqueSelectedLines(text, selections);
	let inserted = 0;
	const nextCarets: { line: number; column: number }[] = [];

	for (const origLine of targetLines) {
		const idx = origLine + inserted;
		const indentMatch = lines[idx].match(/^[ \t]*/);
		const indent = indentMatch ? indentMatch[0] : "";
		lines.splice(idx + 1, 0, indent);
		inserted += 1;
		nextCarets.push({ line: idx + 1, column: indent.length });
	}

	const newText = lines.join("\n");
	const nextSelections = nextCarets.map((c) =>
		collapsed(offsetAt(c.line, c.column, newText)),
	);
	return {
		text: newText,
		selections: normalizeSelections(nextSelections, newText.length),
	};
}

export function insertLineAbove(
	text: string,
	selections: SelectionRange[],
): TextEditResult {
	const lines = text.split("\n");
	const targetLines = uniqueSelectedLines(text, selections);
	let inserted = 0;
	const nextCarets: { line: number; column: number }[] = [];

	for (const origLine of targetLines) {
		const idx = origLine + inserted;
		const indentMatch = lines[idx].match(/^[ \t]*/);
		const indent = indentMatch ? indentMatch[0] : "";
		lines.splice(idx, 0, indent);
		inserted += 1;
		nextCarets.push({ line: idx, column: indent.length });
	}

	const newText = lines.join("\n");
	const nextSelections = nextCarets.map((c) =>
		collapsed(offsetAt(c.line, c.column, newText)),
	);
	return {
		text: newText,
		selections: normalizeSelections(nextSelections, newText.length),
	};
}

export function moveLines(
	direction: CaretDirection,
	text: string,
	selections: SelectionRange[],
): TextEditResult {
	const lines = text.split("\n");
	const norm = normalizeSelections(selections, text.length);
	if (lines.length <= 1) {
		return { text, selections: norm };
	}

	const selectedLines = uniqueSelectedLines(text, norm);
	const startLine = selectedLines[0];
	const endLine = selectedLines[selectedLines.length - 1];
	let lineDelta = 0;

	if (direction === "up") {
		if (startLine <= 0) return { text, selections: norm };
		const moving = lines.splice(startLine, endLine - startLine + 1);
		lines.splice(startLine - 1, 0, ...moving);
		lineDelta = -1;
	} else {
		if (endLine >= lines.length - 1) return { text, selections: norm };
		const moving = lines.splice(startLine, endLine - startLine + 1);
		lines.splice(startLine + 1, 0, ...moving);
		lineDelta = 1;
	}

	const newText = lines.join("\n");
	const nextSelections = norm.map((sel) => {
		const anchorLC = lineAndColumn(sel.anchor, text);
		const activeLC = lineAndColumn(sel.active, text);
		const nextAnchor = offsetAt(
			anchorLC.line + lineDelta,
			anchorLC.column,
			newText,
		);
		const nextActive = offsetAt(
			activeLC.line + lineDelta,
			activeLC.column,
			newText,
		);
		return { anchor: nextAnchor, active: nextActive };
	});

	return {
		text: newText,
		selections: normalizeSelections(nextSelections, newText.length),
	};
}

export function replaceSelections(
	text: string,
	selections: SelectionRange[],
	inserted: string,
): TextEditResult {
	const norm = normalizeSelections(selections, text.length);
	const pastedLines = inserted.split("\n");
	const distributeByLine =
		norm.length > 1 && pastedLines.length === norm.length;

	let result = "";
	let cursorPos = 0;
	const nextSelections: SelectionRange[] = [];

	norm.forEach((sel, index) => {
		const range = toOrderedRange(sel);
		const chunk = distributeByLine ? pastedLines[index] : inserted;
		result += text.slice(cursorPos, range.start) + chunk;
		const caretOffset = result.length;
		nextSelections.push(collapsed(caretOffset));
		cursorPos = range.end;
	});

	result += text.slice(cursorPos);
	return { text: result, selections: nextSelections };
}

export function deleteBackward(
	text: string,
	selections: SelectionRange[],
	byWord = false,
): TextEditResult {
	const norm = normalizeSelections(selections, text.length);
	let result = "";
	let cursorPos = 0;
	const nextSelections: SelectionRange[] = [];

	for (const sel of norm) {
		const range = toOrderedRange(sel);
		let deleteStart = range.start;
		if (range.start === range.end) {
			deleteStart = byWord
				? stepWordLeft(text, range.start)
				: Math.max(0, range.start - 1);
		}

		deleteStart = Math.max(deleteStart, cursorPos);
		result += text.slice(cursorPos, deleteStart);
		nextSelections.push(collapsed(result.length));
		cursorPos = range.end;
	}

	result += text.slice(cursorPos);
	return {
		text: result,
		selections: normalizeSelections(nextSelections, result.length),
	};
}

export function deleteForward(
	text: string,
	selections: SelectionRange[],
	byWord = false,
): TextEditResult {
	const norm = normalizeSelections(selections, text.length);
	let result = "";
	let cursorPos = 0;
	const nextSelections: SelectionRange[] = [];

	for (const sel of norm) {
		const range = toOrderedRange(sel);
		let deleteEnd = range.end;
		if (range.start === range.end) {
			deleteEnd = byWord
				? stepWordRight(text, range.end)
				: Math.min(text.length, range.end + 1);
		}

		result += text.slice(cursorPos, range.start);
		nextSelections.push(collapsed(result.length));
		cursorPos = Math.max(cursorPos, deleteEnd);
	}

	result += text.slice(cursorPos);
	return {
		text: result,
		selections: normalizeSelections(nextSelections, result.length),
	};
}

export function insertNewline(
	text: string,
	selections: SelectionRange[],
): TextEditResult {
	const norm = normalizeSelections(selections, text.length);
	const bounds = computeLineBounds(text);
	let result = "";
	let cursorPos = 0;
	const nextSelections: SelectionRange[] = [];

	for (const sel of norm) {
		const range = toOrderedRange(sel);
		const { line } = lineAndColumn(range.start, text);
		const baseIndent = leadingIndentString(text, bounds[line]);
		const charBefore = range.start > 0 ? text[range.start - 1] : "";
		const charAfter = range.end < text.length ? text[range.end] : "";
		const extraIndent = charBefore === "{" ? "  " : "";

		result += text.slice(cursorPos, range.start);
		if (charBefore === "{" && charAfter === "}") {
			const insertion = `\n${baseIndent}${extraIndent}`;
			result += insertion;
			const caretOffset = result.length;
			result += `\n${baseIndent}`;
			nextSelections.push(collapsed(caretOffset));
		} else {
			result += `\n${baseIndent}${extraIndent}`;
			nextSelections.push(collapsed(result.length));
		}
		cursorPos = range.end;
	}

	result += text.slice(cursorPos);
	return {
		text: result,
		selections: normalizeSelections(nextSelections, result.length),
	};
}

export function indentSelections(
	text: string,
	selections: SelectionRange[],
	unindent: boolean,
): TextEditResult {
	const norm = normalizeSelections(selections, text.length);
	const hasMultiLineOrSelection = norm.some((sel) => sel.anchor !== sel.active);

	if (!unindent && !hasMultiLineOrSelection) {
		return replaceSelections(text, norm, "  ");
	}

	const lines = text.split("\n");
	const targetLines = uniqueSelectedLines(text, norm);
	const lineDeltas = new Map<number, number>();

	for (const lineIdx of targetLines) {
		if (unindent) {
			if (lines[lineIdx].startsWith("  ")) {
				lines[lineIdx] = lines[lineIdx].slice(2);
				lineDeltas.set(lineIdx, -2);
			} else if (
				lines[lineIdx].startsWith("\t") ||
				lines[lineIdx].startsWith(" ")
			) {
				lines[lineIdx] = lines[lineIdx].slice(1);
				lineDeltas.set(lineIdx, -1);
			}
		} else {
			lines[lineIdx] = `  ${lines[lineIdx]}`;
			lineDeltas.set(lineIdx, 2);
		}
	}

	const newText = lines.join("\n");
	const nextSelections = norm.map((sel) => {
		const anchorLC = lineAndColumn(sel.anchor, text);
		const activeLC = lineAndColumn(sel.active, text);
		const anchorDelta = lineDeltas.get(anchorLC.line) ?? 0;
		const activeDelta = lineDeltas.get(activeLC.line) ?? 0;
		return {
			anchor: offsetAt(
				anchorLC.line,
				Math.max(0, anchorLC.column + anchorDelta),
				newText,
			),
			active: offsetAt(
				activeLC.line,
				Math.max(0, activeLC.column + activeDelta),
				newText,
			),
		};
	});

	return {
		text: newText,
		selections: normalizeSelections(nextSelections, newText.length),
	};
}

export function extractSelectedText(
	text: string,
	selections: SelectionRange[],
): string {
	const norm = normalizeSelections(selections, text.length);
	const nonEmpty = norm.filter((sel) => sel.anchor !== sel.active);
	if (nonEmpty.length === 0) {
		if (text.length === 0) return "";
		const bounds = computeLineBounds(text);
		const targetLines = uniqueSelectedLines(text, norm);
		return `${targetLines.map((lineIdx) => text.slice(bounds[lineIdx].start, bounds[lineIdx].end)).join("\n")}\n`;
	}
	return nonEmpty
		.map((sel) => {
			const r = toOrderedRange(sel);
			return text.slice(r.start, r.end);
		})
		.join("\n");
}

export function cutSelections(
	text: string,
	selections: SelectionRange[],
): { clipboardText: string; result: TextEditResult } {
	const norm = normalizeSelections(selections, text.length);
	const clipboardText = extractSelectedText(text, norm);
	const nonEmpty = norm.filter((sel) => sel.anchor !== sel.active);
	if (nonEmpty.length === 0) {
		return {
			clipboardText,
			result: deleteLines(text, norm),
		};
	}

	let nextText = "";
	let cursorPos = 0;
	const nextSelections: SelectionRange[] = [];
	for (const sel of norm) {
		const range = toOrderedRange(sel);
		const start = Math.max(range.start, cursorPos);
		nextText += text.slice(cursorPos, start);
		nextSelections.push(collapsed(nextText.length));
		cursorPos = Math.max(cursorPos, range.end);
	}
	nextText += text.slice(cursorPos);

	return {
		clipboardText,
		result: {
			text: nextText,
			selections: normalizeSelections(nextSelections, nextText.length),
		},
	};
}

export function updateColumnCarets(
	direction: CaretDirection,
	text: string,
	currentSelections: SelectionRange[],
	anchorState: ColumnCaretAnchor | null,
	fontSpec: string,
): { selections: SelectionRange[]; nextAnchor: ColumnCaretAnchor } {
	const bounds = computeLineBounds(text);
	const lines = text.split("\n");
	const primary = currentSelections[0] ?? collapsed(0);
	const primaryLC = lineAndColumn(primary.active, text);

	const anchor: ColumnCaretAnchor = anchorState
		? { ...anchorState }
		: {
				anchorLine: primaryLC.line,
				headLine: primaryLC.line,
				targetX: measurePrefixWidth(
					lines[primaryLC.line] ?? "",
					primaryLC.column,
					fontSpec,
				),
			};

	if (direction === "down") {
		if (anchor.headLine < bounds.length - 1) {
			anchor.headLine += 1;
		}
	} else if (anchor.headLine > 0) {
		anchor.headLine -= 1;
	}

	const lower = Math.min(anchor.anchorLine, anchor.headLine);
	const upper = Math.max(anchor.anchorLine, anchor.headLine);
	const selections: SelectionRange[] = [];

	for (let lineIdx = lower; lineIdx <= upper; lineIdx += 1) {
		const col = findColumnAtX(lines[lineIdx] ?? "", anchor.targetX, fontSpec);
		selections.push(collapsed(bounds[lineIdx].start + col));
	}

	return { selections, nextAnchor: anchor };
}

export function occurrenceRanges(
	selection: SelectionRange,
	text: string,
): TextRange[] {
	const ordered = toOrderedRange(selection, text.length);
	let target: TextRange | null = null;

	if (ordered.end > ordered.start) {
		target = ordered;
	} else {
		target = wordRangeAt(ordered.start, text);
	}

	if (!target || target.end <= target.start) {
		return [];
	}

	const needle = text.slice(target.start, target.end);
	if (needle.trim().length === 0 || needle.includes("\n")) {
		return [];
	}

	const matches = searchRanges(needle, text);
	return matches.length >= 2 ? matches : [];
}

export function searchRanges(query: string, text: string): TextRange[] {
	if (!query) return [];

	const results: TextRange[] = [];
	let pos = 0;

	while (pos <= text.length - query.length) {
		const found = text.indexOf(query, pos);
		if (found === -1) break;
		results.push({ start: found, end: found + query.length });
		pos = found + Math.max(1, query.length);
	}

	return results;
}

export function toggleLineComments(
	text: string,
	selections: SelectionRange[],
	commentPrefix = "//",
): TextEditResult {
	const lines = text.split("\n");
	const norm = normalizeSelections(selections, text.length);
	const targetLines = uniqueSelectedLines(text, norm);
	const nonEmptyLines = targetLines.filter(
		(idx) => lines[idx].trim().length > 0,
	);
	const checkLines = nonEmptyLines.length > 0 ? nonEmptyLines : targetLines;
	const markerWithSpace = `${commentPrefix} `;

	const allCommented = checkLines.every((idx) =>
		lines[idx].trimStart().startsWith(commentPrefix),
	);
	const lineAdjustments = new Map<
		number,
		{ colThreshold: number; delta: number }
	>();

	if (allCommented) {
		for (const idx of checkLines) {
			const line = lines[idx];
			const indentLen = line.length - line.trimStart().length;
			const hasSpaceAfter = line.slice(indentLen).startsWith(markerWithSpace);
			const removeLen = hasSpaceAfter
				? markerWithSpace.length
				: commentPrefix.length;
			lines[idx] = line.slice(0, indentLen) + line.slice(indentLen + removeLen);
			lineAdjustments.set(idx, { colThreshold: indentLen, delta: -removeLen });
		}
	} else {
		let minIndent = Infinity;
		for (const idx of checkLines) {
			const indentLen = lines[idx].length - lines[idx].trimStart().length;
			if (indentLen < minIndent) minIndent = indentLen;
		}
		if (!Number.isFinite(minIndent)) minIndent = 0;

		for (const idx of targetLines) {
			const line = lines[idx];
			const pad = line.length < minIndent ? " ".repeat(minIndent - line.length) : "";
			const insertAt = Math.min(minIndent, line.length);
			lines[idx] =
				line.slice(0, insertAt) +
				pad +
				markerWithSpace +
				line.slice(insertAt);
			lineAdjustments.set(idx, {
				colThreshold: minIndent,
				delta: pad.length + markerWithSpace.length,
			});
		}
	}

	const newText = lines.join("\n");
	const adjustOffset = (offset: number): number => {
		const lc = lineAndColumn(offset, text);
		const adj = lineAdjustments.get(lc.line);
		if (!adj) return offsetAt(lc.line, lc.column, newText);
		const nextCol =
			adj.delta > 0
				? lc.column >= adj.colThreshold
					? lc.column + adj.delta
					: lc.column
				: lc.column > adj.colThreshold
					? Math.max(adj.colThreshold, lc.column + adj.delta)
					: lc.column;
		return offsetAt(lc.line, nextCol, newText);
	};

	const nextSelections = norm.map((sel) => ({
		anchor: adjustOffset(sel.anchor),
		active: adjustOffset(sel.active),
	}));

	return {
		text: newText,
		selections: normalizeSelections(nextSelections, newText.length),
	};
}

export function selectNextOccurrence(
	text: string,
	selections: SelectionRange[],
): SelectionRange[] {
	const norm = normalizeSelections(selections, text.length);
	const first = norm[0] ?? collapsed(0);
	const firstOrdered = toOrderedRange(first, text.length);

	if (norm.length === 1 && firstOrdered.start === firstOrdered.end) {
		const word = wordRangeAt(firstOrdered.start, text);
		return word ? [{ anchor: word.start, active: word.end }] : norm;
	}

	const seed = norm.find((sel) => sel.anchor !== sel.active);
	if (!seed) return norm;
	const seedOrdered = toOrderedRange(seed, text.length);
	const needle = text.slice(seedOrdered.start, seedOrdered.end);
	if (!needle) return norm;

	const matches = searchRanges(needle, text);
	if (matches.length === 0) return norm;

	const existingKeys = new Set(
		norm.map((sel) => {
			const r = toOrderedRange(sel, text.length);
			return `${r.start}:${r.end}`;
		}),
	);

	const lastOrdered = toOrderedRange(norm[norm.length - 1], text.length);
	const candidates = [
		...matches.filter((m) => m.start >= lastOrdered.end),
		...matches.filter((m) => m.start < lastOrdered.end),
	];

	const nextMatch = candidates.find(
		(m) => !existingKeys.has(`${m.start}:${m.end}`),
	);
	if (!nextMatch) return norm;

	return normalizeSelections(
		[...norm, { anchor: nextMatch.start, active: nextMatch.end }],
		text.length,
	);
}

export function selectAllOccurrences(
	text: string,
	selections: SelectionRange[],
): SelectionRange[] {
	const norm = normalizeSelections(selections, text.length);
	const primary = norm[0] ?? collapsed(0);
	const ordered = toOrderedRange(primary, text.length);

	let needle = "";
	if (ordered.end > ordered.start) {
		needle = text.slice(ordered.start, ordered.end);
	} else {
		const word = wordRangeAt(ordered.start, text);
		if (word) {
			needle = text.slice(word.start, word.end);
		}
	}

	if (!needle) return norm;
	const matches = searchRanges(needle, text);
	if (matches.length === 0) return norm;

	return normalizeSelections(
		matches.map((m) => ({ anchor: m.start, active: m.end })),
		text.length,
	);
}
