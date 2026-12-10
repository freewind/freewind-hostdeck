import { cn } from "cn";
import type React from "react";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	computeLineBounds,
	extractSelectedText,
	lineAndColumn,
	normalizeSelections,
	toOrderedRange,
	wordRangeAt,
} from "./idea-editor-engine";
import {
	buildEditorFontSpec,
	buildVisualLines,
	computeLineRect,
	EDITOR_FONT_SIZE,
	EDITOR_LINE_HEIGHT,
	EDITOR_PADDING_X,
	EDITOR_PADDING_Y,
	findColumnAtX,
	findVisualLineIndex,
	type LineHighlightRect,
	measurePrefixWidth,
	moveVerticallyVisual,
	resolveEditorFontFamily,
} from "./idea-editor-measure";
import type {
	HighlightSpan,
	SelectionRange,
	SyntaxTokenCategory,
	TextRange,
} from "./idea-editor-types";
import { extractModifiers, type KeyModifier } from "./shortcut-recorder";

const TOKEN_CLASS_MAP: Record<SyntaxTokenCategory, string> = {
	comment: "text-muted-foreground",
	string: "text-syntax-string",
	keyword: "text-syntax-keyword",
	type: "text-syntax-builtin",
	function: "text-syntax-function",
	number: "text-syntax-variable",
	property: "text-syntax-tag",
	operator: "text-muted-foreground",
};

export interface IdeaEditorSurfaceProps {
	id?: string;
	ariaLabel?: string;
	ariaInvalid?: boolean;
	ariaDescribedBy?: string;
	textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
	text: string;
	selections: SelectionRange[];
	syntaxSpans: HighlightSpan[];
	occurrenceRanges: TextRange[];
	searchRanges: TextRange[];
	activeSearchIndex: number | null;
	bracketRanges: TextRange[];
	selectionModifier: KeyModifier | null;
	showLineNumbers: boolean;
	multiCursorEnabled: boolean;
	indentEnabled: boolean;
	readOnly: boolean;
	disabled: boolean;
	spellCheck: boolean;
	wordWrap: boolean;
	autoHeight: boolean;
	autoFocus: boolean;
	focusRing: boolean;
	fontFamily?: "mono" | "sans" | string;
	fontSize?: number;
	lineHeight?: number;
	paddingX?: number;
	paddingY?: number;
	placeholder?: string;
	isFocused: boolean;
	focusRequestTick: number;
	onSelectionsChange: (next: SelectionRange[]) => void;
	onTextInput: (inserted: string) => void;
	onBackspace: (byWord: boolean) => void;
	onForwardDelete: (byWord: boolean) => void;
	onNewline: () => void;
	onIndent: (unindent: boolean) => void;
	onHorizontalArrow: (direction: "left" | "right", extend: boolean) => void;
	onVerticalArrow: (direction: "up" | "down", extend: boolean) => void;
	onSelectAll: () => void;
	onCutSelection: () => void;
	onPaste: (pasted: string) => void;
	onClipboardPaste?: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
	onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
	onFocus?: (event: React.FocusEvent<HTMLTextAreaElement>) => void;
	onBlur?: (event: React.FocusEvent<HTMLTextAreaElement>) => void;
	onUndo: () => void;
	onRedo: () => void;
	onFocusChange: (focused: boolean) => void;
	onFontSpecResolved?: (fontSpec: string) => void;
}

function renderHighlightedLine(
	lineText: string,
	lineBound: TextRange,
	spans: HighlightSpan[],
	startSpanIndex: { current: number },
): React.ReactNode {
	if (lineText.length === 0) {
		return "\u200b";
	}

	while (
		startSpanIndex.current < spans.length &&
		spans[startSpanIndex.current].end <= lineBound.start
	) {
		startSpanIndex.current += 1;
	}

	const parts: React.ReactNode[] = [];
	let localPos = 0;
	let idx = startSpanIndex.current;

	while (idx < spans.length && spans[idx].start < lineBound.end) {
		const span = spans[idx];
		const spanStart = Math.max(localPos, span.start - lineBound.start);
		const spanEnd = Math.min(lineText.length, span.end - lineBound.start);

		if (spanStart > localPos) {
			parts.push(lineText.slice(localPos, spanStart));
		}
		if (spanEnd > spanStart) {
			parts.push(
				<span
					key={`${spanStart}-${span.category}`}
					className={TOKEN_CLASS_MAP[span.category]}
				>
					{lineText.slice(spanStart, spanEnd)}
				</span>,
			);
			localPos = spanEnd;
		}

		if (span.end > lineBound.end) {
			startSpanIndex.current = idx;
			break;
		}
		idx += 1;
		startSpanIndex.current = idx;
	}

	if (localPos < lineText.length) {
		parts.push(lineText.slice(localPos));
	}

	return parts;
}

