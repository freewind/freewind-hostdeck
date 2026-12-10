import { cn } from "cn";
import {
	type ComponentProps,
	type PointerEvent,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

const INTERSECTION_MARGIN_PX = 4;
const USER_SCROLL_COOLDOWN_MS = 150;
const DEFAULT_TWO_WAY_LOCK_MS = 160;
const PROGRAMMATIC_ECHO_GUARD_MS = 80;
const EMPTY_IDS: ReadonlySet<string> = new Set();
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const subscribeReducedMotion = (onChange: () => void) => {
	const query = window.matchMedia(REDUCED_MOTION_QUERY);
	query.addEventListener("change", onChange);

	return () => query.removeEventListener("change", onChange);
};

const readReducedMotion = () => window.matchMedia(REDUCED_MOTION_QUERY).matches;

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
	if (a.size !== b.size) return false;
	for (const item of a) {
		if (!b.has(item)) return false;
	}
	return true;
}

function defaultExtractId(element: HTMLElement): string | null {
	return element.dataset.syncId ?? null;
}

function isScrollbarPointerDown(event: PointerEvent<HTMLElement>): boolean {
	const container = event.currentTarget;
	const rect = container.getBoundingClientRect();
	const onVerticalBar = event.clientX >= rect.left + container.clientWidth;
	const onHorizontalBar = event.clientY >= rect.top + container.clientHeight;
	return onVerticalBar || onHorizontalBar;
}

function collectVisibleIds(
	container: HTMLElement,
	selector: string,
	extractId: (element: HTMLElement) => string | null,
): ReadonlySet<string> {
	const containerRect = container.getBoundingClientRect();
	if (containerRect.height <= 0) return EMPTY_IDS;

	const next = new Set<string>();
	const nodes = container.querySelectorAll<HTMLElement>(selector);
	for (const node of nodes) {
		const rect = node.getBoundingClientRect();
		const visible =
			rect.bottom > containerRect.top + INTERSECTION_MARGIN_PX &&
			rect.top < containerRect.bottom - INTERSECTION_MARGIN_PX;
		if (!visible) continue;
		const id = extractId(node);
		if (id) next.add(id);
	}
	return next;
}

export interface UseOneWayAnchorSyncOptions {
	/** 主滚动容器 ref（如右侧正文/对话区）。 */
	masterRef: RefObject<HTMLElement | null>;
	/** 从滚动容器 ref（如左侧索引/目录）。 */
	followerRef: RefObject<HTMLElement | null>;
	/** 从容器当前是否处于激活可见状态（如 Tab 切换场景），默认 `true`。 */
	active?: boolean;
	/** 触发重新测量主区锚点的依赖键（如列表长度、sessionId）。 */
	syncKey?: string | number;
	/** 从元素上提取锚点 id，默认读取 `data-sync-id`。 */
	extractId?: (element: HTMLElement) => string | null;
	/** 主容器内锚点选择器，默认 `'[data-sync-id]'`。 */
	masterSelector?: string;
	/** 从容器内锚点选择器，默认 `'[data-sync-id]'`。 */
	followerSelector?: string;
	/** 指定需要对齐到视野的匹配 id；默认取从容器 DOM 顺序中第一个命中项。 */
	pickFollowId?: (visibleIds: ReadonlySet<string>) => string | null;
}

export interface UseOneWayAnchorSyncResult {
	/** 主容器当前视口内可见的锚点 id 集合，可用于给从区匹配项加高亮反馈。 */
	visibleIds: ReadonlySet<string>;
	/** 绑定到主滚动容器的事件属性。 */
	masterProps: {
		onScroll: () => void;
	};
	/** 绑定到从滚动容器的事件属性（含防打架用户手势监听）。 */
	followerProps: {
		onWheel: () => void;
		onTouchMove: () => void;
		onPointerDown: (event: PointerEvent<HTMLElement>) => void;
	};
	/** 手动触发一次主容器视口测量。 */
	refresh: () => void;
}

/**
 * 单向锚点同步滚动：主区滚动时，收集当前视口内的匹配项，并驱动从区平滑对齐。
 * 当用户手动滚动从区时自动暂停跟随（防打架），直到主区再次发生滚动才恢复。
 */
