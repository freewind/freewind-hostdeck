import { common, createLowlight } from "lowlight";
import {
	collectBracketPairRanges,
	doesLineCrossAnyScope,
	findEnclosingOpenBracket,
	findMatchingBracketInSource,
	pickExpandedCandidate,
	trimTrailingWhitespaceAndBlanks,
} from "./idea-editor-ast";
import {
	computeLineBounds,
	lineAndColumn,
	toOrderedRange,
	wordRangeAt,
} from "./idea-editor-engine";
import type {
	BracketMatchInfo,
	EditorCapability,
	EditorPluginOptions,
	EditorPluginRegistry,
	FormatExecutionResult,
	HighlightSpan,
	LanguageAnalyzer,
	LanguagePlugin,
	OutlineItem,
	SelectionRange,
	SyntaxTokenCategory,
	TextRange,
} from "./idea-editor-types";

export const TYPESCRIPT_CODE_SAMPLE = `// 示例：包含 (注释里的假括号) 与嵌套结构，用于测试 AST 与括号跳转
export interface TaskItem {
  id: number
  title: string
  tags: string[]
}

export class TaskFormatter {
  private readonly prefix: string

  constructor(prefix: string) {
    this.prefix = prefix
  }

  formatItem(item: TaskItem): string {
    const cleanTitle = item.title.trim()
    // 字符串中的 "[测试]" 不应干扰外层括号匹配
    return \`[\${this.prefix}] \${cleanTitle} (\${item.tags.length})\`
  }

  renderAll(items: TaskItem[]): string[] {
    const activeItems = items.filter((item) => {
      return item.title.length > 0 && item.tags.length > 0
    })

    return activeItems.map((item) => this.formatItem(item))
  }
}

const sampleItems: TaskItem[] = [
  { id: 1, title: "实现 AST 扩大选区", tags: ["ast", "select"] },
  { id: 2, title: "支持 IDEA 可逆多光标", tags: ["cursor", "keymap"] },
  { id: 3, title: "高亮全部匹配标识符", tags: ["highlight", "search"] },
]

const formatter = new TaskFormatter("IDEA")
for (const line of formatter.renderAll(sampleItems)) {
  console.log(line)
}
`;

export const PYTHON_CODE_SAMPLE = `# 示例：包含 (注释里的假括号) 与缩进块，演示 Python 大纲与编辑操作
from dataclasses import dataclass


@dataclass
class TaskItem:
    id: int
    title: str
    tags: list[str]


class TaskFormatter:
    prefix: str

    def __init__(self, prefix: string) -> None:
        self.prefix = prefix

    def format_item(self, item: TaskItem) -> str:
        clean_title = item.title.strip()
        # 字符串中的 "[测试]" 不应干扰括号匹配
        return f"[{self.prefix}] {clean_title} ({len(item.tags)})"

    def render_all(self, items: list[TaskItem]) -> list[str]:
        active = [item for item in items if item.title and item.tags]
        return [self.format_item(item) for item in active]


sample_items = [
    TaskItem(1, "实现 Python 语法高亮", ["python", "outline"]),
    TaskItem(2, "支持 IDEA 可逆多光标", ["cursor", "keymap"]),
    TaskItem(3, "演示字段上下快速跳转", ["ctrl-up", "ctrl-down"]),
]

formatter = TaskFormatter("IDEA")
for text in formatter.render_all(sample_items):
    print(text)
`;

export const GO_CODE_SAMPLE = `// 示例：包含 (注释里的假括号) 与结构体，演示 Go 大纲与字段跳转
package main

import (
\t"fmt"
\t"strings"
)

type TaskItem struct {
\tID    int
\tTitle string
\tTags  []string
}

type TaskFormatter struct {
\tprefix string
}

func (f *TaskFormatter) FormatItem(item TaskItem) string {
\tcleanTitle := strings.TrimSpace(item.Title)
\t// 字符串中的 "[测试]" 不应干扰括号匹配
\treturn fmt.Sprintf("[%s] %s (%d)", f.prefix, cleanTitle, len(item.Tags))
}

func (f *TaskFormatter) RenderAll(items []TaskItem) []string {
\tresult := make([]string, 0, len(items))
\tfor _, item := range items {
\t\tif item.Title != "" && len(item.Tags) > 0 {
\t\t\tresult = append(result, f.FormatItem(item))
\t\t}
\t}
\treturn result
}

var sampleItems = []TaskItem{
\t{ID: 1, Title: "实现 Go 结构体大纲", Tags: []string{"go", "struct"}},
\t{ID: 2, Title: "支持 Ctrl+上下跳字段", Tags: []string{"outline", "jump"}},
}

func main() {
\tformatter := &TaskFormatter{prefix: "IDEA"}
\tfor _, line := range formatter.RenderAll(sampleItems) {
\t\tfmt.Println(line)
\t}
}
`;

