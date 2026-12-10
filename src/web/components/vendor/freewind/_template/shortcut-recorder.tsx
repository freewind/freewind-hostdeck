import { cn } from "cn";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { Badge } from "@/registry/bases/base/ui/badge";
import { Button } from "@/registry/bases/base/ui/button";
import { Kbd, KbdGroup } from "@/registry/bases/base/ui/kbd";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/registry/bases/base/ui/tooltip";
import { useControllableState } from "./hooks/use-controllable-state";
import { FW_TEXT_BODY } from "./style-variants";

export type KeyModifier = "ctrl" | "alt" | "shift" | "meta";

export interface KeyBinding {
	/** 物理按键编码（如 KeyD、ArrowUp、BracketLeft），避免 macOS Option 字符变形。 */
	code: string;
	/** 展示给用户的简短键名（如 D、↑、[、↩）。 */
	keyLabel: string;
	/** 必须同时按下的修饰键集合。 */
	modifiers: KeyModifier[];
}

export interface ReservedShortcut {
	binding: KeyBinding;
	label?: string;
}

export type ShortcutDisplayMode = "symbol" | "text";
export type ShortcutPlatform = "auto" | "mac" | "pc";
export type ShortcutRenderStyle = "kbd" | "badge" | "text";

export interface ShortcutRecorderProps {
	value?: KeyBinding | null;
	defaultValue?: KeyBinding | null;
	onValueChange?: (binding: KeyBinding | null) => void;
	recording?: boolean;
	defaultRecording?: boolean;
	onRecordingChange?: (recording: boolean) => void;
	/** 按下不符合规则或冲突被拒时的回调。 */
	onReject?: (reason: string, candidate: KeyBinding) => void;
	/** 是否显示清空按钮，默认 true。 */
	allowClear?: boolean;
	disabled?: boolean;
	readOnly?: boolean;
	/** 未绑定且非录制态时的占位文案。 */
	placeholder?: string;
	/** 录制态占位文案。 */
	recordingPlaceholder?: string;
	/** 是否允许单独录制修饰键（如仅按 Shift 或 Cmd），默认 false。 */
	allowModifierOnly?: boolean;
	/** 是否强制要求至少包含一个修饰键（禁止单键），默认 false。 */
	requireModifier?: boolean;
	/** 允许使用的修饰键白名单；不传则全部允许。 */
	allowedModifiers?: readonly KeyModifier[];
	/** 保留或已有快捷键列表，用于内置冲突检测。 */
	reservedCombos?: readonly ReservedShortcut[];
	/** 命中 reservedCombos 时的策略：warn（允许绑定并标红/黄警告）或 reject（拒绝本次绑定）。 */
	conflictBehavior?: "warn" | "reject";
	/** 外部传入的冲突或错误提示（优先级高于内置冲突检测）。 */
	conflictMessage?: string;
	/** 自定义校验函数：返回非空字符串表示拒绝绑定并展示原因。 */
	validate?: (binding: KeyBinding) => string | null | undefined;
	/** 快捷键渲染格式：symbol（⌘⇧[）或 text（Cmd+Shift+[）。 */
	displayMode?: ShortcutDisplayMode;
	/** 展示平台习惯：auto（按当前 OS 自动识别）、mac 或 pc。 */
	platform?: ShortcutPlatform;
	/** 值渲染风格：kbd（按键帽）、badge（徽章）或 text（纯文本）。 */
	renderStyle?: ShortcutRenderStyle;
	size?: "xs" | "sm" | "default";
	variant?: "outline" | "secondary" | "ghost";
	"aria-label"?: string;
	className?: string;
}

export const IS_MAC =
	typeof navigator !== "undefined" &&
	/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

const MODIFIER_ORDER: Record<KeyModifier, number> = {
	ctrl: 0,
	alt: 1,
	shift: 2,
	meta: 3,
};

const MAC_MODIFIER_SYMBOL: Record<KeyModifier, string> = {
	ctrl: "⌃",
	alt: "⌥",
	shift: "⇧",
	meta: "⌘",
};

const MAC_MODIFIER_TEXT: Record<KeyModifier, string> = {
	ctrl: "Ctrl",
	alt: "Opt",
	shift: "Shift",
	meta: "Cmd",
};

