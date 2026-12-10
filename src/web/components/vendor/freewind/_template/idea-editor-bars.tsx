import { cn } from "cn";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { Badge } from "@/registry/bases/base/ui/badge";
import { Button } from "@/registry/bases/base/ui/button";
import { Input } from "@/registry/bases/base/ui/input";
import { ScrollArea } from "@/registry/bases/base/ui/scroll-area";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/registry/bases/base/ui/select";
import { Separator } from "@/registry/bases/base/ui/separator";
import {
	COMMAND_META_MAP,
	createDefaultKeymapConfig,
	EDITOR_COMMANDS,
	findConflictingCommands,
	formatSelectionModifier,
} from "./idea-editor-keymap";
import {
	COMMAND_GROUPS,
	type EditorCapability,
	type EditorCommandId,
	type KeymapConfig,
	type OutlineItem,
	type OutlineItemKind,
} from "./idea-editor-types";
import {
	formatKeyBinding,
	isSameKeyBinding,
	type KeyBinding,
	type KeyModifier,
	type ReservedShortcut,
	ShortcutRecorder,
} from "./shortcut-recorder";
import {
	FW_CONTROL_RADIUS,
	FW_ITEM_RADIUS,
	FW_POPOVER_SURFACE,
	FW_TEXT_BODY,
} from "./style-variants";

export interface EditorSearchBarProps {
	query: string;
	replaceQuery: string;
	isReplaceMode: boolean;
	allowReplace: boolean;
	matchCount: number;
	activeMatchIndex: number | null;
	focusTick: number;
	onQueryChange: (nextQuery: string) => void;
	onReplaceQueryChange: (nextReplace: string) => void;
	onToggleReplaceMode: () => void;
	onFindPrev: () => void;
	onFindNext: () => void;
	onReplaceCurrent: () => void;
	onReplaceAll: () => void;
	onClose: () => void;
}

export function EditorSearchBar({
	query,
	replaceQuery,
	isReplaceMode,
	allowReplace,
	matchCount,
	activeMatchIndex,
	focusTick,
	onQueryChange,
	onReplaceQueryChange,
	onToggleReplaceMode,
	onFindPrev,
	onFindNext,
	onReplaceCurrent,
	onReplaceAll,
	onClose,
}: EditorSearchBarProps) {
	const findInputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		const input = findInputRef.current;
		if (input) {
			input.focus();
			input.select();
		}
	}, [focusTick]);

	const statusText = !query
		? "0 / 0"
		: matchCount === 0
			? "无匹配"
			: `${(activeMatchIndex ?? 0) + 1} / ${matchCount}`;

	return (
		<div
			data-slot="idea-editor-search-bar"
			className="flex flex-col gap-1.5 border-b border-border bg-muted/40 px-2.5 py-1.5"
		>
			<div className="flex flex-wrap items-center gap-1.5">
				<Input
					ref={findInputRef}
					type="text"
					className="h-7 w-44 text-xs"
					placeholder="查找..."
					aria-label="查找文本"
					value={query}
					onChange={(e) => onQueryChange(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							if (e.shiftKey) onFindPrev();
							else onFindNext();
						} else if (e.key === "Escape") {
							e.preventDefault();
							e.stopPropagation();
							onClose();
						}
					}}
				/>

				<span className="min-w-12 text-center font-mono text-xs text-muted-foreground tabular-nums">
					{statusText}
				</span>

				<Button
					type="button"
					size="icon-xs"
					variant="ghost"
					aria-label="上一个匹配"
					disabled={matchCount === 0}
					onClick={onFindPrev}
				>
					<IconPlaceholder
						lucide="ChevronUpIcon"
						tabler="IconChevronUp"
						hugeicons="ArrowUp01Icon"
						phosphor="CaretUpIcon"
						remixicon="RiArrowUpSLine"
					/>
				</Button>

				<Button
					type="button"
					size="icon-xs"
					variant="ghost"
					aria-label="下一个匹配"
					disabled={matchCount === 0}
					onClick={onFindNext}
				>
					<IconPlaceholder
						lucide="ChevronDownIcon"
						tabler="IconChevronDown"
						hugeicons="ArrowDown01Icon"
						phosphor="CaretDownIcon"
						remixicon="RiArrowDownSLine"
					/>
				</Button>

				{allowReplace && (
					<Button
						type="button"
						size="xs"
						variant={isReplaceMode ? "secondary" : "outline"}
						onClick={onToggleReplaceMode}
					>
						替换
					</Button>
				)}

				<div className="flex-1" />

				<Button
					type="button"
					size="icon-xs"
					variant="ghost"
					aria-label="关闭查找栏"
					onClick={onClose}
				>
					<IconPlaceholder
						lucide="XIcon"
						tabler="IconX"
						hugeicons="Cancel01Icon"
						phosphor="XIcon"
						remixicon="RiCloseLine"
					/>
				</Button>
			</div>

			{allowReplace && isReplaceMode && (
				<div className="flex flex-wrap items-center gap-1.5">
					<Input
						type="text"
						className="h-7 w-44 text-xs"
						placeholder="替换为..."
						aria-label="替换文本"
						value={replaceQuery}
						onChange={(e) => onReplaceQueryChange(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Escape") {
								e.preventDefault();
								e.stopPropagation();
								onClose();
							} else if (e.key === "Enter") {
								e.preventDefault();
								onReplaceCurrent();
							}
						}}
					/>

					<Button
						type="button"
						size="xs"
						variant="outline"
						disabled={activeMatchIndex === null}
						onClick={onReplaceCurrent}
					>
						替换当前
					</Button>

					<Button
						type="button"
						size="xs"
						variant="outline"
						disabled={matchCount === 0}
						onClick={onReplaceAll}
					>
						全部替换
					</Button>
				</div>
			)}
		</div>
	);
}