export const MARKDOWN_SAMPLE = `# IDEA 风格编辑器 Markdown 语法全览

这份文档全面展示常见 **Markdown** 与 **GFM（GitHub Flavored Markdown）** 语法结构，
同时可直接体验 \`⌘F12\` 大纲层级、\`⌃↑/⌃↓\` 标题跳转与 \`⌘E\` 章节级扩选。

## 1. 行内文本样式与链接

- **加粗重点**、*斜体强调*、***粗斜体组合*** 与 ~~已废弃写法~~
- 行内代码片段：\`normalizeSelections(selections, text.length)\`
- 普通链接：[Freewind Demos](https://github.com/freewind-demos) 与自动网址 https://example.com/docs

## 2. 列表、缩进与任务清单

1. 光标导航与选区扩展
   1. 按 \`⌘←\` 在缩进处触发 Smart Home
   2. 按 \`⌘[\` / \`⌘]\` 在 \`[链接文本](地址)\` 与代码块括号间跳转
2. 当前迭代任务清单
   - [x] 支持 \`TypeScript\` / \`Python\` / \`Go\` 多语言大纲
   - [x] 支持 \`⌘G\` 跳转到指定行与大纲弹窗

## 3. 围栏代码块（语法高亮不参与标题大纲）

\`\`\`ts
// 代码块内部包含 # 号不应被误识别成 Markdown 大纲标题
interface MarkdownPreviewConfig {
  showLineNumbers: boolean
  tabSize: number
}

const config: MarkdownPreviewConfig = { showLineNumbers: true, tabSize: 2 }
\`\`\`

### 4. 小结

把光标停在本段任意位置连按 \`⌘E\`，会依次选中「单词 → 行 → 段落 → 全文」。
`;

export const PLAIN_TEXT_SAMPLE = `今天下午和产品、客户端同学一起过了一遍编辑器需求（记录时间：2026-12-07）。
先说结论：普通文本场景下虽然没有编程语言的语法树，但行操作、多光标和括号配对依然很好用。

先试一下第一类操作：Smart Home 与选区跳转。
    这一行前面刻意留了四个空格缩进，按 Cmd+Left 会先停在“这一行”的“这”字前，再按一次才回到第 0 列。
    在句子中间按 Opt+Left 或 Opt+Right 可以按中英文词边界跳转，按住 Shift 就会同步拉出选区。

再试一下第二类操作：多光标批量改写与复制删行。
待办事项一：整理快捷键默认键位（优先保证快捷键手感一致）
待办事项二：补充大纲弹窗显示与 Ctrl+Up / Ctrl+Down 字段跳转
待办事项三：核对普通文本与 TypeScript / Python / Go 的切换逻辑

你可以选中上面某个“待办事项”，然后连按“多光标选中下一个”或“选中全部匹配”，
也可以把光标放到“待办事项”前面，按列扩出三行光标同时修改前缀，按错多加一行时随时用向上键收回。
`;

export class PlainTextAnalyzer implements LanguageAnalyzer {
	readonly commentPrefix = "//";
	private source = "";

	parse(text: string): void {
		this.source = text;
	}

	currentNodeType(selection: SelectionRange): string {
		const ordered = toOrderedRange(selection, this.source.length);
		return ordered.end > ordered.start ? "selection" : "plain_text";
	}

	highlightSpans(): HighlightSpan[] {
		return [];
	}

	expandedRange(selection: SelectionRange): SelectionRange {
		const ordered = toOrderedRange(selection, this.source.length);
		const candidates: TextRange[] = [];
		if (ordered.start === ordered.end) {
			const word = wordRangeAt(ordered.start, this.source);
			if (word) candidates.push(word);
		}

		candidates.push(...collectBracketPairRanges(this.source, []));

		const lines = this.source.split("\n");
		const bounds = computeLineBounds(this.source);
		const { line } = lineAndColumn(ordered.start, this.source);
		if (bounds[line]) {
			if (!doesLineCrossAnyScope(bounds[line], candidates)) {
				candidates.push(bounds[line]);
			}
			if (lines[line].trim().length > 0) {
				let pStart = line;
				while (pStart > 0 && lines[pStart - 1].trim().length > 0) pStart -= 1;
				let pEnd = line;
				while (pEnd < lines.length - 1 && lines[pEnd + 1].trim().length > 0)
					pEnd += 1;
				candidates.push({ start: bounds[pStart].start, end: bounds[pEnd].end });
			}
		}

		if (this.source.length > 0) {
			candidates.push({ start: 0, end: this.source.length });
		}
		return pickExpandedCandidate(selection, candidates, this.source.length);
	}

