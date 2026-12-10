import type React from "react";
import type { KeyBinding, KeyModifier } from "./shortcut-recorder";

export interface TextRange {
	start: number;
	end: number;
}

export interface SelectionRange {
	anchor: number;
	active: number;
}

export type CaretDirection = "up" | "down";

export type HorizontalDirection = "left" | "right";

export interface ColumnCaretAnchor {
	anchorLine: number;
	headLine: number;
	targetX: number;
}

export interface TextEditResult {
	text: string;
	selections: SelectionRange[];
}

export type SyntaxTokenCategory =
	| "comment"
	| "string"
	| "keyword"
	| "type"
	| "function"
	| "number"
	| "property"
	| "operator";

export interface HighlightSpan {
	start: number;
	end: number;
	category: SyntaxTokenCategory;
}

export interface BracketMatchInfo {
	openLocation: number;
	closeLocation: number;
	targetLocation: number;
}

export type EditorCommandGroup =
	| "通用按键"
	| "光标与词导航"
	| "行编辑"
	| "多光标"
	| "AST 与括号"
	| "查找与替换";

export const COMMAND_GROUPS: EditorCommandGroup[] = [
	"光标与词导航",
	"行编辑",
	"多光标",
	"AST 与括号",
	"查找与替换",
];

export type LanguageMode = string;

export type OutlineItemKind =
	| "interface"
	| "class"
	| "struct"
	| "function"
	| "method"
	| "property"
	| "variable"
	| "heading";

export interface OutlineItem {
	id: string;
	name: string;
	kind: OutlineItemKind;
	depth: number;
	offset: number;
	line: number;
}

export type EditorCommandId =
	| "moveToLineStart"
	| "moveToLineEnd"
	| "moveToFileStart"
	| "moveToFileEnd"
	| "moveWordLeft"
	| "moveWordRight"
	| "gotoLine"
	| "deleteLine"
	| "duplicateLine"
	| "splitLine"
	| "joinLines"
	| "insertLineBelow"
	| "insertLineAbove"
	| "moveLineUp"
	| "moveLineDown"
	| "toggleLineComment"
	| "formatCode"
	| "cloneCaretBelow"
	| "cloneCaretAbove"
	| "selectNextOccurrence"
	| "unselectOccurrence"
	| "selectAllOccurrences"
	| "collapseToSingleCursor"
	| "expandSelection"
	| "shrinkSelection"
	| "jumpToEnclosingOpenBracket"
	| "jumpToInnerBracket"
	| "jumpToMatchingBracket"
	| "showOutline"
	| "prevOutlineItem"
	| "nextOutlineItem"
	| "openFind"
	| "openReplace";

export type EditorCapability = "ast" | "comment" | "outline" | "format";

export interface EditorCommandMeta {
	id: EditorCommandId;
	group: EditorCommandGroup;
	title: string;
	plainTitle?: string;
	requiredCapability?: EditorCapability;
	/** 该命令是否会修改文本内容（只读模式下自动禁用）。 */
	mutatesText?: boolean;
}

export type KeymapMap = Partial<Record<EditorCommandId, KeyBinding>>;

export interface KeymapConfig {
	bindings: KeymapMap;
	selectionModifier: KeyModifier | null;
}

export interface MatchedCommand {
	commandId: EditorCommandId;
	extendSelection: boolean;
}

export interface EditorSnapshot {
	text: string;
	selections: SelectionRange[];
}

export interface LanguageAnalyzer {
	readonly commentPrefix: string;
	parse(text: string): void;
	currentNodeType(selection: SelectionRange): string;
	highlightSpans(): HighlightSpan[];
	expandedRange(selection: SelectionRange): SelectionRange;
	enclosingOpenBracketLocation(offset: number): number | null;
	matchingBracket(offset: number): BracketMatchInfo | null;
	outlineItems(): OutlineItem[];
	revive?(): void;
	dispose?(): void;
}

