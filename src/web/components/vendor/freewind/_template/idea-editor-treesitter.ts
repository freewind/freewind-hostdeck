import * as estreePlugin from "prettier/plugins/estree";
import * as markdownPlugin from "prettier/plugins/markdown";
import * as typescriptPlugin from "prettier/plugins/typescript";
import prettier from "prettier/standalone";
import { Language, type Node, Parser, Query, type Tree } from "web-tree-sitter";
import {
	collectBracketPairRanges,
	doesLineCrossAnyScope,
	findEnclosingOpenBracket,
	findMatchingBracketInSource,
	isStandalonePunctuationToken,
	pickExpandedCandidate,
} from "./idea-editor-ast";
import {
	collapsed,
	computeLineBounds,
	lineAndColumn,
	normalizeSelections,
	toOrderedRange,
	wordRangeAt,
} from "./idea-editor-engine";
import {
	GO_CODE_SAMPLE,
	MARKDOWN_SAMPLE,
	PYTHON_CODE_SAMPLE,
	TYPESCRIPT_CODE_SAMPLE,
} from "./idea-editor-plugins";
import type {
	BracketMatchInfo,
	DocumentFormatterPlugin,
	HighlightSpan,
	LanguageAnalyzer,
	LanguagePlugin,
	OutlineItem,
	OutlineItemKind,
	SelectionRange,
	SyntaxTokenCategory,
	TextRange,
} from "./idea-editor-types";
import bashHighlightsScm from "./tree-sitter-queries/bash-highlights.scm?raw";
import goHighlightsScm from "./tree-sitter-queries/go-highlights.scm?raw";
import javascriptHighlightsScm from "./tree-sitter-queries/javascript-highlights.scm?raw";
import markdownHighlightsScm from "./tree-sitter-queries/markdown-highlights.scm?raw";
import markdownInlineHighlightsScm from "./tree-sitter-queries/markdown-inline-highlights.scm?raw";
import pythonHighlightsScm from "./tree-sitter-queries/python-highlights.scm?raw";
import typescriptHighlightsScm from "./tree-sitter-queries/typescript-highlights.scm?raw";

export type SupportedTreeSitterLangId =
	| "typescript"
	| "python"
	| "go"
	| "markdown"
	| "markdown_inline"
	| "bash";

export type TreeSitterTargetLang = "typescript" | "python" | "go" | "markdown";

interface LoadedTreeSitterLanguage {
	readonly id: SupportedTreeSitterLangId;
	readonly language: Language;
	readonly highlightQuery: Query;
}

interface LangSpec {
	wasmFile: string;
	highlightScm: string;
}

const LANGUAGE_SPECS: Record<SupportedTreeSitterLangId, LangSpec> = {
	typescript: {
		wasmFile: "tree-sitter-typescript.wasm",
		highlightScm: `${javascriptHighlightsScm}\n${typescriptHighlightsScm}`,
	},
	python: {
		wasmFile: "tree-sitter-python.wasm",
		highlightScm: pythonHighlightsScm,
	},
	go: {
		wasmFile: "tree-sitter-go.wasm",
		highlightScm: goHighlightsScm,
	},
	markdown: {
		wasmFile: "tree-sitter-markdown.wasm",
		highlightScm: markdownHighlightsScm,
	},
	markdown_inline: {
		wasmFile: "tree-sitter-markdown_inline.wasm",
		highlightScm: markdownInlineHighlightsScm,
	},
	bash: {
		wasmFile: "tree-sitter-bash.wasm",
		highlightScm: bashHighlightsScm,
	},
};

let initPromise: Promise<void> | null = null;
let sharedParser: Parser | null = null;
const loadedLanguages = new Map<
	SupportedTreeSitterLangId,
	LoadedTreeSitterLanguage
>();
const pendingLoads = new Map<
	SupportedTreeSitterLangId,
	Promise<LoadedTreeSitterLanguage>
>();

function resolveBaseUrl(): string {
	const raw = import.meta.env.BASE_URL || "/";
	return raw.endsWith("/") ? raw : `${raw}/`;
}

export function ensureTreeSitterInitialized(): Promise<void> {
	if (!initPromise) {
		const baseUrl = resolveBaseUrl();
		initPromise = Parser.init({
			locateFile: (scriptName: string) =>
				`${baseUrl}tree-sitter/${scriptName}`,
		}).then(() => {
			sharedParser = new Parser();
		});
	}
	return initPromise;
}

