import { cn } from "cn";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { Button } from "@/registry/bases/base/ui/button";
import { Input } from "@/registry/bases/base/ui/input";
import { useControllableState } from "./hooks/use-controllable-state";
import { FW_POPOVER_SURFACE, FW_SHARP_IF_STRICT } from "./style-variants";

export interface PageSearchProps {
	children: ReactNode;
	/**
	 * 搜索范围与定位：
	 * - `page`（默认）：全局拦截 Cmd/Ctrl+F，搜索条 fixed 固定在视口右上角；
	 * - `container`：仅在容器获得焦点或通过 `open`/`defaultOpen` 触发时生效，搜索条 absolute 悬浮在容器右上角。
	 */
	scope?: "page" | "container";
	/** 受控开关。 */
	open?: boolean;
	/** 非受控初始开关。 */
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	placeholder?: string;
	className?: string;
}

const SEARCH_MARK_ATTR = "data-page-search-mark";
const SEARCH_MATCH_ID_ATTR = "data-page-search-match-id";
const SEARCH_UI_ATTR = "data-page-search-ui";

const MARK_CLASS = `rounded-[2px] ${FW_SHARP_IF_STRICT} bg-search-hit text-highlight-foreground`;
const MARK_ACTIVE_CLASS = `rounded-[2px] ${FW_SHARP_IF_STRICT} bg-search-hit-active text-highlight-foreground ring-1 ring-ring`;

interface TextNodeSlice {
	node: Text;
	start: number;
	end: number;
}

function escapeRegExp(value: string) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isSearchableTextNode(node: Node): boolean {
	if (!node.textContent) return false;
	const parent = node.parentElement;
	if (!parent) return false;
	if (parent.closest(`[${SEARCH_UI_ATTR}="true"]`)) return false;
	if (parent.closest(`mark[${SEARCH_MARK_ATTR}="true"]`)) return false;
	if (parent.closest("script, style, noscript")) return false;
	const style = window.getComputedStyle(parent);
	return style.display !== "none" && style.visibility !== "hidden";
}

function clearSearchMarks(root: HTMLElement) {
	const marks = Array.from(
		root.querySelectorAll<HTMLElement>(`mark[${SEARCH_MARK_ATTR}="true"]`),
	);
	const parents = new Set<HTMLElement>();

	for (const mark of marks) {
		const parent = mark.parentElement;
		if (!parent) continue;
		parents.add(parent);
		while (mark.firstChild) {
			parent.insertBefore(mark.firstChild, mark);
		}
		parent.removeChild(mark);
	}

	for (const parent of parents) {
		parent.normalize();
	}
}

function collectTextNodes(root: HTMLElement): TextNodeSlice[] {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode: (node) =>
			isSearchableTextNode(node)
				? NodeFilter.FILTER_ACCEPT
				: NodeFilter.FILTER_REJECT,
	});
	const slices: TextNodeSlice[] = [];
	let cursor = 0;
	let current = walker.nextNode();
	while (current) {
		const text = current.textContent ?? "";
		slices.push({
			node: current as Text,
			start: cursor,
			end: cursor + text.length,
		});
		cursor += text.length;
		current = walker.nextNode();
	}
	return slices;
}

function wrapTextSegment(
	node: Text,
	start: number,
	end: number,
	matchId: number,
	active: boolean,
) {
	let target = node;
	if (start > 0) target = target.splitText(start);
	if (end - start < target.data.length) target.splitText(end - start);

	const mark = document.createElement("mark");
	mark.className = active ? MARK_ACTIVE_CLASS : MARK_CLASS;
	mark.setAttribute(SEARCH_MARK_ATTR, "true");
	mark.setAttribute(SEARCH_MATCH_ID_ATTR, String(matchId));

	target.parentNode?.replaceChild(mark, target);
	mark.appendChild(target);
}

function applyHighlights(
	root: HTMLElement,
	keyword: string,
	activeIndex: number,
): number {
	clearSearchMarks(root);
	if (!keyword) return 0;

	const textNodes = collectTextNodes(root);
	const fullText = textNodes
		.map((slice) => slice.node.textContent ?? "")
		.join("");
	const pattern = new RegExp(escapeRegExp(keyword), "gi");
	const matches: Array<{ id: number; start: number; end: number }> = [];

	let id = 0;
	for (const match of fullText.matchAll(pattern)) {
		if (match.index === undefined || match[0].length === 0) continue;
		matches.push({
			id,
			start: match.index,
			end: match.index + match[0].length,
		});
		id += 1;
	}

	// 从后往前包裹，确保前序文本节点字符偏移不因 splitText 失效（支持跨 inline 标签命中）
	for (let mIdx = matches.length - 1; mIdx >= 0; mIdx -= 1) {
		const match = matches[mIdx];
		for (let nIdx = textNodes.length - 1; nIdx >= 0; nIdx -= 1) {
			const slice = textNodes[nIdx];
			if (slice.start >= match.end) continue;
			if (slice.end <= match.start) break;
			const segStart = Math.max(match.start, slice.start) - slice.start;
			const segEnd = Math.min(match.end, slice.end) - slice.start;
			wrapTextSegment(
				slice.node,
				segStart,
				segEnd,
				match.id,
				match.id === activeIndex,
			);
		}
	}

	return matches.length;
}

