/**
 * 文本 diff 的底层算法：
 * 1. 先裁剪公共前后缀，再用 Myers O(ND) 算法对齐元素（超大规模差异直接兜底整块替换）。
 * 2. 行内对比按词元（单词 / 数字 / 中文词 / 标点 / 空白）切分，避免把单个单词或数字拆碎。
 * 3. 结合语义清理与相似度阈值，消除「仅靠零星巧合字符强行拼接」的碎片。
 */

export type DiffOp = "equal" | "add" | "remove";

export interface DiffSegment {
	type: DiffOp;
	text: string;
}

interface TraceItem<T> {
	op: DiffOp;
	item: T;
}

const MYERS_MAX_EDIT_DISTANCE = 1500;
const WEIGHTED_DP_CELL_LIMIT = 40000;

/** 词元权重：真实词汇权重远高于空白/标点，避免为了凑两个空格而牺牲真实单词（如 SVG）。 */
function tokenMatchWeight(token: string): number {
	if (!token.trim()) return 0.5;
	if (wordCharPattern.test(token)) return Math.max(2, token.length * 2);
	return 1;
}

/** 规模可控时用加权 LCS 对齐词元，保证优先对齐有语义的词而非孤立空格。 */
function weightedTokenDiff(
	oldTokens: string[],
	newTokens: string[],
): TraceItem<string>[] {
	const n = oldTokens.length;
	const m = newTokens.length;
	const stride = m + 1;
	const dp = new Float64Array((n + 1) * stride);

	for (let i = 1; i <= n; i += 1) {
		const a = oldTokens[i - 1];
		const row = i * stride;
		const prevRow = (i - 1) * stride;
		for (let j = 1; j <= m; j += 1) {
			if (a === newTokens[j - 1]) {
				dp[row + j] = dp[prevRow + j - 1] + tokenMatchWeight(a);
			} else {
				const up = dp[prevRow + j];
				const left = dp[row + j - 1];
				dp[row + j] = Math.max(up, left);
			}
		}
	}

	const traced: TraceItem<string>[] = [];
	let i = n;
	let j = m;
	while (i > 0 || j > 0) {
		if (
			i > 0 &&
			j > 0 &&
			oldTokens[i - 1] === newTokens[j - 1] &&
			dp[i * stride + j] ===
				dp[(i - 1) * stride + (j - 1)] + tokenMatchWeight(oldTokens[i - 1])
		) {
			traced.push({ op: "equal", item: oldTokens[i - 1] });
			i -= 1;
			j -= 1;
		} else if (
			j > 0 &&
			(i === 0 || dp[i * stride + (j - 1)] >= dp[(i - 1) * stride + j])
		) {
			traced.push({ op: "add", item: newTokens[j - 1] });
			j -= 1;
		} else {
			traced.push({ op: "remove", item: oldTokens[i - 1] });
			i -= 1;
		}
	}

	traced.reverse();
	return traced;
}

/** 用 Myers O(ND) 算法对齐两条切片（调用前已去除公共前后缀）。 */
function myersDiff<T>(
	oldItems: T[],
	newItems: T[],
	same: (a: T, b: T) => boolean,
): TraceItem<T>[] {
	const n = oldItems.length;
	const m = newItems.length;
	const max = Math.min(n + m, MYERS_MAX_EDIT_DISTANCE);
	const offset = max;
	const v = new Int32Array(2 * max + 1);
	v.fill(-1);
	v[offset + 1] = 0;

	const history: Int32Array[] = [];

	for (let d = 0; d <= max; d += 1) {
		history.push(v.slice());
		for (let k = -d; k <= d; k += 2) {
			const idx = offset + k;
			let x =
				k === -d || (k !== d && v[idx - 1] < v[idx + 1])
					? v[idx + 1]
					: v[idx - 1] + 1;
			let y = x - k;

			while (x < n && y < m && same(oldItems[x], newItems[y])) {
				x += 1;
				y += 1;
			}

			v[idx] = x;
			if (x >= n && y >= m) {
				return backtrackMyers(history, oldItems, newItems, d, offset);
			}
		}
	}

	// 差异极大超出阈值时直接整块替换，避免超长文本卡顿
	return [
		...oldItems.map((item): TraceItem<T> => ({ op: "remove", item })),
		...newItems.map((item): TraceItem<T> => ({ op: "add", item })),
	];
}

function backtrackMyers<T>(
	history: Int32Array[],
	oldItems: T[],
	newItems: T[],
	finalD: number,
	offset: number,
): TraceItem<T>[] {
	const traced: TraceItem<T>[] = [];
	let x = oldItems.length;
	let y = newItems.length;

	for (let d = finalD; d >= 0; d -= 1) {
		const prevV = history[d];
		const k = x - y;
		const idx = offset + k;
		const prevK =
			k === -d || (k !== d && prevV[idx - 1] < prevV[idx + 1]) ? k + 1 : k - 1;
		const prevX = prevV[offset + prevK];
		const prevY = prevX - prevK;

		while (x > prevX && y > prevY) {
			x -= 1;
			y -= 1;
			traced.push({ op: "equal", item: oldItems[x] });
		}

		if (d > 0) {
			if (x === prevX) {
				y -= 1;
				traced.push({ op: "add", item: newItems[y] });
			} else {
				x -= 1;
				traced.push({ op: "remove", item: oldItems[x] });
			}
		}
	}

	traced.reverse();
	return traced;
}

