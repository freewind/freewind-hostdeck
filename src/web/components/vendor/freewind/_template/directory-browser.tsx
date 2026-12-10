import { cn } from "cn";
import {
	Fragment,
	type ReactNode,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { Button } from "@/registry/bases/base/ui/button";
import { Checkbox } from "@/registry/bases/base/ui/checkbox";
import { Input } from "@/registry/bases/base/ui/input";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/registry/bases/base/ui/popover";
import type { Density } from "./density";
import { FileList, FileRow } from "./file-list";
import { FitPath } from "./fit-path";
import { Highlight } from "./highlight";
import { FW_ITEM_RADIUS, FW_TEXT_BODY } from "./style-variants";

export interface DirectoryEntry {
	name: string;
	path: string;
	type: "file" | "directory";
	/** 可选元信息（如文件大小、修改时间）。 */
	meta?: string;
}

export interface DirectoryBrowserProps {
	// 破例：增加密度、图标及弹层工具栏接口。原因：通用能力应在源头提供而非业务补丁。用户要求：Normal/Compact、默认通用图标，低频功能用小按钮与弹层收纳。
	density?: Density;
	fileTypeIcons?: boolean;
	toolbar?: "inline" | "menu";
	maxHeight?: number | string;
	/** 浏览根路径（绝对路径）。 */
	rootPath: string;
	/** 初始所在目录；不传则停在 rootPath。 */
	initialPath?: string;
	/** 加载指定目录下的条目（支持同步或异步数据源）。 */
	loadEntries: (
		dirPath: string,
	) => Promise<DirectoryEntry[]> | DirectoryEntry[];
	/** 可选递归搜索函数；传入后自动显示「深」递归搜索开关。 */
	searchEntries?: (
		rootPath: string,
		query: string,
	) => Promise<DirectoryEntry[]> | DirectoryEntry[];
	/** 只允许选择/显示目录。 */
	directoriesOnly?: boolean;
	/** 是否显示路径输入、复制与刷新栏，默认 true。 */
	showPathBar?: boolean;
	/** 是否显示过滤输入框，默认 true。 */
	showSearch?: boolean;
	/** 当前高亮/选中项路径。 */
	selectedPath?: string;
	/** 选中文件或目录回调。 */
	onSelect?: (entry: DirectoryEntry) => void;
	/** 当前所在目录变化回调。 */
	onPathChange?: (dirPath: string) => void;
	/** 条目右侧自定义操作区。 */
	renderActions?: (entry: DirectoryEntry) => ReactNode;
	emptyText?: string;
	className?: string;
}

function normalizePosixPath(path: string): string {
	const trimmed = path.trim();
	if (!trimmed || trimmed === "/") return "/";
	return trimmed.replace(/\/+$/, "") || "/";
}

function clampToRoot(root: string, target: string): string {
	const r = normalizePosixPath(root);
	const t = normalizePosixPath(target);
	if (r === "/") return t.startsWith("/") ? t : `/${t}`;
	if (t === r || t.startsWith(`${r}/`)) return t;
	return r;
}

function filterAndSortEntries(
	entries: DirectoryEntry[],
	directoriesOnly: boolean,
	query: string,
): DirectoryEntry[] {
	const filtered = entries.filter((entry) => {
		if (directoriesOnly && entry.type !== "directory") return false;
		if (query) return entry.name.toLowerCase().includes(query.toLowerCase());
		return true;
	});
	return [...filtered].sort((a, b) => {
		if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
		return a.name.localeCompare(b.name);
	});
}

function renderMatchedText(text: string, query: string): ReactNode {
	if (!query) return text;
	const lower = text.toLowerCase();
	const needle = query.toLowerCase();
	const nodes: ReactNode[] = [];
	let cursor = 0;
	let hit = lower.indexOf(needle, cursor);
	while (hit !== -1) {
		if (hit > cursor) {
			nodes.push(
				<Fragment key={`t-${cursor}`}>{text.slice(cursor, hit)}</Fragment>,
			);
		}
		nodes.push(
			<Highlight key={`h-${hit}`} inheritColor>
				{text.slice(hit, hit + needle.length)}
			</Highlight>,
		);
		cursor = hit + needle.length;
		hit = lower.indexOf(needle, cursor);
	}
	if (cursor < text.length) {
		nodes.push(<Fragment key={`t-${cursor}`}>{text.slice(cursor)}</Fragment>);
	}
	return <>{nodes}</>;
}

/**
 * 与数据源完全解耦的通用目录浏览器：
 * 组合 `FitPath` 响应式面包屑、`FilePath` 左侧省略路径、`Highlight` 关键字高亮与标准 shadcn 控件，
 * 只需传入 `loadEntries`（以及可选的 `searchEntries`）即可接入本地文件系统、远端 API 或内存树。
 */
export function DirectoryBrowser({
	density = "normal",
	fileTypeIcons = false,
	toolbar = "menu",
	maxHeight = 288,
	rootPath,
	initialPath,
	loadEntries,
	searchEntries,
	directoriesOnly = false,
	showPathBar = true,
	showSearch = true,
	selectedPath,
	onSelect,
	onPathChange,
	renderActions,
	emptyText = "当前目录为空",
	className,
}: DirectoryBrowserProps) {
	const normalizedRoot = normalizePosixPath(rootPath);
	const [currentPath, setCurrentPath] = useState(() =>
		clampToRoot(normalizedRoot, initialPath ?? normalizedRoot),
	);
	const [pathInput, setPathInput] = useState(currentPath);
	const [query, setQuery] = useState("");
	const [deep, setDeep] = useState(false);
	const [entries, setEntries] = useState<DirectoryEntry[]>([]);
	const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
	const [childrenByPath, setChildrenByPath] = useState<
		Record<string, DirectoryEntry[]>
	>({});
	const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());
	const [childErrors, setChildErrors] = useState<Record<string, string>>({});
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const [pathToolsOpen, setPathToolsOpen] = useState(false);

	const requestSeqRef = useRef(0);
	const treeGenerationRef = useRef(0);
	const deepSearchId = useId();
	const compact = density === "compact";
	const rowClass = compact
		? "h-6 text-[11px] leading-4"
		: "h-8 text-sm leading-5";
	const iconSize = compact ? 14 : 16;

	const trimmedQuery = query.trim();
	const isDeepMode = Boolean(searchEntries && deep && trimmedQuery.length > 0);

	const fetchList = useCallback(
		async (targetPath: string, deepQuery: string | null) => {
			const seq = requestSeqRef.current + 1;
			requestSeqRef.current = seq;
			setLoading(true);
			setError(null);
			try {
				const result =
					deepQuery && searchEntries
						? await searchEntries(targetPath, deepQuery)
						: await loadEntries(targetPath);
				if (requestSeqRef.current !== seq) return;
				setEntries(result);
			} catch (err) {
				if (requestSeqRef.current !== seq) return;
				setError(err instanceof Error ? err.message : String(err));
			} finally {
				if (requestSeqRef.current === seq) setLoading(false);
			}
		},
		[loadEntries, searchEntries],
	);

	useEffect(() => {
		void fetchList(currentPath, isDeepMode ? trimmedQuery : null);
	}, [currentPath, fetchList, isDeepMode, trimmedQuery]);

	const resetExpansion = useCallback(() => {
		treeGenerationRef.current += 1;
		setExpandedPaths(new Set());
		setChildrenByPath({});
		setLoadingPaths(new Set());
		setChildErrors({});
	}, []);

	const navigate = useCallback(
		(nextPath: string) => {
			const clamped = clampToRoot(normalizedRoot, nextPath);
			resetExpansion();
			setCurrentPath(clamped);
			setPathInput(clamped);
			onPathChange?.(clamped);
		},
		[normalizedRoot, onPathChange, resetExpansion],
	);

	const relative =
		currentPath === normalizedRoot
			? ""
			: currentPath.slice(
					normalizedRoot === "/" ? 1 : normalizedRoot.length + 1,
				);
	const segments = relative ? relative.split("/").filter(Boolean) : [];
	const rootLabel =
		normalizedRoot === "/"
			? "/"
			: (normalizedRoot.split("/").at(-1) ?? normalizedRoot);
	const parentPath =
		currentPath === normalizedRoot
			? null
			: currentPath.slice(0, currentPath.lastIndexOf("/")) || "/";

	const visibleEntries = useMemo(
		() =>
			filterAndSortEntries(
				entries,
				directoriesOnly,
				isDeepMode ? "" : trimmedQuery,
			),
		[directoriesOnly, entries, isDeepMode, trimmedQuery],
	);

	const handleCopyPath = async () => {
		try {
			await navigator.clipboard.writeText(currentPath);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		} catch {
			// 剪贴板不可用时静默忽略
		}
	};

	const loadDirectory = async (path: string) => {
		if (childrenByPath[path] || loadingPaths.has(path)) return;
		const generation = treeGenerationRef.current;
		setLoadingPaths((current) => new Set(current).add(path));
		setChildErrors((current) => {
			const next = { ...current };
			delete next[path];
			return next;
		});
		try {
			const result = await loadEntries(path);
			if (generation !== treeGenerationRef.current) return;
			setChildrenByPath((current) => ({ ...current, [path]: result }));
		} catch (err) {
			if (generation !== treeGenerationRef.current) return;
			setChildErrors((current) => ({
				...current,
				[path]: err instanceof Error ? err.message : String(err),
			}));
		} finally {
			if (generation === treeGenerationRef.current) {
				setLoadingPaths((current) => {
					const next = new Set(current);
					next.delete(path);
					return next;
				});
			}
		}
	};

	const toggleDirectory = (path: string) => {
		if (expandedPaths.has(path)) {
			setExpandedPaths((current) => {
				const next = new Set(current);
				next.delete(path);
				return next;
			});
			return;
		}
		setExpandedPaths((current) => new Set(current).add(path));
		void loadDirectory(path);
	};

	const refresh = () => {
		resetExpansion();
		void fetchList(currentPath, isDeepMode ? trimmedQuery : null);
	};

	// 破例：回移懒加载树并共用 FileRow，刷新时作废旧请求。原因：树展开、筛选和刷新不能依赖业务实现。用户要求：上游与当前项目通用功能一致，仅保留文件夹图标且去掉逐行框线。
	const renderEntryRows = (items: DirectoryEntry[], depth = 0): ReactNode => {
		const visible = filterAndSortEntries(
			items,
			directoriesOnly,
			!isDeepMode && depth === 0 ? trimmedQuery : "",
		);
		return visible.map((entry) => {
			const isSelected = selectedPath === entry.path;
			const isExpanded = !isDeepMode && expandedPaths.has(entry.path);
			const childEntries = childrenByPath[entry.path];
			const displayName =
				isDeepMode && entry.path.startsWith(`${currentPath}/`)
					? entry.path.slice(currentPath.length + 1)
					: entry.name;

			return (
				<Fragment key={entry.path}>
					<FileRow
						path={entry.path}
						label={renderMatchedText(displayName, trimmedQuery)}
						kind={entry.type}
						expanded={isExpanded}
						depth={depth}
						selected={isSelected}
						showDirectory={false}
						onOpen={() => {
							if (entry.type === "directory") {
								if (isDeepMode) navigate(entry.path);
								else toggleDirectory(entry.path);
							}
							onSelect?.(entry);
						}}
						details={
							entry.meta ? (
								<span
									className={cn(
										"shrink-0 font-mono text-muted-foreground",
										compact ? "text-[10px]" : "text-xs",
									)}
								>
									{entry.meta}
								</span>
							) : null
						}
						actions={
							renderActions ? (
								<div className="flex shrink-0 items-center">
									{renderActions(entry)}
								</div>
							) : null
						}
					/>
					{isExpanded ? (
						loadingPaths.has(entry.path) ? (
							<div
								className={cn(
									"flex items-center gap-1.5 pr-2 text-muted-foreground",
									rowClass,
								)}
								style={{
									paddingLeft:
										(compact ? 8 : 10) + (depth + 1) * (compact ? 16 : 20),
								}}
							>
								<IconPlaceholder
									lucide="Loader2Icon"
									tabler="IconLoader"
									hugeicons="Loading03Icon"
									phosphor="SpinnerIcon"
									remixicon="RiLoaderLine"
									width={iconSize}
									height={iconSize}
									className="animate-spin"
								/>
								<span>加载中…</span>
							</div>
						) : childErrors[entry.path] ? (
							<div
								className={cn(
									"flex items-center gap-2 pr-2 text-destructive",
									rowClass,
								)}
								style={{
									paddingLeft:
										(compact ? 8 : 10) + (depth + 1) * (compact ? 16 : 20),
								}}
							>
								<span className="min-w-0 flex-1 truncate">
									{childErrors[entry.path]}
								</span>
								<Button
									type="button"
									variant="ghost"
									size="xs"
									onClick={() => void loadDirectory(entry.path)}
								>
									重试
								</Button>
							</div>
						) : !childEntries || childEntries.length === 0 ? (
							<div
								className={cn(
									"flex items-center pr-2 text-muted-foreground",
									rowClass,
								)}
								style={{
									paddingLeft:
										(compact ? 8 : 10) + (depth + 1) * (compact ? 16 : 20),
								}}
							>
								{emptyText}
							</div>
						) : (
							renderEntryRows(childEntries, depth + 1)
						)
					) : null}
				</Fragment>
			);
		});
	};

	const breadcrumb = (
		<div className="min-w-0 flex-1">
			{segments.length === 0 ? (
				<div
					className={cn(
						"px-1 font-medium text-foreground",
						compact ? "text-[11px]" : FW_TEXT_BODY,
					)}
				>
					{rootLabel}
				</div>
			) : (
				<FitPath
					start={{
						key: normalizedRoot,
						label: rootLabel,
						onSelect: () => navigate(normalizedRoot),
					}}
					ancestors={segments.slice(0, -1).map((name, idx) => {
						const target = `${normalizedRoot === "/" ? "" : normalizedRoot}/${segments
							.slice(0, idx + 1)
							.join("/")}`;
						return {
							key: target,
							label: name,
							onSelect: () => navigate(target),
						};
					})}
					current={segments[segments.length - 1]}
				/>
			)}
		</div>
	);
	const pathControls = (
		<div className="flex items-center gap-1.5">
			<Input
				value={pathInput}
				aria-label="当前路径"
				autoFocus={toolbar === "menu"}
				onChange={(event) => setPathInput(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						navigate(pathInput);
						setPathToolsOpen(false);
					}
				}}
				className={cn(
					"min-w-0 px-2 font-mono",
					compact ? "h-7 text-[11px]" : "h-8 text-sm style-lyra:text-xs",
				)}
			/>
			<Button
				type="button"
				variant="ghost"
				size="icon-xs"
				aria-label="复制当前路径"
				onClick={() => void handleCopyPath()}
			>
				{copied ? (
					<IconPlaceholder
						lucide="CheckIcon"
						tabler="IconCheck"
						hugeicons="Tick02Icon"
						phosphor="CheckIcon"
						remixicon="RiCheckLine"
						className="text-diff-add"
					/>
				) : (
					<IconPlaceholder
						lucide="CopyIcon"
						tabler="IconCopy"
						hugeicons="Copy01Icon"
						phosphor="CopyIcon"
						remixicon="RiFileCopyLine"
					/>
				)}
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="icon-xs"
				aria-label="刷新目录"
				disabled={loading}
				onClick={refresh}
			>
				<IconPlaceholder
					lucide="RotateCwIcon"
					tabler="IconRefresh"
					hugeicons="RefreshIcon"
					phosphor="ArrowClockwiseIcon"
					remixicon="RiRefreshLine"
					className={cn(loading && "animate-spin")}
				/>
			</Button>
		</div>
	);
	const searchControls = (
		<div className="flex items-center gap-2">
			<div className="relative min-w-0 flex-1">
				<IconPlaceholder
					lucide="SearchIcon"
					tabler="IconSearch"
					hugeicons="Search01Icon"
					phosphor="MagnifyingGlassIcon"
					remixicon="RiSearchLine"
					className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					value={query}
					placeholder={isDeepMode ? "递归搜索后代目录…" : "过滤当前目录…"}
					aria-label="过滤目录条目"
					autoFocus={toolbar === "menu"}
					onChange={(event) => setQuery(event.target.value)}
					className={cn(
						"pl-7",
						compact ? "h-7 text-[11px]" : "h-8 text-sm style-lyra:text-xs",
						query && "pr-7",
					)}
				/>
				{query ? (
					<button
						type="button"
						aria-label="清除搜索"
						onClick={() => setQuery("")}
						className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
					>
						<IconPlaceholder
							lucide="XIcon"
							tabler="IconX"
							hugeicons="Cancel01Icon"
							phosphor="XIcon"
							remixicon="RiCloseLine"
							className="size-3.5"
						/>
					</button>
				) : null}
			</div>
			{searchEntries ? (
				<label
					htmlFor={deepSearchId}
					className={cn(
						"flex shrink-0 cursor-pointer items-center gap-1 text-muted-foreground select-none",
						compact ? "text-[11px]" : "text-xs",
					)}
				>
					<Checkbox
						id={deepSearchId}
						checked={deep}
						onCheckedChange={(checked) => setDeep(checked === true)}
					/>
					<span>深搜</span>
				</label>
			) : null}
		</div>
	);

	// 破例：低频路径与筛选操作收进弹层，移除列表框线。原因：常驻路径和两个入口即可，不应占用多行。用户要求：小按钮＋弹层，需要时明确找到入口，保留功能。
	return (
		<FileList
			data-slot="directory-browser"
			density={density}
			fileTypeIcons={fileTypeIcons}
			className={cn(
				"flex min-h-0 flex-col bg-background",
				compact ? "gap-1.5 p-2" : "gap-2 p-3",
				className,
			)}
		>
			<div className="flex min-w-0 items-center gap-1">
				{breadcrumb}
				{toolbar === "menu" && showSearch ? (
					<Popover>
						<PopoverTrigger
							render={
								<Button
									type="button"
									variant={trimmedQuery ? "secondary" : "ghost"}
									size="icon-xs"
									aria-label={
										trimmedQuery ? `筛选目录：${trimmedQuery}` : "筛选目录"
									}
									title={
										trimmedQuery ? `筛选目录：${trimmedQuery}` : "筛选目录"
									}
								>
									<IconPlaceholder
										lucide="SearchIcon"
										tabler="IconSearch"
										hugeicons="Search01Icon"
										phosphor="MagnifyingGlassIcon"
										remixicon="RiSearchLine"
									/>
								</Button>
							}
						/>
						<PopoverContent align="end" className="w-80 p-2">
							{searchControls}
						</PopoverContent>
					</Popover>
				) : null}
				{toolbar === "menu" && showPathBar ? (
					<Popover open={pathToolsOpen} onOpenChange={setPathToolsOpen}>
						<PopoverTrigger
							render={
								<Button
									type="button"
									variant="ghost"
									size="icon-xs"
									aria-label="目录工具"
									title="目录工具"
								>
									<IconPlaceholder
										lucide="MoreHorizontalIcon"
										tabler="IconDots"
										hugeicons="MoreHorizontalCircle01Icon"
										phosphor="DotsThreeIcon"
										remixicon="RiMoreLine"
									/>
								</Button>
							}
						/>
						<PopoverContent align="end" className="w-80 p-2">
							{pathControls}
						</PopoverContent>
					</Popover>
				) : null}
			</div>
			{toolbar === "inline" && showPathBar ? pathControls : null}
			{toolbar === "inline" && showSearch ? searchControls : null}

			<div className="min-h-0 flex-1 overflow-y-auto" style={{ maxHeight }}>
				{loading && entries.length === 0 ? (
					<div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
						<IconPlaceholder
							lucide="Loader2Icon"
							tabler="IconLoader"
							hugeicons="Loading03Icon"
							phosphor="SpinnerIcon"
							remixicon="RiLoaderLine"
							width={iconSize}
							height={iconSize}
							className="animate-spin"
						/>
						<span>加载中…</span>
					</div>
				) : error ? (
					<div className="flex flex-col items-center gap-2 py-8 text-xs text-destructive">
						<span>{error}</span>
						<Button type="button" variant="outline" size="xs" onClick={refresh}>
							重试
						</Button>
					</div>
				) : (
					<div className="flex flex-col p-0.5">
						{parentPath && !isDeepMode ? (
							<button
								type="button"
								onClick={() => navigate(parentPath)}
								className={cn(
									"flex w-full items-center gap-1.5 px-2 text-left text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
									FW_ITEM_RADIUS,
									rowClass,
								)}
							>
								<IconPlaceholder
									lucide="CornerUpLeftIcon"
									tabler="IconCornerUpLeft"
									hugeicons="UndoIcon"
									phosphor="ArrowBendUpLeftIcon"
									remixicon="RiCornerUpLeftLine"
									width={iconSize}
									height={iconSize}
									className="shrink-0"
								/>
								<span className="font-mono">..</span>
							</button>
						) : null}

						{visibleEntries.length === 0 ? (
							<div className="py-8 text-center text-xs text-muted-foreground">
								{trimmedQuery ? "无匹配条目" : emptyText}
							</div>
						) : (
							renderEntryRows(entries)
						)}
					</div>
				)}
			</div>
		</FileList>
	);
}
