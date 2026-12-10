import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import type { ReactNode } from "react";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { useControllableState } from "./hooks/use-controllable-state";
import {
	FW_CONTROL_RADIUS,
	FW_FOCUS_RING,
	FW_ROW_CARD_RADIUS,
	FW_TEXT_BODY,
} from "./style-variants";

export type SortableListOrientation = "vertical" | "horizontal";

const INTERACTIVE_SELECTOR =
	'button, a, input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const DRAG_THRESHOLD_PX = 4;
const GAP_OPEN_PX = 10;
const CROSS_GROUP_OPEN_PX = 8;
const DROP_ZONE_PADDING_PX = 16;
const SETTLE_DURATION_MS = 450;
const SETTLE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const STANDALONE_GROUP = "__self__";
const EMPTY_ORDER: string[] = [];

interface LayoutBox {
	top: number;
	bottom: number;
	left: number;
	right: number;
	width: number;
	height: number;
}

interface LayoutEntry {
	index: number;
	rect: LayoutBox;
}

interface ListSnapshot {
	group: string;
	orientation: SortableListOrientation;
	disabled: boolean;
	containerRect: DOMRect;
	scrollLeft: number;
	scrollTop: number;
	padLeft: number;
	padTop: number;
	contentWidth: number;
	contentHeight: number;
	entries: LayoutEntry[];
}

interface RegisteredList {
	containerEl: HTMLElement;
	orientation: SortableListOrientation;
	disabled: boolean;
	itemNodes: Map<string, HTMLElement>;
}

interface IndicatorGeometry {
	insertIndex: number;
	top: number;
	left: number;
	width?: number;
	height?: number;
}

interface DropTargetState {
	group: string;
	insertIndex: number;
	indicator: IndicatorGeometry;
}

interface ActiveDragState {
	value: string;
	sourceGroup: string;
	activeIndex: number;
	size: number;
}

interface PendingFlip {
	rects: Map<string, DOMRect>;
	settledValue: string | null;
}

interface FloatingPreview {
	clone: HTMLElement;
	width: number;
	height: number;
	initialX: number;
	initialY: number;
}

interface PointerSession {
	mode: "pending" | "dragging";
	pointerId: number;
	activeValue: string;
	sourceGroup: string;
	activeIndex: number;
	size: number;
	itemEl: HTMLElement;
	startX: number;
	startY: number;
	grabOffsetX: number;
	grabOffsetY: number;
}

interface ItemDisplacement {
	shift: number;
	scale: number;
	origin: "start" | "end" | "center";
}

function getConservedDisplacement(
	index: number,
	activeIndex: number,
	insertIndex: number | null,
	itemSize: number,
): ItemDisplacement {
	const rest: ItemDisplacement = { shift: 0, scale: 1, origin: "center" };
	if (
		insertIndex === null ||
		index < 0 ||
		activeIndex < 0 ||
		insertIndex === activeIndex ||
		insertIndex === activeIndex + 1
	) {
		return rest;
	}

	const openPx =
		itemSize > 0 ? Math.min(GAP_OPEN_PX, itemSize * 0.3) : GAP_OPEN_PX;

	if (insertIndex < activeIndex) {
		if (index === activeIndex) {
			return {
				shift: 0,
				scale: itemSize > 0 ? (itemSize - openPx) / itemSize : 0.78,
				origin: "end",
			};
		}
		if (index >= insertIndex && index < activeIndex) {
			return { shift: openPx, scale: 1, origin: "center" };
		}
		return rest;
	}

	if (index === activeIndex) {
		return {
			shift: 0,
			scale: itemSize > 0 ? (itemSize - openPx) / itemSize : 0.78,
			origin: "start",
		};
	}
	if (index > activeIndex && index < insertIndex) {
		return { shift: -openPx, scale: 1, origin: "center" };
	}
	return rest;
}

function getCrossGroupDisplacement(
	index: number,
	insertIndex: number | null,
): ItemDisplacement {
	if (insertIndex === null || index < 0) {
		return { shift: 0, scale: 1, origin: "center" };
	}
	return {
		shift: index >= insertIndex ? CROSS_GROUP_OPEN_PX : 0,
		scale: 1,
		origin: "center",
	};
}

function startsDrag(target: EventTarget | null): boolean {
	return (
		target instanceof Element &&
		(!target.closest(INTERACTIVE_SELECTOR) ||
			target.closest('[data-slot="sortable-list-handle"]') !== null)
	);
}

function moveArrayItem<T>(
	list: readonly T[],
	fromIndex: number,
	insertIndex: number,
): T[] {
	const next = [...list];
	const [moved] = next.splice(fromIndex, 1);
	if (moved === undefined) return next;
	const targetIndex = insertIndex > fromIndex ? insertIndex - 1 : insertIndex;
	next.splice(targetIndex, 0, moved);
	return next;
}

function getSnapshotBounds(snap: ListSnapshot) {
	let minLeft = snap.padLeft;
	let maxRight = Math.max(snap.padLeft, snap.containerRect.width);
	let minTop = snap.padTop;
	let maxBottom = Math.max(snap.padTop, snap.containerRect.height);
	if (snap.entries.length > 0) {
		minLeft = Infinity;
		maxRight = -Infinity;
		minTop = Infinity;
		maxBottom = -Infinity;
		for (const { rect } of snap.entries) {
			if (rect.left < minLeft) minLeft = rect.left;
			if (rect.right > maxRight) maxRight = rect.right;
			if (rect.top < minTop) minTop = rect.top;
			if (rect.bottom > maxBottom) maxBottom = rect.bottom;
		}
		// 兼顾有内边距的容器范围，避免空隙边缘判定过窄
		minLeft = Math.min(minLeft, snap.padLeft);
		maxRight = Math.max(maxRight, snap.containerRect.width - snap.padLeft);
		minTop = Math.min(minTop, snap.padTop);
		maxBottom = Math.max(maxBottom, snap.containerRect.height - snap.padTop);
	}
	return { minLeft, maxRight, minTop, maxBottom };
}

function distanceToSnapshot(
	snap: ListSnapshot,
	clientX: number,
	clientY: number,
): { insideStrict: boolean; distance: number; localX: number; localY: number } {
	const localX = clientX - snap.containerRect.left + snap.scrollLeft;
	const localY = clientY - snap.containerRect.top + snap.scrollTop;
	const { minLeft, maxRight, minTop, maxBottom } = getSnapshotBounds(snap);
	const dx = Math.max(0, minLeft - localX, localX - maxRight);
	const dy = Math.max(0, minTop - localY, localY - maxBottom);
	return {
		insideStrict: dx === 0 && dy === 0,
		distance: Math.hypot(dx, dy),
		localX,
		localY,
	};
}

