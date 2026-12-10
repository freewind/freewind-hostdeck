import { cn } from "cn";
import {
	type ComponentProps,
	type ReactNode,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { Button } from "@/registry/bases/base/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/registry/bases/base/ui/dropdown-menu";
import { FW_TEXT_BODY } from "./style-variants";

export interface FitPathItem {
	key: string;
	label: ReactNode;
	onSelect?: () => void;
}

export interface FitPathProps extends Omit<ComponentProps<"nav">, "children"> {
	/** 起点段（如项目名/根路径），空间极窄时也会收进「更多」下拉。 */
	start: FitPathItem;
	/** 中间祖先路径（从外到内）；宽度不足时从最外层开始逐级收起。 */
	ancestors?: FitPathItem[];
	/** 当前所在末端（文件名或当前目录），永远保持可见、不折叠。 */
	current: ReactNode;
	/** 折叠按钮的无障碍名称。 */
	moreLabel?: string;
	/** 下拉菜单对齐方式。 */
	align?: "start" | "center" | "end";
}

interface FitMeasurement {
	visibleCount: number;
	hasMore: boolean;
	startHidden: boolean;
}

function measureFit(
	rowEl: HTMLElement,
	rulerEl: HTMLElement,
	ancestorCount: number,
): FitMeasurement {
	const available = rowEl.clientWidth;
	if (available <= 0) {
		return { visibleCount: ancestorCount, hasMore: false, startHidden: false };
	}

	const gap =
		Number.parseFloat(
			getComputedStyle(rulerEl).columnGap ||
				getComputedStyle(rulerEl).gap ||
				"0",
		) || 0;
	const startEl = rulerEl.querySelector<HTMLElement>('[data-fit-role="start"]');
	const moreEl = rulerEl.querySelector<HTMLElement>('[data-fit-role="more"]');
	const currentEl = rulerEl.querySelector<HTMLElement>(
		'[data-fit-role="current"]',
	);
	const levelEls = Array.from(
		rulerEl.querySelectorAll<HTMLElement>('[data-fit-role="level"]'),
	);

	const widthOf = (el: HTMLElement | null | undefined) =>
		el ? el.getBoundingClientRect().width : 0;
	const startW = widthOf(startEl);
	const moreW = widthOf(moreEl);
	const currentW = widthOf(currentEl);
	const levelWs = levelEls.map((el) => widthOf(el));

	const sumWidths = (items: number[]) =>
		items.reduce((acc, w) => acc + w, 0) + Math.max(0, items.length - 1) * gap;

	// 1. 尝试全量展示
	const fullTotal = sumWidths([startW, ...levelWs, currentW]);
	if (
		fullTotal <= available ||
		(ancestorCount === 0 && startW + gap + currentW <= available)
	) {
		return { visibleCount: ancestorCount, hasMore: false, startHidden: false };
	}

	// 2. 保留 start + 「更多」按钮，从最靠近 current 的尾部祖先开始尽量多保留
	for (let keep = ancestorCount - 1; keep >= 0; keep -= 1) {
		const keptLevels = levelWs.slice(ancestorCount - keep);
		const candidate = sumWidths([startW, moreW, ...keptLevels, currentW]);
		if (candidate <= available) {
			return { visibleCount: keep, hasMore: true, startHidden: false };
		}
	}

	// 3. 若仍放不下，把 start 也收进「更多」下拉，仅留 [more, current]
	if (sumWidths([moreW, currentW]) <= available) {
		return { visibleCount: 0, hasMore: true, startHidden: true };
	}

	return { visibleCount: 0, hasMore: true, startHidden: true };
}

/**
 * 宽度自适应路径面包屑：
 * 借助不可见的 `inert` 量尺实测各段实际像素宽度，空间不足时优先从最外层祖先向内折叠，
 * 始终保住最右侧当前位置不被挤掉，并在触发按钮上直接显示已收起段数。
 */
export function FitPath({
	start,
	ancestors = [],
	current,
	moreLabel = "展开路径",
	align = "start",
	className,
	...props
}: FitPathProps) {
	const rowRef = useRef<HTMLOListElement | null>(null);
	const rulerRef = useRef<HTMLOListElement | null>(null);
	const [fit, setFit] = useState<FitMeasurement>({
		visibleCount: ancestors.length,
		hasMore: false,
		startHidden: false,
	});

	useLayoutEffect(() => {
		const rowEl = rowRef.current;
		const rulerEl = rulerRef.current;
		if (!rowEl || !rulerEl) return;

		const update = () => {
			const next = measureFit(rowEl, rulerEl, ancestors.length);
			setFit((prev) =>
				prev.visibleCount === next.visibleCount &&
				prev.hasMore === next.hasMore &&
				prev.startHidden === next.startHidden
					? prev
					: next,
			);
		};

		update();
		const observer = new ResizeObserver(update);
		observer.observe(rowEl);
		observer.observe(rulerEl);
		return () => observer.disconnect();
	}, [ancestors.length]);

	const visibleAncestors = fit.hasMore
		? ancestors.slice(ancestors.length - fit.visibleCount)
		: ancestors;
	const hiddenAncestors = fit.hasMore
		? ancestors.slice(0, ancestors.length - fit.visibleCount)
		: [];
	const menuItems = fit.startHidden
		? [start, ...hiddenAncestors]
		: hiddenAncestors;
	const hiddenAriaLabel =
		menuItems.length > 0
			? `${moreLabel}（已收起 ${menuItems.length} 项）`
			: moreLabel;

	return (
		<nav
			aria-label="路径导航"
			data-slot="fit-path"
			className={cn("relative w-full min-w-0", className)}
			{...props}
		>
			<ol
				ref={rowRef}
				className={cn(
					"flex w-full flex-nowrap items-center gap-1 overflow-hidden",
					FW_TEXT_BODY,
				)}
			>
				{!fit.startHidden ? (
					<li data-fit-role="start" className="shrink-0">
						<PathButton item={start} />
					</li>
				) : null}

				{fit.hasMore ? (
					<li data-fit-role="more" className="flex shrink-0 items-center gap-1">
						{!fit.startHidden ? <Separator /> : null}
						<DropdownMenu>
							<DropdownMenuTrigger
								render={
									<Button
										type="button"
										variant="ghost"
										size="xs"
										aria-label={hiddenAriaLabel}
										className="gap-1 px-1.5 text-muted-foreground"
									>
										<IconPlaceholder
											lucide="MoreHorizontalIcon"
											tabler="IconDots"
											hugeicons="MoreHorizontalCircle01Icon"
											phosphor="DotsThreeIcon"
											remixicon="RiMoreLine"
											className="size-3.5"
										/>
										<span className="tabular-nums text-xs">
											{menuItems.length}
										</span>
									</Button>
								}
							/>
							<DropdownMenuContent align={align} className="min-w-40">
								{menuItems.map((item) => (
									<DropdownMenuItem key={item.key} onClick={item.onSelect}>
										{item.label}
									</DropdownMenuItem>
								))}
							</DropdownMenuContent>
						</DropdownMenu>
					</li>
				) : null}

				{visibleAncestors.map((item) => (
					<li
						key={item.key}
						data-fit-role="level"
						className="flex shrink-0 items-center gap-1"
					>
						<Separator />
						<PathButton item={item} />
					</li>
				))}

				<li data-fit-role="current" className="flex min-w-0 items-center gap-1">
					<Separator />
					<span className="truncate font-medium text-foreground">
						{current}
					</span>
				</li>
			</ol>

			<ol
				ref={rulerRef}
				aria-hidden="true"
				inert
				className={cn(
					"pointer-events-none invisible absolute top-0 left-0 flex flex-nowrap items-center gap-1",
					FW_TEXT_BODY,
				)}
			>
				<li data-fit-role="start" className="shrink-0">
					<PathButton item={start} tabIndex={-1} />
				</li>
				<li data-fit-role="more" className="flex shrink-0 items-center gap-1">
					<Separator />
					<Button
						type="button"
						variant="ghost"
						size="xs"
						tabIndex={-1}
						className="gap-1 px-1.5"
					>
						<IconPlaceholder
							lucide="MoreHorizontalIcon"
							tabler="IconDots"
							hugeicons="MoreHorizontalCircle01Icon"
							phosphor="DotsThreeIcon"
							remixicon="RiMoreLine"
							className="size-3.5"
						/>
						<span className="tabular-nums text-xs">{ancestors.length + 1}</span>
					</Button>
				</li>
				{ancestors.map((item) => (
					<li
						key={item.key}
						data-fit-role="level"
						className="flex shrink-0 items-center gap-1"
					>
						<Separator />
						<PathButton item={item} tabIndex={-1} />
					</li>
				))}
				<li
					data-fit-role="current"
					className="flex shrink-0 items-center gap-1"
				>
					<Separator />
					<span className="font-medium">{current}</span>
				</li>
			</ol>
		</nav>
	);
}

function PathButton({
	item,
	tabIndex,
}: {
	item: FitPathItem;
	tabIndex?: number;
}) {
	if (!item.onSelect) {
		return <span className="px-1 text-muted-foreground">{item.label}</span>;
	}
	return (
		<Button
			type="button"
			variant="ghost"
			size="xs"
			tabIndex={tabIndex}
			onClick={item.onSelect}
			className="px-1.5 text-muted-foreground hover:text-foreground"
		>
			{item.label}
		</Button>
	);
}

function Separator() {
	return (
		<IconPlaceholder
			lucide="ChevronRightIcon"
			tabler="IconChevronRight"
			hugeicons="ArrowRight01Icon"
			phosphor="CaretRightIcon"
			remixicon="RiArrowRightSLine"
			aria-hidden="true"
			className="size-3.5 shrink-0 text-muted-foreground/70"
		/>
	);
}
