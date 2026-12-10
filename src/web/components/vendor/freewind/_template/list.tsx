import { cn } from "cn";
import {
	type ComponentProps,
	createContext,
	type FC,
	Fragment,
	type ReactNode,
	useContext,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import type { Density } from "./density";
import { Highlight } from "./highlight";
import {
	FW_INPUT_BOX,
	FW_ITEM_RADIUS,
	FW_POPOVER_SURFACE,
	FW_TEXT_BODY,
} from "./style-variants";

function renderHighlighted(text: string, query: string): ReactNode {
	if (!query) return text;
	const lowerText = text.toLowerCase();
	const lowerQuery = query.toLowerCase();
	const nodes: ReactNode[] = [];
	let start = 0;
	let index = lowerText.indexOf(lowerQuery);
	while (index !== -1) {
		if (index > start)
			nodes.push(
				<Fragment key={`t-${start}`}>{text.slice(start, index)}</Fragment>,
			);
		nodes.push(
			<Highlight key={`h-${index}`}>
				{text.slice(index, index + query.length)}
			</Highlight>,
		);
		start = index + query.length;
		index = lowerText.indexOf(lowerQuery, start);
	}
	if (start < text.length)
		nodes.push(<Fragment key={`t-${start}`}>{text.slice(start)}</Fragment>);
	return <span>{nodes}</span>;
}

type ListSearch = (text: string, query: string) => boolean;
const defaultSearch: ListSearch = (text, query) =>
	text.toLowerCase().includes(query.toLowerCase());

type ListContextValue = {
	density: Density;
	query: string;
	setQuery: (query: string) => void;
	search: ListSearch;
	panelId: string;
	activeIndex: number;
	setActiveIndex: (index: number) => void;
};
const ListContext = createContext<ListContextValue>({
	density: "normal",
	query: "",
	setQuery: () => {},
	search: defaultSearch,
	panelId: "",
	activeIndex: -1,
	setActiveIndex: () => {},
});
const useList = () => useContext(ListContext);

// 破例：回移受控搜索与密度接口。原因：消费方已依赖受控搜索，同步不能丢失通用能力。用户要求：两边关键通用功能一致，Normal/Compact 从源头实现。
type ListProps = ComponentProps<"div"> & {
	density?: Density;
	search?: ListSearch;
	query?: string;
	onQueryChange?: (query: string) => void;
};

const List: FC<ListProps> = ({
	className,
	children,
	search = defaultSearch,
	density = "normal",
	query: controlledQuery,
	onQueryChange,
	onKeyDownCapture,
	...props
}) => {
	const [internalQuery, setInternalQuery] = useState("");
	const [activeIndex, setActiveIndex] = useState(-1);
	const query = controlledQuery ?? internalQuery;
	const setQuery = (nextQuery: string) => {
		if (controlledQuery === undefined) setInternalQuery(nextQuery);
		setActiveIndex(-1);
		onQueryChange?.(nextQuery);
	};
	const panelId = useId();
	const rootRef = useRef<HTMLDivElement>(null);

	// 破例：回移搜索框方向键、Home/End 与 Enter 选择。原因：当前项目选择器已有键盘调用路径。用户要求：同步通用组件时保留关键功能。
	const handleKeyDownCapture: NonNullable<
		ComponentProps<"div">["onKeyDownCapture"]
	> = (event) => {
		onKeyDownCapture?.(event);
		if (event.defaultPrevented) return;
		const target = event.target;
		const root = rootRef.current;
		if (!root || !(target instanceof HTMLElement)) return;
		if (!target.matches('[data-slot="list-input"]')) return;
		const options = Array.from(
			root.querySelectorAll<HTMLElement>(
				'[data-slot="list-item"]:not([aria-disabled="true"])',
			),
		);
		if (options.length === 0) return;
		const current = Math.min(activeIndex, options.length - 1);
		let next: number | undefined;
		if (event.key === "ArrowDown")
			next = current < 0 ? 0 : Math.min(current + 1, options.length - 1);
		if (event.key === "ArrowUp")
			next = current < 0 ? options.length - 1 : Math.max(current - 1, 0);
		if (event.key === "Home") next = 0;
		if (event.key === "End") next = options.length - 1;
		if (next !== undefined) {
			event.preventDefault();
			setActiveIndex(next);
			return;
		}
		if (event.key === "Enter") {
			const option = current >= 0 ? options[current] : options[0];
			if (option) {
				event.preventDefault();
				option.click();
			}
		}
	};

	return (
		<ListContext.Provider
			value={{
				query,
				setQuery,
				search,
				density,
				panelId,
				activeIndex,
				setActiveIndex,
			}}
		>
			<div
				ref={rootRef}
				data-slot="list"
				data-density={density}
				className={cn(
					"flex w-full flex-col",
					density === "compact" ? "gap-1" : "gap-2",
					className,
				)}
				{...props}
				onKeyDownCapture={handleKeyDownCapture}
			>
				{children}
			</div>
		</ListContext.Provider>
	);
};

const ListInput: FC<ComponentProps<"input">> = ({ className, ...props }) => {
	const { query, setQuery, density, panelId, activeIndex } = useList();
	const compact = density === "compact";
	return (
		<div
			data-slot="list-input-wrapper"
			className={cn(
				"relative flex items-center transition-[color,box-shadow,background-color,border-color]",
				FW_INPUT_BOX,
				compact ? "h-7 gap-1.5 px-2" : "h-8 gap-2 px-2.5",
			)}
		>
			<IconPlaceholder
				lucide="SearchIcon"
				tabler="IconSearch"
				hugeicons="Search01Icon"
				phosphor="MagnifyingGlassIcon"
				remixicon="RiSearchLine"
				width={compact ? 14 : 16}
				height={compact ? 14 : 16}
				className="shrink-0 opacity-50"
			/>
			{/* 破例：回移组合框关联属性。原因：键盘高亮需要与列表项建立无障碍关联。用户要求：上游与当前项目通用行为一致。 */}
			<input
				data-slot="list-input"
				value={query}
				role="combobox"
				aria-autocomplete="list"
				aria-haspopup="listbox"
				aria-expanded="true"
				aria-controls={panelId}
				aria-activedescendant={
					activeIndex >= 0 ? `${panelId}-option-${activeIndex}` : undefined
				}
				onChange={(event) => setQuery(event.target.value)}
				className={cn(
					"h-full w-full min-w-0 bg-transparent outline-none placeholder:text-muted-foreground",
					compact ? "text-[11px]" : FW_TEXT_BODY,
					className,
				)}
				{...props}
			/>
			{query ? (
				<button
					type="button"
					aria-label="清除搜索"
					onClick={() => setQuery("")}
					className="flex size-4 shrink-0 items-center justify-center opacity-50 hover:opacity-100"
				>
					<IconPlaceholder
						lucide="XIcon"
						tabler="IconX"
						hugeicons="Cancel01Icon"
						phosphor="XIcon"
						remixicon="RiCloseLine"
						className="size-4"
					/>
				</button>
			) : null}
		</div>
	);
};

type ListPanelProps = ComponentProps<"div"> & {
	emptyMessage?: ReactNode | ((query: string) => ReactNode);
};

// 破例：回移列表空状态并在筛选、内容变化后重建键盘索引。原因：只监听高亮序号会漏掉零结果与清除搜索的状态变化。用户要求：关键通用功能实现一致，不丢已有交互。
const ListPanel: FC<ListPanelProps> = ({
	className,
	children,
	emptyMessage,
	...props
}) => {
	const { panelId, query, density, activeIndex, setActiveIndex } = useList();
	const panelRef = useRef<HTMLDivElement>(null);
	const [empty, setEmpty] = useState(false);

	useLayoutEffect(() => {
		void children;
		void query;
		const allOptions = Array.from(
			panelRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [],
		);
		const options = allOptions.filter(
			(option) => option.getAttribute("aria-disabled") !== "true",
		);
		const nextEmpty = allOptions.length === 0;
		setEmpty((current) => (current === nextEmpty ? current : nextEmpty));
		for (const option of allOptions) {
			if (option.getAttribute("aria-disabled") === "true") {
				option.removeAttribute("id");
				option.dataset.highlighted = "false";
			}
		}
		options.forEach((option, index) => {
			option.id = `${panelId}-option-${index}`;
			option.dataset.highlighted = index === activeIndex ? "true" : "false";
		});
		if (activeIndex >= options.length) setActiveIndex(-1);
		if (activeIndex >= 0)
			options[activeIndex]?.scrollIntoView({ block: "nearest" });
	}, [activeIndex, children, panelId, query, setActiveIndex]);

	return (
		<div
			ref={panelRef}
			id={panelId}
			role="listbox"
			aria-label={props["aria-label"] ?? "选项"}
			data-empty={empty || undefined}
			data-slot="list-panel"
			className={cn(
				"max-h-72 overflow-x-hidden overflow-y-auto",
				FW_POPOVER_SURFACE,
				className,
			)}
			{...props}
		>
			{children}
			{empty && emptyMessage != null && (
				<div
					role="presentation"
					data-slot="list-empty"
					className={cn(
						"py-2 text-center text-muted-foreground",
						density === "compact" ? "text-[11px]" : FW_TEXT_BODY,
					)}
				>
					{typeof emptyMessage === "function"
						? emptyMessage(query)
						: emptyMessage}
				</div>
			)}
		</div>
	);
};

type ListItemProps = ComponentProps<"div"> & {
	selected?: boolean;
	searchText?: string;
};

const ListItem = ({
	className,
	children,
	selected = false,
	searchText,
	onKeyDown,
	...props
}: ListItemProps) => {
	const { query, search, density } = useList();
	const compact = density === "compact";
	const text = searchText ?? (typeof children === "string" ? children : "");
	if (query && !search(text, query)) return null;

	return (
		// 破例：回移列表选项角色和键盘高亮，并支持选项本身的 Enter/Space。原因：输入框及 Tab 聚焦的选项都应能选择。用户要求：通用组件两边交互一致。
		<div
			data-slot="list-item"
			role="option"
			tabIndex={0}
			aria-selected={selected}
			aria-current={selected ? "true" : undefined}
			data-selected={selected ? "true" : undefined}
			className={cn(
				"relative flex cursor-default items-center pr-8 pl-1.5 outline-hidden select-none",
				FW_ITEM_RADIUS,
				compact
					? "min-h-6 gap-1 py-0.5 text-[11px] leading-4"
					: "min-h-8 gap-1.5 py-1 text-sm leading-5 style-lyra:text-xs style-lyra:leading-4 style-mira:text-xs/relaxed",
				"focus:bg-accent focus:text-accent-foreground hover:bg-accent data-selected:bg-accent data-selected:text-accent-foreground data-[highlighted=true]:bg-accent data-[highlighted=true]:text-accent-foreground",
				"data-disabled:pointer-events-none data-disabled:opacity-50",
				"[&_svg]:pointer-events-none [&_svg]:shrink-0",
				compact
					? "[&_svg:not([class*='size-'])]:size-3.5"
					: "[&_svg:not([class*='size-'])]:size-4",
				className,
			)}
			{...props}
			onKeyDown={(event) => {
				onKeyDown?.(event);
				if (
					event.defaultPrevented ||
					event.target !== event.currentTarget ||
					event.currentTarget.getAttribute("aria-disabled") === "true"
				)
					return;
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					event.currentTarget.click();
				}
			}}
		>
			{typeof children === "string"
				? renderHighlighted(children, query)
				: children}
			{selected ? (
				<span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
					<IconPlaceholder
						lucide="CheckIcon"
						tabler="IconCheck"
						hugeicons="Tick02Icon"
						phosphor="CheckIcon"
						remixicon="RiCheckLine"
						className="pointer-events-none"
					/>
				</span>
			) : null}
		</div>
	);
};

export type { ListSearch };
export { List, ListInput, ListItem, ListPanel };