/** 通用元素对齐：先剥离公共前后缀，中小规模词元走加权 LCS，超大规模走 Myers O(ND)。 */
function diffElements<T>(
	oldItems: T[],
	newItems: T[],
	same: (a: T, b: T) => boolean,
	weightedSolver?: (a: T[], b: T[]) => TraceItem<T>[],
): TraceItem<T>[] {
	let prefix = 0;
	const minLength = Math.min(oldItems.length, newItems.length);
	while (prefix < minLength && same(oldItems[prefix], newItems[prefix])) {
		prefix += 1;
	}

	let oldEnd = oldItems.length;
	let newEnd = newItems.length;
	while (
		oldEnd > prefix &&
		newEnd > prefix &&
		same(oldItems[oldEnd - 1], newItems[newEnd - 1])
	) {
		oldEnd -= 1;
		newEnd -= 1;
	}

	const head: TraceItem<T>[] = [];
	for (let i = 0; i < prefix; i += 1) {
		head.push({ op: "equal", item: oldItems[i] });
	}

	const midOld = oldItems.slice(prefix, oldEnd);
	const midNew = newItems.slice(prefix, newEnd);
	let mid: TraceItem<T>[];
	if (midOld.length === 0) {
		mid = midNew.map((item): TraceItem<T> => ({ op: "add", item }));
	} else if (midNew.length === 0) {
		mid = midOld.map((item): TraceItem<T> => ({ op: "remove", item }));
	} else if (
		weightedSolver &&
		midOld.length * midNew.length <= WEIGHTED_DP_CELL_LIMIT
	) {
		mid = weightedSolver(midOld, midNew);
	} else {
		mid = myersDiff(midOld, midNew, same);
	}

	const tail: TraceItem<T>[] = [];
	for (let i = oldEnd; i < oldItems.length; i += 1) {
		tail.push({ op: "equal", item: oldItems[i] });
	}

	return [...head, ...mid, ...tail];
}

const wordSegmenter =
	typeof Intl !== "undefined" && "Segmenter" in Intl
		? new Intl.Segmenter("zh-CN", { granularity: "word" })
		: null;

const fallbackTokenPattern = /\n|[ \t]+|[A-Za-z0-9_]+|[\u4e00-\u9fff]|./gu;
const pureVersionOrDecimal = /^\d+(?:\.\d+)+$|^v\d+(?:\.\d+)+$/i;
const wordCharPattern = /[\p{L}\p{N}_]/u;

/**
 * 将文本切分为有语义边界的词元：
 * - 换行单独成元，水平空白聚合成块，不把缩进和换行粘在一起
 * - 英文单词、数字、版本号保持整体，不拆成零碎字母
 * - 含点号的代码成员访问（如 user.email）按点拆开，保留公共对象前缀
 */
export function tokenizeForDiff(text: string): string[] {
	const normalized = text.replace(/\r\n?/g, "\n");
	if (!normalized) return [];

	if (!wordSegmenter) {
		return normalized.match(fallbackTokenPattern) ?? [];
	}

	const tokens: string[] = [];
	for (const { segment } of wordSegmenter.segment(normalized)) {
		if (segment.includes("\n")) {
			for (const part of segment.split(/(\n)/)) {
				if (part) tokens.push(part);
			}
			continue;
		}

		if (segment.includes(".") && !pureVersionOrDecimal.test(segment)) {
			for (const part of segment.split(/(\.)/)) {
				if (part) tokens.push(part);
			}
			continue;
		}

		tokens.push(segment);
	}
	return tokens;
}

/** 合并相邻同类型的 diff 分段，并剔除空文本段。 */
function mergeSegments(segments: DiffSegment[]): DiffSegment[] {
	const merged: DiffSegment[] = [];
	for (const seg of segments) {
		if (!seg.text) continue;
		const last = merged[merged.length - 1];
		if (last && last.type === seg.type) {
			last.text += seg.text;
		} else {
			merged.push({ type: seg.type, text: seg.text });
		}
	}
	return merged;
}

/** 将同一变动块里的 remove 排在 add 前面，方便后续阅读与语义合并。 */
function normalizeEditOrder(segments: DiffSegment[]): DiffSegment[] {
	const result: DiffSegment[] = [];
	let removed = "";
	let added = "";

	const flush = () => {
		if (removed) result.push({ type: "remove", text: removed });
		if (added) result.push({ type: "add", text: added });
		removed = "";
		added = "";
	};

	for (const seg of segments) {
		if (seg.type === "equal") {
			flush();
			result.push(seg);
		} else if (seg.type === "remove") {
			removed += seg.text;
		} else {
			added += seg.text;
		}
	}
	flush();
	return mergeSegments(result);
}

interface EditSpan {
	start: number;
	end: number;
	removeLen: number;
	addLen: number;
}

