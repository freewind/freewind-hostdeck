import { cn } from "cn";
import { common, createLowlight } from "lowlight";
import { Fragment, type ReactNode } from "react";
import type { DiffSegment } from "./diff-core";
import { DIFF_HIGHLIGHT_CLASS } from "./diff-parts";
import { FW_SHARP_IF_STRICT } from "./style-variants";

const lowlight = createLowlight(common);

interface HastNode {
	type?: string;
	value?: string;
	properties?: { className?: unknown };
	children?: HastNode[];
}

export interface SyntaxToken {
	className?: string;
	text: string;
	start: number;
	end: number;
}

const HLJS_CLASS_MAP: Record<string, string> = {
	"hljs-keyword": "text-syntax-keyword",
	"hljs-selector-tag": "text-syntax-keyword",
	"hljs-literal": "text-syntax-keyword",
	"hljs-bullet": "text-syntax-keyword",
	"hljs-strong": "font-semibold text-syntax-keyword",
	"hljs-built_in": "text-syntax-builtin",
	"hljs-number": "text-syntax-builtin",
	"hljs-type": "text-syntax-builtin",
	class_: "text-syntax-builtin",
	inherited__: "text-syntax-builtin",
	language_: "text-syntax-builtin",
	"hljs-attr": "text-syntax-builtin",
	"hljs-attribute": "text-syntax-builtin",
	"hljs-variable": "text-syntax-variable",
	"hljs-template-variable": "text-syntax-variable",
	"hljs-property": "text-syntax-variable",
	"hljs-params": "text-syntax-variable",
	"hljs-string": "text-syntax-string",
	"hljs-regexp": "text-syntax-string",
	"hljs-link": "text-syntax-string",
	"hljs-code": "text-syntax-string",
	"hljs-symbol": "text-syntax-string",
	"hljs-comment": "text-muted-foreground italic",
	"hljs-quote": "text-muted-foreground italic",
	"hljs-doctag": "text-muted-foreground italic",
	"hljs-meta": "text-muted-foreground italic",
	"hljs-title": "text-syntax-function",
	"hljs-function": "text-syntax-function",
	function_: "text-syntax-function",
	"hljs-section": "text-syntax-function",
	"hljs-tag": "text-syntax-tag",
	"hljs-name": "text-syntax-tag",
	"hljs-selector-class": "text-syntax-tag",
	"hljs-selector-id": "text-syntax-tag",
	"hljs-selector-pseudo": "text-syntax-tag",
};

const TOKEN_CACHE_LIMIT = 512;
const tokenCache = new Map<string, SyntaxToken[]>();

function resolveClassName(raw: unknown): string | undefined {
	const list =
		typeof raw === "string" ? raw.split(/\s+/) : Array.isArray(raw) ? raw : [];
	const mapped = new Set<string>();
	for (const item of list) {
		if (typeof item !== "string") continue;
		const cls = HLJS_CLASS_MAP[item];
		if (!cls) continue;
		for (const part of cls.split(" ")) mapped.add(part);
	}
	return mapped.size > 0 ? [...mapped].join(" ") : undefined;
}

function flattenHast(root: HastNode[], text: string): SyntaxToken[] {
	const tokens: SyntaxToken[] = [];
	let offset = 0;
	const walk = (node: HastNode, inheritedClass: string | undefined) => {
		if (node.type === "text") {
			const value = node.value ?? "";
			if (!value) return;
			tokens.push({
				className: inheritedClass,
				text: value,
				start: offset,
				end: offset + value.length,
			});
			offset += value.length;
			return;
		}
		const ownClass =
			resolveClassName(node.properties?.className) ?? inheritedClass;
		for (const child of node.children ?? []) walk(child, ownClass);
	};
	for (const child of root) walk(child, undefined);
	if (offset !== text.length) {
		return text ? [{ text, start: 0, end: text.length }] : [];
	}
	return tokens;
}

