import type {
	EditorCapability,
	EditorCommandId,
	EditorCommandMeta,
	IdeaEditorFeatures,
	KeymapConfig,
	KeymapMap,
	MatchedCommand,
} from "./idea-editor-types";
import {
	extractModifiers,
	IS_MAC,
	isSameKeyBinding,
	type KeyBinding,
	type KeyModifier,
	matchesKeyBinding,
	readableKeyLabel,
} from "./shortcut-recorder";

export const EDITOR_COMMANDS: EditorCommandMeta[] = [
	// 光标与词导航
	{ id: "moveToLineStart", group: "光标与词导航", title: "跳到行首" },
	{ id: "moveToLineEnd", group: "光标与词导航", title: "跳到行尾" },
	{ id: "moveToFileStart", group: "光标与词导航", title: "跳到文件头" },
	{ id: "moveToFileEnd", group: "光标与词导航", title: "跳到文件尾" },
	{ id: "moveWordLeft", group: "光标与词导航", title: "前跳一个词" },
	{ id: "moveWordRight", group: "光标与词导航", title: "后跳一个词" },
	{ id: "gotoLine", group: "光标与词导航", title: "跳转到指定行" },

	// 行编辑
	{
		id: "deleteLine",
		group: "行编辑",
		title: "删除当前行",
		mutatesText: true,
	},
	{
		id: "duplicateLine",
		group: "行编辑",
		title: "复制行到下方",
		mutatesText: true,
	},
	{
		id: "splitLine",
		group: "行编辑",
		title: "折成两行但光标不变",
		mutatesText: true,
	},
	{
		id: "joinLines",
		group: "行编辑",
		title: "合并相邻两行",
		mutatesText: true,
	},
	{
		id: "insertLineBelow",
		group: "行编辑",
		title: "下方插入新行",
		mutatesText: true,
	},
	{
		id: "insertLineAbove",
		group: "行编辑",
		title: "上方插入新行",
		mutatesText: true,
	},
	{
		id: "moveLineUp",
		group: "行编辑",
		title: "向上移动行",
		mutatesText: true,
	},
	{
		id: "moveLineDown",
		group: "行编辑",
		title: "向下移动行",
		mutatesText: true,
	},
	{
		id: "toggleLineComment",
		group: "行编辑",
		title: "注释/取消注释",
		requiredCapability: "comment",
		mutatesText: true,
	},
	{
		id: "formatCode",
		group: "行编辑",
		title: "格式化代码",
		requiredCapability: "format",
		mutatesText: true,
	},

	// 通用按键
	{ id: "collapseToSingleCursor", group: "通用按键", title: "取消选区/多光标" },

	// 多光标
	{ id: "cloneCaretBelow", group: "多光标", title: "向下增/收列光标" },
	{ id: "cloneCaretAbove", group: "多光标", title: "向上增/收列光标" },
	{ id: "selectNextOccurrence", group: "多光标", title: "选中下一个匹配" },
	{ id: "unselectOccurrence", group: "多光标", title: "回退上一个匹配" },
	{ id: "selectAllOccurrences", group: "多光标", title: "选中全部匹配" },

	// AST 与括号
	{
		id: "expandSelection",
		group: "AST 与括号",
		title: "AST 扩大选区",
		plainTitle: "扩大选区",
	},
	{
		id: "shrinkSelection",
		group: "AST 与括号",
		title: "AST 缩小选区",
		plainTitle: "缩小选区",
	},
	{
		id: "jumpToEnclosingOpenBracket",
		group: "AST 与括号",
		title: "跳到外层左括号",
	},
	{ id: "jumpToInnerBracket", group: "AST 与括号", title: "内收左括号" },
	{
		id: "jumpToMatchingBracket",
		group: "AST 与括号",
		title: "跳到匹配括号",
	},
	{
		id: "showOutline",
		group: "AST 与括号",
		title: "显示大纲",
		requiredCapability: "outline",
	},
	{
		id: "prevOutlineItem",
		group: "AST 与括号",
		title: "上一个大纲字段",
		requiredCapability: "outline",
	},
	{
		id: "nextOutlineItem",
		group: "AST 与括号",
		title: "下一个大纲字段",
		requiredCapability: "outline",
	},

	// 查找与替换
	{ id: "openFind", group: "查找与替换", title: "查找" },
	{ id: "openReplace", group: "查找与替换", title: "替换" },
];

export const COMMAND_META_MAP: Record<EditorCommandId, EditorCommandMeta> =
	Object.fromEntries(EDITOR_COMMANDS.map((item) => [item.id, item])) as Record<
		EditorCommandId,
		EditorCommandMeta
	>;