export function useOneWayAnchorSync({
	masterRef,
	followerRef,
	active = true,
	syncKey,
	extractId = defaultExtractId,
	masterSelector = "[data-sync-id]",
	followerSelector = "[data-sync-id]",
	pickFollowId,
}: UseOneWayAnchorSyncOptions): UseOneWayAnchorSyncResult {
	const reducedMotion = useSyncExternalStore(
		subscribeReducedMotion,
		readReducedMotion,
	);
	const [visibleIds, setVisibleIds] = useState<ReadonlySet<string>>(EMPTY_IDS);
	const visibleIdsRef = useRef<ReadonlySet<string>>(EMPTY_IDS);
	const pausedRef = useRef(false);
	const lastUserScrollAtRef = useRef(0);
	const rafRef = useRef<number | null>(null);

	const findFollowerElement = useCallback(
		(currentVisible: ReadonlySet<string>): HTMLElement | null => {
			const container = followerRef.current;
			if (!container || currentVisible.size === 0) return null;
			const preferredId = pickFollowId ? pickFollowId(currentVisible) : null;
			const nodes = container.querySelectorAll<HTMLElement>(followerSelector);
			for (const node of nodes) {
				const id = extractId(node);
				if (!id) continue;
				if (preferredId ? id === preferredId : currentVisible.has(id)) {
					return node;
				}
			}
			return null;
		},
		[followerRef, followerSelector, extractId, pickFollowId],
	);

	const alignFollower = useCallback(
		(currentVisible: ReadonlySet<string>) => {
			if (!active || pausedRef.current) return;
			const container = followerRef.current;
			if (!container) return;
			const target = findFollowerElement(currentVisible);
			if (!target) return;

			const containerRect = container.getBoundingClientRect();
			if (containerRect.height <= 0) return;

			const targetRect = target.getBoundingClientRect();
			const elTop = targetRect.top - containerRect.top;
			const elBottom = targetRect.bottom - containerRect.top;

			// 目标已在从区安全视野内时保持静止，避免抖动
			if (elTop >= 8 && elBottom <= container.clientHeight - 8) {
				return;
			}

			const nextTop = Math.max(
				0,
				container.scrollTop + elTop - container.clientHeight * 0.3,
			);
			container.scrollTo?.({
				top: nextTop,
				behavior: reducedMotion ? "auto" : "smooth",
			});
		},
		[active, followerRef, findFollowerElement, reducedMotion],
	);

	const measureAndSync = useCallback(
		(fromMasterScroll: boolean) => {
			const master = masterRef.current;
			if (!master) return;

			const next = collectVisibleIds(master, masterSelector, extractId);
			const changed = !setsEqual(visibleIdsRef.current, next);
			if (changed) {
				visibleIdsRef.current = next;
				setVisibleIds(next);
			}

			if (
				fromMasterScroll &&
				pausedRef.current &&
				performance.now() - lastUserScrollAtRef.current >=
					USER_SCROLL_COOLDOWN_MS
			) {
				pausedRef.current = false;
			}

			if (fromMasterScroll || changed) {
				alignFollower(next);
			}
		},
		[masterRef, masterSelector, extractId, alignFollower],
	);

	const scheduleMeasure = useCallback(
		(fromMasterScroll: boolean) => {
			if (rafRef.current !== null) {
				cancelAnimationFrame(rafRef.current);
			}
			rafRef.current = requestAnimationFrame(() => {
				rafRef.current = null;
				measureAndSync(fromMasterScroll);
			});
		},
		[measureAndSync],
	);

	const onMasterScroll = useCallback(() => {
		scheduleMeasure(true);
	}, [scheduleMeasure]);

	const refresh = useCallback(() => {
		scheduleMeasure(false);
	}, [scheduleMeasure]);

	useEffect(() => {
		void syncKey;
		scheduleMeasure(false);
	}, [syncKey, scheduleMeasure]);

	useEffect(() => {
		if (!active) return;
		const raf = requestAnimationFrame(() => {
			alignFollower(visibleIdsRef.current);
		});
		return () => cancelAnimationFrame(raf);
	}, [active, alignFollower]);

	useEffect(() => {
		return () => {
			if (rafRef.current !== null) {
				cancelAnimationFrame(rafRef.current);
			}
		};
	}, []);

	const markUserPaused = useCallback(() => {
		pausedRef.current = true;
		lastUserScrollAtRef.current = performance.now();
	}, []);

	const handleFollowerPointerDown = useCallback(
		(event: PointerEvent<HTMLElement>) => {
			if (isScrollbarPointerDown(event)) {
				markUserPaused();
			}
		},
		[markUserPaused],
	);

	return useMemo(
		() => ({
			visibleIds,
			masterProps: {
				onScroll: onMasterScroll,
			},
			followerProps: {
				onWheel: markUserPaused,
				onTouchMove: markUserPaused,
				onPointerDown: handleFollowerPointerDown,
			},
			refresh,
		}),
		[
			visibleIds,
			onMasterScroll,
			markUserPaused,
			handleFollowerPointerDown,
			refresh,
		],
	);
}