const PC_MODIFIER_TEXT: Record<KeyModifier, string> = {
	ctrl: "Ctrl",
	alt: "Alt",
	shift: "Shift",
	meta: "Win",
};

export const PURE_MODIFIER_CODES = new Set([
	"ShiftLeft",
	"ShiftRight",
	"ControlLeft",
	"ControlRight",
	"AltLeft",
	"AltRight",
	"MetaLeft",
	"MetaRight",
	"CapsLock",
]);

function resolveIsMac(platform: ShortcutPlatform = "auto"): boolean {
	if (platform === "mac") return true;
	if (platform === "pc") return false;
	return IS_MAC;
}

export function sortModifiers(
	modifiers: readonly KeyModifier[],
): KeyModifier[] {
	return [...new Set(modifiers)].sort(
		(a, b) => MODIFIER_ORDER[a] - MODIFIER_ORDER[b],
	);
}

export function extractModifiers(event: KeyboardEvent): KeyModifier[] {
	const mods: KeyModifier[] = [];
	if (event.ctrlKey) mods.push("ctrl");
	if (event.altKey) mods.push("alt");
	if (event.shiftKey) mods.push("shift");
	if (event.metaKey) mods.push("meta");
	return sortModifiers(mods);
}

export function readableKeyLabel(code: string, fallbackKey = ""): string {
	const specialLabels: Record<string, string> = {
		Enter: "↩",
		NumpadEnter: "↩",
		Escape: "⎋",
		Tab: "⇥",
		Space: "Space",
		Backspace: "⌫",
		Delete: "⌦",
		ArrowLeft: "←",
		ArrowRight: "→",
		ArrowUp: "↑",
		ArrowDown: "↓",
		Home: "↖",
		End: "↘",
		PageUp: "⇞",
		PageDown: "⇟",
		BracketLeft: "[",
		BracketRight: "]",
		Comma: ",",
		Period: ".",
		Slash: "/",
		Backslash: "\\",
		Semicolon: ";",
		Quote: "'",
		Minus: "-",
		Equal: "=",
		Backquote: "`",
		ShiftLeft: "Shift",
		ShiftRight: "Shift",
		ControlLeft: "Ctrl",
		ControlRight: "Ctrl",
		AltLeft: "Alt",
		AltRight: "Alt",
		MetaLeft: "Meta",
		MetaRight: "Meta",
	};

	if (specialLabels[code]) return specialLabels[code];
	if (code.startsWith("Key") && code.length === 4) {
		return code.slice(3).toUpperCase();
	}
	if (code.startsWith("Digit") && code.length === 6) {
		return code.slice(5);
	}
	if (/^F\d{1,2}$/.test(code)) return code;
	return fallbackKey ? fallbackKey.toUpperCase() : code;
}

function modifierFromCode(code: string): KeyModifier | null {
	if (code === "ShiftLeft" || code === "ShiftRight") return "shift";
	if (code === "ControlLeft" || code === "ControlRight") return "ctrl";
	if (code === "AltLeft" || code === "AltRight") return "alt";
	if (code === "MetaLeft" || code === "MetaRight") return "meta";
	return null;
}

export function keyBindingFromEvent(event: KeyboardEvent): KeyBinding | null {
	if (!event.code || PURE_MODIFIER_CODES.has(event.code)) {
		return null;
	}
	return {
		code: event.code,
		keyLabel: readableKeyLabel(event.code, event.key),
		modifiers: extractModifiers(event),
	};
}

export function formatModifierLabel(
	mod: KeyModifier,
	displayMode: ShortcutDisplayMode = "symbol",
	platform: ShortcutPlatform = "auto",
): string {
	const isMac = resolveIsMac(platform);
	if (isMac && displayMode === "symbol") {
		return MAC_MODIFIER_SYMBOL[mod];
	}
	return isMac ? MAC_MODIFIER_TEXT[mod] : PC_MODIFIER_TEXT[mod];
}