function findNextEditSpan(
	segments: DiffSegment[],
	from: number,
): EditSpan | null {
	let i = from;
	while (i < segments.length && segments[i].type === "equal") i += 1;
	if (i >= segments.length) return null;
	const start = i;
	let removeLen = 0;
	let addLen = 0;
	while (i < segments.length && segments[i].type !== "equal") {
		if (segments[i].type === "remove") removeLen += segments[i].text.length;
		else addLen += segments[i].text.length;
		i += 1;
	}
	return { start, end: i, removeLen, addLen };
}

/**
 * 语义清理：当夹在两个改动之间的不变片段过短、且两侧改写幅度大于该不变片段时，
 * 判定为偶合锚点，将其吸收进两侧改动合并为整块替换。
 */
function cleanupSemantic(input: DiffSegment[]): DiffSegment[] {
	const segments = normalizeEditOrder(input);
	let changed = true;

	while (changed) {
		changed = false;
		let cursor = 0;

		while (cursor < segments.length) {
			const leftEdit = findNextEditSpan(segments, cursor);
			if (!leftEdit) break;

			const eqIdx = leftEdit.end;
			if (eqIdx >= segments.length || segments[eqIdx].type !== "equal") break;

			const rightEdit = findNextEditSpan(segments, eqIdx + 1);
			if (!rightEdit) break;

			const eqText = segments[eqIdx].text;
			// 保留换行作为段落结构锚点，只清理同一行或短碎片内的巧合相等
			if (eqText.includes("\n")) {
				cursor = eqIdx + 1;
				continue;
			}

			const eqMeaningful = eqText.replace(/\s+/g, "");
			const eqWordChars = (eqText.match(/[\p{L}\p{N}_]+/gu) ?? []).join(
				"",
			).length;
			const eqLen = eqText.length;
			const leftMax = Math.max(leftEdit.removeLen, leftEdit.addLen);
			const rightMax = Math.max(rightEdit.removeLen, rightEdit.addLen);
			const isPurePunctOrSpace = !wordCharPattern.test(eqText);
			const isTinySingleCharWord =
				eqWordChars <= 1 &&
				eqMeaningful.length <= 1 &&
				((leftMax >= 3 && rightMax >= 3) ||
					(leftMax >= 2 && rightMax >= 2 && leftMax + rightMax >= 5));

			const shouldEliminate =
				(isPurePunctOrSpace && eqLen <= leftMax && eqLen <= rightMax) ||
				(isPurePunctOrSpace && eqLen <= 3 && (leftMax >= 2 || rightMax >= 2)) ||
				isTinySingleCharWord;

			if (shouldEliminate) {
				segments.splice(
					eqIdx,
					1,
					{ type: "remove", text: eqText },
					{ type: "add", text: eqText },
				);
				const normalized = normalizeEditOrder(segments);
				segments.splice(0, segments.length, ...normalized);
				changed = true;
				break;
			}

			// 若相等段以「标点/空白 + 单字词」结尾（例如 `、表`），且紧接两侧较大替换，只剥离末尾单字避免拆碎词组
			const trailingSingleWord = eqText.match(
				/^([^\p{L}\p{N}_]+)([\p{L}\p{N}_])$/u,
			);
			if (
				trailingSingleWord &&
				leftMax >= 3 &&
				rightEdit.removeLen >= 2 &&
				rightEdit.addLen >= 2
			) {
				const [, prefixPunct, strayChar] = trailingSingleWord;
				segments.splice(
					eqIdx,
					1,
					{ type: "equal", text: prefixPunct },
					{ type: "remove", text: strayChar },
					{ type: "add", text: strayChar },
				);
				const normalized = normalizeEditOrder(segments);
				segments.splice(0, segments.length, ...normalized);
				changed = true;
				break;
			}

			cursor = eqIdx + 1;
		}
	}

	return normalizeEditOrder(segments);
}

/**
 * 当两段文本有效内容过少重合时（如完全改写且只偶合了标点/空白或个别虚词），
 * 整段直接作为删除 + 新增返回，不强行保留碎片锚点。
 * 分母取较短一侧的有效长度，使「短句扩写成长句」仍能保留原句主干词。
 */
function collapseIfLowSimilarity(
	segments: DiffSegment[],
	oldText: string,
	newText: string,
): DiffSegment[] {
	const oldMeaningful = oldText.replace(/\s+/g, "").length;
	const newMeaningful = newText.replace(/\s+/g, "").length;
	const minMeaningful = Math.min(oldMeaningful, newMeaningful);
	const maxMeaningful = Math.max(oldMeaningful, newMeaningful);
	if (maxMeaningful < 6 || minMeaningful === 0) return segments;

	let equalMeaningful = 0;
	let equalWordChars = 0;
	for (const seg of segments) {
		if (seg.type !== "equal") continue;
		const trimmed = seg.text.replace(/\s+/g, "");
		equalMeaningful += trimmed.length;
		const words = seg.text.match(/[\p{L}\p{N}_]+/gu);
		if (words) {
			for (const w of words) equalWordChars += w.length;
		}
	}

	if (
		equalWordChars < 2 ||
		equalMeaningful / minMeaningful < 0.25 ||
		(equalWordChars < 3 && equalMeaningful / maxMeaningful < 0.1)
	) {
		const collapsed: DiffSegment[] = [];
		if (oldText) collapsed.push({ type: "remove", text: oldText });
		if (newText) collapsed.push({ type: "add", text: newText });
		return collapsed;
	}

	return segments;
}