export type ScrollPositionMapper = (
	source: HTMLElement,
	target: HTMLElement,
	axis: "y" | "x",
) => number;

const proportionalMapper: ScrollPositionMapper = (source, target, axis) => {
	if (axis === "y") {
		const sourceMax = source.scrollHeight - source.clientHeight;
		const targetMax = target.scrollHeight - target.clientHeight;
		if (sourceMax <= 0 || targetMax <= 0) return 0;
		return (source.scrollTop / sourceMax) * targetMax;
	}
	const sourceMax = source.scrollWidth - source.clientWidth;
	const targetMax = target.scrollWidth - target.clientWidth;
	if (sourceMax <= 0 || targetMax <= 0) return 0;
	return (source.scrollLeft / sourceMax) * targetMax;
};

export interface UseTwoWayScrollSyncOptions {
	/** 面板 A 的滚动容器 ref。 */
	paneARef: RefObject<HTMLElement | null>;
	/** 面板 B 的滚动容器 ref。 */
	paneBRef: RefObject<HTMLElement | null>;
	/** 是否开启同步，默认 `true`。 */
	enabled?: boolean;
	/** 同步轴向，默认 `'y'`。 */
	axis?: "y" | "x" | "both";
	/** 自定义位置映射函数，默认按可滚动百分比等比映射。 */
	mapPosition?: ScrollPositionMapper;
	/** 主动方锁定时长（ms），防止滚动回声死循环，默认 `160`。 */
	lockMs?: number;
}

export interface TwoWayPaneProps {
	onScroll: () => void;
	onWheel: () => void;
	onTouchMove: () => void;
	onPointerDown: (event: PointerEvent<HTMLElement>) => void;
}

/**
 * 双向对等同步滚动：任一侧滚动时同步另一侧位置，
 * 通过主动方锁（Leader Lock）与程序滚动回声窗屏蔽被动侧回声，杜绝乒乓抖动。
 */
export function useTwoWayScrollSync({
	paneARef,
	paneBRef,
	enabled = true,
	axis = "y",
	mapPosition = proportionalMapper,
	lockMs = DEFAULT_TWO_WAY_LOCK_MS,
}: UseTwoWayScrollSyncOptions): {
	paneAProps: TwoWayPaneProps;
	paneBProps: TwoWayPaneProps;
} {
	const leaderRef = useRef<{ pane: "A" | "B"; until: number } | null>(null);
	const ignoreEchoUntilRef = useRef<{ A: number; B: number }>({ A: 0, B: 0 });
	const rafRef = useRef<number | null>(null);

	const lockLeader = useCallback(
		(pane: "A" | "B") => {
			ignoreEchoUntilRef.current[pane] = 0;
			leaderRef.current = { pane, until: performance.now() + lockMs };
		},
		[lockMs],
	);

	const syncFrom = useCallback(
		(pane: "A" | "B") => {
			if (!enabled) return;
			const now = performance.now();
			if (now < ignoreEchoUntilRef.current[pane]) {
				return;
			}
			const current = leaderRef.current;
			if (current && current.pane !== pane && now < current.until) {
				return;
			}
			lockLeader(pane);

			if (rafRef.current !== null) {
				cancelAnimationFrame(rafRef.current);
			}
			rafRef.current = requestAnimationFrame(() => {
				rafRef.current = null;
				const source = pane === "A" ? paneARef.current : paneBRef.current;
				const target = pane === "A" ? paneBRef.current : paneARef.current;
				const targetPane: "A" | "B" = pane === "A" ? "B" : "A";
				if (!source || !target) return;

				const nextY =
					axis === "y" || axis === "both"
						? mapPosition(source, target, "y")
						: target.scrollTop;
				const nextX =
					axis === "x" || axis === "both"
						? mapPosition(source, target, "x")
						: target.scrollLeft;

				const yChanged =
					(axis === "y" || axis === "both") &&
					Math.abs(target.scrollTop - nextY) >= 0.5;
				const xChanged =
					(axis === "x" || axis === "both") &&
					Math.abs(target.scrollLeft - nextX) >= 0.5;

				if (!yChanged && !xChanged) return;

				const guardUntil = performance.now() + PROGRAMMATIC_ECHO_GUARD_MS;
				ignoreEchoUntilRef.current[targetPane] = guardUntil;
				leaderRef.current = { pane, until: performance.now() + lockMs };

				if (yChanged) target.scrollTop = nextY;
				if (xChanged) target.scrollLeft = nextX;
			});
		},
		[enabled, lockLeader, paneARef, paneBRef, axis, mapPosition, lockMs],
	);

	useEffect(() => {
		return () => {
			if (rafRef.current !== null) {
				cancelAnimationFrame(rafRef.current);
			}
		};
	}, []);

	const createPaneProps = useCallback(
		(pane: "A" | "B"): TwoWayPaneProps => ({
			onScroll: () => syncFrom(pane),
			onWheel: () => lockLeader(pane),
			onTouchMove: () => lockLeader(pane),
			onPointerDown: (event: PointerEvent<HTMLElement>) => {
				if (isScrollbarPointerDown(event)) {
					lockLeader(pane);
				}
			},
		}),
		[syncFrom, lockLeader],
	);

	return useMemo(
		() => ({
			paneAProps: createPaneProps("A"),
			paneBProps: createPaneProps("B"),
		}),
		[createPaneProps],
	);
}