export function formatKeyBindingParts(
	binding: KeyBinding,
	displayMode: ShortcutDisplayMode = "symbol",
	platform: ShortcutPlatform = "auto",
): string[] {
	const modParts = sortModifiers(binding.modifiers).map((m) =>
		formatModifierLabel(m, displayMode, platform),
	);
	const singleMod = modifierFromCode(binding.code);
	const mainLabel = singleMod
		? formatModifierLabel(singleMod, displayMode, platform)
		: binding.keyLabel;
	return [...modParts, mainLabel];
}

export function formatKeyBinding(
	binding: KeyBinding,
	displayMode: ShortcutDisplayMode = "symbol",
	platform: ShortcutPlatform = "auto",
): string {
	const parts = formatKeyBindingParts(binding, displayMode, platform);
	const isMac = resolveIsMac(platform);
	if (isMac && displayMode === "symbol") {
		return parts.join("");
	}
	return parts.join("+");
}

export function formatKeyComboString(binding: KeyBinding): string {
	const modMap: Record<KeyModifier, string> = {
		ctrl: "Ctrl",
		alt: "Alt",
		shift: "Shift",
		meta: "Meta",
	};
	const mods = sortModifiers(binding.modifiers).map((m) => modMap[m]);
	return [...mods, binding.code].join("+");
}

export function isSameKeyBinding(
	a: KeyBinding | null | undefined,
	b: KeyBinding | null | undefined,
): boolean {
	if (!a || !b) return false;
	if (a.code !== b.code) return false;
	const modsA = sortModifiers(a.modifiers);
	const modsB = sortModifiers(b.modifiers);
	return (
		modsA.length === modsB.length &&
		modsA.every((item, idx) => item === modsB[idx])
	);
}

export function matchesKeyBinding(
	binding: KeyBinding,
	event: KeyboardEvent,
): boolean {
	if (event.code !== binding.code) return false;
	const eventMods = extractModifiers(event);
	const bindingMods = sortModifiers(binding.modifiers);
	return (
		eventMods.length === bindingMods.length &&
		eventMods.every((item, idx) => item === bindingMods[idx])
	);
}

/**
 * 独立快捷键录制控件：
 * - 点击进入录制态，捕获物理键码与修饰键组合，Esc 取消，支持一键清空；
 * - 可选允许单修饰键、强制修饰键、白名单过滤、内置保留键冲突检测与自定义校验；
 * - 复用 shadcn Button / Kbd / Badge / Tooltip，自动适配浅暗主题与 8 套风格。
 */
