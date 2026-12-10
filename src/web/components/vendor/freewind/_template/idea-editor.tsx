import { cn } from "cn";
import {
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { Badge } from "@/registry/bases/base/ui/badge";
import { Button } from "@/registry/bases/base/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/registry/bases/base/ui/dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/registry/bases/base/ui/select";
import { useControllableState } from "./hooks/use-controllable-state";
import {
	EditorGotoLineBar,
	EditorKeymapPanel,
	EditorOutlineOverlay,
	EditorSearchBar,
} from "./idea-editor-bars";
import {
	collapsed,
	computeLineBounds,
	cutSelections,
	deleteBackward,
	deleteForward,
	deleteLines,
	duplicateLines,
	indentSelections,
	insertLineAbove,
	insertLineBelow,
	insertNewline,
	joinLines,
	lineAndColumn,
	moveHorizontally,
	moveLines,
	moveToFileEnd,
	moveToFileStart,
	moveToLineEnd,
	moveToLineStart,
	moveVertically,
	moveWordLeft,
	moveWordRight,
	normalizeSelections,
	occurrenceRanges,
	offsetAt,
	replaceSelections,
	searchRanges,
	selectAllOccurrences,
	selectNextOccurrence,
	splitLines,
	toggleLineComments,
	toOrderedRange,
	updateColumnCarets,
} from "./idea-editor-engine";
import {
	COMMAND_META_MAP,
	createDefaultBindings,
	createDefaultKeymapConfig,
	EDITOR_COMMANDS,
	isCommandEnabledByFeatures,
	isCommandSupported,
	matchCommandWithSelection,
} from "./idea-editor-keymap";
import {
	buildEditorFontSpec,
	EDITOR_FONT_SIZE,
	EDITOR_LINE_HEIGHT,
	EDITOR_PADDING_X,
	EDITOR_PADDING_Y,
} from "./idea-editor-measure";
import {
	createEditorPluginRegistry,
	createLightweightTypeScriptPlugin,
	createPlainTextPlugin,
} from "./idea-editor-plugins";
import { IdeaEditorSurface } from "./idea-editor-surface";
import type {
	ColumnCaretAnchor,
	DocumentFormatterPlugin,
	EditorCapability,
	EditorCommandId,
	EditorPluginOptions,
	EditorSnapshot,
	IdeaEditorCommandEvent,
	IdeaEditorFeatures,
	IdeaEditorHandle,
	IdeaEditorKeymapLayout,
	IdeaEditorPreset,
	IdeaEditorProps,
	KeymapConfig,
	LanguageMode,
	LanguagePlugin,
	OutlineItem,
	SelectionRange,
	TextRange,
} from "./idea-editor-types";
import { formatKeyBinding } from "./shortcut-recorder";
import { FW_FRAME_SURFACE } from "./style-variants";

export type {
	DocumentFormatterPlugin,
	EditorCapability,
	EditorCommandId,
	EditorPluginOptions,
	IdeaEditorCommandEvent,
	IdeaEditorFeatures,
	IdeaEditorHandle,
	IdeaEditorKeymapLayout,
	IdeaEditorPreset,
	IdeaEditorProps,
	KeymapConfig,
	LanguageMode,
	LanguagePlugin,
	OutlineItem,
	SelectionRange,
};
export {
	createDefaultBindings,
	createDefaultKeymapConfig,
	createEditorPluginRegistry,
	createLightweightTypeScriptPlugin,
	createPlainTextPlugin,
	EDITOR_COMMANDS,
};

const MAX_HISTORY_SIZE = 200;

const DEFAULT_FEATURES: Required<IdeaEditorFeatures> = {
	lineNumbers: true,
	syntaxHighlight: true,
	find: true,
	replace: true,
	gotoLine: true,
	outline: true,
	multiCursor: true,
	format: true,
	comment: true,
	expandSelection: true,
	brackets: true,
	occurrenceHighlight: true,
	toolbar: true,
	statusBar: true,
	keymapConfig: true,
	indent: true,
};

/** 仅提供编辑与快捷键绑定的极简预设：关闭全部 UI 浮层（查找/替换/行跳转/大纲/快捷键配置）与工具栏/状态栏/行号。 */
export const MINIMAL_EDITOR_FEATURES: Required<IdeaEditorFeatures> = {
	lineNumbers: false,
	syntaxHighlight: false,
	find: false,
	replace: false,
	gotoLine: false,
	outline: false,
	multiCursor: true,
	format: false,
	comment: false,
	expandSelection: true,
	brackets: true,
	occurrenceHighlight: false,
	toolbar: false,
	statusBar: false,
	keymapConfig: false,
	indent: true,
};

function resolveCssLength(value: number | string): string {
	return typeof value === "number" ? `${value}px` : value;
}

/**
 * IDEA 风格代码编辑器组件：
 * - 内置纯文本与轻量语法兜底，可拔插 Tree-sitter AST 与 Prettier 格式化插件；
 * - 支持可逆列扩展多光标、匹配多选、AST 扩缩选区、括号定位与选区、查找/替换、行跳转、大纲浮层与全部 33 个快捷命令；
 * - 通过 `features`、`commands`、`keymap`、`keymapLayout` 与 `readOnly` 实现按需裁剪与复用库内 `ShortcutRecorder`。
 */
export function IdeaEditor({
	ref,
	id,
	"aria-label": ariaLabel,
	"aria-invalid": ariaInvalid,
	"aria-describedby": ariaDescribedBy,
	value,
	defaultValue,
	onValueChange,
	onChange,
	language,
	defaultLanguage,
	onLanguageChange,
	selections: controlledSelections,
	onSelectionsChange,
	plugins,
	preset = "full",
	features,
	commands,
	keymap,
	defaultKeymap,
	onKeymapChange,
	keymapLayout = "dialog",
	onCommandExecute,
	readOnly = false,
	disabled = false,
	spellCheck = false,
	wordWrap = false,
	height = 360,
	minHeight,
	maxHeight,
	fontFamily = "mono",
	fontSize = EDITOR_FONT_SIZE,
	lineHeight = EDITOR_LINE_HEIGHT,
	paddingX = EDITOR_PADDING_X,
	paddingY = EDITOR_PADDING_Y,
	focusRing = true,
	placeholder,
	showSampleReset = false,
	autoFocus = false,
	onKeyDown,
	onFocus,
	onBlur,
	onPaste,
	onDragOver,
	onDrop,
	onPointerDown,
	className,
}: IdeaEditorProps) {
	const rootRef = useRef<HTMLDivElement | null>(null);
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);

	const resolvedFeatures = useMemo<Required<IdeaEditorFeatures>>(
		() => ({
			...(preset === "minimal" ? MINIMAL_EDITOR_FEATURES : DEFAULT_FEATURES),
			...features,
		}),
		[features, preset],
	);

	const pluginRegistry = useMemo(
		() => createEditorPluginRegistry(plugins),
		[plugins],
	);

	const [languageMode, setLanguageMode] = useControllableState<LanguageMode>({
		prop: language,
		defaultProp: defaultLanguage ?? pluginRegistry.defaultMode,
		onChange: onLanguageChange,
	});

	const hasExplicitInitialText =
		value !== undefined || defaultValue !== undefined;

	const emitValueChange = useCallback(
		(next: string) => {
			onValueChange?.(next);
			onChange?.(next);
		},
		[onChange, onValueChange],
	);

	const [text, setText] = useControllableState<string>({
		prop: value,
		defaultProp:
			defaultValue ??
			(preset === "minimal"
				? ""
				: pluginRegistry.getLanguage(
						defaultLanguage ?? pluginRegistry.defaultMode,
					).sample),
		onChange: emitValueChange,
	});

	const [selections, setSelections] = useControllableState<SelectionRange[]>({
		prop: controlledSelections,
		defaultProp: [collapsed(0)],
		onChange: onSelectionsChange,
	});

	const [keymapConfig, setKeymapConfig] = useControllableState<KeymapConfig>({
		prop: keymap,
		defaultProp: defaultKeymap ?? createDefaultKeymapConfig(),
		onChange: onKeymapChange,
	});

	const { bindings, selectionModifier } = keymapConfig;

	const [lastActionTitle, setLastActionTitle] = useState<string>("就绪");
	const [parserRevision, setParserRevision] = useState<number>(0);

	const latestTextRef = useRef<string>(text);
	latestTextRef.current = text;
	const latestModeRef = useRef<LanguageMode>(languageMode);
	latestModeRef.current = languageMode;

	const undoStackRef = useRef<EditorSnapshot[]>([]);
	const redoStackRef = useRef<EditorSnapshot[]>([]);
	const lastTypingTimeRef = useRef<number>(0);

	const columnCaretAnchorRef = useRef<ColumnCaretAnchor | null>(null);
	const selectionHistoryRef = useRef<SelectionRange[]>([]);
	const bracketHistoryRef = useRef<SelectionRange[]>([]);
	const occurrenceHistoryRef = useRef<SelectionRange[][]>([]);
	const fontSpecRef = useRef<string>(buildEditorFontSpec(fontSize, fontFamily));

	const resetTransientStacks = useCallback(
		(
			keep: "column" | "selection" | "bracket" | "occurrence" | "none" = "none",
		) => {
			if (keep !== "column") columnCaretAnchorRef.current = null;
			if (keep !== "selection") selectionHistoryRef.current = [];
			if (keep !== "bracket") bracketHistoryRef.current = [];
			if (keep !== "occurrence") occurrenceHistoryRef.current = [];
		},
		[],
	);

	const [isEditorFocused, setIsEditorFocused] = useState<boolean>(false);
	const [focusRequestTick, setFocusRequestTick] = useState<number>(
		autoFocus && !disabled ? 1 : 0,
	);

	const [isSearchBarVisible, setIsSearchBarVisible] = useState<boolean>(false);
	const [isReplaceMode, setIsReplaceMode] = useState<boolean>(false);
	const [searchQuery, setSearchQuery] = useState<string>("");
	const [replaceQuery, setReplaceQuery] = useState<string>("");
	const [activeSearchIndex, setActiveSearchIndex] = useState<number | null>(
		null,
	);
	const [searchFocusTick, setSearchFocusTick] = useState<number>(0);

	const [isGotoLineVisible, setIsGotoLineVisible] = useState<boolean>(false);
	const [gotoLineFocusTick, setGotoLineFocusTick] = useState<number>(0);
	const [isOutlineVisible, setIsOutlineVisible] = useState<boolean>(false);
	const [isKeymapDialogOpen, setIsKeymapDialogOpen] = useState<boolean>(false);

	const activeLanguageMeta = useMemo(
		() => pluginRegistry.getLanguage(languageMode),
		[pluginRegistry, languageMode],
	);
	const activeCapabilities = useMemo(
		() => pluginRegistry.getCapabilities(languageMode),
		[pluginRegistry, languageMode],
	);

	const commandWhitelist = useMemo(
		() => (commands ? new Set<EditorCommandId>(commands) : null),
		[commands],
	);

	const activeCommandIds = useMemo(
		() =>
			new Set<EditorCommandId>(
				EDITOR_COMMANDS.filter(
					(cmd) =>
						(!commandWhitelist || commandWhitelist.has(cmd.id)) &&
						isCommandSupported(cmd.id, activeCapabilities) &&
						isCommandEnabledByFeatures(cmd.id, resolvedFeatures, readOnly),
				).map((cmd) => cmd.id),
			),
		[activeCapabilities, commandWhitelist, readOnly, resolvedFeatures],
	);

	const astEngine = useMemo(
		() =>
			pluginRegistry.createAnalyzer(languageMode, () => {
				setParserRevision((rev) => rev + 1);
			}),
		[languageMode, pluginRegistry],
	);

	useEffect(() => {
		astEngine.revive?.();
		return () => astEngine.dispose?.();
	}, [astEngine]);

	const syntaxSpans = useMemo(() => {
		void parserRevision;
		astEngine.parse(text);
		return resolvedFeatures.syntaxHighlight ? astEngine.highlightSpans() : [];
	}, [astEngine, parserRevision, resolvedFeatures.syntaxHighlight, text]);

	const outlineItems = useMemo(() => {
		void syntaxSpans;
		return resolvedFeatures.outline ? astEngine.outlineItems() : [];
	}, [astEngine, resolvedFeatures.outline, syntaxSpans]);

	const normSelections = useMemo(
		() => normalizeSelections(selections, text.length),
		[selections, text.length],
	);
	const primarySelection = normSelections[0] ?? collapsed(0);

	const primaryLC = useMemo(
		() => lineAndColumn(primarySelection.active, text),
		[primarySelection.active, text],
	);

	const astNodeType = useMemo(() => {
		void syntaxSpans;
		return astEngine.currentNodeType(primarySelection);
	}, [astEngine, primarySelection, syntaxSpans]);

	const bracketRanges = useMemo<TextRange[]>(() => {
		void syntaxSpans;
		if (!resolvedFeatures.brackets) return [];
		const info = astEngine.matchingBracket(primarySelection.active);
		if (!info) return [];
		return [
			{ start: info.openLocation, end: info.openLocation + 1 },
			{ start: info.closeLocation, end: info.closeLocation + 1 },
		];
	}, [
		astEngine,
		primarySelection.active,
		resolvedFeatures.brackets,
		syntaxSpans,
	]);

	const currentOccurrenceRanges = useMemo(
		() =>
			resolvedFeatures.occurrenceHighlight
				? occurrenceRanges(primarySelection, text)
				: [],
		[primarySelection, resolvedFeatures.occurrenceHighlight, text],
	);

	const searchMatches = useMemo(() => {
		if (!resolvedFeatures.find || !isSearchBarVisible || !searchQuery) return [];
		return searchRanges(searchQuery, text);
	}, [isSearchBarVisible, resolvedFeatures.find, searchQuery, text]);

	const commitEdit = useCallback(
		(
			nextText: string,
			nextSelections: SelectionRange[],
			groupTyping = false,
		) => {
			if (readOnly) return;
			const now = Date.now();
			const shouldMerge =
				groupTyping &&
				undoStackRef.current.length > 0 &&
				now - lastTypingTimeRef.current < 350;

			if (!shouldMerge) {
				undoStackRef.current.push({ text, selections });
				if (undoStackRef.current.length > MAX_HISTORY_SIZE) {
					undoStackRef.current.shift();
				}
			}

			lastTypingTimeRef.current = groupTyping ? now : 0;
			redoStackRef.current = [];
			resetTransientStacks();

			setText(nextText);
			setSelections(nextSelections);
		},
		[readOnly, resetTransientStacks, selections, setSelections, setText, text],
	);

	const handleUndo = useCallback(() => {
		if (readOnly) return;
		const prev = undoStackRef.current.pop();
		if (!prev) return;
		redoStackRef.current.push({ text, selections });
		resetTransientStacks();
		setText(prev.text);
		setSelections(prev.selections);
		setLastActionTitle("撤销");
	}, [readOnly, resetTransientStacks, selections, setSelections, setText, text]);

	const handleRedo = useCallback(() => {
		if (readOnly) return;
		const next = redoStackRef.current.pop();
		if (!next) return;
		undoStackRef.current.push({ text, selections });
		resetTransientStacks();
		setText(next.text);
		setSelections(next.selections);
		setLastActionTitle("重做");
	}, [readOnly, resetTransientStacks, selections, setSelections, setText, text]);

	const focusEditor = useCallback(() => {
		setFocusRequestTick((t) => t + 1);
	}, []);

	const openSearchBar = useCallback(
		(replaceMode: boolean) => {
			if (!resolvedFeatures.find) return;
			const allowReplace = resolvedFeatures.replace && !readOnly;
			setIsSearchBarVisible(true);
			setIsReplaceMode(allowReplace ? replaceMode : false);
			setSearchFocusTick((t) => t + 1);

			const ordered = toOrderedRange(primarySelection, text.length);
			let nextQuery = searchQuery;
			if (ordered.end > ordered.start) {
				const selected = text.slice(ordered.start, ordered.end);
				if (!selected.includes("\n")) {
					nextQuery = selected;
					setSearchQuery(selected);
				}
			}

			const matches = nextQuery ? searchRanges(nextQuery, text) : [];
			setActiveSearchIndex(matches.length > 0 ? 0 : null);
		},
		[
			primarySelection,
			readOnly,
			resolvedFeatures.find,
			resolvedFeatures.replace,
			searchQuery,
			text,
		],
	);

	const handleSearchQueryChange = useCallback(
		(nextQuery: string) => {
			setSearchQuery(nextQuery);
			const matches = nextQuery ? searchRanges(nextQuery, text) : [];
			if (matches.length > 0) {
				setActiveSearchIndex(0);
				const first = matches[0];
				setSelections([{ anchor: first.start, active: first.end }]);
			} else {
				setActiveSearchIndex(null);
			}
		},
		[setSelections, text],
	);

	const jumpToSearchIndex = useCallback(
		(index: number, matches: TextRange[]) => {
			const target = matches[index];
			if (!target) return;
			resetTransientStacks();
			setActiveSearchIndex(index);
			setSelections([{ anchor: target.start, active: target.end }]);
		},
		[resetTransientStacks, setSelections],
	);

	const handleFindNext = useCallback(() => {
		if (searchMatches.length === 0) return;
		const next = ((activeSearchIndex ?? -1) + 1) % searchMatches.length;
		jumpToSearchIndex(next, searchMatches);
	}, [activeSearchIndex, jumpToSearchIndex, searchMatches]);

	const handleFindPrev = useCallback(() => {
		if (searchMatches.length === 0) return;
		const prev =
			((activeSearchIndex ?? 0) - 1 + searchMatches.length) %
			searchMatches.length;
		jumpToSearchIndex(prev, searchMatches);
	}, [activeSearchIndex, jumpToSearchIndex, searchMatches]);

	const handleReplaceCurrent = useCallback(() => {
		if (
			readOnly ||
			activeSearchIndex === null ||
			!searchMatches[activeSearchIndex]
		) {
			return;
		}
		const target = searchMatches[activeSearchIndex];
		const updated =
			text.slice(0, target.start) + replaceQuery + text.slice(target.end);
		const afterCaret = collapsed(target.start + replaceQuery.length);
		commitEdit(updated, [afterCaret]);

		const remaining = searchQuery ? searchRanges(searchQuery, updated) : [];
		if (remaining.length > 0) {
			const nextIdx = Math.min(activeSearchIndex, remaining.length - 1);
			setActiveSearchIndex(nextIdx);
			setSelections([
				{ anchor: remaining[nextIdx].start, active: remaining[nextIdx].end },
			]);
		} else {
			setActiveSearchIndex(null);
		}
		setLastActionTitle("替换当前项");
	}, [
		activeSearchIndex,
		commitEdit,
		readOnly,
		replaceQuery,
		searchMatches,
		searchQuery,
		setSelections,
		text,
	]);

	const handleReplaceAll = useCallback(() => {
		if (readOnly || !searchQuery || searchMatches.length === 0) return;
		const updated = text.split(searchQuery).join(replaceQuery);
		commitEdit(updated, [collapsed(0)]);
		setActiveSearchIndex(null);
		setLastActionTitle("全部替换");
	}, [
		commitEdit,
		readOnly,
		replaceQuery,
		searchMatches.length,
		searchQuery,
		text,
	]);

	const handleCloseSearchBar = useCallback(() => {
		setIsSearchBarVisible(false);
		setActiveSearchIndex(null);
		focusEditor();
	}, [focusEditor]);

	const totalLines = useMemo(() => computeLineBounds(text).length, [text]);

	const openGotoLineBar = useCallback(() => {
		if (!resolvedFeatures.gotoLine) return;
		setIsSearchBarVisible(false);
		setActiveSearchIndex(null);
		setIsGotoLineVisible(true);
		setGotoLineFocusTick((t) => t + 1);
	}, [resolvedFeatures.gotoLine]);

	const handleJumpToLine = useCallback(
		(line: number, column: number) => {
			resetTransientStacks();
			const targetOffset = offsetAt(line - 1, column - 1, text);
			setSelections([collapsed(targetOffset)]);
			setIsGotoLineVisible(false);
			setLastActionTitle(`跳转到第 ${Math.min(line, totalLines)} 行`);
			focusEditor();
		},
		[focusEditor, resetTransientStacks, setSelections, text, totalLines],
	);

	const handleCloseGotoLine = useCallback(() => {
		setIsGotoLineVisible(false);
		focusEditor();
	}, [focusEditor]);

	const handleCloseOutline = useCallback(() => {
		setIsOutlineVisible(false);
		focusEditor();
	}, [focusEditor]);

	const handleSelectOutlineItem = useCallback(
		(item: OutlineItem) => {
			resetTransientStacks();
			setSelections([collapsed(item.offset)]);
			setIsOutlineVisible(false);
			setLastActionTitle(`跳转到 ${item.name} (L${item.line})`);
			focusEditor();
		},
		[focusEditor, resetTransientStacks, setSelections],
	);

	const handleChangeLanguage = useCallback(
		(nextMode: LanguageMode) => {
			const sampleMeta = pluginRegistry.getLanguage(nextMode);
			setLanguageMode(sampleMeta.id);
			if (!hasExplicitInitialText && value === undefined) {
				setText(sampleMeta.sample);
				setSelections([collapsed(0)]);
				undoStackRef.current = [];
				redoStackRef.current = [];
			}
			resetTransientStacks();
			setIsSearchBarVisible(false);
			setActiveSearchIndex(null);
			setIsGotoLineVisible(false);
			setIsOutlineVisible(false);
			setLastActionTitle(`切换语言: ${sampleMeta.label}`);
			focusEditor();
		},
		[
			focusEditor,
			hasExplicitInitialText,
			pluginRegistry,
			resetTransientStacks,
			setLanguageMode,
			setSelections,
			setText,
			value,
		],
	);

	const executeCommand = useCallback(
		(
			commandId: EditorCommandId,
			fromUI = false,
			extendSelection = false,
		) => {
			if (!activeCommandIds.has(commandId)) {
				return;
			}
			const meta = COMMAND_META_MAP[commandId];
			const baseTitle =
				!activeCapabilities.has("ast") && meta.plainTitle
					? meta.plainTitle
					: meta.title;
			const actionTitle = extendSelection ? `${baseTitle}（选中）` : baseTitle;
			setLastActionTitle(actionTitle);
			onCommandExecute?.({
				commandId,
				extendSelection,
				title: actionTitle,
			});

			switch (commandId) {
				case "openFind":
					setIsGotoLineVisible(false);
					setIsOutlineVisible(false);
					openSearchBar(false);
					return;
				case "openReplace":
					setIsGotoLineVisible(false);
					setIsOutlineVisible(false);
					openSearchBar(true);
					return;
				case "gotoLine":
					setIsOutlineVisible(false);
					openGotoLineBar();
					return;
				case "showOutline":
					setIsSearchBarVisible(false);
					setActiveSearchIndex(null);
					setIsGotoLineVisible(false);
					setIsOutlineVisible((prev) => {
						const next = !prev;
						if (!next) focusEditor();
						return next;
					});
					return;
				case "prevOutlineItem": {
					resetTransientStacks();
					const target = [...outlineItems]
						.reverse()
						.find((item) => item.offset < primarySelection.active);
					if (target) {
						setSelections([
							extendSelection
								? { anchor: primarySelection.anchor, active: target.offset }
								: collapsed(target.offset),
						]);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "nextOutlineItem": {
					resetTransientStacks();
					const target = outlineItems.find(
						(item) => item.offset > primarySelection.active,
					);
					if (target) {
						setSelections([
							extendSelection
								? { anchor: primarySelection.anchor, active: target.offset }
								: collapsed(target.offset),
						]);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "cloneCaretBelow": {
					resetTransientStacks("column");
					const res = updateColumnCarets(
						"down",
						text,
						normSelections,
						columnCaretAnchorRef.current,
						fontSpecRef.current,
					);
					columnCaretAnchorRef.current = res.nextAnchor;
					setSelections(res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "cloneCaretAbove": {
					resetTransientStacks("column");
					const res = updateColumnCarets(
						"up",
						text,
						normSelections,
						columnCaretAnchorRef.current,
						fontSpecRef.current,
					);
					columnCaretAnchorRef.current = res.nextAnchor;
					setSelections(res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "selectNextOccurrence": {
					resetTransientStacks("occurrence");
					const next = selectNextOccurrence(text, normSelections);
					const changed =
						next.length !== normSelections.length ||
						next.some(
							(s, i) =>
								s.anchor !== normSelections[i]?.anchor ||
								s.active !== normSelections[i]?.active,
						);
					if (changed) {
						occurrenceHistoryRef.current.push(normSelections);
						setSelections(next);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "unselectOccurrence": {
					resetTransientStacks("occurrence");
					const prev = occurrenceHistoryRef.current.pop();
					if (prev) {
						setSelections(prev);
					} else if (normSelections.length > 1) {
						setSelections(normSelections.slice(0, -1));
					} else if (primarySelection.anchor !== primarySelection.active) {
						setSelections([collapsed(primarySelection.active)]);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "selectAllOccurrences":
					resetTransientStacks();
					setSelections(selectAllOccurrences(text, normSelections));
					if (fromUI) focusEditor();
					return;
				case "collapseToSingleCursor":
					resetTransientStacks();
					setSelections([collapsed(primarySelection.active)]);
					if (isSearchBarVisible) {
						setIsSearchBarVisible(false);
						setActiveSearchIndex(null);
					}
					if (isGotoLineVisible) {
						setIsGotoLineVisible(false);
					}
					if (isOutlineVisible) {
						setIsOutlineVisible(false);
					}
					if (fromUI) focusEditor();
					return;
				case "expandSelection": {
					resetTransientStacks("selection");
					const next = astEngine.expandedRange(primarySelection);
					if (
						next.anchor !== primarySelection.anchor ||
						next.active !== primarySelection.active
					) {
						selectionHistoryRef.current.push(primarySelection);
						setSelections([next]);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "shrinkSelection": {
					resetTransientStacks("selection");
					const prev = selectionHistoryRef.current.pop();
					if (prev) {
						setSelections([prev]);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "jumpToEnclosingOpenBracket": {
					resetTransientStacks("bracket");
					const openLoc = astEngine.enclosingOpenBracketLocation(
						primarySelection.active,
					);
					if (openLoc !== null && openLoc !== primarySelection.active) {
						bracketHistoryRef.current.push(primarySelection);
						setSelections([
							extendSelection
								? { anchor: primarySelection.anchor, active: openLoc }
								: collapsed(openLoc),
						]);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "jumpToInnerBracket": {
					resetTransientStacks("bracket");
					const prev = bracketHistoryRef.current.pop();
					if (prev) {
						setSelections([prev]);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "jumpToMatchingBracket": {
					resetTransientStacks();
					const info = astEngine.matchingBracket(primarySelection.active);
					if (info) {
						setSelections([
							extendSelection
								? {
										anchor: primarySelection.anchor,
										active: info.targetLocation,
									}
								: collapsed(info.targetLocation),
						]);
					}
					if (fromUI) focusEditor();
					return;
				}
				case "moveToLineStart":
					resetTransientStacks();
					setSelections(moveToLineStart(text, normSelections, extendSelection));
					if (fromUI) focusEditor();
					return;
				case "moveToLineEnd":
					resetTransientStacks();
					setSelections(moveToLineEnd(text, normSelections, extendSelection));
					if (fromUI) focusEditor();
					return;
				case "moveToFileStart":
					resetTransientStacks();
					setSelections(moveToFileStart(text, normSelections, extendSelection));
					if (fromUI) focusEditor();
					return;
				case "moveToFileEnd":
					resetTransientStacks();
					setSelections(moveToFileEnd(text, normSelections, extendSelection));
					if (fromUI) focusEditor();
					return;
				case "moveWordLeft":
					resetTransientStacks();
					setSelections(moveWordLeft(text, normSelections, extendSelection));
					if (fromUI) focusEditor();
					return;
				case "moveWordRight":
					resetTransientStacks();
					setSelections(moveWordRight(text, normSelections, extendSelection));
					if (fromUI) focusEditor();
					return;
				case "deleteLine": {
					const res = deleteLines(text, normSelections);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "duplicateLine": {
					const res = duplicateLines(text, normSelections);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "splitLine": {
					const res = splitLines(text, normSelections);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "joinLines": {
					const res = joinLines(text, normSelections);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "insertLineBelow": {
					const res = insertLineBelow(text, normSelections);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "insertLineAbove": {
					const res = insertLineAbove(text, normSelections);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "moveLineUp": {
					const res = moveLines("up", text, normSelections);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "moveLineDown": {
					const res = moveLines("down", text, normSelections);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "toggleLineComment": {
					const res = toggleLineComments(
						text,
						normSelections,
						astEngine.commentPrefix,
					);
					commitEdit(res.text, res.selections);
					if (fromUI) focusEditor();
					return;
				}
				case "formatCode": {
					const snapshotText = text;
					const snapshotMode = languageMode;
					const snapshotSelections = normSelections;
					void pluginRegistry
						.formatDocument(snapshotMode, snapshotText, snapshotSelections)
						.then((res) => {
							if (
								latestTextRef.current !== snapshotText ||
								latestModeRef.current !== snapshotMode
							) {
								return;
							}
							commitEdit(res.text, res.selections);
							setLastActionTitle(res.formatterTitle);
							if (fromUI) focusEditor();
						})
						.catch(() => {
							if (
								latestTextRef.current === snapshotText &&
								latestModeRef.current === snapshotMode
							) {
								setLastActionTitle("格式化失败：当前内容存在语法错误");
							}
						});
					return;
				}
			}
		},
		[
			activeCapabilities,
			activeCommandIds,
			astEngine,
			commitEdit,
			focusEditor,
			isGotoLineVisible,
			isOutlineVisible,
			isSearchBarVisible,
			languageMode,
			normSelections,
			onCommandExecute,
			openGotoLineBar,
			openSearchBar,
			outlineItems,
			pluginRegistry,
			primarySelection,
			resetTransientStacks,
			setSelections,
			text,
		],
	);

	const handleResetSample = useCallback(() => {
		if (readOnly) return;
		commitEdit(activeLanguageMeta.sample, [collapsed(0)]);
		setIsOutlineVisible(false);
		setLastActionTitle("已重置示例");
		focusEditor();
	}, [activeLanguageMeta.sample, commitEdit, focusEditor, readOnly]);

	useImperativeHandle(
		ref,
		() => ({
			focus: (options?: FocusOptions) => {
				if (disabled) return;
				textareaRef.current?.focus(options);
			},
			blur: () => {
				textareaRef.current?.blur();
			},
			select: () => {
				resetTransientStacks();
				setSelections([{ anchor: 0, active: latestTextRef.current.length }]);
			},
			setSelectionRange: (start: number, end: number) => {
				const max = latestTextRef.current.length;
				const nextAnchor = Math.max(0, Math.min(start, max));
				const nextActive = Math.max(0, Math.min(end, max));
				resetTransientStacks();
				setSelections([{ anchor: nextAnchor, active: nextActive }]);
			},
			getSelectionRange: () => {
				const primary = normSelections[0] ?? collapsed(0);
				return {
					start: Math.min(primary.anchor, primary.active),
					end: Math.max(primary.anchor, primary.active),
				};
			},
			element: rootRef.current,
			textarea: textareaRef.current,
		}),
		[disabled, normSelections, resetTransientStacks, setSelections],
	);

	// 作用域化的物理键码监听：仅在焦点位于当前编辑器实例内部（或大纲浮层打开）且未弹出快捷键设置时拦截
	useEffect(() => {
		const handleScopedKeyDown = (event: KeyboardEvent) => {
			if (disabled) return;
			if (event.defaultPrevented) return;
			if (event.isComposing || event.keyCode === 229) return;
			if (isKeymapDialogOpen) return;

			const rootEl = rootRef.current;
			if (!rootEl) return;

			if (rootEl.querySelector('[data-slot="shortcut-recorder"][data-recording="true"]')) {
				return;
			}

			const activeEl = document.activeElement;
			const isInsideThisEditor = Boolean(activeEl && rootEl.contains(activeEl));
			if (!isInsideThisEditor) return;

			if (
				(isSearchBarVisible || isGotoLineVisible || isOutlineVisible) &&
				event.code === "Escape" &&
				!event.ctrlKey &&
				!event.altKey &&
				!event.shiftKey &&
				!event.metaKey
			) {
				event.preventDefault();
				event.stopPropagation();
				if (isSearchBarVisible) handleCloseSearchBar();
				if (isGotoLineVisible) handleCloseGotoLine();
				if (isOutlineVisible) handleCloseOutline();
				return;
			}

			const matched = matchCommandWithSelection(
				bindings,
				selectionModifier,
				event,
				activeCommandIds,
			);

			if (isOutlineVisible) {
				if (matched?.commandId === "showOutline") {
					event.preventDefault();
					event.stopPropagation();
					executeCommand("showOutline");
				}
				return;
			}

			if (!matched) return;

			if (
				matched.commandId === "openFind" ||
				matched.commandId === "openReplace" ||
				matched.commandId === "gotoLine" ||
				matched.commandId === "showOutline"
			) {
				event.preventDefault();
				event.stopPropagation();
				executeCommand(matched.commandId);
				return;
			}

			if (matched.commandId === "collapseToSingleCursor") {
				const hasSelection = normSelections.some(
					(sel) => sel.anchor !== sel.active,
				);
				if (
					!isSearchBarVisible &&
					!isGotoLineVisible &&
					!isOutlineVisible &&
					!hasSelection &&
					normSelections.length <= 1
				) {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				executeCommand(matched.commandId);
				return;
			}

			if (!isEditorFocused) return;

			event.preventDefault();
			event.stopPropagation();
			executeCommand(matched.commandId, false, matched.extendSelection);
		};

		document.addEventListener("keydown", handleScopedKeyDown);
		return () => document.removeEventListener("keydown", handleScopedKeyDown);
	}, [
		activeCommandIds,
		bindings,
		disabled,
		executeCommand,
		handleCloseGotoLine,
		handleCloseOutline,
		handleCloseSearchBar,
		isEditorFocused,
		isGotoLineVisible,
		isKeymapDialogOpen,
		isOutlineVisible,
		isSearchBarVisible,
		normSelections,
		selectionModifier,
	]);

	const handleSelectionsChange = useCallback(
		(next: SelectionRange[]) => {
			resetTransientStacks();
			setSelections(next);
		},
		[resetTransientStacks, setSelections],
	);

	const handleTextInput = useCallback(
		(inserted: string) => {
			const res = replaceSelections(text, normSelections, inserted);
			commitEdit(res.text, res.selections, inserted.length === 1);
		},
		[commitEdit, normSelections, text],
	);

	const handleBackspace = useCallback(
		(byWord: boolean) => {
			const res = deleteBackward(text, normSelections, byWord);
			commitEdit(res.text, res.selections);
		},
		[commitEdit, normSelections, text],
	);

	const handleForwardDelete = useCallback(
		(byWord: boolean) => {
			const res = deleteForward(text, normSelections, byWord);
			commitEdit(res.text, res.selections);
		},
		[commitEdit, normSelections, text],
	);

	const handleNewline = useCallback(() => {
		const res = insertNewline(text, normSelections);
		commitEdit(res.text, res.selections);
	}, [commitEdit, normSelections, text]);

	const handleIndent = useCallback(
		(unindent: boolean) => {
			const res = indentSelections(text, normSelections, unindent);
			commitEdit(res.text, res.selections);
		},
		[commitEdit, normSelections, text],
	);

	const handleHorizontalArrow = useCallback(
		(direction: "left" | "right", extend: boolean) => {
			resetTransientStacks();
			setSelections(moveHorizontally(direction, text, normSelections, extend));
		},
		[normSelections, resetTransientStacks, setSelections, text],
	);

	const handleVerticalArrow = useCallback(
		(direction: "up" | "down", extend: boolean) => {
			resetTransientStacks();
			setSelections(
				moveVertically(
					direction,
					text,
					normSelections,
					extend,
					fontSpecRef.current,
				),
			);
		},
		[normSelections, resetTransientStacks, setSelections, text],
	);

	const handleSelectAll = useCallback(() => {
		resetTransientStacks();
		setSelections([{ anchor: 0, active: text.length }]);
	}, [resetTransientStacks, setSelections, text.length]);

	const handleCutSelection = useCallback(() => {
		const { result } = cutSelections(text, normSelections);
		commitEdit(result.text, result.selections);
	}, [commitEdit, normSelections, text]);

	const handlePaste = useCallback(
		(pasted: string) => {
			const res = replaceSelections(text, normSelections, pasted);
			commitEdit(res.text, res.selections);
		},
		[commitEdit, normSelections, text],
	);

	const showKeymapSidebar =
		resolvedFeatures.keymapConfig && keymapLayout === "sidebar";
	const showKeymapDialogBtn =
		resolvedFeatures.keymapConfig && keymapLayout === "dialog";

	const showToolbar = resolvedFeatures.toolbar;
	const showStatusBar = resolvedFeatures.statusBar;
	const autoHeight = height === "auto";

	return (
		<div
			ref={rootRef}
			data-slot="idea-editor"
			data-has-value={text.length > 0 ? "true" : "false"}
			data-disabled={disabled ? "true" : undefined}
			data-readonly={readOnly ? "true" : undefined}
			data-focused={isEditorFocused ? "true" : undefined}
			data-invalid={ariaInvalid ? "true" : undefined}
			aria-disabled={disabled || undefined}
			className={cn(
				"flex w-full min-w-0 flex-col overflow-hidden bg-background text-foreground",
				FW_FRAME_SURFACE,
				disabled && "cursor-not-allowed bg-input/50 opacity-50",
				className,
			)}
			style={{
				height: autoHeight ? undefined : resolveCssLength(height),
				minHeight: minHeight !== undefined ? resolveCssLength(minHeight) : undefined,
				maxHeight: maxHeight !== undefined ? resolveCssLength(maxHeight) : undefined,
			}}
			onDragOver={onDragOver}
			onDrop={onDrop}
			onPointerDown={onPointerDown}
		>
			{showToolbar && (
				<div
					data-slot="idea-editor-toolbar"
					className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/35 px-2.5 py-1.5"
				>
					<div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
						<IconPlaceholder
							lucide="CodeIcon"
							tabler="IconCode"
							hugeicons="CodeIcon"
							phosphor="CodeIcon"
							remixicon="RiCodeLine"
							className="size-3.5 text-muted-foreground"
						/>
						<span>{activeLanguageMeta.fileName}</span>
						{readOnly && <Badge variant="outline">只读</Badge>}
					</div>

					<div className="flex-1" />

					{pluginRegistry.languages.length > 1 && (
						<Select
							value={languageMode}
							onValueChange={(val) => {
								if (val) handleChangeLanguage(val);
							}}
						>
							<SelectTrigger size="sm" aria-label="选择语言模式">
								<SelectValue>{activeLanguageMeta.label}</SelectValue>
							</SelectTrigger>
							<SelectContent>
								{pluginRegistry.languages.map((lang) => (
									<SelectItem key={lang.id} value={lang.id}>
										{lang.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					)}

					{resolvedFeatures.outline && activeCapabilities.has("outline") && (
						<Button
							type="button"
							size="xs"
							variant="outline"
							onClick={() => executeCommand("showOutline", true)}
						>
							<IconPlaceholder
								lucide="ListIcon"
								tabler="IconList"
								hugeicons="LeftToRightListBulletIcon"
								phosphor="ListIcon"
								remixicon="RiListUnordered"
							/>
							大纲
						</Button>
					)}

					{resolvedFeatures.find && (
						<Button
							type="button"
							size="xs"
							variant="outline"
							onClick={() => executeCommand("openFind", true)}
						>
							<IconPlaceholder
								lucide="SearchIcon"
								tabler="IconSearch"
								hugeicons="Search01Icon"
								phosphor="MagnifyingGlassIcon"
								remixicon="RiSearchLine"
							/>
							查找
						</Button>
					)}

					{resolvedFeatures.find && resolvedFeatures.replace && !readOnly && (
						<Button
							type="button"
							size="xs"
							variant="outline"
							onClick={() => executeCommand("openReplace", true)}
						>
							替换
						</Button>
					)}

					{resolvedFeatures.format &&
						activeCapabilities.has("format") &&
						!readOnly && (
							<Button
								type="button"
								size="xs"
								variant="outline"
								onClick={() => executeCommand("formatCode", true)}
							>
								格式化
							</Button>
						)}

					{showKeymapDialogBtn && (
						<Dialog
							open={isKeymapDialogOpen}
							onOpenChange={(open) => {
								setIsKeymapDialogOpen(open);
								if (!open) focusEditor();
							}}
						>
							<DialogTrigger
								render={
									<Button type="button" size="xs" variant="outline">
										<IconPlaceholder
											lucide="SettingsIcon"
											tabler="IconSettings"
											hugeicons="Settings01Icon"
											phosphor="GearIcon"
											remixicon="RiSettingsLine"
										/>
										快捷键
									</Button>
								}
							/>
							<DialogContent className="sm:max-w-md">
								<DialogHeader>
									<DialogTitle>编辑器快捷键设置</DialogTitle>
									<DialogDescription>
										点击命令可直接触发，点击右侧按键徽章可录制新快捷键（Esc
										取消）。
									</DialogDescription>
								</DialogHeader>
								<div className="h-[380px] min-h-0">
									<EditorKeymapPanel
										keymapConfig={keymapConfig}
										activeCommandIds={activeCommandIds}
										activeCapabilities={activeCapabilities}
										onKeymapChange={setKeymapConfig}
										onExecuteCommand={(cmdId) => executeCommand(cmdId, true)}
										onCloseParent={() => setIsKeymapDialogOpen(false)}
									/>
								</div>
							</DialogContent>
						</Dialog>
					)}

					{showSampleReset && !readOnly && (
						<Button
							type="button"
							size="xs"
							variant="ghost"
							onClick={handleResetSample}
						>
							重置
						</Button>
					)}
				</div>
			)}

			{resolvedFeatures.gotoLine && isGotoLineVisible && (
				<EditorGotoLineBar
					currentLine={primaryLC.line + 1}
					currentColumn={primaryLC.column + 1}
					totalLines={totalLines}
					focusTick={gotoLineFocusTick}
					onJump={handleJumpToLine}
					onClose={handleCloseGotoLine}
				/>
			)}

			{resolvedFeatures.find && isSearchBarVisible && (
				<EditorSearchBar
					query={searchQuery}
					replaceQuery={replaceQuery}
					isReplaceMode={isReplaceMode}
					allowReplace={resolvedFeatures.replace && !readOnly}
					matchCount={searchMatches.length}
					activeMatchIndex={activeSearchIndex}
					focusTick={searchFocusTick}
					onQueryChange={handleSearchQueryChange}
					onReplaceQueryChange={setReplaceQuery}
					onToggleReplaceMode={() => setIsReplaceMode((v) => !v)}
					onFindPrev={handleFindPrev}
					onFindNext={handleFindNext}
					onReplaceCurrent={handleReplaceCurrent}
					onReplaceAll={handleReplaceAll}
					onClose={handleCloseSearchBar}
				/>
			)}

			<div className={cn("relative flex min-h-0", autoHeight ? "flex-auto" : "flex-1")}>
				<div className={cn("relative flex min-w-0 flex-col", autoHeight ? "flex-auto" : "flex-1")}>
					<IdeaEditorSurface
						id={id}
						ariaLabel={ariaLabel}
						ariaInvalid={ariaInvalid}
						ariaDescribedBy={ariaDescribedBy}
						textareaRef={textareaRef}
						text={text}
						selections={normSelections}
						syntaxSpans={syntaxSpans}
						occurrenceRanges={currentOccurrenceRanges}
						searchRanges={searchMatches}
						activeSearchIndex={activeSearchIndex}
						bracketRanges={bracketRanges}
						selectionModifier={selectionModifier}
						showLineNumbers={resolvedFeatures.lineNumbers}
						multiCursorEnabled={resolvedFeatures.multiCursor}
						indentEnabled={resolvedFeatures.indent}
						readOnly={readOnly}
						disabled={disabled}
						spellCheck={spellCheck}
						wordWrap={wordWrap}
						autoHeight={autoHeight}
						autoFocus={autoFocus}
						focusRing={focusRing}
						fontFamily={fontFamily}
						fontSize={fontSize}
						lineHeight={lineHeight}
						paddingX={paddingX}
						paddingY={paddingY}
						placeholder={placeholder}
						isFocused={isEditorFocused}
						focusRequestTick={focusRequestTick}
						onSelectionsChange={handleSelectionsChange}
						onTextInput={handleTextInput}
						onBackspace={handleBackspace}
						onForwardDelete={handleForwardDelete}
						onNewline={handleNewline}
						onIndent={handleIndent}
						onHorizontalArrow={handleHorizontalArrow}
						onVerticalArrow={handleVerticalArrow}
						onSelectAll={handleSelectAll}
						onCutSelection={handleCutSelection}
						onPaste={handlePaste}
						onClipboardPaste={onPaste}
						onKeyDown={onKeyDown}
						onFocus={onFocus}
						onBlur={onBlur}
						onUndo={handleUndo}
						onRedo={handleRedo}
						onFocusChange={setIsEditorFocused}
						onFontSpecResolved={(spec) => {
							fontSpecRef.current = spec;
						}}
					/>

					{resolvedFeatures.outline && isOutlineVisible && (
						<EditorOutlineOverlay
							fileName={activeLanguageMeta.fileName}
							shortcutLabel={
								bindings.showOutline
									? formatKeyBinding(bindings.showOutline)
									: ""
							}
							items={outlineItems}
							currentOffset={primarySelection.active}
							onSelect={handleSelectOutlineItem}
							onClose={handleCloseOutline}
						/>
					)}
				</div>

				{showKeymapSidebar && (
					<aside className="flex w-64 shrink-0 flex-col border-l border-border bg-muted/20 p-2.5 min-h-0">
						<EditorKeymapPanel
							keymapConfig={keymapConfig}
							activeCommandIds={activeCommandIds}
							activeCapabilities={activeCapabilities}
							onKeymapChange={setKeymapConfig}
							onExecuteCommand={(cmdId) => executeCommand(cmdId, true)}
						/>
					</aside>
				)}
			</div>

			{showStatusBar && (
				<div
					data-slot="idea-editor-status-bar"
					className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/30 px-2.5 py-1 text-[11px] text-muted-foreground"
				>
					<span className="font-mono tabular-nums text-foreground">
						Ln {primaryLC.line + 1}, Col {primaryLC.column + 1}
					</span>

					{resolvedFeatures.multiCursor && (
						<Badge
							variant={normSelections.length > 1 ? "default" : "secondary"}
							className="h-4 px-1.5 text-[10px] tabular-nums"
						>
							光标 {normSelections.length}
						</Badge>
					)}

					<span className="font-mono">
						{activeCapabilities.has("ast")
							? `AST: ${astNodeType}`
							: `区间: ${astNodeType}`}
					</span>

					<span className="truncate">{lastActionTitle}</span>

					<div className="flex-1" />

					<span>{activeLanguageMeta.label}</span>
				</div>
			)}
		</div>
	);
}