function buildIndicatorGeometry(
	snap: ListSnapshot,
	insertIndex: number,
	activeIndex: number,
	isSameGroup: boolean,
	activeSize: number,
	anchorSide?: "before" | "after",
): IndicatorGeometry | null {
	const { entries, orientation } = snap;

	if (
		isSameGroup &&
		(insertIndex === activeIndex || insertIndex === activeIndex + 1)
	) {
		return null;
	}

	// 空组：在容器内容区首部绘制插入线
	if (entries.length === 0) {
		if (isSameGroup) return null;
		if (orientation === "vertical") {
			return {
				insertIndex: 0,
				top: snap.padTop + 4,
				left: snap.padLeft,
				width: Math.max(40, snap.contentWidth),
			};
		}
		return {
			insertIndex: 0,
			left: snap.padLeft + 4,
			top: snap.padTop,
			height: Math.max(24, snap.contentHeight),
		};
	}

	const prev =
		insertIndex > 0 ? (entries[insertIndex - 1]?.rect ?? null) : null;
	const next =
		insertIndex < entries.length ? (entries[insertIndex]?.rect ?? null) : null;

	const shiftAt = (idx: number) => {
		if (idx < 0 || idx >= entries.length) return 0;
		return isSameGroup
			? getConservedDisplacement(idx, activeIndex, insertIndex, activeSize)
					.shift
			: getCrossGroupDisplacement(idx, insertIndex).shift;
	};

	const prevShift = shiftAt(insertIndex - 1);
	const nextShift = shiftAt(insertIndex);

	if (orientation === "vertical") {
		const refRect = next ?? prev;
		if (!refRect) return null;
		const top =
			prev && next
				? (prev.bottom + prevShift + next.top + nextShift) / 2
				: next
					? next.top + nextShift - 4
					: (prev as LayoutBox).bottom + prevShift + 4;
		return { insertIndex, top, left: refRect.left, width: refRect.width };
	}

	const sameRow =
		prev !== null &&
		next !== null &&
		Math.abs(prev.top - next.top) < prev.height * 0.6;

	if (sameRow && prev && next) {
		return {
			insertIndex,
			left: (prev.right + prevShift + next.left + nextShift) / 2,
			top: next.top,
			height: next.height,
		};
	}

	if (anchorSide === "after" && prev) {
		return {
			insertIndex,
			left: prev.right + prevShift + 4,
			top: prev.top,
			height: prev.height,
		};
	}
	if (next) {
		return {
			insertIndex,
			left: next.left + nextShift - 4,
			top: next.top,
			height: next.height,
		};
	}
	if (prev) {
		return {
			insertIndex,
			left: prev.right + prevShift + 4,
			top: prev.top,
			height: prev.height,
		};
	}
	return null;
}

function resolveGroupDropTarget(
	snapshots: readonly ListSnapshot[],
	clientX: number,
	clientY: number,
	activeDrag: ActiveDragState,
): DropTargetState | null {
	let picked: {
		snap: ListSnapshot;
		localX: number;
		localY: number;
		distance: number;
	} | null = null;

	for (const snap of snapshots) {
		if (snap.disabled) continue;
		const hit = distanceToSnapshot(snap, clientX, clientY);
		if (hit.insideStrict) {
			picked = { snap, localX: hit.localX, localY: hit.localY, distance: 0 };
			break;
		}
		if (
			hit.distance <= DROP_ZONE_PADDING_PX &&
			(!picked || hit.distance < picked.distance)
		) {
			picked = {
				snap,
				localX: hit.localX,
				localY: hit.localY,
				distance: hit.distance,
			};
		}
	}

	if (!picked) return null;

	const { snap, localX, localY } = picked;
	const isSameGroup = snap.group === activeDrag.sourceGroup;
	const entries = snap.entries;

	if (entries.length === 0) {
		const indicator = buildIndicatorGeometry(
			snap,
			0,
			activeDrag.activeIndex,
			isSameGroup,
			activeDrag.size,
		);
		return indicator ? { group: snap.group, insertIndex: 0, indicator } : null;
	}

	if (snap.orientation === "vertical") {
		let insertIndex = entries.length;
		for (const entry of entries) {
			if (localY < entry.rect.top + entry.rect.height / 2) {
				insertIndex = entry.index;
				break;
			}
		}
		const indicator = buildIndicatorGeometry(
			snap,
			insertIndex,
			activeDrag.activeIndex,
			isSameGroup,
			activeDrag.size,
		);
		return indicator ? { group: snap.group, insertIndex, indicator } : null;
	}

	let closestEntry = entries[0];
	let minDistY = Infinity;
	for (const entry of entries) {
		const dy = Math.max(0, entry.rect.top - localY, localY - entry.rect.bottom);
		if (dy < minDistY) {
			minDistY = dy;
			closestEntry = entry;
		}
	}

	const rowEntries = entries.filter(
		(entry) =>
			Math.abs(entry.rect.top - closestEntry.rect.top) <
			closestEntry.rect.height * 0.6,
	);

	let insertIndex = rowEntries[rowEntries.length - 1].index + 1;
	let anchorSide: "before" | "after" = "after";
	for (const entry of rowEntries) {
		if (localX < entry.rect.left + entry.rect.width / 2) {
			insertIndex = entry.index;
			anchorSide = "before";
			break;
		}
	}

	const indicator = buildIndicatorGeometry(
		snap,
		insertIndex,
		activeDrag.activeIndex,
		isSameGroup,
		activeDrag.size,
		anchorSide,
	);
	return indicator ? { group: snap.group, insertIndex, indicator } : null;
}

function createFloatingClone(itemEl: HTMLElement): HTMLElement {
	const clone = itemEl.cloneNode(true) as HTMLElement;
	clone.removeAttribute("id");
	clone.removeAttribute("data-dragging");
	clone.style.order = "";
	clone.style.transform = "";
	clone.style.width = "100%";
	clone.style.height = "100%";
	clone.style.margin = "0";
	for (const elWithId of clone.querySelectorAll("[id]")) {
		elWithId.removeAttribute("id");
	}
	return clone;
}