/**
 * 页内 / 容器内 DOM 高亮查找组件：
 * - 支持 `Cmd/Ctrl+F` 唤起、`Enter / Shift+Enter` 前后跳转与 `Esc` 关闭；
 * - 跨标签文本也能正确切分包裹 `<mark>` 高亮，关闭或卸载时自动还原原始文本节点；
 * - 既支持全局 `scope="page"`，也支持局部面板 `scope="container"`。
 */
export function PageSearch({
	children,
	scope = "page",
	open,
	defaultOpen = false,
	onOpenChange,
	placeholder = "查找内容…",
	className,
}: PageSearchProps) {
	const [isOpen, setIsOpen] = useControllableState({
		prop: open,
		defaultProp: defaultOpen,
		onChange: onOpenChange,
	});
	const [keyword, setKeyword] = useState("");
	const [activeIndex, setActiveIndex] = useState(0);
	const [matchCount, setMatchCount] = useState(0);

	const containerRef = useRef<HTMLDivElement | null>(null);
	const contentRef = useRef<HTMLDivElement | null>(null);
	const inputRef = useRef<HTMLInputElement | null>(null);

	const normalized = keyword.trim();
	const safeActiveIndex =
		matchCount === 0 || activeIndex >= matchCount ? 0 : activeIndex;
	const countLabel = normalized
		? matchCount === 0
			? "0/0"
			: `${safeActiveIndex + 1}/${matchCount}`
		: "";

	const closeSearch = useCallback(() => {
		setIsOpen(false);
		setKeyword("");
	}, [setIsOpen]);

	useEffect(() => {
		const target: Window | HTMLElement | null =
			scope === "page" ? window : containerRef.current;
		if (!target) return;

		const handleKeyDown = (event: Event) => {
			const kbEvent = event as KeyboardEvent;
			if (
				(kbEvent.metaKey || kbEvent.ctrlKey) &&
				kbEvent.key.toLowerCase() === "f"
			) {
				kbEvent.preventDefault();
				setIsOpen(true);
				requestAnimationFrame(() => inputRef.current?.focus());
				return;
			}
			if (kbEvent.key === "Escape" && isOpen) {
				kbEvent.stopPropagation();
				closeSearch();
			}
		};

		target.addEventListener("keydown", handleKeyDown);
		return () => target.removeEventListener("keydown", handleKeyDown);
	}, [closeSearch, isOpen, scope, setIsOpen]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: children 更新后需重新扫描 DOM 并维持高亮
	useLayoutEffect(() => {
		const root = contentRef.current;
		if (!root) return;
		if (!isOpen) {
			clearSearchMarks(root);
			setMatchCount(0);
			return () => clearSearchMarks(root);
		}
		const nextCount = applyHighlights(root, normalized, safeActiveIndex);
		setMatchCount(nextCount);
		return () => clearSearchMarks(root);
	}, [children, isOpen, normalized, safeActiveIndex]);

	useEffect(() => {
		const root = contentRef.current;
		if (!root || !isOpen || !normalized || matchCount === 0) return;
		const activeMark = root.querySelector<HTMLElement>(
			`mark[${SEARCH_MARK_ATTR}="true"][${SEARCH_MATCH_ID_ATTR}="${safeActiveIndex}"]`,
		);
		activeMark?.scrollIntoView({ behavior: "smooth", block: "center" });
	}, [isOpen, matchCount, normalized, safeActiveIndex]);

	const jump = (delta: 1 | -1) => {
		if (matchCount === 0) return;
		setActiveIndex((safeActiveIndex + delta + matchCount) % matchCount);
	};

	return (
		<div
			ref={containerRef}
			data-slot="page-search"
			className={cn(scope === "container" && "relative", className)}
		>
			{isOpen ? (
				<div
					data-page-search-ui="true"
					className={cn(
						"z-50 flex w-72 items-center gap-1 p-1.5",
						FW_POPOVER_SURFACE,
						scope === "page" ? "fixed top-3 right-4" : "absolute top-2 right-2",
					)}
				>
					<div className="relative min-w-0 flex-1">
						<Input
							ref={inputRef}
							value={keyword}
							placeholder={placeholder}
							aria-label={placeholder}
							onChange={(event) => setKeyword(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter") {
									event.preventDefault();
									jump(event.shiftKey ? -1 : 1);
								}
							}}
							className="h-7 pr-11 text-xs"
						/>
						{countLabel ? (
							<span
								className={cn(
									"pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 font-mono text-[11px] tabular-nums",
									matchCount === 0
										? "text-destructive"
										: "text-muted-foreground",
								)}
							>
								{countLabel}
							</span>
						) : null}
					</div>
					<Button
						type="button"
						variant="ghost"
						size="icon-xs"
						disabled={matchCount === 0}
						aria-label="上一个匹配"
						onClick={() => jump(-1)}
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
						variant="ghost"
						size="icon-xs"
						disabled={matchCount === 0}
						aria-label="下一个匹配"
						onClick={() => jump(1)}
					>
						<IconPlaceholder
							lucide="ChevronDownIcon"
							tabler="IconChevronDown"
							hugeicons="ArrowDown01Icon"
							phosphor="CaretDownIcon"
							remixicon="RiArrowDownSLine"
						/>
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon-xs"
						aria-label="关闭查找"
						onClick={closeSearch}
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
			) : null}

			<div ref={contentRef}>{children}</div>
		</div>
	);
}