export interface EditorGotoLineBarProps {
	currentLine: number;
	currentColumn: number;
	totalLines: number;
	focusTick: number;
	onJump: (line: number, column: number) => void;
	onClose: () => void;
}

function parseLineColumnInput(
	raw: string,
): { line: number; column: number } | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	const match = /^(\d+)(?::(\d+))?$/.exec(trimmed);
	if (!match) return null;
	const line = Math.max(1, Number.parseInt(match[1], 10));
	const column = match[2] ? Math.max(1, Number.parseInt(match[2], 10)) : 1;
	return { line, column };
}

export function EditorGotoLineBar({
	currentLine,
	currentColumn,
	totalLines,
	focusTick,
	onJump,
	onClose,
}: EditorGotoLineBarProps) {
	const [value, setValue] = useState(`${currentLine}:${currentColumn}`);
	const inputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		setValue(`${currentLine}:${currentColumn}`);
		const timer = window.setTimeout(() => {
			const input = inputRef.current;
			if (input) {
				input.focus();
				input.select();
			}
		}, 0);
		return () => window.clearTimeout(timer);
	}, [focusTick, currentLine, currentColumn]);

	const parsed = parseLineColumnInput(value);

	const submitJump = () => {
		if (!parsed) return;
		onJump(parsed.line, parsed.column);
	};

	return (
		<div
			data-slot="idea-editor-goto-bar"
			className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/40 px-2.5 py-1.5"
		>
			<span className="text-xs text-muted-foreground">行:列</span>

			<Input
				ref={inputRef}
				type="text"
				className="h-7 w-36 text-xs"
				aria-label="跳转到行:列"
				placeholder={`1 ~ ${totalLines}（如 18:5）`}
				value={value}
				onChange={(e) => setValue(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						e.stopPropagation();
						submitJump();
					} else if (e.key === "Escape") {
						e.preventDefault();
						e.stopPropagation();
						onClose();
					}
				}}
			/>

			<span className="font-mono text-xs text-muted-foreground tabular-nums">
				共 {totalLines} 行
			</span>

			<Button
				type="button"
				size="xs"
				variant="outline"
				disabled={!parsed}
				onClick={submitJump}
			>
				跳转
			</Button>

			<div className="flex-1" />

			<Button
				type="button"
				size="icon-xs"
				variant="ghost"
				aria-label="关闭行跳转"
				onClick={onClose}
			>
				<IconPlaceholder
					lucide="XIcon"
					tabler="IconX"
					hugeicons="Cancel01Icon"
					phosphor="XIcon"
					remixicon="RiCloseLine"
				/>
			</Button>
		</div>
	);
}