function captureListSnapshot(
	group: string,
	reg: RegisteredList,
	order: readonly string[],
): ListSnapshot {
	const cRect = reg.containerEl.getBoundingClientRect();
	const cs = getComputedStyle(reg.containerEl);
	const padLeft = Number.parseFloat(cs.paddingLeft) || 0;
	const padRight = Number.parseFloat(cs.paddingRight) || 0;
	const padTop = Number.parseFloat(cs.paddingTop) || 0;
	const padBottom = Number.parseFloat(cs.paddingBottom) || 0;

	const entries = order
		.map((val, index) => {
			const el = reg.itemNodes.get(val);
			if (!el) return null;
			const r = el.getBoundingClientRect();
			const top = r.top - cRect.top + reg.containerEl.scrollTop;
			const left = r.left - cRect.left + reg.containerEl.scrollLeft;
			return {
				index,
				rect: {
					top,
					bottom: top + r.height,
					left,
					right: left + r.width,
					width: r.width,
					height: r.height,
				},
			};
		})
		.filter((entry): entry is LayoutEntry => entry !== null);

	return {
		group,
		orientation: reg.orientation,
		disabled: reg.disabled,
		containerRect: cRect,
		scrollLeft: reg.containerEl.scrollLeft,
		scrollTop: reg.containerEl.scrollTop,
		padLeft,
		padTop,
		contentWidth: reg.containerEl.clientWidth - padLeft - padRight,
		contentHeight: reg.containerEl.clientHeight - padTop - padBottom,
		entries,
	};
}

export interface SortableCoordinatorContextValue {
	groups: Record<string, string[]>;
	activeDrag: ActiveDragState | null;
	dropTarget: DropTargetState | null;
	keyboardDragging: boolean;
	announcement: string;
	registerList: (
		group: string,
		containerEl: HTMLElement | null,
		orientation: SortableListOrientation,
		disabled: boolean,
	) => void;
	registerItem: (group: string, value: string, el: HTMLElement | null) => void;
	onItemPointerDown: (
		group: string,
		value: string,
		hasHandle: boolean,
		event: React.PointerEvent<HTMLElement>,
	) => void;
	onTriggerKeyDown: (
		group: string,
		value: string,
		event: React.KeyboardEvent<HTMLElement>,
	) => void;
	onTriggerBlur: (group: string, value: string) => void;
}

export const SortableCoordinatorContext =
	createContext<SortableCoordinatorContextValue | null>(null);