export function loadTreeSitterLanguage(
	id: SupportedTreeSitterLangId,
): Promise<LoadedTreeSitterLanguage> {
	const cached = loadedLanguages.get(id);
	if (cached) return Promise.resolve(cached);

	const pending = pendingLoads.get(id);
	if (pending) return pending;

	const task = ensureTreeSitterInitialized().then(async () => {
		const spec = LANGUAGE_SPECS[id];
		const baseUrl = resolveBaseUrl();
		const language = await Language.load(
			`${baseUrl}tree-sitter/${spec.wasmFile}`,
		);
		const highlightQuery = new Query(language, spec.highlightScm);
		const entry: LoadedTreeSitterLanguage = { id, language, highlightQuery };
		loadedLanguages.set(id, entry);
		pendingLoads.delete(id);
		return entry;
	});

	pendingLoads.set(id, task);
	return task;
}

function resolveFenceLanguageId(
	rawLang: string,
): SupportedTreeSitterLangId | null {
	const normalized = rawLang.trim().toLowerCase();
	if (normalized === "ts" || normalized === "typescript") return "typescript";
	if (normalized === "py" || normalized === "python") return "python";
	if (normalized === "go" || normalized === "golang") return "go";
	if (
		normalized === "bash" ||
		normalized === "sh" ||
		normalized === "zsh" ||
		normalized === "shell"
	) {
		return "bash";
	}
	return null;
}

interface WeightedHighlightSpan {
	start: number;
	end: number;
	category: SyntaxTokenCategory;
	order: number;
}

interface InjectedSubTree {
	langId: SupportedTreeSitterLangId;
	tree: Tree;
}

function mapCaptureToCategory(
	captureName: string,
): SyntaxTokenCategory | null {
	if (captureName.startsWith("comment") || captureName === "text.strike")
		return "comment";
	if (
		captureName.startsWith("string") ||
		captureName === "escape" ||
		captureName === "text.literal" ||
		captureName === "text.uri"
	) {
		return "string";
	}
	if (captureName.startsWith("keyword") || captureName === "text.strong")
		return "keyword";
	if (
		captureName.startsWith("type") ||
		captureName === "constructor" ||
		captureName === "text.emphasis"
	) {
		return "type";
	}
	if (
		captureName.startsWith("function") ||
		captureName === "text.title" ||
		captureName === "text.reference"
	) {
		return "function";
	}
	if (captureName === "number" || captureName.startsWith("constant"))
		return "number";
	if (
		captureName === "property" ||
		captureName === "variable.builtin" ||
		captureName === "variable.parameter"
	) {
		return "property";
	}
	if (captureName === "operator" || captureName.startsWith("punctuation")) {
		return "operator";
	}
	return null;
}

function flattenWeightedSpans(
	rawSpans: readonly WeightedHighlightSpan[],
): HighlightSpan[] {
	if (rawSpans.length === 0) return [];

	const pointSet = new Set<number>();
	for (const s of rawSpans) {
		if (s.end > s.start) {
			pointSet.add(s.start);
			pointSet.add(s.end);
		}
	}
	const points = Array.from(pointSet).sort((a, b) => a - b);
	if (points.length < 2) return [];

	const byStart = [...rawSpans]
		.filter((s) => s.end > s.start)
		.sort((a, b) => a.start - b.start);
	const active: WeightedHighlightSpan[] = [];
	let spanCursor = 0;
	const result: HighlightSpan[] = [];

	for (let i = 0; i < points.length - 1; i += 1) {
		const segStart = points[i];
		const segEnd = points[i + 1];
		if (segEnd <= segStart) continue;

		while (
			spanCursor < byStart.length &&
			byStart[spanCursor].start <= segStart
		) {
			active.push(byStart[spanCursor]);
			spanCursor += 1;
		}
		for (let a = active.length - 1; a >= 0; a -= 1) {
			if (active[a].end <= segStart) {
				active.splice(a, 1);
			}
		}
		if (active.length === 0) continue;

		let winner = active[0];
		let winnerLen = winner.end - winner.start;
		for (let a = 1; a < active.length; a += 1) {
			const cand = active[a];
			const candLen = cand.end - cand.start;
			if (
				candLen < winnerLen ||
				(candLen === winnerLen && cand.order > winner.order)
			) {
				winner = cand;
				winnerLen = candLen;
			}
		}

		const prev = result[result.length - 1];
		if (prev && prev.end === segStart && prev.category === winner.category) {
			prev.end = segEnd;
		} else {
			result.push({
				start: segStart,
				end: segEnd,
				category: winner.category,
			});
		}
	}

	return result;
}

