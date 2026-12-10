import { cn } from "cn";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type Layout,
	type PanelImperativeHandle,
	useDefaultLayout,
} from "react-resizable-panels";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { useIsMobile } from "@/hooks/use-mobile";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "@/registry/bases/base/ui/resizable";
import { useControllableState } from "./hooks/use-controllable-state";
import {
	FW_CONTROL_RADIUS,
	FW_FOCUS_RING,
	FW_LABEL_CASE,
	FW_SHARP_IF_STRICT,
} from "./style-variants";

export interface PanelLayoutItem {
	/** 面板唯一标识，同时用作持久化布局的列 id。 */
	key: string;
	/** 移动端底栏页签文案与辅助读屏名称。 */
	label: string;
	/** 移动端底栏可选图标。 */
	icon?: ReactNode;
	/** 桌面端默认宽度（像素或百分比，如 `260` / `'25%'`）。 */
	defaultSize?: number | string;
	/** 桌面端最小宽度（px 或百分比），默认 `160`。 */
	minSize?: number | string;
	/** 桌面端是否允许通过分隔条按钮收起，默认 `true`。 */
	collapsible?: boolean;
	content: ReactNode;
}

export interface PanelLayoutProps {
	panels: PanelLayoutItem[];
	/** 传入后将桌面端列宽与收起状态按此键写入 localStorage。 */
	storageKey?: string;
	/**
	 * 呈现形态：
	 * - `auto`（默认）：桌面并排多栏，移动端单页平移 + 底部页签；
	 * - `desktop` / `mobile`：显式固定形态。
	 */
	mode?: "auto" | "desktop" | "mobile";
	/** 移动端受控当前页 key。 */
	activeKey?: string;
	/** 移动端非受控默认页 key。 */
	defaultActiveKey?: string;
	/** 移动端切换页签回调。 */
	onActiveKeyChange?: (key: string) => void;
	className?: string;
}

const DEFAULT_PANEL_SIZE = 280;
const DEFAULT_MIN_SIZE = 160;

function readCollapsed(
	storageKey: string | undefined,
): Record<string, boolean> {
	if (!storageKey || typeof window === "undefined") return {};
	try {
		const raw = window.localStorage.getItem(`fw-panel-collapsed:${storageKey}`);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object") return {};
		const out: Record<string, boolean> = {};
		for (const [k, v] of Object.entries(parsed)) {
			if (v === true) out[k] = true;
		}
		return out;
	} catch {
		return {};
	}
}

function writeCollapsed(
	storageKey: string | undefined,
	collapsed: Record<string, boolean>,
) {
	if (!storageKey || typeof window === "undefined") return;
	const key = `fw-panel-collapsed:${storageKey}`;
	const entries = Object.entries(collapsed).filter(([, v]) => v);
	try {
		if (entries.length === 0) window.localStorage.removeItem(key);
		else
			window.localStorage.setItem(
				key,
				JSON.stringify(Object.fromEntries(entries)),
			);
	} catch {
		// 忽略隐私模式或配额异常
	}
}

function zeroCollapsedLayout(
	saved: Layout | undefined,
	collapsed: Record<string, boolean>,
): Layout | undefined {
	if (!saved) return undefined;
	const next: Layout = { ...saved };
	for (const [k, isCollapsed] of Object.entries(collapsed)) {
		if (isCollapsed && k in next) next[k] = 0;
	}
	return next;
}

/**
 * 响应式多栏工作区布局：
 * - 桌面端基于 `ResizablePanelGroup` 横向并排，分隔条自带一键折叠按钮，收起为 12px 贴边导轨；
 * - 移动端保持全部面板挂载并用 `translateX` 平移切换（非当前页加 `inert` 隔离焦点），底部提供 TabBar；
 * - 传入 `storageKey` 时自动持久化桌面列宽与收起状态。
 */
