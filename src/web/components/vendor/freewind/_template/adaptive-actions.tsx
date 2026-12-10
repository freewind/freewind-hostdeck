import { cn } from "cn";
import {
	type ComponentType,
	createElement,
	isValidElement,
	type ReactNode,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/registry/bases/base/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/registry/bases/base/ui/dropdown-menu";

export interface AdaptiveAction {
	/** 唯一标识，用作 React key。 */
	key: string;
	/** 按钮与菜单默认文案。 */
	label: string;
	/** 折叠成菜单时可选的更详细文案，默认取 `label`。 */
	menuLabel?: string;
	icon?: ReactNode | ComponentType<{ className?: string }>;
	onSelect: () => void;
	disabled?: boolean;
	/** 按钮样式变体；`destructive` 在菜单中自动走危险项风格。 */
	variant?: "default" | "outline" | "secondary" | "ghost" | "destructive";
	/** 桌面横排时的完全自定义渲染（如状态反馈型按钮）。 */
	renderButton?: () => ReactNode;
	/** 折叠菜单中的自定义渲染。 */
	renderMenuItem?: () => ReactNode;
}

function renderActionIcon(icon: AdaptiveAction["icon"]): ReactNode {
	if (!icon) return null;
	if (isValidElement(icon)) return icon;
	if (typeof icon === "function" || typeof icon === "object") {
		return createElement(icon as ComponentType<{ className?: string }>);
	}
	return icon;
}

export interface AdaptiveActionsProps {
	actions: AdaptiveAction[];
	/**
	 * 呈现形态：
	 * - `auto`（默认）：桌面横排按钮，移动端折叠为「更多」菜单；
	 * - `desktop` / `mobile`：由外部显式固定形态。
	 */
	mode?: "auto" | "desktop" | "mobile";
	/** 折叠触发按钮的无障碍名称。 */
	menuLabel?: string;
	/** 下拉对齐方式。 */
	align?: "start" | "center" | "end";
	/** 按钮尺寸。 */
	size?: "xs" | "sm" | "default";
	className?: string;
}

/**
 * 跨端同源动作组：
 * 用同一份 `actions` 数据驱动桌面一排按钮与移动端「更多」下拉菜单，
 * 避免两套 JSX 各自维护禁用态、图标与回调导致的遗漏。
 */
export function AdaptiveActions({
	actions,
	mode = "auto",
	menuLabel = "更多操作",
	align = "end",
	size = "sm",
	className,
}: AdaptiveActionsProps) {
	const isMobile = useIsMobile();
	if (actions.length === 0) return null;

	const collapsed = mode === "mobile" || (mode === "auto" && isMobile);

	if (!collapsed) {
		return (
			<div
				data-slot="adaptive-actions"
				className={cn("flex shrink-0 items-center gap-1.5", className)}
			>
				{actions.map((action) => {
					if (action.renderButton) {
						return (
							<span key={action.key} className="contents">
								{action.renderButton()}
							</span>
						);
					}
					return (
						<Button
							key={action.key}
							type="button"
							size={size}
							variant={action.variant ?? "outline"}
							disabled={action.disabled}
							onClick={action.onSelect}
						>
							{renderActionIcon(action.icon)}
							{action.label}
						</Button>
					);
				})}
			</div>
		);
	}

	return (
		<div
			data-slot="adaptive-actions"
			className={cn("inline-flex shrink-0", className)}
		>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							type="button"
							size={size}
							variant="outline"
							aria-label={menuLabel}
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
				<DropdownMenuContent align={align} className="min-w-40">
					{actions.map((action) => (
						<DropdownMenuItem
							key={action.key}
							variant={
								action.variant === "destructive" ? "destructive" : "default"
							}
							disabled={action.disabled}
							onClick={action.onSelect}
						>
							{action.renderMenuItem ? (
								action.renderMenuItem()
							) : (
								<>
									{renderActionIcon(action.icon)}
									{action.menuLabel ?? action.label}
								</>
							)}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