	enclosingOpenBracketLocation(offset: number): number | null {
		return findEnclosingOpenBracket(offset, this.source, []);
	}

	matchingBracket(offset: number): BracketMatchInfo | null {
		return findMatchingBracketInSource(offset, this.source, []);
	}

	outlineItems(): OutlineItem[] {
		return [];
	}
}

export function createPlainTextPlugin(): LanguagePlugin {
	return {
		id: "text",
		label: "纯文本",
		fileName: "notes.txt",
		sample: PLAIN_TEXT_SAMPLE,
		capabilities: [],
		createAnalyzer: () => new PlainTextAnalyzer(),
	};
}

const lowlight = createLowlight(common);

interface HastNode {
	type?: string;
	value?: string;
	properties?: { className?: unknown };
	children?: HastNode[];
}

function mapHljsClassToCategory(raw: unknown): SyntaxTokenCategory | undefined {
	const list =
		typeof raw === "string"
			? raw.split(/\s+/)
			: Array.isArray(raw)
				? raw.filter((x): x is string => typeof x === "string")
				: [];
	for (const cls of list) {
		if (cls === "hljs-comment" || cls === "hljs-quote" || cls === "hljs-doctag")
			return "comment";
		if (
			cls === "hljs-string" ||
			cls === "hljs-regexp" ||
			cls === "hljs-symbol"
		)
			return "string";
		if (cls === "hljs-keyword" || cls === "hljs-selector-tag") return "keyword";
		if (cls === "hljs-type" || cls === "hljs-built_in") return "type";
		if (cls === "hljs-title" || cls === "hljs-function" || cls === "function_")
			return "function";
		if (cls === "hljs-number" || cls === "hljs-literal") return "number";
		if (
			cls === "hljs-property" ||
			cls === "hljs-attr" ||
			cls === "hljs-params" ||
			cls === "hljs-variable"
		)
			return "property";
	}
	return undefined;
}

/** 零 WASM 依赖的轻量语法分析器：使用 lowlight 着色 + 括号/词段扩选 + 轻量结构大纲。 */
export class LightweightCodeAnalyzer implements LanguageAnalyzer {
	readonly commentPrefix: string;
	private readonly langId: string;
	private source = "";
	private cachedSpans: HighlightSpan[] = [];

	constructor(langId: string, commentPrefix = "//") {
		this.langId = langId;
		this.commentPrefix = commentPrefix;
	}

	parse(text: string): void {
		if (text === this.source && this.cachedSpans.length > 0) return;
		this.source = text;
		if (!text) {
			this.cachedSpans = [];
			return;
		}
		try {
			const tree = lowlight.highlight(this.langId, text) as {
				children?: HastNode[];
			};
			const spans: HighlightSpan[] = [];
			let offset = 0;
			const walk = (
				node: HastNode,
				inherited: SyntaxTokenCategory | undefined,
			) => {
				if (node.type === "text") {
					const val = node.value ?? "";
					if (val.length > 0) {
						if (inherited) {
							spans.push({
								start: offset,
								end: offset + val.length,
								category: inherited,
							});
						}
						offset += val.length;
					}
					return;
				}
				const nextCat =
					mapHljsClassToCategory(node.properties?.className) ?? inherited;
				for (const child of node.children ?? []) {
					walk(child, nextCat);
				}
			};
			for (const child of tree.children ?? []) {
				walk(child, undefined);
			}
			this.cachedSpans = offset === text.length ? spans : [];
		} catch {
			this.cachedSpans = [];
		}
	}

	currentNodeType(selection: SelectionRange): string {
		const ordered = toOrderedRange(selection, this.source.length);
		if (ordered.end > ordered.start) return "selection";
		const hit = this.cachedSpans.find(
			(s) => ordered.start >= s.start && ordered.start < s.end,
		);
		return hit ? hit.category : "identifier";
	}

	highlightSpans(): HighlightSpan[] {
		return this.cachedSpans;
	}