const DELIMITER_PAIRS = new Set(["()", "[]", "{}", "<>", '""', "''", "``"]);

function collectNonCodeRanges(node: Node, out: TextRange[]): void {
	const t = node.type;
	if (t === "comment" || t === "line_comment" || t === "block_comment") {
		out.push({ start: node.startIndex, end: node.endIndex });
		return;
	}

	if (
		t === "string_fragment" ||
		t === "string_content" ||
		t === "raw_string_literal" ||
		t === "regex_pattern"
	) {
		out.push({ start: node.startIndex, end: node.endIndex });
		return;
	}

	if (
		t === "string" ||
		t === "template_string" ||
		t === "interpreted_string_literal"
	) {
		const hasInterpolation = node.namedChildren.some(
			(c) =>
				c.type === "template_substitution" ||
				c.type === "interpolation" ||
				c.type === "string_content" ||
				c.type === "string_fragment",
		);
		if (!hasInterpolation) {
			out.push({ start: node.startIndex, end: node.endIndex });
			return;
		}
	}

	for (let i = 0; i < node.childCount; i += 1) {
		const child = node.child(i);
		if (child) collectNonCodeRanges(child, out);
	}
}

function hasDirectAncestor(
	node: Node,
	ancestorTypes: ReadonlySet<string>,
	stopTypes: ReadonlySet<string>,
): boolean {
	let cur = node.parent;
	while (cur) {
		if (ancestorTypes.has(cur.type)) return true;
		if (stopTypes.has(cur.type)) return false;
		cur = cur.parent;
	}
	return false;
}

