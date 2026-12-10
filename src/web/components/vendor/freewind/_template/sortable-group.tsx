import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";

import { useControllableState } from "./hooks/use-controllable-state";
import {
	SortableCoordinatorContext,
	useSortableCoordinator,
} from "./sortable-list";
import { FW_CARD_SURFACE, FW_LABEL_CASE } from "./style-variants";

export interface SortableGroupProps
	extends Omit<
		useRender.ComponentProps<
			"div",
			{ slot: string; dragging: boolean; disabled: boolean }
		>,
		"defaultValue"
	> {
	/** 受控的多组排序映射（key 为组名，value 为该组内条目 value 的有序数组）。 */
	value?: Record<string, string[]>;
	/** 非受控模式的初始分组顺序。 */
	defaultValue?: Record<string, string[]>;
	/** 跨组或组内排序完成时触发。 */
	onValueChange?: (value: Record<string, string[]>) => void;
	/** 禁用整个多组协调器下的全部拖拽与键盘排序。 */
	disabled?: boolean;
}

/** 跨组排序协调器：包裹多个 `<SortableList name="...">` 以支持跨列表拖拽与空列落放。 */
function SortableGroup({
	value,
	defaultValue = {},
	onValueChange,
	disabled = false,
	className,
	children,
	render,
	...props
}: SortableGroupProps) {
	const [groups, setGroups] = useControllableState<Record<string, string[]>>({
		prop: value,
		defaultProp: defaultValue,
		onChange: onValueChange,
	});

	const { coordinator, overlayPortal } = useSortableCoordinator({
		groups,
		onGroupsChange: setGroups,
		disabled,
	});

	const groupElement = useRender({
		defaultTagName: "div",
		props: mergeProps<"div">(
			{
				className: cn("flex flex-wrap items-start gap-4", className),
				children: (
					<>
						{children}
						<span className="sr-only" aria-live="assertive">
							{coordinator.announcement}
						</span>
					</>
				),
			},
			props,
		),
		render,
		state: {
			slot: "sortable-group",
			dragging: coordinator.activeDrag !== null,
			disabled,
		},
	});

	return (
		<SortableCoordinatorContext.Provider value={coordinator}>
			{groupElement}
			{overlayPortal}
		</SortableCoordinatorContext.Provider>
	);
}

export interface SortableGroupColumnProps
	extends useRender.ComponentProps<"div", { slot: string }> {}

/** 分组列容器：为看板列等场景提供统一边框与最小列宽。 */
function SortableGroupColumn({
	className,
	render,
	...props
}: SortableGroupColumnProps) {
	return useRender({
		defaultTagName: "div",
		props: mergeProps<"div">(
			{
				className: cn(
					"flex min-w-52 flex-1 flex-col gap-2 bg-muted/30 p-3 text-card-foreground",
					FW_CARD_SURFACE,
					className,
				),
			},
			props,
		),
		render,
		state: {
			slot: "sortable-group-column",
		},
	});
}

export interface SortableGroupTitleProps
	extends useRender.ComponentProps<"div", { slot: string }> {}

/** 分组列标题栏。 */
function SortableGroupTitle({
	className,
	render,
	...props
}: SortableGroupTitleProps) {
	return useRender({
		defaultTagName: "div",
		props: mergeProps<"div">(
			{
				className: cn(
					"flex items-center justify-between gap-2 px-0.5 text-xs font-medium text-muted-foreground",
					FW_LABEL_CASE,
					className,
				),
			},
			props,
		),
		render,
		state: {
			slot: "sortable-group-title",
		},
	});
}

export { SortableGroup, SortableGroupColumn, SortableGroupTitle };