import {
	FW_FOCUS_RING,
	FW_FRAME_SURFACE,
	FW_ITEM_RADIUS,
	FW_ROW_CARD_RADIUS,
	FW_TEXT_BODY,
} from "./style-variants";

/**
 * 同步滚动双栏容器：占满定高父容器并在内部划分左右滚动区，防止内容撑破卡片。
 */
export function ScrollSyncSplit({
	left,
	right,
	leftWidth = "38%",
	toolbar,
	className,
}: {
	left: ReactNode;
	right: ReactNode;
	leftWidth?: string;
	toolbar?: ReactNode;
	className?: string;
}) {
	return (
		<div
			data-slot="scroll-sync-split"
			className={cn(
				"flex h-full min-h-0 w-full flex-col overflow-hidden bg-background",
				FW_FRAME_SURFACE,
				className,
			)}
		>
			{toolbar ? (
				<div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
					{toolbar}
				</div>
			) : null}
			<div className="flex min-h-0 flex-1 divide-x overflow-hidden">
				<div
					className="min-h-0 min-w-0 shrink-0 overflow-hidden"
					style={{ width: leftWidth }}
				>
					{left}
				</div>
				<div className="min-h-0 min-w-0 flex-1 overflow-hidden">{right}</div>
			</div>
		</div>
	);
}

/**
 * 同步滚动可视容器：提供填满栏位高度与纵向滚动的基础样式。
 */
export function ScrollSyncViewport({
	className,
	...props
}: ComponentProps<"div">) {
	return (
		<div
			data-slot="scroll-sync-viewport"
			className={cn("h-full min-h-0 overflow-y-auto p-2", className)}
			{...props}
		/>
	);
}

/**
 * 同步滚动锚点条目：支持 `active`（淡淡背景色反馈）与可交互态。
 */
export function ScrollSyncItem({
	active = false,
	className,
	...props
}: ComponentProps<"button"> & { active?: boolean }) {
	return (
		<button
			type="button"
			data-slot="scroll-sync-item"
			data-active={active ? "" : undefined}
			className={cn(
				"flex w-full cursor-pointer items-start gap-2 px-2.5 py-1.5 text-left transition-colors outline-none hover:bg-accent",
				FW_ITEM_RADIUS,
				FW_FOCUS_RING,
				FW_TEXT_BODY,
				active && "bg-primary/[0.08] text-foreground",
				className,
			)}
			{...props}
		/>
	);
}

/**
 * 同步滚动主区区块：用于展示带锚点边界的内容块。
 */
export function ScrollSyncBlock({
	active = false,
	className,
	...props
}: ComponentProps<"section"> & { active?: boolean }) {
	return (
		<section
			data-slot="scroll-sync-block"
			data-active={active ? "" : undefined}
			className={cn(
				"mb-3 border p-3 transition-colors last:mb-0",
				FW_ROW_CARD_RADIUS,
				FW_TEXT_BODY,
				active ? "border-primary/25 bg-primary/[0.04]" : "border-border/70",
				className,
			)}
			{...props}
		/>
	);
}