export function useSortableCoordinator({
	groups,
	onGroupsChange,
	disabled = false,
}: {
	groups: Record<string, string[]>;
	onGroupsChange: (next: Record<string, string[]>) => void;
	disabled?: boolean;
}) {
	const listsRef = useRef<Map<string, RegisteredList>>(new Map());
	const overlayRef = useRef<HTMLDivElement | null>(null);
	const sessionRef = useRef<PointerSession | null>(null);
	const snapshotsRef = useRef<ListSnapshot[] | null>(null);
	const dropTargetRef = useRef<DropTargetState | null>(null);
	const pendingFlipRef = useRef<PendingFlip | null>(null);
	const activeAnimsRef = useRef<Map<string, Animation>>(new Map());
	const groupsRef = useRef(groups);
	useLayoutEffect(() => {
		groupsRef.current = groups;
	});

	const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
	const [keyboardDragging, setKeyboardDragging] = useState(false);
	const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null);
	const [preview, setPreview] = useState<FloatingPreview | null>(null);
	const [flipTick, setFlipTick] = useState(0);
	const [announcement, setAnnouncement] = useState("");

	const updateDropTarget = useCallback((next: DropTargetState | null) => {
		dropTargetRef.current = next;
		setDropTarget((prev) => {
			if (prev === null && next === null) return prev;
			if (
				prev &&
				next &&
				prev.group === next.group &&
				prev.insertIndex === next.insertIndex &&
				Math.abs(prev.indicator.top - next.indicator.top) < 0.5 &&
				Math.abs(prev.indicator.left - next.indicator.left) < 0.5 &&
				prev.indicator.width === next.indicator.width &&
				prev.indicator.height === next.indicator.height
			) {
				return prev;
			}
			return next;
		});
	}, []);

	const captureAllSnapshots = useCallback((): ListSnapshot[] => {
		const result: ListSnapshot[] = [];
		for (const [group, reg] of listsRef.current) {
			result.push(
				captureListSnapshot(group, reg, groupsRef.current[group] ?? []),
			);
		}
		return result;
	}, []);

	const scheduleFlip = useCallback(
		(
			settledValue: string | null,
			activeOverride?: { value: string; rect: DOMRect },
		) => {
			const rects = new Map<string, DOMRect>();
			for (const [group, reg] of listsRef.current) {
				for (const val of groupsRef.current[group] ?? []) {
					if (activeOverride && val === activeOverride.value) {
						rects.set(val, activeOverride.rect);
						continue;
					}
					const el = reg.itemNodes.get(val);
					if (el) rects.set(val, el.getBoundingClientRect());
				}
			}
			if (rects.size === 0) return;
			pendingFlipRef.current = { rects, settledValue };
			setFlipTick((t) => t + 1);
		},
		[],
	);

	const commitDrop = useCallback(
		(
			sourceGroup: string,
			value: string,
			activeIndex: number,
			target: DropTargetState,
		) => {
			const current = groupsRef.current;
			if (target.group === sourceGroup) {
				const list = current[sourceGroup] ?? [];
				const nextList = moveArrayItem(list, activeIndex, target.insertIndex);
				onGroupsChange({ ...current, [sourceGroup]: nextList });
				return;
			}
			const sourceList = [...(current[sourceGroup] ?? [])];
			const targetList = [...(current[target.group] ?? [])];
			const [moved] = sourceList.splice(activeIndex, 1);
			if (moved === undefined) return;
			targetList.splice(target.insertIndex, 0, moved ?? value);
			onGroupsChange({
				...current,
				[sourceGroup]: sourceList,
				[target.group]: targetList,
			});
		},
		[onGroupsChange],
	);

	const cleanupPointerSession = useCallback(() => {
		sessionRef.current = null;
		snapshotsRef.current = null;
		setActiveDrag(null);
		setPreview(null);
		updateDropTarget(null);
		document.body.style.cursor = "";
	}, [updateDropTarget]);

	useEffect(() => {
		const handlePointerMove = (event: PointerEvent) => {
			const session = sessionRef.current;
			if (!session || event.pointerId !== session.pointerId) return;

			const reg = listsRef.current.get(session.sourceGroup);
			if (!reg) return;

			if (session.mode === "pending") {
				const distance = Math.hypot(
					event.clientX - session.startX,
					event.clientY - session.startY,
				);
				if (distance < DRAG_THRESHOLD_PX) return;

				const rect = session.itemEl.getBoundingClientRect();
				const size = reg.orientation === "vertical" ? rect.height : rect.width;
				session.mode = "dragging";
				session.size = size;
				session.grabOffsetX = session.startX - rect.left;
				session.grabOffsetY = session.startY - rect.top;
				snapshotsRef.current = captureAllSnapshots();
				document.body.style.cursor = "grabbing";

				const dragInfo: ActiveDragState = {
					value: session.activeValue,
					sourceGroup: session.sourceGroup,
					activeIndex: session.activeIndex,
					size,
				};
				setKeyboardDragging(false);
				setActiveDrag(dragInfo);
				setPreview({
					clone: createFloatingClone(session.itemEl),
					width: rect.width,
					height: rect.height,
					initialX: event.clientX - session.grabOffsetX,
					initialY: event.clientY - session.grabOffsetY,
				});
				updateDropTarget(
					resolveGroupDropTarget(
						snapshotsRef.current,
						event.clientX,
						event.clientY,
						dragInfo,
					),
				);
				return;
			}

			if (overlayRef.current) {
				const x = event.clientX - session.grabOffsetX;
				const y = event.clientY - session.grabOffsetY;
				overlayRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
			}

			if (snapshotsRef.current) {
				updateDropTarget(
					resolveGroupDropTarget(
						snapshotsRef.current,
						event.clientX,
						event.clientY,
						{
							value: session.activeValue,
							sourceGroup: session.sourceGroup,
							activeIndex: session.activeIndex,
							size: session.size,
						},
					),
				);
			}
		};

		const handlePointerUp = (event: PointerEvent) => {
			const session = sessionRef.current;
			if (!session || event.pointerId !== session.pointerId) return;

			const dropped = dropTargetRef.current;
			const overlayRect =
				session.mode === "dragging"
					? overlayRef.current?.getBoundingClientRect()
					: undefined;
			const willReorder =
				dropped !== null &&
				(dropped.group !== session.sourceGroup ||
					(dropped.insertIndex !== session.activeIndex &&
						dropped.insertIndex !== session.activeIndex + 1));

			if (willReorder || overlayRect) {
				scheduleFlip(
					willReorder ? session.activeValue : null,
					overlayRect
						? { value: session.activeValue, rect: overlayRect }
						: undefined,
				);
			}

			const sourceGroup = session.sourceGroup;
			const value = session.activeValue;
			const activeIdx = session.activeIndex;
			cleanupPointerSession();

			if (willReorder && dropped) {
				commitDrop(sourceGroup, value, activeIdx, dropped);
			}
		};

		const handlePointerCancel = (event: PointerEvent) => {
			const session = sessionRef.current;
			if (!session || event.pointerId !== session.pointerId) return;
			cleanupPointerSession();
		};

		const handleKeyDown = (event: KeyboardEvent) => {
			const session = sessionRef.current;
			if (event.key !== "Escape" || session?.mode !== "dragging") return;
			event.preventDefault();
			const overlayRect = overlayRef.current?.getBoundingClientRect();
			if (overlayRect) {
				scheduleFlip(null, { value: session.activeValue, rect: overlayRect });
			}
			cleanupPointerSession();
		};

		window.addEventListener("pointermove", handlePointerMove);
		window.addEventListener("pointerup", handlePointerUp);
		window.addEventListener("pointercancel", handlePointerCancel);
		window.addEventListener("keydown", handleKeyDown);
		return () => {
			window.removeEventListener("pointermove", handlePointerMove);
			window.removeEventListener("pointerup", handlePointerUp);
			window.removeEventListener("pointercancel", handlePointerCancel);
			window.removeEventListener("keydown", handleKeyDown);
			document.body.style.cursor = "";
		};
	}, [
		captureAllSnapshots,
		cleanupPointerSession,
		commitDrop,
		scheduleFlip,
		updateDropTarget,
	]);

	useLayoutEffect(() => {
		const container = overlayRef.current;
		if (!container || !preview) return;
		container.replaceChildren(preview.clone);
	}, [preview]);

	useLayoutEffect(() => {
		if (flipTick < 0) return;
		const pending = pendingFlipRef.current;
		if (!pending) return;
		pendingFlipRef.current = null;

		if (
			typeof window !== "undefined" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches
		) {
			return;
		}

		for (const [group, reg] of listsRef.current) {
			for (const val of groups[group] ?? []) {
				const el = reg.itemNodes.get(val);
				const prev = pending.rects.get(val);
				if (!el || !prev || typeof el.animate !== "function") continue;

				const existing = activeAnimsRef.current.get(val);
				if (existing) {
					existing.cancel();
					activeAnimsRef.current.delete(val);
				}

				const next = el.getBoundingClientRect();
				const dx = prev.left - next.left;
				const dy = prev.top - next.top;
				const isSettled = val === pending.settledValue;
				if (!isSettled && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;

				const keyframes: Keyframe[] = isSettled
					? [
							{
								transform: `translate3d(${dx}px, ${dy}px, 0)`,
								boxShadow:
									"0 8px 24px -4px rgb(0 0 0 / 0.14), 0 0 0 2px var(--ring)",
							},
							{
								transform: "translate3d(0, 0, 0)",
								boxShadow: "0 0 0 0 transparent, 0 0 0 0 transparent",
							},
						]
					: [
							{ transform: `translate3d(${dx}px, ${dy}px, 0)` },
							{ transform: "translate3d(0, 0, 0)" },
						];

				if (isSettled) el.style.zIndex = "10";

				const anim = el.animate(keyframes, {
					duration: SETTLE_DURATION_MS,
					easing: SETTLE_EASING,
				});
				activeAnimsRef.current.set(val, anim);

				const cleanup = () => {
					if (isSettled) el.style.zIndex = "";
					if (activeAnimsRef.current.get(val) === anim) {
						activeAnimsRef.current.delete(val);
					}
				};
				anim.onfinish = cleanup;
				anim.oncancel = cleanup;
			}
		}
	}, [flipTick, groups]);

	const registerList = useCallback(
		(
			group: string,
			containerEl: HTMLElement | null,
			orientation: SortableListOrientation,
			listDisabled: boolean,
		) => {
			if (!containerEl) {
				listsRef.current.delete(group);
				return;
			}
			const existing = listsRef.current.get(group);
			listsRef.current.set(group, {
				containerEl,
				orientation,
				disabled: disabled || listDisabled,
				itemNodes: existing?.itemNodes ?? new Map(),
			});
		},
		[disabled],
	);

	const registerItem = useCallback(
		(group: string, value: string, el: HTMLElement | null) => {
			let reg = listsRef.current.get(group);
			if (!reg) {
				if (!el) return;
				reg = {
					containerEl: el,
					orientation: "vertical",
					disabled: false,
					itemNodes: new Map(),
				};
				listsRef.current.set(group, reg);
			}
			if (el) reg.itemNodes.set(value, el);
			else reg.itemNodes.delete(value);
		},
		[],
	);

	const onItemPointerDown = useCallback(
		(
			group: string,
			value: string,
			hasHandle: boolean,
			event: React.PointerEvent<HTMLElement>,
		) => {
			if (disabled || !event.isPrimary || event.button !== 0) return;
			if (!hasHandle && !startsDrag(event.target)) return;
			const reg = listsRef.current.get(group);
			if (!reg || reg.disabled) return;
			const itemEl = reg.itemNodes.get(value);
			if (!itemEl) return;
			const activeIndex = (groupsRef.current[group] ?? []).indexOf(value);
			if (activeIndex === -1) return;

			sessionRef.current = {
				mode: "pending",
				pointerId: event.pointerId,
				activeValue: value,
				sourceGroup: group,
				activeIndex,
				size: 0,
				itemEl,
				startX: event.clientX,
				startY: event.clientY,
				grabOffsetX: 0,
				grabOffsetY: 0,
			};
		},
		[disabled],
	);

	const onTriggerKeyDown = useCallback(
		(group: string, value: string, event: React.KeyboardEvent<HTMLElement>) => {
			if (disabled) return;
			const reg = listsRef.current.get(group);
			if (!reg || reg.disabled) return;
			const currentOrder = groupsRef.current[group] ?? [];
			const activeIndex = currentOrder.indexOf(value);
			if (activeIndex === -1) return;

			const isToggleKey = event.key === " " || event.key === "Enter";
			if (!keyboardDragging || activeDrag?.value !== value) {
				if (!isToggleKey) return;
				event.preventDefault();
				const snapshots = captureAllSnapshots();
				snapshotsRef.current = snapshots;
				const selfSnap = snapshots.find((s) => s.group === group);
				const entryRect = selfSnap?.entries[activeIndex]?.rect;
				const size = entryRect
					? reg.orientation === "vertical"
						? entryRect.height
						: entryRect.width
					: 0;
				setActiveDrag({ value, sourceGroup: group, activeIndex, size });
				setKeyboardDragging(true);
				updateDropTarget(null);
				setAnnouncement(
					`已选中第 ${activeIndex + 1} 项，按方向键选择插入位置，空格或回车确认，Esc 取消`,
				);
				return;
			}

			if (event.key === "Escape") {
				event.preventDefault();
				snapshotsRef.current = null;
				setKeyboardDragging(false);
				setActiveDrag(null);
				updateDropTarget(null);
				setAnnouncement("已取消排序");
				return;
			}

			if (isToggleKey) {
				event.preventDefault();
				const dropped = dropTargetRef.current;
				const willReorder =
					dropped !== null &&
					(dropped.group !== group ||
						(dropped.insertIndex !== activeIndex &&
							dropped.insertIndex !== activeIndex + 1));
				if (willReorder) scheduleFlip(value);
				snapshotsRef.current = null;
				setKeyboardDragging(false);
				setActiveDrag(null);
				updateDropTarget(null);
				if (willReorder && dropped) {
					commitDrop(group, value, activeIndex, dropped);
					setAnnouncement(`已移动到第 ${dropped.insertIndex + 1} 位`);
					requestAnimationFrame(() => {
						if (event.currentTarget.isConnected) event.currentTarget.focus();
					});
				} else {
					setAnnouncement("位置未改变");
				}
				return;
			}

			const snapshots = snapshotsRef.current ?? captureAllSnapshots();
			const targetGroup = dropTargetRef.current?.group ?? group;
			const targetSnap = snapshots.find((s) => s.group === targetGroup);
			if (!targetSnap) return;

			// 多组纵向列表中支持左右方向键跨组切换
			const groupKeys = snapshots
				.filter((s) => !s.disabled)
				.map((s) => s.group);
			if (
				reg.orientation === "vertical" &&
				groupKeys.length > 1 &&
				(event.key === "ArrowLeft" || event.key === "ArrowRight")
			) {
				event.preventDefault();
				const gIdx = groupKeys.indexOf(targetGroup);
				const nextGroupKey =
					groupKeys[
						(gIdx + (event.key === "ArrowRight" ? 1 : -1) + groupKeys.length) %
							groupKeys.length
					];
				const nextSnap = snapshots.find((s) => s.group === nextGroupKey);
				if (!nextSnap) return;
				const isSame = nextGroupKey === group;
				const nextInsert = isSame ? activeIndex : 0;
				const indicator = buildIndicatorGeometry(
					nextSnap,
					nextInsert,
					activeIndex,
					isSame,
					activeDrag.size,
				);
				updateDropTarget(
					indicator
						? { group: nextGroupKey, insertIndex: nextInsert, indicator }
						: null,
				);
				setAnnouncement(`切换到分组 ${nextGroupKey}`);
				return;
			}

			const prevKey =
				targetSnap.orientation === "vertical" ? "ArrowUp" : "ArrowLeft";
			const nextKey =
				targetSnap.orientation === "vertical" ? "ArrowDown" : "ArrowRight";
			if (event.key !== prevKey && event.key !== nextKey) return;

			event.preventDefault();
			const delta = event.key === prevKey ? -1 : 1;
			const isSame = targetGroup === group;
			const targetLen = (groupsRef.current[targetGroup] ?? []).length;
			const currentIdx =
				dropTargetRef.current?.group === targetGroup
					? dropTargetRef.current.insertIndex
					: isSame
						? activeIndex
						: 0;
			let nextInsert = currentIdx + delta;
			if (
				isSame &&
				(nextInsert === activeIndex || nextInsert === activeIndex + 1)
			) {
				nextInsert = delta > 0 ? activeIndex + 2 : activeIndex - 1;
			}
			nextInsert = Math.max(0, Math.min(targetLen, nextInsert));
			if (
				isSame &&
				(nextInsert === activeIndex || nextInsert === activeIndex + 1)
			) {
				return;
			}

			const indicator = buildIndicatorGeometry(
				targetSnap,
				nextInsert,
				activeIndex,
				isSame,
				activeDrag.size,
				delta > 0 ? "after" : "before",
			);
			if (indicator) {
				updateDropTarget({
					group: targetGroup,
					insertIndex: nextInsert,
					indicator,
				});
				setAnnouncement(
					nextInsert === 0
						? "插入到第 1 项之前"
						: nextInsert === targetLen
							? "插入到最后一项之后"
							: `插入到第 ${nextInsert} 项与第 ${nextInsert + 1} 项之间`,
				);
			}
		},
		[
			activeDrag,
			captureAllSnapshots,
			commitDrop,
			disabled,
			keyboardDragging,
			scheduleFlip,
			updateDropTarget,
		],
	);

	const onTriggerBlur = useCallback(
		(_group: string, value: string) => {
			if (!keyboardDragging || activeDrag?.value !== value) return;
			snapshotsRef.current = null;
			setKeyboardDragging(false);
			setActiveDrag(null);
			updateDropTarget(null);
		},
		[activeDrag?.value, keyboardDragging, updateDropTarget],
	);

	const coordinator = useMemo<SortableCoordinatorContextValue>(
		() => ({
			groups,
			activeDrag,
			dropTarget,
			keyboardDragging,
			announcement,
			registerList,
			registerItem,
			onItemPointerDown,
			onTriggerKeyDown,
			onTriggerBlur,
		}),
		[
			activeDrag,
			announcement,
			dropTarget,
			groups,
			keyboardDragging,
			onItemPointerDown,
			onTriggerBlur,
			onTriggerKeyDown,
			registerItem,
			registerList,
		],
	);

	const overlayPortal: ReactNode =
		preview && typeof document !== "undefined"
			? createPortal(
					<div
						ref={overlayRef}
						aria-hidden="true"
						data-slot="sortable-list-overlay"
						style={{
							width: preview.width,
							height: preview.height,
							transform: `translate3d(${preview.initialX}px, ${preview.initialY}px, 0)`,
						}}
						className={cn(
							"pointer-events-none fixed top-0 left-0 z-40 opacity-80 shadow-lg ring-2 ring-primary/30",
							FW_ROW_CARD_RADIUS,
						)}
					/>,
					document.body,
				)
			: null;

	return { coordinator, overlayPortal };
}