export const CURSOR_JUMP_COMMANDS = new Set<EditorCommandId>([
	"moveToLineStart",
	"moveToLineEnd",
	"moveToFileStart",
	"moveToFileEnd",
	"moveWordLeft",
	"moveWordRight",
	"jumpToEnclosingOpenBracket",
	"jumpToMatchingBracket",
]);

export function isCommandEnabledByFeatures(
	commandId: EditorCommandId,
	features: Required<IdeaEditorFeatures>,
	readOnly: boolean,
): boolean {
	if (readOnly && COMMAND_META_MAP[commandId]?.mutatesText) {
		return false;
	}
	switch (commandId) {
		case "openFind":
			return features.find;
		case "openReplace":
			return features.find && features.replace && !readOnly;
		case "gotoLine":
			return features.gotoLine;
		case "showOutline":
		case "prevOutlineItem":
		case "nextOutlineItem":
			return features.outline;
		case "cloneCaretBelow":
		case "cloneCaretAbove":
		case "selectNextOccurrence":
		case "unselectOccurrence":
		case "selectAllOccurrences":
			return features.multiCursor;
		case "formatCode":
			return features.format;
		case "toggleLineComment":
			return features.comment;
		case "expandSelection":
		case "shrinkSelection":
			return features.expandSelection;
		case "jumpToEnclosingOpenBracket":
		case "jumpToInnerBracket":
		case "jumpToMatchingBracket":
			return features.brackets;
		default:
			return true;
	}
}

export function isCommandSupported(
	commandId: EditorCommandId,
	capabilities: ReadonlySet<EditorCapability>,
): boolean {
	const required = COMMAND_META_MAP[commandId]?.requiredCapability;
	return !required || capabilities.has(required);
}

export function formatSelectionModifier(mod: KeyModifier): string {
	if (IS_MAC) {
		const names: Record<KeyModifier, string> = {
			shift: "⇧ Shift",
			ctrl: "⌃ Control",
			alt: "⌥ Option",
			meta: "⌘ Command",
		};
		return names[mod];
	}
	const names: Record<KeyModifier, string> = {
		shift: "Shift",
		ctrl: "Ctrl",
		alt: "Alt",
		meta: "Meta",
	};
	return names[mod];
}

export function matchesBindingWithExtraModifier(
	binding: KeyBinding,
	event: KeyboardEvent,
	extraModifier: KeyModifier,
): boolean {
	if (event.code !== binding.code) return false;
	if (binding.modifiers.includes(extraModifier)) return false;
	const eventMods = extractModifiers(event);
	if (!eventMods.includes(extraModifier)) return false;
	const stripped = eventMods.filter((m) => m !== extraModifier);
	if (stripped.length !== binding.modifiers.length) return false;
	const sortedA = [...stripped].sort();
	const sortedB = [...binding.modifiers].sort();
	return sortedA.every((item, idx) => item === sortedB[idx]);
}

function kb(
	code: string,
	modifiers: KeyModifier[],
	keyLabel?: string,
): KeyBinding {
	return {
		code,
		keyLabel: keyLabel ?? readableKeyLabel(code, code),
		modifiers,
	};
}