export interface FormatExecutionResult extends TextEditResult {
	formatterTitle: string;
}

export interface DocumentFormatterPlugin {
	readonly id: string;
	readonly title: string;
	supports(mode: string): boolean;
	format(
		text: string,
		selections: SelectionRange[],
		mode: string,
	): Promise<FormatExecutionResult>;
}

export interface LanguagePlugin {
	readonly id: string;
	readonly label: string;
	readonly fileName: string;
	readonly sample: string;
	readonly capabilities: readonly EditorCapability[];
	createAnalyzer(onAsyncReady?: () => void): LanguageAnalyzer;
}

export interface EditorPluginOptions {
	languages?: LanguagePlugin[];
	formatters?: DocumentFormatterPlugin[];
}

export interface EditorPluginRegistry {
	readonly languages: LanguagePlugin[];
	readonly defaultMode: string;
	getLanguage(mode: string): LanguagePlugin;
	getCapabilities(mode: string): ReadonlySet<EditorCapability>;
	createAnalyzer(mode: string, onAsyncReady?: () => void): LanguageAnalyzer;
	formatDocument(
		mode: string,
		text: string,
		selections: SelectionRange[],
	): Promise<FormatExecutionResult>;
}

/** 按需开关控制，关闭某项后同时隐藏对应 UI 并停止拦截对应快捷键。 */
export interface IdeaEditorFeatures {
	/** 左侧行号槽，默认 true。 */
	lineNumbers?: boolean;
	/** 语法高亮（语言插件支持时生效），默认 true。 */
	syntaxHighlight?: boolean;
	/** 查找栏（Cmd+F），默认 true。 */
	find?: boolean;
	/** 替换模式（Cmd+R 及查找栏内替换区），默认 true。 */
	replace?: boolean;
	/** 跳转到行（Cmd+G），默认 true。 */
	gotoLine?: boolean;
	/** 文件大纲浮层与大纲上下条目跳转（Cmd+F12 / Ctrl+Up/Down），默认 true。 */
	outline?: boolean;
	/** 多光标能力（列扩展、匹配多选、Alt+Click），默认 true。 */
	multiCursor?: boolean;
	/** 代码格式化命令（Alt+Cmd+L），默认 true。 */
	format?: boolean;
	/** 行注释切换（Cmd+/），默认 true。 */
	comment?: boolean;
	/** 扩缩选区（Cmd+E / Shift+Cmd+E），默认 true。 */
	expandSelection?: boolean;
	/** 括号配对高亮与括号跳转（Cmd+[ / Cmd+] / Shift+Cmd+[），默认 true。 */
	brackets?: boolean;
	/** 同词全文高亮，默认 true。 */
	occurrenceHighlight?: boolean;
	/** 顶部工具栏，默认 true。 */
	toolbar?: boolean;
	/** 底部状态栏，默认 true。 */
	statusBar?: boolean;
	/** 快捷键配置入口（弹窗或侧栏），默认 true。 */
	keymapConfig?: boolean;
	/** Tab / Shift+Tab 缩进与反缩进，默认 true；关闭后交由浏览器焦点跳转。 */
	indent?: boolean;
}

export interface IdeaEditorCommandEvent {
	commandId: EditorCommandId;
	extendSelection: boolean;
	title: string;
}

export type IdeaEditorKeymapLayout = "dialog" | "sidebar" | "none";

export type IdeaEditorPreset = "full" | "minimal";

export interface IdeaEditorHandle {
	focus: (options?: FocusOptions) => void;
	blur: () => void;
	select: () => void;
	setSelectionRange: (start: number, end: number) => void;
	getSelectionRange: () => { start: number; end: number };
	element: HTMLDivElement | null;
	textarea: HTMLTextAreaElement | null;
}