function extractOutlineFromTree(
	langId: TreeSitterTargetLang,
	root: Node,
): OutlineItem[] {
	const items: OutlineItem[] = [];
	let seq = 0;

	const pushItem = (
		nameNode: Node | null,
		kind: OutlineItemKind,
		depth: number,
	) => {
		if (!nameNode) return;
		const name = nameNode.text.trim();
		if (!name) return;
		seq += 1;
		items.push({
			id: `${langId}-${seq}`,
			name,
			kind,
			depth,
			offset: nameNode.startIndex,
			line: nameNode.startPosition.row + 1,
		});
	};

	if (langId === "typescript") {
		const visitTs = (node: Node, memberDepth: number) => {
			switch (node.type) {
				case "interface_declaration":
					pushItem(node.childForFieldName("name"), "interface", 0);
					for (const c of node.namedChildren) visitTs(c, 1);
					return;
				case "type_alias_declaration":
					pushItem(node.childForFieldName("name"), "interface", 0);
					return;
				case "class_declaration":
					pushItem(node.childForFieldName("name"), "class", 0);
					for (const c of node.namedChildren) visitTs(c, 1);
					return;
				case "property_signature":
				case "public_field_definition":
					pushItem(
						node.childForFieldName("name"),
						"property",
						Math.max(1, memberDepth),
					);
					return;
				case "method_signature":
				case "method_definition":
					pushItem(
						node.childForFieldName("name"),
						"method",
						Math.max(1, memberDepth),
					);
					return;
				case "function_declaration": {
					const isTop =
						node.parent?.type === "program" ||
						node.parent?.type === "export_statement";
					pushItem(
						node.childForFieldName("name"),
						"function",
						isTop ? 0 : memberDepth,
					);
					return;
				}
				case "lexical_declaration":
				case "variable_declaration": {
					const isTop =
						node.parent?.type === "program" ||
						node.parent?.type === "export_statement";
					if (isTop) {
						for (const decl of node.namedChildren) {
							if (decl.type === "variable_declarator") {
								pushItem(decl.childForFieldName("name"), "variable", 0);
							}
						}
					}
					return;
				}
				default:
					for (const c of node.namedChildren) visitTs(c, memberDepth);
			}
		};
		visitTs(root, 0);
		return items;
	}

	if (langId === "python") {
		const visitPy = (
			node: Node,
			insideClass: boolean,
			insideFunc: boolean,
		) => {
			switch (node.type) {
				case "class_definition": {
					pushItem(node.childForFieldName("name"), "class", 0);
					const body = node.childForFieldName("body");
					if (body) {
						for (const c of body.namedChildren) visitPy(c, true, false);
					}
					return;
				}
				case "function_definition": {
					const nameNode = node.childForFieldName("name");
					pushItem(
						nameNode,
						insideClass ? "method" : "function",
						insideClass ? 1 : 0,
					);
					const body = node.childForFieldName("body");
					if (body) {
						for (const c of body.namedChildren) visitPy(c, insideClass, true);
					}
					return;
				}
				case "assignment": {
					if (!insideFunc) {
						const left = node.childForFieldName("left");
						if (left?.type === "identifier") {
							pushItem(
								left,
								insideClass ? "property" : "variable",
								insideClass ? 1 : 0,
							);
						}
					}
					return;
				}
				default:
					for (const c of node.namedChildren)
						visitPy(c, insideClass, insideFunc);
			}
		};
		visitPy(root, false, false);
		return items;
	}

	if (langId === "go") {
		const visitGo = (node: Node) => {
			switch (node.type) {
				case "type_spec": {
					const nameNode = node.childForFieldName("name");
					const typeNode = node.childForFieldName("type");
					const kind: OutlineItemKind =
						typeNode?.type === "interface_type" ? "interface" : "struct";
					pushItem(nameNode, kind, 0);
					if (typeNode) visitGo(typeNode);
					return;
				}
				case "field_declaration": {
					const inStruct = hasDirectAncestor(
						node,
						new Set(["struct_type"]),
						new Set(["function_declaration", "method_declaration"]),
					);
					if (inStruct) {
						for (const c of node.namedChildren) {
							if (c.type === "field_identifier") {
								pushItem(c, "property", 1);
							}
						}
					}
					return;
				}
				case "method_declaration":
					pushItem(node.childForFieldName("name"), "method", 0);
					return;
				case "function_declaration":
					pushItem(node.childForFieldName("name"), "function", 0);
					return;
				case "var_spec":
				case "const_spec": {
					const isTop = node.parent?.parent?.type === "source_file";
					if (isTop) {
						pushItem(node.childForFieldName("name"), "variable", 0);
					}
					return;
				}
				default:
					for (const c of node.namedChildren) visitGo(c);
			}
		};
		visitGo(root);
		return items;
	}

	if (langId === "markdown") {
		const visitMd = (node: Node) => {
			if (node.type === "atx_heading") {
				const marker = node.namedChildren.find((c) =>
					c.type.startsWith("atx_h"),
				);
				const content = node.namedChildren.find(
					(c) => c.type === "heading_content",
				);
				const level = marker ? Number(marker.type.replace(/\D/g, "")) || 1 : 1;
				pushItem(
					content ?? node,
					"heading",
					Math.min(2, Math.max(0, level - 1)),
				);
				return;
			}
			if (node.type === "fenced_code_block") return;
			for (const c of node.namedChildren) visitMd(c);
		};
		visitMd(root);
		return items;
	}

	return items;
}

export class TreeSitterAnalyzer implements LanguageAnalyzer {
	readonly commentPrefix: string;
	private readonly langId: TreeSitterTargetLang;
	private readonly onAsyncReady?: () => void;

	private source = "";
	private tree: Tree | null = null;
	private injectedTrees: InjectedSubTree[] = [];
	private cachedNonCodeRanges: TextRange[] = [];
	private loadTriggered = false;
	private disposed = false;

	constructor(
		langId: TreeSitterTargetLang,
		commentPrefix: string,
		onAsyncReady?: () => void,
	) {
		this.langId = langId;
		this.commentPrefix = commentPrefix;
		this.onAsyncReady = onAsyncReady;
	}

	revive(): void {
		this.disposed = false;
		if (!this.source || this.tree) return;
		const loaded = loadedLanguages.get(this.langId);
		if (loaded && sharedParser) {
			this.reparseNow();
			this.onAsyncReady?.();
		} else {
			this.loadTriggered = false;
			this.triggerAsyncLoad();
		}
	}