export function createDefaultBindings(): KeymapMap {
	if (IS_MAC) {
		return {
			moveToLineStart: kb("ArrowLeft", ["meta"]),
			moveToLineEnd: kb("ArrowRight", ["meta"]),
			moveToFileStart: kb("ArrowUp", ["meta"]),
			moveToFileEnd: kb("ArrowDown", ["meta"]),
			moveWordLeft: kb("ArrowLeft", ["alt"]),
			moveWordRight: kb("ArrowRight", ["alt"]),
			gotoLine: kb("KeyG", ["meta"]),
			deleteLine: kb("KeyY", ["meta"]),
			duplicateLine: kb("KeyD", ["meta"]),
			splitLine: kb("Enter", ["meta"]),
			joinLines: kb("KeyJ", ["shift", "meta"]),
			insertLineBelow: kb("Enter", ["shift"]),
			insertLineAbove: kb("Enter", ["shift", "meta"]),
			moveLineUp: kb("ArrowUp", ["alt"]),
			moveLineDown: kb("ArrowDown", ["alt"]),
			toggleLineComment: kb("Slash", ["meta"]),
			formatCode: kb("KeyL", ["alt", "meta"]),
			cloneCaretBelow: kb("ArrowDown", ["ctrl", "shift"]),
			cloneCaretAbove: kb("ArrowUp", ["ctrl", "shift"]),
			selectNextOccurrence: kb("KeyG", ["ctrl"]),
			unselectOccurrence: kb("KeyG", ["ctrl", "shift"]),
			selectAllOccurrences: kb("KeyG", ["ctrl", "meta"]),
			collapseToSingleCursor: kb("Escape", []),
			expandSelection: kb("KeyE", ["meta"]),
			shrinkSelection: kb("KeyE", ["shift", "meta"]),
			jumpToEnclosingOpenBracket: kb("BracketLeft", ["meta"]),
			jumpToInnerBracket: kb("BracketLeft", ["shift", "meta"]),
			jumpToMatchingBracket: kb("BracketRight", ["meta"]),
			showOutline: kb("F12", ["meta"]),
			prevOutlineItem: kb("ArrowUp", ["ctrl"]),
			nextOutlineItem: kb("ArrowDown", ["ctrl"]),
			openFind: kb("KeyF", ["meta"]),
			openReplace: kb("KeyR", ["meta"]),
		};
	}

	return {
		moveToLineStart: kb("Home", []),
		moveToLineEnd: kb("End", []),
		moveToFileStart: kb("Home", ["ctrl"]),
		moveToFileEnd: kb("End", ["ctrl"]),
		moveWordLeft: kb("ArrowLeft", ["ctrl"]),
		moveWordRight: kb("ArrowRight", ["ctrl"]),
		gotoLine: kb("KeyG", ["ctrl"]),
		deleteLine: kb("KeyY", ["ctrl"]),
		duplicateLine: kb("KeyD", ["ctrl"]),
		splitLine: kb("Enter", ["ctrl"]),
		joinLines: kb("KeyJ", ["ctrl", "shift"]),
		insertLineBelow: kb("Enter", ["shift"]),
		insertLineAbove: kb("Enter", ["ctrl", "alt"]),
		moveLineUp: kb("ArrowUp", ["alt", "shift"]),
		moveLineDown: kb("ArrowDown", ["alt", "shift"]),
		toggleLineComment: kb("Slash", ["ctrl"]),
		formatCode: kb("KeyL", ["ctrl", "alt"]),
		cloneCaretBelow: kb("ArrowDown", ["ctrl", "alt"]),
		cloneCaretAbove: kb("ArrowUp", ["ctrl", "alt"]),
		selectNextOccurrence: kb("KeyJ", ["alt"]),
		unselectOccurrence: kb("KeyJ", ["alt", "shift"]),
		selectAllOccurrences: kb("KeyJ", ["ctrl", "alt", "shift"]),
		collapseToSingleCursor: kb("Escape", []),
		expandSelection: kb("KeyW", ["ctrl"]),
		shrinkSelection: kb("KeyW", ["ctrl", "shift"]),
		jumpToEnclosingOpenBracket: kb("BracketLeft", ["ctrl"]),
		jumpToInnerBracket: kb("BracketLeft", ["ctrl", "shift"]),
		jumpToMatchingBracket: kb("KeyM", ["ctrl"]),
		showOutline: kb("F12", ["ctrl"]),
		prevOutlineItem: kb("ArrowUp", ["ctrl"]),
		nextOutlineItem: kb("ArrowDown", ["ctrl"]),
		openFind: kb("KeyF", ["ctrl"]),
		openReplace: kb("KeyR", ["ctrl"]),
	};
}

export function createDefaultKeymapConfig(): KeymapConfig {
	return {
		bindings: createDefaultBindings(),
		selectionModifier: "shift",
	};
}

export function matchCommandWithSelection(
	bindings: KeymapMap,
	selectionModifier: KeyModifier | null,
	event: KeyboardEvent,
	activeCommandIds?: ReadonlySet<EditorCommandId>,
): MatchedCommand | null {
	for (const cmd of EDITOR_COMMANDS) {
		if (activeCommandIds && !activeCommandIds.has(cmd.id)) continue;
		const binding = bindings[cmd.id];
		if (binding && matchesKeyBinding(binding, event)) {
			return { commandId: cmd.id, extendSelection: false };
		}
	}

	if (selectionModifier) {
		for (const cmd of EDITOR_COMMANDS) {
			if (activeCommandIds && !activeCommandIds.has(cmd.id)) continue;
			if (!CURSOR_JUMP_COMMANDS.has(cmd.id)) continue;
			const binding = bindings[cmd.id];
			if (
				binding &&
				matchesBindingWithExtraModifier(binding, event, selectionModifier)
			) {
				return { commandId: cmd.id, extendSelection: true };
			}
		}
	}

	return null;
}

export function findConflictingCommands(
	bindings: KeymapMap,
	targetId: EditorCommandId,
	activeCommandIds?: ReadonlySet<EditorCommandId>,
): EditorCommandId[] {
	const targetBinding = bindings[targetId];
	if (!targetBinding) return [];

	return EDITOR_COMMANDS.filter(
		(cmd) =>
			cmd.id !== targetId &&
			(!activeCommandIds || activeCommandIds.has(cmd.id)) &&
			isSameKeyBinding(bindings[cmd.id], targetBinding),
	).map((cmd) => cmd.id);
}