interface SortableListContextValue {
	listKey: string;
	order: string[];
	orientation: SortableListOrientation;
	disabled: boolean;
	activeDrag: ActiveDragState | null;
	dropTarget: DropTargetState | null;
	keyboardDragging: boolean;
	registerItem: (value: string, el: HTMLElement | null) => void;
	onItemPointerDown: (
		value: string,
		hasHandle: boolean,
		event: React.PointerEvent<HTMLElement>,
	) => void;
	onTriggerKeyDown: (
		value: string,
		event: React.KeyboardEvent<HTMLElement>,
	) => void;
	onTriggerBlur: (value: string) => void;
}

const SortableListContext = createContext<SortableListContextValue | null>(
	null,
);

interface SortableListItemContextValue {
	value: string;
	dragging: boolean;
	disabled: boolean;
	sortable: boolean;
	setHasHandle: (has: boolean) => void;
	onHandlePointerDown: (event: React.PointerEvent<HTMLElement>) => void;
	onHandleKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
	onHandleBlur: () => void;
}

const SortableListItemContext =
	createContext<SortableListItemContextValue | null>(null);

export interface SortableListProps
	extends Omit<
		useRender.ComponentProps<
			"div",
			{
				slot: string;
				orientation: SortableListOrientation;
				dragging: boolean;
				disabled: boolean;
			}
		>,
		"defaultValue" | "onChange"
	> {
	/** 放入 `<SortableGroup>` 内时用于标识当前分组键名。 */
	name?: string;
	/** 独立使用时的当前条目顺序（受控）。 */
	value?: string[];
	/** 独立使用时的初始条目顺序（非受控）。 */
	defaultValue?: string[];
	/** 独立使用时松手落位后触发，仅在实际换位时回调。 */
	onValueChange?: (value: string[]) => void;
	/** 排列方向：纵向列表或横向/换行列表。 */
	orientation?: SortableListOrientation;
	/** 禁用整组拖拽与键盘排序。 */
	disabled?: boolean;
	/** 自定义插入指示线的附加样式类。 */
	indicatorClassName?: string;
}