	private clearTrees(): void {
		if (this.tree) {
			this.tree.delete();
			this.tree = null;
		}
		for (const sub of this.injectedTrees) {
			sub.tree.delete();
		}
		this.injectedTrees = [];
		this.cachedNonCodeRanges = [];
	}

	private triggerAsyncLoad(): void {
		if (this.loadTriggered || this.disposed) return;
		this.loadTriggered = true;

		const tasks: Promise<unknown>[] = [loadTreeSitterLanguage(this.langId)];
		if (this.langId === "markdown") {
			tasks.push(
				loadTreeSitterLanguage("markdown_inline"),
				loadTreeSitterLanguage("typescript"),
				loadTreeSitterLanguage("bash"),
			);
		}

		void Promise.allSettled(tasks).then(() => {
			if (this.disposed) return;
			this.reparseNow();
			this.onAsyncReady?.();
		});
	}

	private reparseNow(): void {
		this.clearTrees();
		const loaded = loadedLanguages.get(this.langId);
		if (!loaded || !sharedParser) {
			this.triggerAsyncLoad();
			return;
		}

		sharedParser.setLanguage(loaded.language);
		const parsed = sharedParser.parse(this.source);
		if (!parsed) return;
		this.tree = parsed;

		if (this.langId === "markdown") {
			this.parseMarkdownInjections();
		} else {
			collectNonCodeRanges(parsed.rootNode, this.cachedNonCodeRanges);
		}
	}

	private parseMarkdownInjections(): void {
		if (!sharedParser || !this.tree) return;

		const inlineNodes: Node[] = [];
		const fenceGroups = new Map<SupportedTreeSitterLangId, Node[]>();

		const walk = (node: Node) => {
			if (
				(node.type === "inline" || node.type === "pipe_table_cell") &&
				node.endIndex > node.startIndex
			) {
				inlineNodes.push(node);
			} else if (node.type === "fenced_code_block") {
				const info = node.namedChildren.find((c) => c.type === "info_string");
				const langNode = info?.namedChildren.find((c) => c.type === "language");
				const content = node.namedChildren.find(
					(c) => c.type === "code_fence_content",
				);
				if (langNode && content && content.endIndex > content.startIndex) {
					const targetId = resolveFenceLanguageId(langNode.text);
					if (targetId) {
						const list = fenceGroups.get(targetId) ?? [];
						list.push(content);
						fenceGroups.set(targetId, list);
					}
				}
			}
			for (let i = 0; i < node.childCount; i += 1) {
				const c = node.child(i);
				if (c) walk(c);
			}
		};
		walk(this.tree.rootNode);

		if (inlineNodes.length > 0) {
			const inlineLang = loadedLanguages.get("markdown_inline");
			if (inlineLang) {
				sharedParser.setLanguage(inlineLang.language);
				const ranges = inlineNodes.map((n) => ({
					startPosition: n.startPosition,
					endPosition: n.endPosition,
					startIndex: n.startIndex,
					endIndex: n.endIndex,
				}));
				const subTree = sharedParser.parse(this.source, null, {
					includedRanges: ranges,
				});
				if (subTree) {
					this.injectedTrees.push({ langId: "markdown_inline", tree: subTree });
				}
			} else {
				void loadTreeSitterLanguage("markdown_inline").then(() => {
					if (!this.disposed) {
						this.reparseNow();
						this.onAsyncReady?.();
					}
				});
			}
		}

		for (const [subLangId, nodes] of fenceGroups) {
			const subLang = loadedLanguages.get(subLangId);
			if (!subLang) {
				void loadTreeSitterLanguage(subLangId).then(() => {
					if (!this.disposed) {
						this.reparseNow();
						this.onAsyncReady?.();
					}
				});
				continue;
			}
			sharedParser.setLanguage(subLang.language);
			for (const contentNode of nodes) {
				const subTree = sharedParser.parse(this.source, null, {
					includedRanges: [
						{
							startPosition: contentNode.startPosition,
							endPosition: contentNode.endPosition,
							startIndex: contentNode.startIndex,
							endIndex: contentNode.endIndex,
						},
					],
				});
				if (subTree) {
					this.injectedTrees.push({ langId: subLangId, tree: subTree });
					collectNonCodeRanges(subTree.rootNode, this.cachedNonCodeRanges);
				}
			}
		}
	}