	expandedRange(selection: SelectionRange): SelectionRange {
		const ordered = toOrderedRange(selection, this.source.length);
		const candidates: TextRange[] = [];
		if (ordered.start === ordered.end) {
			const word = wordRangeAt(ordered.start, this.source);
			if (word) candidates.push(word);
		}
		const nonCode = this.nonCodeRanges();
		candidates.push(...collectBracketPairRanges(this.source, nonCode));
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

	private nonCodeRanges(): TextRange[] {
		return this.cachedSpans
			.filter((s) => s.category === "comment" || s.category === "string")
			.map((s) => ({ start: s.start, end: s.end }));
	}

	enclosingOpenBracketLocation(offset: number): number | null {
		return findEnclosingOpenBracket(offset, this.source, this.nonCodeRanges());
	}

	matchingBracket(offset: number): BracketMatchInfo | null {
		return findMatchingBracketInSource(
			offset,
			this.source,
			this.nonCodeRanges(),
		);
	}

	outlineItems(): OutlineItem[] {
		if (this.langId !== "typescript" && this.langId !== "javascript") {
			return [];
		}
		const items: OutlineItem[] = [];
		const lines = this.source.split("\n");
		const bounds = computeLineBounds(this.source);
		let seq = 0;

		lines.forEach((line, idx) => {
			const iface = /^\s*(?:export\s+)?(?:interface|type)\s+(\w+)/.exec(line);
			if (iface) {
				seq += 1;
				items.push({
					id: `lite-${seq}`,
					name: iface[1],
					kind: "interface",
					depth: 0,
					offset: bounds[idx].start + line.indexOf(iface[1]),
					line: idx + 1,
				});
				return;
			}
			const cls = /^\s*(?:export\s+)?class\s+(\w+)/.exec(line);
			if (cls) {
				seq += 1;
				items.push({
					id: `lite-${seq}`,
					name: cls[1],
					kind: "class",
					depth: 0,
					offset: bounds[idx].start + line.indexOf(cls[1]),
					line: idx + 1,
				});
				return;
			}
			const fn = /^\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)/.exec(line);
			if (fn) {
				seq += 1;
				items.push({
					id: `lite-${seq}`,
					name: fn[1],
					kind: "function",
					depth: 0,
					offset: bounds[idx].start + line.indexOf(fn[1]),
					line: idx + 1,
				});
			}
		});

		return items;
	}
}

export function createLightweightTypeScriptPlugin(): LanguagePlugin {
	return {
		id: "typescript",
		label: "TypeScript (轻量)",
		fileName: "taskFormatter.ts",
		sample: TYPESCRIPT_CODE_SAMPLE,
		capabilities: ["comment", "outline"],
		createAnalyzer: () => new LightweightCodeAnalyzer("typescript", "//"),
	};
}

export function createEditorPluginRegistry(
	options: EditorPluginOptions = {},
): EditorPluginRegistry {
	const plainTextPlugin = createPlainTextPlugin();
	const externalLanguages = (options.languages ?? []).filter(
		(lang) => lang.id !== plainTextPlugin.id,
	);
	const languages: LanguagePlugin[] = [...externalLanguages, plainTextPlugin];
	const languageMap = new Map<string, LanguagePlugin>(
		languages.map((l) => [l.id, l]),
	);
	const formatters = options.formatters ?? [];

	const getLanguage = (mode: string): LanguagePlugin => {
		return languageMap.get(mode) ?? plainTextPlugin;
	};

	const getCapabilities = (mode: string): ReadonlySet<EditorCapability> => {
		const caps = new Set<EditorCapability>(getLanguage(mode).capabilities);
		if (formatters.some((fmt) => fmt.supports(mode))) {
			caps.add("format");
		}
		return caps;
	};

	const createAnalyzer = (
		mode: string,
		onAsyncReady?: () => void,
	): LanguageAnalyzer => {
		const plugin = languageMap.get(mode);
		return plugin ? plugin.createAnalyzer(onAsyncReady) : new PlainTextAnalyzer();
	};

	const formatDocument = async (
		mode: string,
		text: string,
		selections: SelectionRange[],
	): Promise<FormatExecutionResult> => {
		const matched = formatters.find((fmt) => fmt.supports(mode));
		if (matched) {
			return matched.format(text, selections, mode);
		}
		const fallback = trimTrailingWhitespaceAndBlanks(
			text,
			selections,
			mode === "python" ? 2 : 1,
		);
		return {
			...fallback,
			formatterTitle:
				formatters.length > 0 ? "清理行尾空白（该语言无格式化插件）" : "清理行尾空白",
		};
	};

	return {
		languages,
		defaultMode: languages[0]?.id ?? plainTextPlugin.id,
		getLanguage,
		getCapabilities,
		createAnalyzer,
		formatDocument,
	};
}