/**
 * 插入线式拖拽排序列表：
 * 既可单独使用，也可放进 `<SortableGroup>` 作为跨组拖拽的一列。
 */
function SortableList({
	name,
	value: valueProp,
	defaultValue,
	onValueChange,
	orientation = "vertical",
	disabled = false,
	indicatorClassName,
	className,
	children,
	render,
	ref,
	...props
}: SortableListProps) {
	const groupCoordinator = useContext(SortableCoordinatorContext);
	const listKey = name ?? STANDALONE_GROUP;

	const [standaloneOrder, setStandaloneOrder] = useControllableState<string[]>({
		prop: valueProp,
		defaultProp: defaultValue ?? [],
		onChange: onValueChange,
	});

	const standaloneGroups = useMemo(
		() => ({ [STANDALONE_GROUP]: standaloneOrder }),
		[standaloneOrder],
	);
	const handleStandaloneGroupsChange = useCallback(
		(next: Record<string, string[]>) => {
			setStandaloneOrder(next[STANDALONE_GROUP] ?? []);
		},
		[setStandaloneOrder],
	);

	const { coordinator: localCoordinator, overlayPortal } =
		useSortableCoordinator({
			groups: standaloneGroups,
			onGroupsChange: handleStandaloneGroupsChange,
			disabled,
		});

	const coordinator = groupCoordinator ?? localCoordinator;
	const order = groupCoordinator
		? (groupCoordinator.groups[listKey] ?? EMPTY_ORDER)
		: standaloneOrder;

	const containerRef = useRef<HTMLDivElement | null>(null);
	const {
		registerList,
		registerItem: coordRegisterItem,
		onItemPointerDown: coordPointerDown,
		onTriggerKeyDown: coordKeyDown,
		onTriggerBlur: coordBlur,
	} = coordinator;

	useLayoutEffect(() => {
		registerList(listKey, containerRef.current, orientation, disabled);
		return () => registerList(listKey, null, orientation, disabled);
	}, [disabled, listKey, orientation, registerList]);

	const registerItem = useCallback(
		(value: string, el: HTMLElement | null) => {
			coordRegisterItem(listKey, value, el);
		},
		[coordRegisterItem, listKey],
	);

	const onItemPointerDown = useCallback(
		(
			value: string,
			hasHandle: boolean,
			event: React.PointerEvent<HTMLElement>,
		) => {
			coordPointerDown(listKey, value, hasHandle, event);
		},
		[coordPointerDown, listKey],
	);

	const onTriggerKeyDown = useCallback(
		(value: string, event: React.KeyboardEvent<HTMLElement>) => {
			coordKeyDown(listKey, value, event);
		},
		[coordKeyDown, listKey],
	);

	const onTriggerBlur = useCallback(
		(value: string) => {
			coordBlur(listKey, value);
		},
		[coordBlur, listKey],
	);

	const indicator =
		coordinator.dropTarget?.group === listKey
			? coordinator.dropTarget.indicator
			: null;

	const ctx = useMemo<SortableListContextValue>(
		() => ({
			listKey,
			order,
			orientation,
			disabled,
			activeDrag: coordinator.activeDrag,
			dropTarget: coordinator.dropTarget,
			keyboardDragging: coordinator.keyboardDragging,
			registerItem,
			onItemPointerDown,
			onTriggerKeyDown,
			onTriggerBlur,
		}),
		[
			coordinator.activeDrag,
			coordinator.dropTarget,
			coordinator.keyboardDragging,
			disabled,
			listKey,
			onItemPointerDown,
			onTriggerBlur,
			onTriggerKeyDown,
			order,
			orientation,
			registerItem,
		],
	);

	const listElement = useRender({
		defaultTagName: "div",
		ref: ref ? [containerRef, ref] : containerRef,
		props: mergeProps<"div">(
			{
				role: "list",
				className: cn(
					"relative flex gap-2",
					orientation === "vertical"
						? "flex-col"
						: "flex-row flex-wrap items-center",
					groupCoordinator &&
						(orientation === "vertical" ? "min-h-14" : "min-w-28 min-h-12"),
					groupCoordinator &&
						order.length === 0 &&
						cn(
							"border border-dashed border-border/70 bg-muted/20",
							FW_ROW_CARD_RADIUS,
						),
					className,
				),
				children: (
					<>
						{children}
						{indicator ? (
							<div
								aria-hidden="true"
								data-slot="sortable-list-indicator"
								data-orientation={orientation}
								style={
									orientation === "vertical"
										? {
												top: indicator.top,
												left: indicator.left,
												width: indicator.width,
												transform: "translateY(-50%)",
											}
										: {
												left: indicator.left,
												top: indicator.top,
												height: indicator.height,
												transform: "translateX(-50%)",
											}
								}
								className={cn(
									"pointer-events-none absolute z-50 flex items-center bg-primary ring-1 ring-background/80",
									orientation === "vertical"
										? "h-0.5 rounded-full"
										: "w-0.5 flex-col rounded-full",
									indicatorClassName,
								)}
							>
								<span
									className={cn(
										"size-2.5 shrink-0 rounded-full border-2 border-primary bg-background",
										orientation === "vertical" ? "-ml-1" : "-mt-1",
									)}
								/>
							</div>
						) : null}
						{!groupCoordinator ? (
							<span className="sr-only" aria-live="assertive">
								{coordinator.announcement}
							</span>
						) : null}
					</>
				),
			},
			props,
		),
		render,
		state: {
			slot: "sortable-list",
			orientation,
			dragging: coordinator.activeDrag !== null,
			disabled,
		},
	});

	return (
		<SortableListContext.Provider value={ctx}>
			{listElement}
			{!groupCoordinator ? overlayPortal : null}
		</SortableListContext.Provider>
	);
}