/** 词元 + 语义级 diff：用于内联文字对比与行内局部高亮。 */
export function diffInline(oldText: string, newText: string): DiffSegment[] {
	const normalizedOld = oldText.replace(/\r\n?/g, "\n");
	const normalizedNew = newText.replace(/\r\n?/g, "\n");
	if (normalizedOld === normalizedNew) {
		return normalizedOld ? [{ type: "equal", text: normalizedOld }] : [];
	}

	const oldTokens = tokenizeForDiff(normalizedOld);
	const newTokens = tokenizeForDiff(normalizedNew);
	const traced = diffElements(
		oldTokens,
		newTokens,
		(a, b) => a === b,
		weightedTokenDiff,
	);

	const rawSegments: DiffSegment[] = traced.map(({ op, item }) => ({
		type: op,
		text: item,
	}));

	const cleaned = cleanupSemantic(rawSegments);
	return collapseIfLowSimilarity(cleaned, normalizedOld, normalizedNew);
}

/** 保留旧导出名，内部统一走语义词元级 diff。 */
export const diffChars = diffInline;

export type LineType = "context" | "remove" | "add";

export interface LineDiff {
	type: LineType;
	text: string;
}

/** 行级 diff：先归一化换行再按整行对齐，作为 Git 风格行级 diff 的骨架。 */
export function diffLines(oldText: string, newText: string): LineDiff[] {
	const oldLines = oldText.replace(/\r\n?/g, "\n").split("\n");
	const newLines = newText.replace(/\r\n?/g, "\n").split("\n");

	const traced = diffElements(oldLines, newLines, (a, b) => a === b);

	return traced.map(({ op, item }) => ({
		type: op === "equal" ? "context" : op,
		text: item,
	}));
}

/** 计算两行文本的词元级相似度（0~1），用于判断删/增行是否值得做行内配对高亮。 */
export function computeLineSimilarity(
	oldLine: string,
	newLine: string,
): number {
	const a = oldLine.trim();
	const b = newLine.trim();
	if (!a && !b) return 1;
	if (!a || !b) return 0;

	const segments = diffInline(oldLine, newLine);
	let equalLen = 0;
	for (const seg of segments) {
		if (seg.type === "equal") {
			equalLen += seg.text.replace(/\s+/g, "").length;
		}
	}
	const maxLen = Math.max(
		a.replace(/\s+/g, "").length,
		b.replace(/\s+/g, "").length,
	);
	return maxLen === 0 ? 1 : equalLen / maxLen;
}

export type BlockDiffLine =
	| { kind: "context"; text: string }
	| { kind: "remove"; paired: boolean; segments: DiffSegment[] }
	| { kind: "add"; paired: boolean; segments: DiffSegment[] };

const LINE_PAIR_THRESHOLD = 0.35;
const HUNK_PAIR_CELL_LIMIT = 2500;

/**
 * 在一个连续改动块（多条 remove + 多条 add）内做保序最优配对：
 * 只有相似度达标的删/增行才会配对并做行内局部高亮，其余整行按纯删/纯增展示。
 */
function pairHunk(removes: string[], adds: string[]): BlockDiffLine[] {
	const rLen = removes.length;
	const aLen = adds.length;
	const removePair = new Array<number>(rLen).fill(-1);
	const addPair = new Array<number>(aLen).fill(-1);

	if (rLen > 0 && aLen > 0 && rLen * aLen <= HUNK_PAIR_CELL_LIMIT) {
		const sim = Array.from({ length: rLen }, (_, i) =>
			Array.from({ length: aLen }, (__, j) =>
				computeLineSimilarity(removes[i], adds[j]),
			),
		);
		const dp = Array.from(
			{ length: rLen + 1 },
			() => new Float64Array(aLen + 1),
		);

		for (let i = 1; i <= rLen; i += 1) {
			for (let j = 1; j <= aLen; j += 1) {
				let best = Math.max(dp[i - 1][j], dp[i][j - 1]);
				const score = sim[i - 1][j - 1];
				if (score >= LINE_PAIR_THRESHOLD) {
					best = Math.max(best, dp[i - 1][j - 1] + score);
				}
				dp[i][j] = best;
			}
		}

		let i = rLen;
		let j = aLen;
		while (i > 0 && j > 0) {
			const score = sim[i - 1][j - 1];
			if (
				score >= LINE_PAIR_THRESHOLD &&
				Math.abs(dp[i][j] - (dp[i - 1][j - 1] + score)) < 1e-9
			) {
				removePair[i - 1] = j - 1;
				addPair[j - 1] = i - 1;
				i -= 1;
				j -= 1;
			} else if (dp[i - 1][j] >= dp[i][j - 1]) {
				i -= 1;
			} else {
				j -= 1;
			}
		}
	}

	const pairCache = new Map<string, DiffSegment[]>();
	const getPaired = (rIdx: number, aIdx: number) => {
		const key = `${rIdx}:${aIdx}`;
		let cached = pairCache.get(key);
		if (!cached) {
			cached = diffInline(removes[rIdx], adds[aIdx]);
			pairCache.set(key, cached);
		}
		return cached;
	};

	const out: BlockDiffLine[] = [];
	for (let i = 0; i < rLen; i += 1) {
		const partner = removePair[i];
		if (partner === -1) {
			out.push({
				kind: "remove",
				paired: false,
				segments: [{ type: "remove", text: removes[i] }],
			});
		} else {
			out.push({
				kind: "remove",
				paired: true,
				segments: getPaired(i, partner).filter((seg) => seg.type !== "add"),
			});
		}
	}

	for (let j = 0; j < aLen; j += 1) {
		const partner = addPair[j];
		if (partner === -1) {
			out.push({
				kind: "add",
				paired: false,
				segments: [{ type: "add", text: adds[j] }],
			});
		} else {
			out.push({
				kind: "add",
				paired: true,
				segments: getPaired(partner, j).filter((seg) => seg.type !== "remove"),
			});
		}
	}

	return out;
}