export function PanelLayout({
	panels,
	storageKey,
	mode = "auto",
	activeKey,
	defaultActiveKey,
	onActiveKeyChange,
	className,
}: PanelLayoutProps) {
	const isMobile = useIsMobile();
	const resolvedMobile = mode === "mobile" || (mode === "auto" && isMobile);

	const [currentKey, setCurrentKey] = useControllableState({
		prop: activeKey,
		defaultProp: defaultActiveKey ?? panels[0]?.key ?? "",
		onChange: onActiveKeyChange,
	});

	if (!resolvedMobile) {
		return (
			<DesktopPanelLayout
				panels={panels}
				storageKey={storageKey}
				className={className}
			/>
		);
	}

	const foundIdx = panels.findIndex((p) => p.key === currentKey);
	const activeIndex = Math.max(foundIdx, 0);

	return (
		<div
			data-slot="panel-layout"
			data-mode="mobile"
			className={cn(
				"flex h-full min-h-0 w-full flex-col overflow-hidden bg-background",
				className,
			)}
		>
			<div className="min-h-0 flex-1 overflow-hidden">
				<div
					className="flex h-full w-full transition-transform duration-200 ease-out"
					style={{ transform: `translateX(-${activeIndex * 100}%)` }}
				>
					{panels.map((panel, index) => {
						const isActive = index === activeIndex;
						return (
							<div
								key={panel.key}
								data-slot="panel-layout-page"
								data-active={isActive ? "true" : "false"}
								inert={!isActive}
								className="flex h-full w-full shrink-0 flex-col overflow-hidden"
							>
								{panel.content}
							</div>
						);
					})}
				</div>
			</div>

			<nav
				aria-label="面板切换"
				className="flex h-12 shrink-0 items-stretch border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
			>
				{panels.map((panel) => {
					const active = panel.key === (panels[activeIndex]?.key ?? "");
					return (
						<button
							key={panel.key}
							type="button"
							aria-current={active ? "page" : undefined}
							onClick={() => setCurrentKey(panel.key)}
							className={cn(
								"relative flex flex-1 items-center justify-center gap-1.5 text-xs transition-colors",
								FW_LABEL_CASE,
								active
									? "font-medium text-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{panel.icon}
							<span>{panel.label}</span>
							{active ? (
								<span
									className={cn(
										"absolute top-0 h-0.5 w-8 rounded-full bg-primary",
										FW_SHARP_IF_STRICT,
									)}
								/>
							) : null}
						</button>
					);
				})}
			</nav>
		</div>
	);
}

function DesktopPanelLayout({
	panels,
	storageKey,
	className,
}: {
	panels: PanelLayoutItem[];
	storageKey?: string;
	className?: string;
}) {
	const handleMapRef = useRef(new Map<string, PanelImperativeHandle | null>());
	const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() =>
		readCollapsed(storageKey),
	);
	const initiallyCollapsedRef = useRef(collapsed);

	const panelIdsKey = panels.map((p) => p.key).join(",");
	const panelIds = useMemo(
		() => panelIdsKey.split(",").filter(Boolean),
		[panelIdsKey],
	);
	const groupId = storageKey ? `fw-panel-${storageKey}` : "fw-panel-default";

	const { defaultLayout, onLayoutChanged } = useDefaultLayout({
		id: groupId,
		panelIds,
		onlySaveAfterUserInteractions: true,
	});
	const initialLayout = useMemo(
		() => zeroCollapsedLayout(defaultLayout, initiallyCollapsedRef.current),
		[defaultLayout],
	);

	useEffect(() => {
		writeCollapsed(storageKey, collapsed);
	}, [storageKey, collapsed]);

	const registerHandle = useCallback(
		(key: string, handle: PanelImperativeHandle | null) => {
			handleMapRef.current.set(key, handle);
		},
		[],
	);

	const updateCollapsed = useCallback((key: string, isCollapsed: boolean) => {
		setCollapsed((prev) =>
			Boolean(prev[key]) === isCollapsed
				? prev
				: { ...prev, [key]: isCollapsed },
		);
	}, []);

	const togglePanel = useCallback(
		(panel: PanelLayoutItem, currentlyCollapsed: boolean) => {
			const handle = handleMapRef.current.get(panel.key);
			if (!handle) return;
			if (currentlyCollapsed) {
				handle.expand();
				if (handle.getSize().asPercentage <= 1) {
					handle.resize(panel.defaultSize ?? DEFAULT_PANEL_SIZE);
				}
			} else {
				handle.collapse();
			}
			updateCollapsed(panel.key, !currentlyCollapsed);
		},
		[updateCollapsed],
	);

	return (
		<div
			data-slot="panel-layout"
			data-mode="desktop"
			className={cn(
				"flex h-full min-h-0 w-full overflow-hidden bg-background",
				className,
			)}
		>
			<ResizablePanelGroup
				id={groupId}
				orientation="horizontal"
				className="min-h-0 flex-1"
				defaultLayout={storageKey ? initialLayout : undefined}
				onLayoutChanged={storageKey ? onLayoutChanged : undefined}
			>
				{panels.flatMap((panel, index) => {
					const nodes = [
						<DesktopPanelPane
							key={panel.key}
							panel={panel}
							initiallyCollapsed={
								initiallyCollapsedRef.current[panel.key] === true
							}
							registerHandle={registerHandle}
							onCollapsedChange={updateCollapsed}
						/>,
					];
					if (index < panels.length - 1) {
						const nextPanel = panels[index + 1];
						const targetPanel =
							panel.collapsible !== false
								? panel
								: nextPanel.collapsible !== false
									? nextPanel
									: null;
						const collapseDirection =
							targetPanel && targetPanel.key === nextPanel.key
								? "right"
								: "left";
						const isCollapsed = targetPanel
							? collapsed[targetPanel.key] === true
							: false;

						nodes.push(
							<PanelToggleHandle
								key={`handle-${panel.key}`}
								label={targetPanel?.label ?? panel.label}
								direction={collapseDirection}
								collapsed={isCollapsed}
								collapsible={targetPanel !== null && panels.length > 1}
								onToggle={() => {
									if (targetPanel) togglePanel(targetPanel, isCollapsed);
								}}
							/>,
						);
					}
					return nodes;
				})}
			</ResizablePanelGroup>
		</div>
	);
}

function DesktopPanelPane({
	panel,
	initiallyCollapsed,
	registerHandle,
	onCollapsedChange,
}: {
	panel: PanelLayoutItem;
	initiallyCollapsed: boolean;
	registerHandle: (key: string, handle: PanelImperativeHandle | null) => void;
	onCollapsedChange: (key: string, isCollapsed: boolean) => void;
}) {
	const handleRef = useRef<PanelImperativeHandle | null>(null);
	const initialRef = useRef(initiallyCollapsed);

	useEffect(() => {
		registerHandle(panel.key, handleRef.current);
		return () => registerHandle(panel.key, null);
	}, [panel.key, registerHandle]);

	useEffect(() => {
		if (initialRef.current) handleRef.current?.collapse();
	}, []);

	return (
		<ResizablePanel
			id={panel.key}
			panelRef={handleRef}
			collapsible={panel.collapsible !== false}
			collapsedSize={0}
			minSize={panel.minSize ?? DEFAULT_MIN_SIZE}
			defaultSize={
				initialRef.current ? "0px" : (panel.defaultSize ?? DEFAULT_PANEL_SIZE)
			}
			className="flex min-h-0 min-w-0 flex-col overflow-hidden"
			onResize={(size) => {
				onCollapsedChange(
					panel.key,
					(handleRef.current?.isCollapsed() ?? false) || size.asPercentage <= 0,
				);
			}}
		>
			{panel.content}
		</ResizablePanel>
	);
}

function PanelToggleHandle({
	label,
	direction,
	collapsed,
	collapsible,
	onToggle,
}: {
	label: string;
	direction: "left" | "right";
	collapsed: boolean;
	collapsible: boolean;
	onToggle: () => void;
}) {
	const isLeft =
		(direction === "left" && !collapsed) ||
		(direction === "right" && collapsed);
	const action = collapsed ? "展开" : "收起";

	return (
		<ResizableHandle
			data-collapsed={collapsed ? "true" : "false"}
			className={cn(
				"h-full transition-colors",
				collapsed ? "w-3 bg-muted/40" : "w-px",
			)}
		>
			{collapsible ? (
				<button
					type="button"
					aria-label={`${action}${label}面板`}
					title={`${action}${label}面板`}
					onPointerDown={(event) => event.stopPropagation()}
					onClick={onToggle}
					className={cn(
						"absolute inset-y-0 left-1/2 z-10 my-auto flex h-6 w-3.5 -translate-x-1/2 items-center justify-center border border-border bg-background text-muted-foreground shadow-xs transition-colors outline-none hover:text-foreground",
						FW_CONTROL_RADIUS,
						FW_FOCUS_RING,
					)}
				>
					{isLeft ? (
						<IconPlaceholder
							lucide="ChevronLeftIcon"
							tabler="IconChevronLeft"
							hugeicons="ArrowLeft01Icon"
							phosphor="CaretLeftIcon"
							remixicon="RiArrowLeftSLine"
							className="size-3"
							aria-hidden="true"
						/>
					) : (
						<IconPlaceholder
							lucide="ChevronRightIcon"
							tabler="IconChevronRight"
							hugeicons="ArrowRight01Icon"
							phosphor="CaretRightIcon"
							remixicon="RiArrowRightSLine"
							className="size-3"
							aria-hidden="true"
						/>
					)}
				</button>
			) : null}
		</ResizableHandle>
	);
}