	parse(text: string): void {
		if (text === this.source && this.tree) return;
		this.source = text;
		this.reparseNow();
	}

	currentNodeType(selection: SelectionRange): string {
		if (!this.tree) return "loading_wasm";
		const ordered = toOrderedRange(selection, this.source.length);

		for (let i = this.injectedTrees.length - 1; i >= 0; i -= 1) {
			const sub = this.injectedTrees[i];
			const leaf = sub.tree.rootNode.descendantForIndex(
				ordered.start,
				ordered.end,
			);
			if (
				leaf &&
				leaf.type !== "inline" &&
				leaf.type !== "program" &&
				leaf.type !== "module" &&
				leaf.type !== "source_file"
			) {
				return leaf.type;
			}
		}

		const node = this.tree.rootNode.descendantForIndex(
			ordered.start,
			ordered.end,
		);
		return node ? node.type : this.tree.rootNode.type;
	}

	highlightSpans(): HighlightSpan[] {
		if (!this.tree) return [];
		const mainLoaded = loadedLanguages.get(this.langId);
		if (!mainLoaded) return [];

		const raw: WeightedHighlightSpan[] = [];
		let orderSeq = 1;

		const mainCaps = mainLoaded.highlightQuery.captures(this.tree.rootNode);
		for (const cap of mainCaps) {
			const category = mapCaptureToCategory(cap.name);
			if (!category) continue;
			raw.push({
				start: cap.node.startIndex,
				end: cap.node.endIndex,
				category,
				order: orderSeq,
			});
			orderSeq += 1;
		}

		orderSeq += 1000;
		for (const sub of this.injectedTrees) {
			const subLoaded = loadedLanguages.get(sub.langId);
			if (!subLoaded) continue;
			const subCaps = subLoaded.highlightQuery.captures(sub.tree.rootNode);
			for (const cap of subCaps) {
				const category = mapCaptureToCategory(cap.name);
				if (!category) continue;
				raw.push({
					start: cap.node.startIndex,
					end: cap.node.endIndex,
					category,
					order: orderSeq,
				});
				orderSeq += 1;
			}
		}

		if (this.langId === "markdown") {
			const visitExtra = (node: Node) => {
				if (
					node.type === "html_block" &&
					node.text.trimStart().startsWith("<!--")
				) {
					raw.push({
						start: node.startIndex,
						end: node.endIndex,
						category: "comment",
						order: orderSeq,
					});
					orderSeq += 1;
					return;
				}
				if (node.type === "pipe_table_delimiter_row") {
					raw.push({
						start: node.startIndex,
						end: node.endIndex,
						category: "operator",
						order: orderSeq,
					});
					orderSeq += 1;
					return;
				}
				if (
					(node.type === "pipe_table_header" ||
						node.type === "pipe_table_row") &&
					node.childCount > 0
				) {
					for (let i = 0; i < node.childCount; i += 1) {
						const c = node.child(i);
						if (c && c.text === "|") {
							raw.push({
								start: c.startIndex,
								end: c.endIndex,
								category: "operator",
								order: orderSeq,
							});
							orderSeq += 1;
						}
					}
				}
				for (let i = 0; i < node.childCount; i += 1) {
					const c = node.child(i);
					if (c) visitExtra(c);
				}
			};
			visitExtra(this.tree.rootNode);
		}

		return flattenWeightedSpans(raw);
	}