/** 生成用于 Git 风格渲染的行序列，支持多行块配对与行内词元高亮。 */
export function buildBlockDiffLines(
	oldText: string,
	newText: string,
): BlockDiffLine[] {
	const lines = diffLines(oldText, newText);
	const result: BlockDiffLine[] = [];

	let removes: string[] = [];
	let adds: string[] = [];

	const flushHunk = () => {
		if (removes.length === 0 && adds.length === 0) return;
		result.push(...pairHunk(removes, adds));
		removes = [];
		adds = [];
	};

	for (const line of lines) {
		if (line.type === "context") {
			flushHunk();
			result.push({ kind: "context", text: line.text });
		} else if (line.type === "remove") {
			removes.push(line.text);
		} else {
			adds.push(line.text);
		}
	}
	flushHunk();

	return result;
}

export type DiffSide = "old" | "new";
export type DiffLineKind = "context" | "add" | "remove";

export interface DiffLineAnchor {
	side: DiffSide;
	lineNumber: number;
	text: string;
}

export interface DiffHunkLine {
	kind: DiffLineKind;
	oldLineNumber: number | null;
	newLineNumber: number | null;
	text: string;
	paired: boolean;
	segments: DiffSegment[];
}

export interface DiffHunk {
	header: string;
	oldStart: number;
	oldCount: number;
	newStart: number;
	newCount: number;
	lines: DiffHunkLine[];
}

export interface DiffGap {
	id: string;
	afterHunkIndex: number;
	startLine: number;
	endLine: number;
	remaining: number;
}

export interface CodeDiffCell {
	side: DiffSide;
	lineNumber: number | null;
	kind: DiffLineKind;
	text: string;
	paired: boolean;
	segments: DiffSegment[];
}

export type CodeDiffRow =
	| { kind: "hunk"; key: string; header: string }
	| { kind: "gap"; key: string; gap: DiffGap; gapIndex: number }
	| { kind: "line"; key: string; cells: CodeDiffCell[] }
	| {
			kind: "extend";
			key: string;
			side: DiffSide;
			lineNumber: number;
			text: string;
	  };

export interface ParsedUnifiedPatch {
	oldFile?: string;
	newFile?: string;
	hunks: DiffHunk[];
}

export function diffLineKey(side: DiffSide, lineNumber: number): string {
	return `${side}:${lineNumber}`;
}

function segmentsPlainText(segments: DiffSegment[]): string {
	return segments.map((s) => s.text).join("");
}