const OUTLINE_KIND_BADGE: Record<OutlineItemKind, string> = {
	interface: "I",
	class: "C",
	struct: "S",
	property: "P",
	method: "M",
	function: "F",
	variable: "V",
	heading: "H",
};

export interface EditorOutlineOverlayProps {
	fileName: string;
	shortcutLabel: string;
	items: OutlineItem[];
	currentOffset: number;
	onSelect: (item: OutlineItem) => void;
	onClose: () => void;
}

export function EditorOutlineOverlay({
	fileName,
	shortcutLabel,
	items,
	currentOffset,
	onSelect,
	onClose,
}: EditorOutlineOverlayProps) {
	const containerRef = useRef<HTMLDivElement | null>(null);

	const initialIndex = (() => {
		if (items.length === 0) return -1;
		let best = 0;
		for (let i = 0; i < items.length; i += 1) {
			if (items[i].offset <= currentOffset) best = i;
			else break;
		}
		return best;
	})();

	const [activeIndex, setActiveIndex] = useState<number>(initialIndex);

	useEffect(() => {
		const timer = window.setTimeout(() => {
			containerRef.current?.focus();
		}, 0);
		return () => window.clearTimeout(timer);
	}, []);

	const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			onClose();
			return;
		}

		if (items.length === 0) return;

		if (event.key === "ArrowDown") {
			event.preventDefault();
			event.stopPropagation();
			setActiveIndex((idx) => (idx + 1) % items.length);
			return;
		}

		if (event.key === "ArrowUp") {
			event.preventDefault();
			event.stopPropagation();
			setActiveIndex((idx) => (idx - 1 + items.length) % items.length);
			return;
		}

		if (event.key === "Enter" && activeIndex >= 0 && items[activeIndex]) {
			event.preventDefault();
			event.stopPropagation();
			onSelect(items[activeIndex]);
		}
	};

	return (
		<div
			className="absolute inset-0 z-20 flex items-start justify-center bg-background/40 pt-6 backdrop-blur-[1px]"
			onMouseDown={(e) => {
				if (e.target === e.currentTarget) {
					onClose();
				}
			}}
		>
			<div
				ref={containerRef}
				role="dialog"
				aria-modal="true"
				aria-label="文件大纲"
				tabIndex={-1}
				onKeyDown={handleKeyDown}
				className={cn(
					"flex max-h-[82%] w-[340px] max-w-[calc(100%-24px)] flex-col overflow-hidden outline-none",
					FW_POPOVER_SURFACE,
				)}
			>
				<div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-2">
					<span className="text-xs font-semibold text-foreground">
						{fileName}
					</span>
					{shortcutLabel && (
						<Badge variant="outline" className="font-mono text-[11px]">
							{shortcutLabel}
						</Badge>
					)}
					<div className="flex-1" />
					<Button
						type="button"
						size="icon-xs"
						variant="ghost"
						aria-label="关闭大纲"
						onClick={onClose}
					>
						<IconPlaceholder
							lucide="XIcon"
							tabler="IconX"
							hugeicons="Cancel01Icon"
							phosphor="XIcon"
							remixicon="RiCloseLine"
						/>
					</Button>
				</div>

				<ScrollArea className="max-h-72">
					<div className="flex flex-col gap-0.5 p-1.5">
						{items.length === 0 ? (
							<div className="px-3 py-5 text-center text-xs text-muted-foreground">
								当前文档暂无大纲符号
							</div>
						) : (
							items.map((item, idx) => (
								<button
									key={item.id}
									type="button"
									className={cn(
										"flex w-full items-center gap-2 px-2 py-1 text-left text-xs transition-colors",
										FW_ITEM_RADIUS,
										idx === activeIndex
											? "bg-accent text-accent-foreground"
											: "hover:bg-muted/70 text-foreground",
									)}
									style={{ paddingLeft: 8 + item.depth * 16 }}
									onMouseEnter={() => setActiveIndex(idx)}
									onClick={() => onSelect(item)}
								>
									<Badge
										variant="outline"
										className="size-5 justify-center p-0 font-mono text-[10px]"
									>
										{OUTLINE_KIND_BADGE[item.kind]}
									</Badge>
									<span className="min-w-0 flex-1 truncate font-mono">
										{item.name}
									</span>
									<span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
										:{item.line}
									</span>
								</button>
							))
						)}
					</div>
				</ScrollArea>
			</div>
		</div>
	);
}