export interface SortableListItemProps
	extends useRender.ComponentProps<
		"div",
		{
			slot: string;
			dragging: boolean;
			sorting: boolean;
			disabled: boolean;
			sortable: boolean;
		}
	> {
	/** 该条目在排序数组中的唯一值。 */
	value: string;
	/** 仅禁止这一项被拖拽排序，不置灰也不屏蔽内部控件交互（适合分隔线或编辑态行）。 */
	sortable?: boolean;
	/** 完全禁用此条目（置灰并屏蔽交互）。 */
	disabled?: boolean;
}

/** 排序列表项：拖动期间保持在原位不动（仅目标缝隙微微让开），进入 `data-dragging` 空虚线框占位。 */
function SortableListItem({
	value,
	sortable = true,
	disabled: itemDisabled = false,
	className,
	style,
	render,
	ref,
	...props
}: SortableListItemProps) {
	const ctx = useContext(SortableListContext);
	if (!ctx) {
		throw new Error("SortableListItem must be used inside <SortableList>");
	}

	const { registerItem, onItemPointerDown, onTriggerKeyDown, onTriggerBlur } =
		ctx;

	const [hasHandle, setHasHandle] = useState(false);
	const disabled = ctx.disabled || itemDisabled;
	const canSort = sortable && !disabled;
	const dragging = ctx.activeDrag?.value === value;
	const sorting = ctx.activeDrag !== null;
	const index = ctx.order.indexOf(value);

	let disp: ItemDisplacement = { shift: 0, scale: 1, origin: "center" };
	if (sorting && ctx.dropTarget?.group === ctx.listKey && ctx.activeDrag) {
		if (ctx.activeDrag.sourceGroup === ctx.listKey) {
			disp = getConservedDisplacement(
				index,
				ctx.activeDrag.activeIndex,
				ctx.dropTarget.insertIndex,
				ctx.activeDrag.size,
			);
		} else {
			disp = getCrossGroupDisplacement(index, ctx.dropTarget.insertIndex);
		}
	}

	const partTransform =
		disp.shift === 0 && disp.scale === 1
			? undefined
			: ctx.orientation === "vertical"
				? disp.scale !== 1
					? `scaleY(${disp.scale})`
					: `translate3d(0, ${disp.shift}px, 0)`
				: disp.scale !== 1
					? `scaleX(${disp.scale})`
					: `translate3d(${disp.shift}px, 0, 0)`;
	const transformOrigin =
		disp.origin === "center"
			? undefined
			: ctx.orientation === "vertical"
				? disp.origin === "start"
					? "top center"
					: "bottom center"
				: disp.origin === "start"
					? "left center"
					: "right center";

	const itemRef = useCallback(
		(node: HTMLDivElement | null) => {
			registerItem(value, node);
		},
		[registerItem, value],
	);

	const handlePointerDown = useCallback(
		(event: React.PointerEvent<HTMLElement>) => {
			if (!canSort) return;
			onItemPointerDown(value, true, event);
		},
		[canSort, onItemPointerDown, value],
	);

	const handleKeyDown = useCallback(
		(event: React.KeyboardEvent<HTMLElement>) => {
			if (!canSort) return;
			onTriggerKeyDown(value, event);
		},
		[canSort, onTriggerKeyDown, value],
	);

	const handleBlur = useCallback(() => {
		onTriggerBlur(value);
	}, [onTriggerBlur, value]);

	const itemCtx = useMemo<SortableListItemContextValue>(
		() => ({
			value,
			dragging,
			disabled,
			sortable: canSort,
			setHasHandle,
			onHandlePointerDown: handlePointerDown,
			onHandleKeyDown: handleKeyDown,
			onHandleBlur: handleBlur,
		}),
		[
			canSort,
			disabled,
			dragging,
			handleBlur,
			handleKeyDown,
			handlePointerDown,
			value,
		],
	);

	const itemElement = useRender({
		defaultTagName: "div",
		ref: ref ? [itemRef, ref] : itemRef,
		props: mergeProps<"div">(
			{
				role: "listitem",
				tabIndex: hasHandle || !canSort ? undefined : 0,
				"aria-roledescription": hasHandle || !canSort ? undefined : "sortable",
				style: {
					order: index === -1 ? undefined : index,
					transform: partTransform,
					transformOrigin,
					...style,
				},
				onPointerDown:
					hasHandle || !canSort
						? undefined
						: (event) => {
								onItemPointerDown(value, false, event);
							},
				onKeyDown:
					hasHandle || !canSort
						? undefined
						: (event) => {
								onTriggerKeyDown(value, event);
							},
				onBlur:
					hasHandle || !canSort
						? undefined
						: () => {
								onTriggerBlur(value);
							},
				className: cn(
					"relative flex items-center gap-1 border border-border bg-background px-3 py-2 text-foreground transition-[color,background-color,border-color,opacity] outline-none select-none",
					FW_ROW_CARD_RADIUS,
					FW_TEXT_BODY,
					"data-sorting:transition-[color,background-color,border-color,opacity,transform] data-sorting:duration-200 data-sorting:ease-out",
					!hasHandle && canSort && cn("cursor-grab touch-none", FW_FOCUS_RING),
					"data-dragging:border-dashed data-dragging:bg-muted/40 data-dragging:text-transparent data-dragging:*:invisible",
					"data-disabled:pointer-events-none data-disabled:opacity-50",
					className,
				),
			},
			props,
		),
		render,
		state: {
			slot: "sortable-list-item",
			dragging,
			sorting,
			disabled,
			sortable: canSort,
		},
	});

	return (
		<SortableListItemContext.Provider value={itemCtx}>
			{itemElement}
		</SortableListItemContext.Provider>
	);
}