	expandedRange(selection: SelectionRange): SelectionRange {
		const ordered = toOrderedRange(selection, this.source.length);
		const candidates: TextRange[] = [];

		if (ordered.start === ordered.end) {
			const word = wordRangeAt(ordered.start, this.source);
			if (word) candidates.push(word);
		}

		const addNodeChain = (rootNode: Node) => {
			let cur: Node | null = rootNode.descendantForIndex(
				ordered.start,
				ordered.end,
			);
			while (cur) {
				if (
					cur.endIndex > cur.startIndex &&
					!isStandalonePunctuationToken(cur.isNamed, cur.text)
				) {
					candidates.push({ start: cur.startIndex, end: cur.endIndex });
					const first = cur.firstChild;
					const last = cur.lastChild;
					if (
						first &&
						last &&
						first !== last &&
						DELIMITER_PAIRS.has(`${first.text}${last.text}`) &&
						last.startIndex > first.endIndex
					) {
						candidates.push({ start: first.endIndex, end: last.startIndex });
					}
				}
				cur = cur.parent;
			}
		};

		for (const sub of this.injectedTrees) {
			addNodeChain(sub.tree.rootNode);
		}
		if (this.tree) {
			addNodeChain(this.tree.rootNode);
		}

		candidates.push(
			...collectBracketPairRanges(this.source, this.cachedNonCodeRanges),
		);

		const bounds = computeLineBounds(this.source);
		const { line } = lineAndColumn(ordered.start, this.source);
		if (bounds[line] && !doesLineCrossAnyScope(bounds[line], candidates)) {
			candidates.push(bounds[line]);
		}
		if (this.source.length > 0) {
			candidates.push({ start: 0, end: this.source.length });
		}

		return pickExpandedCandidate(selection, candidates, this.source.length);
	}

	enclosingOpenBracketLocation(offset: number): number | null {
		return findEnclosingOpenBracket(
			offset,
			this.source,
			this.cachedNonCodeRanges,
		);
	}

	matchingBracket(offset: number): BracketMatchInfo | null {
		return findMatchingBracketInSource(
			offset,
			this.source,
			this.cachedNonCodeRanges,
		);
	}

	outlineItems(): OutlineItem[] {
		if (!this.tree) return [];
		return extractOutlineFromTree(this.langId, this.tree.rootNode);
	}

	dispose(): void {
		this.disposed = true;
		this.clearTrees();
	}
}

export function createTreeSitterLanguagePlugins(): LanguagePlugin[] {
	return [
		{
			id: "typescript",
			label: "TypeScript",
			fileName: "taskFormatter.ts",
			sample: TYPESCRIPT_CODE_SAMPLE,
			capabilities: ["ast", "comment", "outline"],
			createAnalyzer: (onAsyncReady) =>
				new TreeSitterAnalyzer("typescript", "//", onAsyncReady),
		},
		{
			id: "python",
			label: "Python",
			fileName: "task_formatter.py",
			sample: PYTHON_CODE_SAMPLE,
			capabilities: ["ast", "comment", "outline"],
			createAnalyzer: (onAsyncReady) =>
				new TreeSitterAnalyzer("python", "#", onAsyncReady),
		},
		{
			id: "go",
			label: "Go",
			fileName: "task_formatter.go",
			sample: GO_CODE_SAMPLE,
			capabilities: ["ast", "comment", "outline"],
			createAnalyzer: (onAsyncReady) =>
				new TreeSitterAnalyzer("go", "//", onAsyncReady),
		},
		{
			id: "markdown",
			label: "Markdown",
			fileName: "guide.md",
			sample: MARKDOWN_SAMPLE,
			capabilities: ["ast", "comment", "outline"],
			createAnalyzer: (onAsyncReady) =>
				new TreeSitterAnalyzer("markdown", "//", onAsyncReady),
		},
	];
}

export function createPrettierFormatterPlugin(): DocumentFormatterPlugin {
	return {
		id: "prettier-standalone",
		title: "Prettier",
		supports(mode: string): boolean {
			return mode === "typescript" || mode === "markdown";
		},
		async format(text: string, selections: SelectionRange[], mode: string) {
			const parser = mode === "markdown" ? "markdown" : "typescript";
			const norm = normalizeSelections(selections, text.length);
			const primary = norm[0] ?? collapsed(0);

			const plugins =
				parser === "typescript"
					? [typescriptPlugin, estreePlugin]
					: [markdownPlugin];

			const result = await prettier.formatWithCursor(text, {
				cursorOffset: primary.active,
				parser,
				plugins,
				semi: false,
				singleQuote: true,
				printWidth: 100,
			});

			const formatted = result.formatted;
			const clampedCursor = Math.max(
				0,
				Math.min(result.cursorOffset, formatted.length),
			);
			return {
				text: formatted,
				selections: [collapsed(clampedCursor)],
				formatterTitle: `Prettier (${parser})`,
			};
		},
	};
}