const SELECTION_MODIFIER_OPTIONS: KeyModifier[] = [
	"shift",
	"ctrl",
	"alt",
	"meta",
];

const CANCEL_KEY_PRESETS: { id: string; binding: KeyBinding }[] = [
	{ id: "escape", binding: { code: "Escape", keyLabel: "⎋", modifiers: [] } },
	{
		id: "ctrl_escape",
		binding: { code: "Escape", keyLabel: "⎋", modifiers: ["ctrl"] },
	},
	{
		id: "alt_escape",
		binding: { code: "Escape", keyLabel: "⎋", modifiers: ["alt"] },
	},
	{
		id: "shift_escape",
		binding: { code: "Escape", keyLabel: "⎋", modifiers: ["shift"] },
	},
];

export interface EditorKeymapPanelProps {
	keymapConfig: KeymapConfig;
	activeCommandIds: ReadonlySet<EditorCommandId>;
	activeCapabilities: ReadonlySet<EditorCapability>;
	onKeymapChange: (next: KeymapConfig) => void;
	onExecuteCommand: (commandId: EditorCommandId) => void;
	onCloseParent?: () => void;
}

export function EditorKeymapPanel({
	keymapConfig,
	activeCommandIds,
	activeCapabilities,
	onKeymapChange,
	onExecuteCommand,
	onCloseParent,
}: EditorKeymapPanelProps) {
	const { bindings, selectionModifier } = keymapConfig;
	const getCommandTitle = (id: EditorCommandId) => {
		const meta = COMMAND_META_MAP[id];
		return !activeCapabilities.has("ast") && meta.plainTitle
			? meta.plainTitle
			: meta.title;
	};

	const activeList = useMemo(
		() => EDITOR_COMMANDS.filter((c) => activeCommandIds.has(c.id)),
		[activeCommandIds],
	);

	const selectedCancelId =
		CANCEL_KEY_PRESETS.find((p) =>
			isSameKeyBinding(bindings.collapseToSingleCursor, p.binding),
		)?.id ?? "none";

	return (
		<div className="flex h-full min-h-0 flex-col gap-2.5">
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs font-semibold text-muted-foreground">
					通用控制
				</span>
				<div className="flex items-center gap-1">
					<Button
						type="button"
						size="xs"
						variant="outline"
						onClick={() =>
							onKeymapChange({ bindings: {}, selectionModifier: null })
						}
					>
						清空全部
					</Button>
					<Button
						type="button"
						size="xs"
						variant="outline"
						onClick={() => onKeymapChange(createDefaultKeymapConfig())}
					>
						恢复默认
					</Button>
				</div>
			</div>

			<div className="flex items-center justify-between gap-2">
				<span className={cn("text-xs text-foreground", FW_TEXT_BODY)}>
					跳转时同时选中
				</span>
				<Select
					value={selectionModifier ?? "none"}
					onValueChange={(val) => {
						onKeymapChange({
							...keymapConfig,
							selectionModifier:
								val && val !== "none" ? (val as KeyModifier) : null,
						});
					}}
				>
					<SelectTrigger size="sm" aria-label="跳转时同时选中">
						<SelectValue>
							{selectionModifier
								? formatSelectionModifier(selectionModifier)
								: "无（关闭）"}
						</SelectValue>
					</SelectTrigger>
					<SelectContent>
						{SELECTION_MODIFIER_OPTIONS.map((mod) => (
							<SelectItem key={mod} value={mod}>
								{formatSelectionModifier(mod)}
							</SelectItem>
						))}
						<SelectItem value="none">无（关闭）</SelectItem>
					</SelectContent>
				</Select>
			</div>

			{activeCommandIds.has("collapseToSingleCursor") && (
				<div className="flex items-center justify-between gap-2">
					<Button
						type="button"
						size="xs"
						variant="ghost"
						className="justify-start px-1 font-normal"
						onClick={() => {
							onExecuteCommand("collapseToSingleCursor");
							onCloseParent?.();
						}}
					>
						取消选区/多光标
					</Button>
					<Select
						value={selectedCancelId}
						onValueChange={(val) => {
							const preset = CANCEL_KEY_PRESETS.find((p) => p.id === val);
							const nextBindings = { ...bindings };
							if (preset) {
								nextBindings.collapseToSingleCursor = preset.binding;
							} else {
								delete nextBindings.collapseToSingleCursor;
							}
							onKeymapChange({ ...keymapConfig, bindings: nextBindings });
						}}
					>
						<SelectTrigger size="sm" aria-label="取消选区/多光标">
							<SelectValue>
								{(() => {
									const preset = CANCEL_KEY_PRESETS.find(
										(p) => p.id === selectedCancelId,
									);
									if (!preset) return "无（关闭）";
									return preset.id === "escape"
										? "⎋ Esc"
										: formatKeyBinding(preset.binding);
								})()}
							</SelectValue>
						</SelectTrigger>
						<SelectContent>
							{CANCEL_KEY_PRESETS.map((preset) => (
								<SelectItem key={preset.id} value={preset.id}>
									{preset.id === "escape"
										? "⎋ Esc"
										: formatKeyBinding(preset.binding)}
								</SelectItem>
							))}
							<SelectItem value="none">无（关闭）</SelectItem>
						</SelectContent>
					</Select>
				</div>
			)}

			<Separator />

			<ScrollArea className="min-h-0 flex-1 pr-2">
				<div className="flex flex-col gap-3 pb-2">
					{COMMAND_GROUPS.map((group) => {
						const cmds = activeList.filter((c) => c.group === group);
						if (cmds.length === 0) return null;
						return (
							<div key={group} className="flex flex-col gap-1">
								<div className="px-1 text-[11px] font-semibold text-muted-foreground">
									{!activeCapabilities.has("ast") && group === "AST 与括号"
										? "选区与括号"
										: group}
								</div>
								{cmds.map((cmd) => {
									const conflicts = findConflictingCommands(
										bindings,
										cmd.id,
										activeCommandIds,
									);
									const reservedCombos: ReservedShortcut[] = activeList
										.filter((other) => other.id !== cmd.id && bindings[other.id])
										.map((other) => ({
											label: getCommandTitle(other.id),
											binding: bindings[other.id] as KeyBinding,
										}));
									const conflictText =
										conflicts.length > 0
											? `与 ${conflicts.map((id) => getCommandTitle(id)).join("、")} 冲突`
											: undefined;

									return (
										<div
											key={cmd.id}
											className={cn(
												"flex items-center justify-between gap-2 px-1.5 py-0.5 hover:bg-muted/50",
												FW_CONTROL_RADIUS,
											)}
										>
											<button
												type="button"
												className="min-w-0 flex-1 truncate text-left text-xs text-foreground hover:text-primary cursor-pointer"
												onClick={() => {
													onExecuteCommand(cmd.id);
													onCloseParent?.();
												}}
											>
												{getCommandTitle(cmd.id)}
											</button>

											<ShortcutRecorder
												size="xs"
												variant="ghost"
												placeholder="-"
												value={bindings[cmd.id] ?? null}
												reservedCombos={reservedCombos}
												conflictMessage={conflictText}
												onValueChange={(nextBinding) => {
													const nextBindings = { ...bindings };
													if (nextBinding) {
														nextBindings[cmd.id] = nextBinding;
													} else {
														delete nextBindings[cmd.id];
													}
													onKeymapChange({
														...keymapConfig,
														bindings: nextBindings,
													});
												}}
											/>
										</div>
									);
								})}
							</div>
						);
					})}
				</div>
			</ScrollArea>
		</div>
	);
}