export interface IdeaEditorProps {
	ref?: React.Ref<IdeaEditorHandle>;
	id?: string;
	"aria-label"?: string;
	"aria-invalid"?: boolean;
	"aria-describedby"?: string;
	/** 受控文本内容。 */
	value?: string;
	/** 非受控初始文本内容；不传时回退当前语言插件的 sample。 */
	defaultValue?: string;
	/** 内容变更回调。 */
	onValueChange?: (value: string) => void;
	/** 等价别名，方便与表单或传统受控用法对接。 */
	onChange?: (value: string) => void;
	/** 受控语言模式。 */
	language?: LanguageMode;
	/** 非受控初始语言模式。 */
	defaultLanguage?: LanguageMode;
	onLanguageChange?: (language: LanguageMode) => void;
	/** 受控光标/选区列表。 */
	selections?: SelectionRange[];
	onSelectionsChange?: (selections: SelectionRange[]) => void;
	/** 可拔插语言与格式化扩展；不传则默认包含纯文本与内置轻量语法插件。 */
	plugins?: EditorPluginOptions;
	/** 预设模式："full"（完整 IDE 面板与功能，默认）或 "minimal"（仅保留编辑与快捷键绑定，无工具栏/状态栏/查找替换等 UI 浮层）。 */
	preset?: IdeaEditorPreset;
	/** 按需开关各项编辑器能力与 UI 模块。 */
	features?: IdeaEditorFeatures;
	/** 可选命令白名单；传入后仅白名单内的命令允许注册与触发。 */
	commands?: readonly EditorCommandId[];
	/** 受控快捷键配置。 */
	keymap?: KeymapConfig;
	/** 非受控初始快捷键配置。 */
	defaultKeymap?: KeymapConfig;
	onKeymapChange?: (config: KeymapConfig) => void;
	/** 快捷键配置呈现位置：dialog（弹窗，默认）、sidebar（右侧栏）或 none。 */
	keymapLayout?: IdeaEditorKeymapLayout;
	/** 执行任意编辑器命令时的观测回调。 */
	onCommandExecute?: (event: IdeaEditorCommandEvent) => void;
	/** 只读模式：保留导航、查找、大纲与括号跳转，禁止文本修改。 */
	readOnly?: boolean;
	/** 禁用状态：不可聚焦与编辑，并展示禁用样式。 */
	disabled?: boolean;
	/** 是否开启拼写检查，默认 false。 */
	spellCheck?: boolean;
	/** 超长行是否在容器宽度处软折行，默认 false。 */
	wordWrap?: boolean;
	/** 编辑器整体高度（px、CSS 长度或 "auto" 自适应内容），默认 360。 */
	height?: number | string | "auto";
	/** 最小高度（配合 height="auto" 使用）。 */
	minHeight?: number | string;
	/** 最大高度（配合 height="auto" 使用，超出后内部滚动）。 */
	maxHeight?: number | string;
	/** 字体族："mono"（默认）、"sans" 或自定义 CSS font-family。 */
	fontFamily?: "mono" | "sans" | string;
	/** 字号（px），默认 13。 */
	fontSize?: number;
	/** 行高（px），默认 21。 */
	lineHeight?: number;
	/** 编辑区水平内边距（px），默认 12。 */
	paddingX?: number;
	/** 编辑区垂直内边距（px），默认 10。 */
	paddingY?: number;
	/** 聚焦时是否显示内置焦点环，默认 true。 */
	focusRing?: boolean;
	/** 空文本时的占位提示。 */
	placeholder?: string;
	/** 工具栏是否显示“重置示例”按钮，默认 false。 */
	showSampleReset?: boolean;
	/** 自动聚焦，默认 false。 */
	autoFocus?: boolean;
	onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
	onFocus?: (event: React.FocusEvent<HTMLTextAreaElement>) => void;
	onBlur?: (event: React.FocusEvent<HTMLTextAreaElement>) => void;
	onPaste?: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
	onDragOver?: React.DragEventHandler<HTMLDivElement>;
	onDrop?: React.DragEventHandler<HTMLDivElement>;
	onPointerDown?: React.PointerEventHandler<HTMLDivElement>;
	className?: string;
}