/** 使用 lowlight 对单行代码做词法着色并缓存，保证各片段拼接后与原行文本完全等长。 */
export function tokenizeSyntaxLine(
	lang: string | undefined,
	text: string,
): SyntaxToken[] {
	if (!text) return [];
	const normalizedLang = lang?.trim().toLowerCase() ?? "";
	if (!normalizedLang || !lowlight.registered(normalizedLang)) {
		return [{ text, start: 0, end: text.length }];
	}

	const key = `${normalizedLang}\u0000${text}`;
	const cached = tokenCache.get(key);
	if (cached) {
		tokenCache.delete(key);
		tokenCache.set(key, cached);
		return cached;
	}

	let tokens: SyntaxToken[];
	try {
		const tree = lowlight.highlight(normalizedLang, text);
		tokens = flattenHast(tree.children as HastNode[], text);
	} catch {
		tokens = [{ text, start: 0, end: text.length }];
	}

	if (tokenCache.size >= TOKEN_CACHE_LIMIT) {
		const oldest = tokenCache.keys().next().value;
		if (oldest !== undefined) tokenCache.delete(oldest);
	}
	tokenCache.set(key, tokens);
	return tokens;
}

/**
 * 将「语法高亮 token」与「diff 词元改动分段」按字符区间叠加：
 * 连续的变动区间由外层单个 `<span>` 统一承载底色与圆角（避免多 token 拆成断续气泡），
 * 内部仅按词法 token 施加文字前景色。
 */
export function renderSyntaxDiffLine(
	text: string,
	segments: DiffSegment[],
	paired: boolean,
	lang?: string,
): ReactNode {
	if (!text) return " ";

	const syntaxTokens = tokenizeSyntaxLine(lang, text);
	if (!paired || segments.length === 0) {
		return syntaxTokens.map((tok, idx) =>
			tok.className ? (
				// biome-ignore lint/suspicious/noArrayIndexKey: 词法 token 由行内容确定且纯展示
				<span key={idx} className={tok.className}>
					{tok.text}
				</span>
			) : (
				// biome-ignore lint/suspicious/noArrayIndexKey: 词法 token 由行内容确定且纯展示
				<Fragment key={idx}>{tok.text}</Fragment>
			),
		);
	}

	const mergedSpans: Array<{
		start: number;
		end: number;
		type: DiffSegment["type"];
	}> = [];
	let pos = 0;
	for (const seg of segments) {
		if (!seg.text) continue;
		const nextEnd = pos + seg.text.length;
		const prev = mergedSpans[mergedSpans.length - 1];
		if (prev && prev.type === seg.type) {
			prev.end = nextEnd;
		} else {
			mergedSpans.push({ start: pos, end: nextEnd, type: seg.type });
		}
		pos = nextEnd;
	}

	const renderInnerTokens = (segStart: number, segEnd: number): ReactNode[] => {
		const inner: ReactNode[] = [];
		let innerKey = 0;
		for (const tok of syntaxTokens) {
			const from = Math.max(segStart, tok.start);
			const to = Math.min(segEnd, tok.end);
			if (to <= from) continue;
			const slice = text.slice(from, to);
			innerKey += 1;
			inner.push(
				tok.className ? (
					<span key={innerKey} className={tok.className}>
						{slice}
					</span>
				) : (
					<Fragment key={innerKey}>{slice}</Fragment>
				),
			);
		}
		return inner;
	};

	return mergedSpans.map((seg, idx) => {
		const inner = renderInnerTokens(seg.start, seg.end);
		if (seg.type === "equal") {
			// biome-ignore lint/suspicious/noArrayIndexKey: 按顺序切片渲染
			return <Fragment key={idx}>{inner}</Fragment>;
		}
		return (
			<span
				// biome-ignore lint/suspicious/noArrayIndexKey: 按顺序切片渲染
				key={idx}
				className={cn(
					"rounded-[3px] box-decoration-clone",
					FW_SHARP_IF_STRICT,
					DIFF_HIGHLIGHT_CLASS[seg.type],
				)}
			>
				{inner}
			</span>
		);
	});
}