export function ShortcutRecorder({
	value,
	defaultValue = null,
	onValueChange,
	recording,
	defaultRecording = false,
	onRecordingChange,
	onReject,
	allowClear = true,
	disabled = false,
	readOnly = false,
	placeholder = "点击录制",
	recordingPlaceholder = "请按键 (Esc 取消)...",
	allowModifierOnly = false,
	requireModifier = false,
	allowedModifiers,
	reservedCombos,
	conflictBehavior = "warn",
	conflictMessage,
	validate,
	displayMode = "symbol",
	platform = "auto",
	renderStyle = "kbd",
	size = "sm",
	variant = "outline",
	"aria-label": ariaLabel = "快捷键录制器",
	className,
}: ShortcutRecorderProps) {
	const [currentValue, setCurrentValue] = useControllableState<KeyBinding | null>(
		{
			prop: value,
			defaultProp: defaultValue,
			onChange: onValueChange,
		},
	);

	const [isRecording, setIsRecording] = useControllableState<boolean>({
		prop: recording,
		defaultProp: defaultRecording,
		onChange: onRecordingChange,
	});

	const [heldModifiers, setHeldModifiers] = useState<KeyModifier[]>([]);
	const [validationError, setValidationError] = useState<string | null>(null);
	const rootRef = useRef<HTMLDivElement | null>(null);
	const pendingModifierOnlyRef = useRef<{
		code: string;
		modifiers: KeyModifier[];
	} | null>(null);

	const stopRecording = useCallback(() => {
		pendingModifierOnlyRef.current = null;
		setHeldModifiers([]);
		setIsRecording(false);
	}, [setIsRecording]);

	const validateAndCommit = useCallback(
		(candidate: KeyBinding) => {
			if (allowedModifiers) {
				const disallowed = candidate.modifiers.find(
					(mod) => !allowedModifiers.includes(mod),
				);
				if (disallowed) {
					const reason = `不允许使用修饰键 ${formatModifierLabel(disallowed, "text", platform)}`;
					setValidationError(reason);
					onReject?.(reason, candidate);
					return;
				}
			}

			if (
				requireModifier &&
				candidate.modifiers.length === 0 &&
				!PURE_MODIFIER_CODES.has(candidate.code)
			) {
				const reason = "必须至少包含一个修饰键";
				setValidationError(reason);
				onReject?.(reason, candidate);
				return;
			}

			const customError = validate?.(candidate);
			if (customError) {
				setValidationError(customError);
				onReject?.(customError, candidate);
				return;
			}

			if (conflictBehavior === "reject" && reservedCombos) {
				const hit = reservedCombos.find((item) =>
					isSameKeyBinding(item.binding, candidate),
				);
				if (hit) {
					const reason = `与「${hit.label ?? formatKeyBinding(hit.binding, displayMode, platform)}」冲突`;
					setValidationError(reason);
					onReject?.(reason, candidate);
					return;
				}
			}

			setValidationError(null);
			setCurrentValue(candidate);
			stopRecording();
		},
		[
			allowedModifiers,
			conflictBehavior,
			displayMode,
			onReject,
			platform,
			requireModifier,
			reservedCombos,
			setCurrentValue,
			stopRecording,
			validate,
		],
	);

	useEffect(() => {
		if (!isRecording) {
			pendingModifierOnlyRef.current = null;
			setHeldModifiers([]);
			return;
		}

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.isComposing || event.keyCode === 229) return;
			event.preventDefault();
			event.stopPropagation();

			if (
				event.code === "Escape" &&
				!event.ctrlKey &&
				!event.altKey &&
				!event.shiftKey &&
				!event.metaKey
			) {
				setValidationError(null);
				stopRecording();
				return;
			}

			if (PURE_MODIFIER_CODES.has(event.code)) {
				const mods = extractModifiers(event);
				setHeldModifiers(mods);
				if (allowModifierOnly && event.code !== "CapsLock") {
					pendingModifierOnlyRef.current = {
						code: event.code,
						modifiers: mods,
					};
				}
				return;
			}

			pendingModifierOnlyRef.current = null;
			const candidate = keyBindingFromEvent(event);
			if (candidate) {
				validateAndCommit(candidate);
			}
		};

		const handleKeyUp = (event: KeyboardEvent) => {
			const nextMods = extractModifiers(event);
			setHeldModifiers(nextMods);

			if (
				allowModifierOnly &&
				pendingModifierOnlyRef.current &&
				nextMods.length === 0
			) {
				const pending = pendingModifierOnlyRef.current;
				pendingModifierOnlyRef.current = null;
				const selfMod = modifierFromCode(pending.code);
				const extraMods = pending.modifiers.filter((m) => m !== selfMod);
				validateAndCommit({
					code: pending.code,
					keyLabel: readableKeyLabel(pending.code, pending.code),
					modifiers: extraMods,
				});
			}
		};

		const handlePointerDown = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (rootRef.current && target && !rootRef.current.contains(target)) {
				setValidationError(null);
				stopRecording();
			}
		};

		const handleBlur = () => {
			setValidationError(null);
			stopRecording();
		};

		window.addEventListener("keydown", handleKeyDown, { capture: true });
		window.addEventListener("keyup", handleKeyUp, { capture: true });
		window.addEventListener("pointerdown", handlePointerDown, {
			capture: true,
		});
		window.addEventListener("blur", handleBlur);
		return () => {
			window.removeEventListener("keydown", handleKeyDown, { capture: true });
			window.removeEventListener("keyup", handleKeyUp, { capture: true });
			window.removeEventListener("pointerdown", handlePointerDown, {
				capture: true,
			});
			window.removeEventListener("blur", handleBlur);
		};
	}, [allowModifierOnly, isRecording, stopRecording, validateAndCommit]);

	const matchedReserved = useMemo(() => {
		if (!currentValue || !reservedCombos) return undefined;
		return reservedCombos.find((item) =>
			isSameKeyBinding(item.binding, currentValue),
		);
	}, [currentValue, reservedCombos]);

	const effectiveWarning =
		validationError ??
		conflictMessage ??
		(matchedReserved
			? `与「${matchedReserved.label ?? formatKeyBinding(matchedReserved.binding, displayMode, platform)}」冲突`
			: undefined);

	const canInteract = !disabled && !readOnly;

	const parts = useMemo(() => {
		if (!currentValue) return [];
		return formatKeyBindingParts(currentValue, displayMode, platform);
	}, [currentValue, displayMode, platform]);

	const renderBindingValue = () => {
		if (isRecording) {
			if (heldModifiers.length > 0) {
				return (
					<KbdGroup>
						{heldModifiers.map((mod) => (
							<Kbd key={mod}>
								{formatModifierLabel(mod, displayMode, platform)}
							</Kbd>
						))}
						<span className="text-muted-foreground">...</span>
					</KbdGroup>
				);
			}
			return (
				<span className="text-primary font-medium">{recordingPlaceholder}</span>
			);
		}

		if (!currentValue) {
			return (
				<span className="text-muted-foreground font-normal">{placeholder}</span>
			);
		}

		if (renderStyle === "badge") {
			return (
				<Badge variant="secondary" className="font-mono">
					{formatKeyBinding(currentValue, displayMode, platform)}
				</Badge>
			);
		}

		if (renderStyle === "text") {
			return (
				<span className="font-mono font-medium">
					{formatKeyBinding(currentValue, displayMode, platform)}
				</span>
			);
		}

		return (
			<KbdGroup>
				{parts.map((part, idx) => (
					<Kbd key={`${part}-${idx}`}>{part}</Kbd>
				))}
			</KbdGroup>
		);
	};

	const activeStatusMessage = effectiveWarning;

	return (
		<div
			ref={rootRef}
			data-slot="shortcut-recorder"
			data-recording={isRecording ? "true" : "false"}
			className={cn("inline-flex flex-col gap-1", className)}
		>
			<div className="inline-flex items-center gap-1">
				<Button
					type="button"
					size={size}
					variant={isRecording ? "secondary" : variant}
					disabled={disabled}
					aria-label={ariaLabel}
					aria-pressed={isRecording}
					aria-readonly={readOnly || undefined}
					aria-invalid={Boolean(activeStatusMessage) || undefined}
					className={cn(
						"gap-1.5 font-normal",
						isRecording && "ring-2 ring-ring border-ring",
						activeStatusMessage && "border-destructive/60",
						readOnly && "cursor-default",
					)}
					onClick={() => {
						if (!canInteract) return;
						setValidationError(null);
						setIsRecording(!isRecording);
					}}
				>
					{!currentValue && !isRecording && (
						<IconPlaceholder
							lucide="KeyboardIcon"
							tabler="IconKeyboard"
							hugeicons="KeyboardIcon"
							phosphor="KeyboardIcon"
							remixicon="RiKeyboardLine"
							className="size-3.5 text-muted-foreground"
						/>
					)}
					{renderBindingValue()}
				</Button>

				{allowClear && currentValue && canInteract && (
					<Button
						type="button"
						size={size === "default" ? "icon-sm" : "icon-xs"}
						variant="ghost"
						aria-label="清空快捷键"
						onClick={() => {
							setValidationError(null);
							setCurrentValue(null);
							if (isRecording) stopRecording();
						}}
					>
						<IconPlaceholder
							lucide="XIcon"
							tabler="IconX"
							hugeicons="Cancel01Icon"
							phosphor="XIcon"
							remixicon="RiCloseLine"
						/>
					</Button>
				)}

				{activeStatusMessage && (
					<Tooltip>
						<TooltipTrigger
							render={
								<span
									role="status"
									aria-label={activeStatusMessage}
									className="inline-flex items-center text-destructive"
								>
									<IconPlaceholder
										lucide="TriangleAlertIcon"
										tabler="IconAlertTriangle"
										hugeicons="Alert02Icon"
										phosphor="WarningIcon"
										remixicon="RiErrorWarningLine"
										className="size-3.5"
									/>
								</span>
							}
						/>
						<TooltipContent>{activeStatusMessage}</TooltipContent>
					</Tooltip>
				)}
			</div>

			{validationError && (
				<span className={cn("text-destructive text-xs", FW_TEXT_BODY)}>
					{validationError}
				</span>
			)}
		</div>
	);
}