export function IdeaEditorSurface({
	id,
	ariaLabel,
	ariaInvalid,
	ariaDescribedBy,
	textareaRef: externalTextareaRef,
	text,
	selections,
	syntaxSpans,
	occurrenceRanges,
	searchRanges,
	activeSearchIndex,
	bracketRanges,
	selectionModifier,
	showLineNumbers,
	multiCursorEnabled,
	indentEnabled,
	readOnly,
	disabled,
	spellCheck,
	wordWrap,
	autoHeight,
	autoFocus,
	focusRing,
	fontFamily,
	fontSize = EDITOR_FONT_SIZE,
	lineHeight = EDITOR_LINE_HEIGHT,
	paddingX = EDITOR_PADDING_X,
	paddingY = EDITOR_PADDING_Y,
	placeholder,
	isFocused,
	focusRequestTick,
	onSelectionsChange,
	onTextInput,
	onBackspace,
	onForwardDelete,
	onNewline,
	onIndent,
	onHorizontalArrow,
	onVerticalArrow,
	onSelectAll,
	onCutSelection,
	onPaste,
	onClipboardPaste,
	onKeyDown,
	onFocus,
	onBlur,
	onUndo,
	onRedo,
	onFocusChange,
	onFontSpecResolved,
}: IdeaEditorSurfaceProps) {
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const codeLayerRef = useRef<HTMLDivElement | null>(null);
	const internalTextareaRef = useRef<HTMLTextAreaElement | null>(null);
	const textareaRef = externalTextareaRef ?? internalTextareaRef;

	const resolvedFontFamily = resolveEditorFontFamily(fontFamily);
	const [fontSpec, setFontSpec] = useState(() =>
		buildEditorFontSpec(fontSize, fontFamily),
	);
	const [viewportWidth, setViewportWidth] = useState(0);
	const [isComposing, setIsComposing] = useState(false);
	const [compositionText, setCompositionText] = useState("");
	const [blinkEpoch, setBlinkEpoch] = useState(0);
	const composingRef = useRef(false);
	const lastCompositionEndRef = useRef(0);

	const dragStateRef = useRef<{
		anchorOffset: number;
		baseSelections: SelectionRange[];
		isMultiAppend: boolean;
	} | null>(null);

	const lines = useMemo(() => text.split("\n"), [text]);
	const lineBounds = useMemo(() => computeLineBounds(text), [text]);
	const normSelections = useMemo(
		() => normalizeSelections(selections, text.length),
		[selections, text.length],
	);

	useEffect(() => {
		setBlinkEpoch((prev) => prev + 1);
	}, [text, selections]);

	useLayoutEffect(() => {
		if (codeLayerRef.current) {
			const style = window.getComputedStyle(codeLayerRef.current);
			const fallback = buildEditorFontSpec(fontSize, fontFamily);
			const resolved =
				style.fontSize && style.fontFamily
					? `${style.fontWeight || 400} ${style.fontSize} ${style.fontFamily}`
					: fallback;
			setFontSpec(resolved);
			onFontSpecResolved?.(resolved);
		}
	}, [fontFamily, fontSize, onFontSpecResolved]);

	useLayoutEffect(() => {
		const el = scrollRef.current;
		if (!el) return;
		const update = () => setViewportWidth(el.clientWidth);
		update();
		if (typeof ResizeObserver === "undefined") return;
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	useEffect(() => {
		if (focusRequestTick > 0 && !disabled) {
			textareaRef.current?.focus({ preventScroll: true });
			const rafId = window.requestAnimationFrame(() => {
				textareaRef.current?.focus({ preventScroll: true });
			});
			return () => window.cancelAnimationFrame(rafId);
		}
	}, [disabled, focusRequestTick, textareaRef]);

	const gutterWidth = showLineNumbers
		? Math.max(42, String(lines.length).length * 9 + 20)
		: 0;

	const wrapContentWidth = wordWrap
		? Math.max(0, viewportWidth - gutterWidth - paddingX * 2 - 4)
		: 0;

	const visualLines = useMemo(
		() =>
			buildVisualLines(
				lines,
				lineBounds,
				wrapContentWidth,
				fontSpec,
				wordWrap,
			),
		[lines, lineBounds, wrapContentWidth, fontSpec, wordWrap],
	);

	const caretPositions = useMemo(() => {
		return normSelections.map((sel, index) => {
			const visualIdx = findVisualLineIndex(visualLines, sel.active);
			const row = visualLines[visualIdx];
			const colInRow = Math.max(0, sel.active - (row?.startOffset ?? 0));
			const x =
				paddingX + measurePrefixWidth(row?.text ?? "", colInRow, fontSpec);
			const y = paddingY + visualIdx * lineHeight;
			return {
				index,
				line: row?.lineIndex ?? 0,
				visualLine: visualIdx,
				column: colInRow,
				x,
				y,
			};
		});
	}, [normSelections, visualLines, fontSpec, lineHeight, paddingX, paddingY]);

	const activeLines = useMemo(
		() => new Set(caretPositions.map((c) => c.line)),
		[caretPositions],
	);

	const primaryCaret = caretPositions[0] ?? {
		index: 0,
		line: 0,
		visualLine: 0,
		column: 0,
		x: paddingX,
		y: paddingY,
	};

	useEffect(() => {
		const container = scrollRef.current;
		if (!container || !isFocused) return;

		const viewTop = container.scrollTop;
		const viewBottom = viewTop + container.clientHeight;
		const caretTop = primaryCaret.y;
		const caretBottom = caretTop + lineHeight;

		if (caretTop < viewTop + paddingY) {
			container.scrollTop = Math.max(0, caretTop - paddingY);
		} else if (caretBottom > viewBottom - paddingY) {
			container.scrollTop = caretBottom - container.clientHeight + paddingY;
		}

		if (!wordWrap) {
			const viewLeft = container.scrollLeft;
			const codeViewportWidth = Math.max(
				120,
				container.clientWidth - gutterWidth,
			);
			if (primaryCaret.x < viewLeft + paddingX) {
				container.scrollLeft = Math.max(0, primaryCaret.x - paddingX);
			} else if (primaryCaret.x > viewLeft + codeViewportWidth - 24) {
				container.scrollLeft = primaryCaret.x - codeViewportWidth + 32;
			}
		}
	}, [
		primaryCaret.x,
		primaryCaret.y,
		isFocused,
		gutterWidth,
		lineHeight,
		paddingX,
		paddingY,
		wordWrap,
	]);

	const offsetFromClientPoint = useCallback(
		(clientX: number, clientY: number): number => {
			const layer = codeLayerRef.current;
			if (!layer) return 0;
			const rect = layer.getBoundingClientRect();
			const relX = clientX - rect.left - paddingX;
			const relY = clientY - rect.top - paddingY;
			const visualIdx = Math.min(
				Math.max(0, Math.floor(relY / lineHeight)),
				visualLines.length - 1,
			);
			const row = visualLines[visualIdx];
			const col = findColumnAtX(row?.text ?? "", relX, fontSpec);
			return (row?.startOffset ?? 0) + col;
		},
		[visualLines, fontSpec, lineHeight, paddingX, paddingY],
	);

	const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
		if (disabled || event.button !== 0) return;
		event.preventDefault();
		textareaRef.current?.focus({ preventScroll: true });

		const clickedOffset = offsetFromClientPoint(event.clientX, event.clientY);

		if (event.detail === 2) {
			const word = wordRangeAt(clickedOffset, text);
			if (word) {
				onSelectionsChange([{ anchor: word.start, active: word.end }]);
				return;
			}
		}

		if (event.detail >= 3) {
			const { line } = lineAndColumn(clickedOffset, text);
			const bound = lineBounds[line];
			const end = bound.end < text.length ? bound.end + 1 : bound.end;
			onSelectionsChange([{ anchor: bound.start, active: end }]);
			return;
		}

		if (event.altKey && multiCursorEnabled) {
			const existingIndex = normSelections.findIndex((sel) => {
				const ordered = toOrderedRange(sel);
				return ordered.start === ordered.end && ordered.start === clickedOffset;
			});
			if (existingIndex >= 0 && normSelections.length > 1) {
				onSelectionsChange(
					normSelections.filter((_, idx) => idx !== existingIndex),
				);
				return;
			}
			const next = [
				...normSelections,
				{ anchor: clickedOffset, active: clickedOffset },
			];
			onSelectionsChange(next);
			dragStateRef.current = {
				anchorOffset: clickedOffset,
				baseSelections: normSelections,
				isMultiAppend: true,
			};
			return;
		}

		if (event.shiftKey) {
			const anchor = normSelections[0]?.anchor ?? 0;
			onSelectionsChange([{ anchor, active: clickedOffset }]);
			dragStateRef.current = {
				anchorOffset: anchor,
				baseSelections: [],
				isMultiAppend: false,
			};
			return;
		}

		onSelectionsChange([{ anchor: clickedOffset, active: clickedOffset }]);
		dragStateRef.current = {
			anchorOffset: clickedOffset,
			baseSelections: [],
			isMultiAppend: false,
		};
	};

	useEffect(() => {
		const handleMouseMove = (event: MouseEvent) => {
			const drag = dragStateRef.current;
			if (!drag) return;
			const activeOffset = offsetFromClientPoint(event.clientX, event.clientY);
			const nextSel: SelectionRange = {
				anchor: drag.anchorOffset,
				active: activeOffset,
			};
			if (drag.isMultiAppend) {
				onSelectionsChange([...drag.baseSelections, nextSel]);
			} else {
				onSelectionsChange([nextSel]);
			}
		};

		const handleMouseUp = () => {
			dragStateRef.current = null;
		};

		window.addEventListener("mousemove", handleMouseMove);
		window.addEventListener("mouseup", handleMouseUp);
		return () => {
			window.removeEventListener("mousemove", handleMouseMove);
			window.removeEventListener("mouseup", handleMouseUp);
		};
	}, [offsetFromClientPoint, onSelectionsChange]);

	const handleTextareaKeyDown = (
		event: React.KeyboardEvent<HTMLTextAreaElement>,
	) => {
		if (disabled) return;
		if (
			event.nativeEvent.isComposing ||
			composingRef.current ||
			event.keyCode === 229 ||
			(event.code === "Enter" && Date.now() - lastCompositionEndRef.current < 30)
		) {
			return;
		}
		onKeyDown?.(event);
		if (event.defaultPrevented) {
			return;
		}

		const hasCmdOrCtrl = event.metaKey || event.ctrlKey;

		if (
			hasCmdOrCtrl &&
			!event.altKey &&
			!event.shiftKey &&
			(event.code === "KeyC" || (event.code === "KeyX" && !readOnly))
		) {
			const ta = textareaRef.current;
			if (ta) {
				ta.value = " ";
				ta.setSelectionRange(0, 1);
				window.setTimeout(() => {
					if (textareaRef.current && textareaRef.current.value === " ") {
						textareaRef.current.value = "";
					}
				}, 0);
			}
			return;
		}

		if (hasCmdOrCtrl && !event.altKey && event.code === "KeyZ") {
			event.preventDefault();
			if (readOnly) return;
			if (event.shiftKey) {
				onRedo();
			} else {
				onUndo();
			}
			return;
		}

		if (
			hasCmdOrCtrl &&
			!event.altKey &&
			!event.shiftKey &&
			event.code === "KeyA"
		) {
			event.preventDefault();
			onSelectAll();
			return;
		}

		const isArrowKey =
			event.code === "ArrowLeft" ||
			event.code === "ArrowRight" ||
			event.code === "ArrowUp" ||
			event.code === "ArrowDown";

		if (isArrowKey) {
			const mods = extractModifiers(event.nativeEvent);
			const extend =
				selectionModifier !== null &&
				mods.length === 1 &&
				mods[0] === selectionModifier;
			if (mods.length === 0 || extend) {
				event.preventDefault();
				if (event.code === "ArrowLeft") onHorizontalArrow("left", extend);
				else if (event.code === "ArrowRight")
					onHorizontalArrow("right", extend);
				else if (event.code === "ArrowUp") {
					if (wordWrap) {
						onSelectionsChange(
							moveVerticallyVisual(
								"up",
								visualLines,
								normSelections,
								extend,
								fontSpec,
								text.length,
							),
						);
					} else {
						onVerticalArrow("up", extend);
					}
				} else if (wordWrap) {
					onSelectionsChange(
						moveVerticallyVisual(
							"down",
							visualLines,
							normSelections,
							extend,
							fontSpec,
							text.length,
						),
					);
				} else {
					onVerticalArrow("down", extend);
				}
				return;
			}
		}

		if (readOnly) return;

		if (event.code === "Backspace") {
			event.preventDefault();
			onBackspace(event.altKey || event.ctrlKey);
			return;
		}
		if (event.code === "Delete") {
			event.preventDefault();
			onForwardDelete(event.altKey || event.ctrlKey);
			return;
		}

		if (event.code === "Enter" && !hasCmdOrCtrl && !event.altKey) {
			event.preventDefault();
			onNewline();
			return;
		}

		if (indentEnabled && event.code === "Tab" && !hasCmdOrCtrl && !event.altKey) {
			event.preventDefault();
			onIndent(event.shiftKey);
		}
	};

	const handleInputChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
		const nativeInput = event.nativeEvent as InputEvent;
		if (composingRef.current || nativeInput.isComposing) {
			return;
		}
		if (readOnly || disabled) {
			event.target.value = "";
			return;
		}
		const val = event.target.value;
		event.target.value = "";
		if (val) {
			onTextInput(val);
		}
	};

	const handleCompositionStart = () => {
		if (readOnly || disabled) return;
		composingRef.current = true;
		setIsComposing(true);
		setCompositionText("");
	};

	const handleCompositionUpdate = (
		event: React.CompositionEvent<HTMLTextAreaElement>,
	) => {
		if (readOnly || disabled) return;
		composingRef.current = true;
		setCompositionText(event.data);
	};

	const handleCompositionEnd = (
		event: React.CompositionEvent<HTMLTextAreaElement>,
	) => {
		composingRef.current = false;
		lastCompositionEndRef.current = Date.now();
		setIsComposing(false);
		setCompositionText("");
		const committed = event.data ?? textareaRef.current?.value ?? "";
		if (textareaRef.current) {
			textareaRef.current.value = "";
		}
		if (!readOnly && !disabled && committed) {
			onTextInput(committed);
		}
	};

	const handleCopy = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
		event.preventDefault();
		event.currentTarget.value = "";
		event.clipboardData.setData(
			"text/plain",
			extractSelectedText(text, normSelections),
		);
	};

	const handleCut = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
		event.preventDefault();
		event.currentTarget.value = "";
		event.clipboardData.setData(
			"text/plain",
			extractSelectedText(text, normSelections),
		);
		if (!readOnly && !disabled) {
			onCutSelection();
		}
	};

	const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
		onClipboardPaste?.(event);
		if (event.defaultPrevented) return;
		event.preventDefault();
		if (readOnly || disabled) return;
		const pasted = event.clipboardData.getData("text/plain");
		if (pasted) {
			onPaste(pasted);
		}
	};

	const selectionRectsByLine = useMemo(() => {
		return visualLines.map((row) => {
			const bound = { start: row.startOffset, end: row.endOffset };
			const rects: LineHighlightRect[] = [];
			for (const sel of normSelections) {
				const ordered = toOrderedRange(sel);
				const rect = computeLineRect(
					row.text,
					bound,
					ordered,
					fontSpec,
					row.isLastInLogicalLine,
				);
				if (rect) rects.push(rect);
			}
			return rects;
		});
	}, [visualLines, normSelections, fontSpec]);

	const occurrenceRectsByLine = useMemo(() => {
		return visualLines.map((row) => {
			const bound = { start: row.startOffset, end: row.endOffset };
			const rects: LineHighlightRect[] = [];
			for (const range of occurrenceRanges) {
				const rect = computeLineRect(
					row.text,
					bound,
					range,
					fontSpec,
					row.isLastInLogicalLine,
				);
				if (rect) rects.push(rect);
			}
			return rects;
		});
	}, [visualLines, occurrenceRanges, fontSpec]);

	const searchRectsByLine = useMemo(() => {
		return visualLines.map((row) => {
			const bound = { start: row.startOffset, end: row.endOffset };
			const rects: { rect: LineHighlightRect; isActive: boolean }[] = [];
			searchRanges.forEach((range, idx) => {
				const rect = computeLineRect(
					row.text,
					bound,
					range,
					fontSpec,
					row.isLastInLogicalLine,
				);
				if (rect) {
					rects.push({ rect, isActive: idx === activeSearchIndex });
				}
			});
			return rects;
		});
	}, [visualLines, searchRanges, activeSearchIndex, fontSpec]);

	const bracketRectsByLine = useMemo(() => {
		return visualLines.map((row) => {
			const bound = { start: row.startOffset, end: row.endOffset };
			const rects: LineHighlightRect[] = [];
			for (const range of bracketRanges) {
				const rect = computeLineRect(
					row.text,
					bound,
					range,
					fontSpec,
					row.isLastInLogicalLine,
				);
				if (rect) rects.push(rect);
			}
			return rects;
		});
	}, [visualLines, bracketRanges, fontSpec]);

	const maxLineWidth = useMemo(() => {
		if (wordWrap) return undefined;
		let maxW = 0;
		for (const lineText of lines) {
			const w = measurePrefixWidth(lineText, lineText.length, fontSpec);
			if (w > maxW) maxW = w;
		}
		return Math.ceil(maxW + paddingX * 2 + 40);
	}, [lines, fontSpec, paddingX, wordWrap]);

	const contentHeight = visualLines.length * lineHeight + paddingY * 2;
	const spanCursor = { current: 0 };

	return (
		<div
			ref={scrollRef}
			data-slot="idea-editor-scroll"
			className={cn(
				"relative min-h-0 cursor-text select-none outline-none bg-transparent text-inherit",
				autoHeight ? "flex-auto" : "flex-1",
				wordWrap ? "overflow-y-auto overflow-x-hidden" : "overflow-auto",
				disabled && "cursor-not-allowed",
				isFocused && focusRing && "ring-1 ring-inset ring-ring/30",
			)}
			onMouseDown={handleMouseDown}
		>
			<div
				className="relative flex min-w-full"
				style={{
					height: autoHeight ? contentHeight : undefined,
					minHeight: contentHeight,
				}}
			>
				{showLineNumbers && (
					<div
						aria-hidden="true"
						className="sticky left-0 z-[4] shrink-0 border-r border-border bg-background pr-2.5 text-right text-muted-foreground tabular-nums"
						style={{
							width: gutterWidth,
							paddingTop: paddingY,
							paddingBottom: paddingY,
							fontFamily: resolvedFontFamily,
							fontSize,
							lineHeight: `${lineHeight}px`,
						}}
					>
						{visualLines.map((row) => (
							<div
								key={row.visualIndex}
								className={cn(
									activeLines.has(row.lineIndex) &&
										"font-medium text-foreground",
								)}
								style={{ height: lineHeight }}
							>
								{row.isFirstInLogicalLine ? row.lineIndex + 1 : ""}
							</div>
						))}
					</div>
				)}

				<div
					ref={codeLayerRef}
					className={cn("relative flex-1", wordWrap ? "min-w-0" : "whitespace-pre")}
					style={{
						minWidth: maxLineWidth,
						padding: `${paddingY}px ${paddingX}px`,
						fontFamily: resolvedFontFamily,
						fontSize,
						lineHeight: `${lineHeight}px`,
						fontVariantLigatures: "none",
						fontSynthesis: "none",
					}}
				>
					<textarea
						ref={textareaRef}
						id={id}
						data-slot="input-group-control"
						aria-label={ariaLabel ?? "代码编辑器输入区域"}
						aria-invalid={ariaInvalid || undefined}
						aria-describedby={ariaDescribedBy}
						placeholder={placeholder}
						readOnly={readOnly}
						disabled={disabled}
						autoFocus={autoFocus && !disabled}
						autoCapitalize="off"
						autoComplete="off"
						autoCorrect="off"
						spellCheck={spellCheck}
						className="pointer-events-none absolute z-0 m-0 h-5 w-0.5 resize-none overflow-hidden border-0 p-0 opacity-0"
						style={{
							left: primaryCaret.x,
							top: primaryCaret.y,
						}}
						onKeyDown={handleTextareaKeyDown}
						onChange={handleInputChange}
						onCompositionStart={handleCompositionStart}
						onCompositionUpdate={handleCompositionUpdate}
						onCompositionEnd={handleCompositionEnd}
						onCopy={handleCopy}
						onCut={handleCut}
						onPaste={handlePaste}
						onFocus={(event) => {
							onFocusChange(true);
							onFocus?.(event);
						}}
						onBlur={(event) => {
							onFocusChange(false);
							onBlur?.(event);
						}}
					/>

					{text.length === 0 && !isComposing && placeholder && (
						<div
							className={cn(
								"pointer-events-none absolute text-muted-foreground/60",
								wordWrap && "whitespace-pre-wrap break-words",
							)}
							style={{
								left: paddingX,
								right: wordWrap ? paddingX : undefined,
								top: paddingY,
							}}
						>
							{placeholder}
						</div>
					)}

					{visualLines.map((row) => {
						const bound = { start: row.startOffset, end: row.endOffset };
						const isActiveLine = activeLines.has(row.lineIndex);
						const top = paddingY + row.visualIndex * lineHeight;

						return (
							<div
								key={row.visualIndex}
								className={cn(
									"absolute left-0 right-0 flex items-center",
									isActiveLine && "bg-muted/45",
								)}
								style={{
									top,
									height: lineHeight,
									paddingLeft: paddingX,
									paddingRight: paddingX,
								}}
							>
								{occurrenceRectsByLine[row.visualIndex].map((rect, rIdx) => (
									<span
										key={`occ-${rIdx}`}
										className="pointer-events-none absolute top-px bottom-px z-[1] rounded-[3px] bg-search-hit/45"
										style={{
											left: paddingX + rect.left,
											width: rect.width,
										}}
									/>
								))}

								{searchRectsByLine[row.visualIndex].map((item, rIdx) => (
									<span
										key={`search-${rIdx}`}
										className={cn(
											"pointer-events-none absolute top-px bottom-px z-[1] rounded-[3px]",
											item.isActive
												? "bg-search-hit-active ring-1 ring-ring"
												: "bg-search-hit/70",
										)}
										style={{
											left: paddingX + item.rect.left,
											width: item.rect.width,
										}}
									/>
								))}

								{bracketRectsByLine[row.visualIndex].map((rect, rIdx) => (
									<span
										key={`bracket-${rIdx}`}
										className="pointer-events-none absolute top-px bottom-px z-[1] rounded-[3px] bg-accent ring-1 ring-ring/50"
										style={{
											left: paddingX + rect.left,
											width: rect.width,
										}}
									/>
								))}

								{selectionRectsByLine[row.visualIndex].map((rect, rIdx) => (
									<span
										key={`sel-${rIdx}`}
										className="pointer-events-none absolute top-0 bottom-0 z-[1] rounded-[2px] bg-primary/20"
										style={{
											left: paddingX + rect.left,
											width: rect.width,
										}}
									/>
								))}

								<span className="relative z-[2] whitespace-pre">
									{renderHighlightedLine(
										row.text,
										bound,
										syntaxSpans,
										spanCursor,
									)}
								</span>
							</div>
						);
					})}

					{isFocused && (
						<div
							key={blinkEpoch}
							className="pointer-events-none absolute inset-0 z-[3]"
						>
							{caretPositions.map((caret) => (
								<span
									key={caret.index}
									className={cn(
										"animate-fw-caret-blink absolute w-[2px] rounded-[1px]",
										caret.index === 0 ? "bg-foreground" : "bg-primary",
									)}
									style={{
										left: caret.x,
										top: caret.y + 2,
										height: lineHeight - 4,
									}}
								/>
							))}
						</div>
					)}

					{isComposing && compositionText && (
						<span
							className={cn(
								"pointer-events-none absolute z-[5] whitespace-pre border-b-2 border-primary text-inherit",
								text.length > 0 && "bg-background",
							)}
							style={{
								left: primaryCaret.x,
								top: primaryCaret.y,
								height: lineHeight,
								lineHeight: `${lineHeight}px`,
							}}
						>
							{compositionText}
						</span>
					)}
				</div>
			</div>
		</div>
	);
}