/** 将一批连续删/增行配对后映射为带行号的 DiffHunkLine 列表。 */
function pairChangeRun(
	removes: Array<{ text: string; oldLineNumber: number }>,
	adds: Array<{ text: string; newLineNumber: number }>,
): DiffHunkLine[] {
	const pairedLines = pairHunk(
		removes.map((item) => item.text),
		adds.map((item) => item.text),
	);
	let rIdx = 0;
	let aIdx = 0;
	const result: DiffHunkLine[] = [];
	for (const line of pairedLines) {
		if (line.kind === "remove") {
			const src = removes[rIdx];
			rIdx += 1;
			result.push({
				kind: "remove",
				oldLineNumber: src.oldLineNumber,
				newLineNumber: null,
				text: src.text,
				paired: line.paired,
				segments: line.segments,
			});
		} else if (line.kind === "add") {
			const src = adds[aIdx];
			aIdx += 1;
			result.push({
				kind: "add",
				oldLineNumber: null,
				newLineNumber: src.newLineNumber,
				text: src.text,
				paired: line.paired,
				segments: line.segments,
			});
		}
	}
	return result;
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

/**
 * 解析标准 Git Unified Patch（可含多个 hunk），
 * 并自动对每个连续删/增块复用 `pairHunk` 算出词元级行内高亮分段。
 */
export function parseUnifiedPatch(patch: string): ParsedUnifiedPatch {
	const normalized = patch.replace(/\r\n?/g, "\n");
	const rawLines = normalized.split("\n");
	if (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") {
		rawLines.pop();
	}

	let oldFile: string | undefined;
	let newFile: string | undefined;
	const hunks: DiffHunk[] = [];
	let current: DiffHunk | null = null;
	let oldCursor = 0;
	let newCursor = 0;
	let removes: Array<{ text: string; oldLineNumber: number }> = [];
	let adds: Array<{ text: string; newLineNumber: number }> = [];

	const flushRun = () => {
		if (!current || (removes.length === 0 && adds.length === 0)) return;
		current.lines.push(...pairChangeRun(removes, adds));
		removes = [];
		adds = [];
	};

	for (const raw of rawLines) {
		const headerMatch = raw.match(HUNK_HEADER_RE);
		if (headerMatch) {
			flushRun();
			const oldStart = Number(headerMatch[1]);
			const oldCount = headerMatch[2] ? Number(headerMatch[2]) : 1;
			const newStart = Number(headerMatch[3]);
			const newCount = headerMatch[4] ? Number(headerMatch[4]) : 1;
			oldCursor = oldStart;
			newCursor = newStart;
			current = {
				header: raw,
				oldStart,
				oldCount,
				newStart,
				newCount,
				lines: [],
			};
			hunks.push(current);
			continue;
		}

		if (!current) {
			if (raw.startsWith("--- ")) {
				oldFile = raw.slice(4).replace(/^a\//, "").trim();
			} else if (raw.startsWith("+++ ")) {
				newFile = raw.slice(4).replace(/^b\//, "").trim();
			}
			continue;
		}

		if (raw.startsWith("\\ No newline at end of file")) {
			continue;
		}

		if (raw.startsWith("-")) {
			removes.push({ text: raw.slice(1), oldLineNumber: oldCursor });
			oldCursor += 1;
		} else if (raw.startsWith("+")) {
			adds.push({ text: raw.slice(1), newLineNumber: newCursor });
			newCursor += 1;
		} else {
			flushRun();
			const text = raw.startsWith(" ") ? raw.slice(1) : raw;
			current.lines.push({
				kind: "context",
				oldLineNumber: oldCursor,
				newLineNumber: newCursor,
				text,
				paired: false,
				segments: [{ type: "equal", text }],
			});
			oldCursor += 1;
			newCursor += 1;
		}
	}

	flushRun();
	return { oldFile, newFile, hunks };
}

function formatHunkHeader(
	oldStart: number,
	oldCount: number,
	newStart: number,
	newCount: number,
): string {
	return `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
}

export interface TextDiffHunksResult {
	hunks: DiffHunk[];
	gaps: DiffGap[];
	oldLines: string[];
	newLines: string[];
}

/**
 * 基于 `buildBlockDiffLines` 对两份完整文本按上下文折叠出 Hunk 与可展开缝隙（Gap），
 * 供 `CodeDiff` 在传入 `oldText + newText` 时直接渲染代码审查视图。
 */
export function buildTextDiffHunks(
	oldText: string,
	newText: string,
	contextLines = 3,
): TextDiffHunksResult {
	const oldLines = oldText.replace(/\r\n?/g, "\n").split("\n");
	const newLines = newText.replace(/\r\n?/g, "\n").split("\n");
	const blockLines = buildBlockDiffLines(oldText, newText);

	let oldCursor = 1;
	let newCursor = 1;
	const numbered: DiffHunkLine[] = blockLines.map((line) => {
		if (line.kind === "context") {
			const item: DiffHunkLine = {
				kind: "context",
				oldLineNumber: oldCursor,
				newLineNumber: newCursor,
				text: line.text,
				paired: false,
				segments: [{ type: "equal", text: line.text }],
			};
			oldCursor += 1;
			newCursor += 1;
			return item;
		}
		if (line.kind === "remove") {
			const text = segmentsPlainText(line.segments);
			const item: DiffHunkLine = {
				kind: "remove",
				oldLineNumber: oldCursor,
				newLineNumber: null,
				text,
				paired: line.paired,
				segments: line.segments,
			};
			oldCursor += 1;
			return item;
		}
		const text = segmentsPlainText(line.segments);
		const item: DiffHunkLine = {
			kind: "add",
			oldLineNumber: null,
			newLineNumber: newCursor,
			text,
			paired: line.paired,
			segments: line.segments,
		};
		newCursor += 1;
		return item;
	});

	const changeIndices: number[] = [];
	numbered.forEach((line, idx) => {
		if (line.kind !== "context") changeIndices.push(idx);
	});

	if (changeIndices.length === 0) {
		return { hunks: [], gaps: [], oldLines, newLines };
	}

	const ctx = Math.max(0, contextLines);
	const ranges: Array<{ start: number; end: number }> = [];
	for (const idx of changeIndices) {
		const start = Math.max(0, idx - ctx);
		const end = Math.min(numbered.length - 1, idx + ctx);
		const prev = ranges[ranges.length - 1];
		if (prev && start <= prev.end + 1) {
			prev.end = Math.max(prev.end, end);
		} else {
			ranges.push({ start, end });
		}
	}

	const hunks: DiffHunk[] = ranges.map((range) => {
		const slice = numbered.slice(range.start, range.end + 1);
		let oldStart = 1;
		let newStart = 1;
		for (const line of slice) {
			if (line.oldLineNumber !== null) {
				oldStart = line.oldLineNumber;
				break;
			}
		}
		for (const line of slice) {
			if (line.newLineNumber !== null) {
				newStart = line.newLineNumber;
				break;
			}
		}
		const oldCount = slice.filter((l) => l.oldLineNumber !== null).length;
		const newCount = slice.filter((l) => l.newLineNumber !== null).length;
		return {
			header: formatHunkHeader(oldStart, oldCount, newStart, newCount),
			oldStart,
			oldCount,
			newStart,
			newCount,
			lines: slice,
		};
	});

	const gaps: DiffGap[] = [];
	const firstHunk = hunks[0];
	if (firstHunk && firstHunk.newStart > 1) {
		gaps.push({
			id: "head",
			afterHunkIndex: -1,
			startLine: 1,
			endLine: firstHunk.newStart - 1,
			remaining: firstHunk.newStart - 1,
		});
	}

	for (let i = 0; i < hunks.length - 1; i += 1) {
		const curr = hunks[i];
		const next = hunks[i + 1];
		const currEnd = curr.newStart + curr.newCount - 1;
		const gapStart = currEnd + 1;
		const gapEnd = next.newStart - 1;
		if (gapEnd >= gapStart) {
			gaps.push({
				id: `gap-${i}`,
				afterHunkIndex: i,
				startLine: gapStart,
				endLine: gapEnd,
				remaining: gapEnd - gapStart + 1,
			});
		}
	}

	const lastHunk = hunks[hunks.length - 1];
	if (lastHunk) {
		const lastEnd = lastHunk.newStart + lastHunk.newCount - 1;
		if (lastEnd < newLines.length) {
			gaps.push({
				id: "tail",
				afterHunkIndex: hunks.length - 1,
				startLine: lastEnd + 1,
				endLine: newLines.length,
				remaining: newLines.length - lastEnd,
			});
		}
	}

	return { hunks, gaps, oldLines, newLines };
}

/** 展开指定缝隙的一批上下文行，并同步更新对应 hunk 与剩余缝隙。 */
export function expandTextDiffGap(
	oldLines: string[],
	newLines: string[],
	hunks: DiffHunk[],
	gaps: DiffGap[],
	gapIndex: number,
	chunkSize = 20,
): { hunks: DiffHunk[]; gaps: DiffGap[] } {
	const targetGap = gaps[gapIndex];
	if (!targetGap || targetGap.remaining <= 0) return { hunks, gaps };

	const takeCount = Math.min(chunkSize, targetGap.remaining);
	const nextHunks = hunks.map((hunk) => ({ ...hunk, lines: [...hunk.lines] }));
	const nextGaps = gaps.map((gap) => ({ ...gap }));
	const updatedGap = nextGaps[gapIndex];

	const makeContextLine = (
		newLineNum: number,
		oldLineNum: number,
	): DiffHunkLine => {
		const text = newLines[newLineNum - 1] ?? oldLines[oldLineNum - 1] ?? "";
		return {
			kind: "context",
			oldLineNumber: oldLineNum,
			newLineNumber: newLineNum,
			text,
			paired: false,
			segments: [{ type: "equal", text }],
		};
	};

	if (targetGap.id === "head" && nextHunks[0]) {
		const hunk = nextHunks[0];
		const insertStart = targetGap.endLine - takeCount + 1;
		const oldOffset = hunk.oldStart - hunk.newStart;
		const prepended: DiffHunkLine[] = [];
		for (let n = insertStart; n <= targetGap.endLine; n += 1) {
			prepended.push(makeContextLine(n, n + oldOffset));
		}
		hunk.lines = [...prepended, ...hunk.lines];
		hunk.oldStart -= takeCount;
		hunk.oldCount += takeCount;
		hunk.newStart -= takeCount;
		hunk.newCount += takeCount;
		hunk.header = formatHunkHeader(
			hunk.oldStart,
			hunk.oldCount,
			hunk.newStart,
			hunk.newCount,
		);
		updatedGap.endLine -= takeCount;
		updatedGap.remaining -= takeCount;
	} else if (
		targetGap.afterHunkIndex >= 0 &&
		nextHunks[targetGap.afterHunkIndex]
	) {
		const hunk = nextHunks[targetGap.afterHunkIndex];
		const insertEnd = targetGap.startLine + takeCount - 1;
		const lastOld =
			[...hunk.lines].reverse().find((l) => l.oldLineNumber !== null)
				?.oldLineNumber ?? hunk.oldStart + hunk.oldCount - 1;
		const lastNew =
			[...hunk.lines].reverse().find((l) => l.newLineNumber !== null)
				?.newLineNumber ?? hunk.newStart + hunk.newCount - 1;
		const oldOffset = lastOld - lastNew;
		for (let n = targetGap.startLine; n <= insertEnd; n += 1) {
			hunk.lines.push(makeContextLine(n, n + oldOffset));
		}
		hunk.oldCount += takeCount;
		hunk.newCount += takeCount;
		hunk.header = formatHunkHeader(
			hunk.oldStart,
			hunk.oldCount,
			hunk.newStart,
			hunk.newCount,
		);
		updatedGap.startLine += takeCount;
		updatedGap.remaining -= takeCount;
	}

	return {
		hunks: nextHunks,
		gaps: nextGaps.filter((g) => g.remaining > 0),
	};
}

function emptyCell(side: DiffSide): CodeDiffCell {
	return {
		side,
		lineNumber: null,
		kind: "context",
		text: "",
		paired: false,
		segments: [],
	};
}

function toCell(line: DiffHunkLine, side: DiffSide): CodeDiffCell {
	return {
		side,
		lineNumber: side === "old" ? line.oldLineNumber : line.newLineNumber,
		kind: line.kind,
		text: line.text,
		paired: line.paired,
		segments: line.segments,
	};
}

/**
 * 将 Hunk 列表与可展开缝隙拍平成一维行描述符，供 Unified 与 Split 双模式渲染和虚拟滚动复用。
 * - Unified：context / remove / add 顺序输出；
 * - Split：连续删/增块按左右并排对齐（配对行同一行展示）。
 */
export function buildCodeDiffRows(
	hunks: DiffHunk[],
	gaps: DiffGap[],
	mode: "unified" | "split",
	hasExtra?: (side: DiffSide, lineNumber: number) => boolean,
): CodeDiffRow[] {
	const rows: CodeDiffRow[] = [];

	const pushExtendIfAny = (
		side: DiffSide,
		lineNumber: number | null,
		text: string,
		keyBase: string,
	) => {
		if (lineNumber === null || !hasExtra?.(side, lineNumber)) return;
		rows.push({
			kind: "extend",
			key: `${keyBase}-ext-${side}-${lineNumber}`,
			side,
			lineNumber,
			text,
		});
	};

	const pushGapForHunk = (afterHunkIndex: number) => {
		const gapIndex = gaps.findIndex(
			(g) => g.afterHunkIndex === afterHunkIndex && g.remaining > 0,
		);
		if (gapIndex === -1) return;
		const gap = gaps[gapIndex];
		rows.push({
			kind: "gap",
			key: `gap-${gap.id}-${afterHunkIndex}`,
			gap,
			gapIndex,
		});
	};

	hunks.forEach((hunk, hunkIdx) => {
		pushGapForHunk(hunkIdx - 1);
		rows.push({
			kind: "hunk",
			key: `hunk-${hunkIdx}-${hunk.header}`,
			header: hunk.header,
		});

		if (mode === "unified") {
			hunk.lines.forEach((line, lineIdx) => {
				const side: DiffSide = line.kind === "remove" ? "old" : "new";
				const lineNumber =
					side === "old" ? line.oldLineNumber : line.newLineNumber;
				const rowKey = `u-${hunkIdx}-${lineIdx}`;
				rows.push({
					kind: "line",
					key: rowKey,
					cells: [toCell(line, side)],
				});
				pushExtendIfAny(side, lineNumber, line.text, rowKey);
			});
			return;
		}

		let i = 0;
		while (i < hunk.lines.length) {
			const line = hunk.lines[i];
			if (line.kind === "context") {
				const rowKey = `s-${hunkIdx}-${i}`;
				rows.push({
					kind: "line",
					key: rowKey,
					cells: [toCell(line, "old"), toCell(line, "new")],
				});
				pushExtendIfAny("old", line.oldLineNumber, line.text, rowKey);
				pushExtendIfAny("new", line.newLineNumber, line.text, rowKey);
				i += 1;
				continue;
			}

			const removes: DiffHunkLine[] = [];
			const adds: DiffHunkLine[] = [];
			const runStart = i;
			while (i < hunk.lines.length && hunk.lines[i].kind !== "context") {
				if (hunk.lines[i].kind === "remove") removes.push(hunk.lines[i]);
				else adds.push(hunk.lines[i]);
				i += 1;
			}

			const rowCount = Math.max(removes.length, adds.length);
			for (let k = 0; k < rowCount; k += 1) {
				const rem = removes[k];
				const add = adds[k];
				const rowKey = `s-${hunkIdx}-${runStart}-${k}`;
				rows.push({
					kind: "line",
					key: rowKey,
					cells: [
						rem ? toCell(rem, "old") : emptyCell("old"),
						add ? toCell(add, "new") : emptyCell("new"),
					],
				});
				if (rem) pushExtendIfAny("old", rem.oldLineNumber, rem.text, rowKey);
				if (add) pushExtendIfAny("new", add.newLineNumber, add.text, rowKey);
			}
		}
	});

	if (hunks.length > 0) {
		const tailIdx = gaps.findIndex(
			(g) =>
				g.afterHunkIndex === hunks.length - 1 &&
				g.id === "tail" &&
				g.remaining > 0,
		);
		if (tailIdx !== -1) {
			rows.push({
				kind: "gap",
				key: `gap-tail`,
				gap: gaps[tailIdx],
				gapIndex: tailIdx,
			});
		}
	}

	return rows;
}