export interface SortableListHandleProps
	extends useRender.ComponentProps<
		"button",
		{ slot: string; dragging: boolean; disabled: boolean }
	> {}

/** 可选拖拽把手：挂上它后只有把手触发拖拽，条目内部按钮/输入可正常交互。 */
function SortableListHandle({
	className,
	children,
	disabled: handleDisabled = false,
	render,
	...props
}: SortableListHandleProps) {
	const ctx = useContext(SortableListItemContext);
	if (!ctx) {
		throw new Error(
			"SortableListHandle must be used inside <SortableListItem>",
		);
	}

	const disabled = ctx.disabled || !ctx.sortable || handleDisabled;
	const { setHasHandle } = ctx;

	useLayoutEffect(() => {
		setHasHandle(true);
		return () => setHasHandle(false);
	}, [setHasHandle]);

	return useRender({
		defaultTagName: "button",
		props: mergeProps<"button">(
			{
				type: "button",
				disabled,
				"aria-label": "拖动排序",
				"aria-roledescription": "sortable",
				onPointerDown: ctx.onHandlePointerDown,
				onKeyDown: ctx.onHandleKeyDown,
				onBlur: ctx.onHandleBlur,
				className: cn(
					"-ml-1 inline-flex h-6 w-4 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground transition-colors outline-none select-none",
					FW_CONTROL_RADIUS,
					FW_FOCUS_RING,
					"hover:bg-muted hover:text-foreground",
					"disabled:pointer-events-none disabled:opacity-50",
					"data-dragging:cursor-grabbing data-dragging:text-foreground",
					className,
				),
				children: children ?? (
					<IconPlaceholder
						lucide="GripVerticalIcon"
						tabler="IconGripVertical"
						hugeicons="DragDropVerticalIcon"
						phosphor="DotsSixVerticalIcon"
						remixicon="RiDraggable"
						className="size-4"
					/>
				),
			},
			props,
		),
		render,
		state: {
			slot: "sortable-list-handle",
			dragging: ctx.dragging,
			disabled,
		},
	});
}

export interface SortableListSeparatorProps
	extends Omit<SortableListItemProps, "sortable"> {}

/** 列表内不可拖拽的分隔条：参与占位与索引切分，常用于同一列表内的分区边界。 */
function SortableListSeparator({
	className,
	children,
	...props
}: SortableListSeparatorProps) {
	const ctx = useContext(SortableListContext);
	const isHorizontal = ctx?.orientation === "horizontal";

	return (
		<SortableListItem
			sortable={false}
			aria-orientation={isHorizontal ? "vertical" : "horizontal"}
			className={cn(
				isHorizontal
					? "flex-col justify-center self-stretch rounded-none border-0 bg-transparent px-1 py-0 text-xs font-medium text-muted-foreground"
					: "w-full justify-center rounded-none border-0 bg-transparent px-1 py-1 text-xs font-medium text-muted-foreground",
				className,
			)}
			{...props}
		>
			<span
				aria-hidden="true"
				className={cn("flex-1 bg-border", isHorizontal ? "w-px" : "h-px")}
			/>
			{children ? (
				<>
					<span className="shrink-0">{children}</span>
					<span
						aria-hidden="true"
						className={cn("flex-1 bg-border", isHorizontal ? "w-px" : "h-px")}
					/>
				</>
			) : null}
		</SortableListItem>
	);
}

export {
	SortableList,
	SortableListHandle,
	SortableListItem,
	SortableListSeparator,
};
