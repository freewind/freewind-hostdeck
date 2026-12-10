import { cn } from "cn";
import {
	cloneElement,
	type MouseEvent,
	type ReactElement,
	type ReactNode,
	useState,
} from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { useIsMobile } from "@/hooks/use-mobile";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/registry/bases/base/ui/alert-dialog";
import { Button } from "@/registry/bases/base/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/registry/bases/base/ui/popover";
import { FW_LABEL_CASE, FW_TEXT_BODY } from "./style-variants";

export interface PopConfirmProps {
	/** 确认标题（移动端弹窗必显；桌面气泡可选）。 */
	title: ReactNode;
	/** 补充说明（移动端弹窗中展示）。 */
	description?: ReactNode;
	confirmText?: string;
	cancelText?: string;
	variant?: "default" | "destructive";
	/** 支持同步或异步确认；异步进行中自动锁定弹窗并显示加载态。 */
	onConfirm: () => void | Promise<void>;
	/**
	 * 呈现形态：
	 * - `auto`（默认）：桌面端就地弹出气泡，移动端退化为 AlertDialog；
	 * - `desktop` / `mobile`：显式固定形态。
	 */
	mode?: "auto" | "desktop" | "mobile";
	align?: "start" | "center" | "end";
	children: ReactElement<{
		onClick?: (event: MouseEvent<HTMLElement>) => void;
	}>;
}

/**
 * 跨端就地二次确认：
 * - 桌面端在触发按钮旁弹出紧凑 Popover，保留当前视觉上下文；
 * - 移动端屏幕较窄时自动升级为居中 AlertDialog，清晰交代后果；
 * - 原生支持异步 `onConfirm` 的加载守卫，防止重复点击或误关。
 */
export function PopConfirm({
	title,
	description,
	confirmText = "确定",
	cancelText = "取消",
	variant = "default",
	onConfirm,
	mode = "auto",
	align = "end",
	children,
}: PopConfirmProps) {
	const isMobile = useIsMobile();
	const [open, setOpen] = useState(false);
	const [pending, setPending] = useState(false);

	const useDialog = mode === "mobile" || (mode === "auto" && isMobile);

	const handleConfirm = async () => {
		if (pending) return;
		try {
			const result = onConfirm();
			if (result && typeof (result as Promise<void>).then === "function") {
				setPending(true);
				await result;
			}
			setOpen(false);
		} finally {
			setPending(false);
		}
	};

	if (useDialog) {
		return (
			<>
				{cloneElement(children, {
					onClick: (event: MouseEvent<HTMLElement>) => {
						children.props.onClick?.(event);
						setOpen(true);
					},
				})}
				<AlertDialog
					open={open}
					onOpenChange={(next) => {
						if (!next && pending) return;
						setOpen(next);
					}}
				>
					<AlertDialogContent>
						<AlertDialogHeader>
							<AlertDialogTitle>{title}</AlertDialogTitle>
							{description ? (
								<AlertDialogDescription>{description}</AlertDialogDescription>
							) : null}
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel disabled={pending}>
								{cancelText}
							</AlertDialogCancel>
							<AlertDialogAction
								variant={variant === "destructive" ? "destructive" : "default"}
								disabled={pending}
								onClick={(event) => {
									event.preventDefault();
									void handleConfirm();
								}}
							>
								{pending ? (
									<IconPlaceholder
										lucide="Loader2Icon"
										tabler="IconLoader"
										hugeicons="Loading03Icon"
										phosphor="SpinnerIcon"
										remixicon="RiLoaderLine"
										className="animate-spin"
									/>
								) : null}
								{confirmText}
							</AlertDialogAction>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>
			</>
		);
	}

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				if (!next && pending) return;
				setOpen(next);
			}}
		>
			<PopoverTrigger render={children} />
			<PopoverContent
				align={align}
				className="w-auto max-w-72 p-3"
				onClick={(event) => event.stopPropagation()}
			>
				<div className="flex flex-col gap-2.5">
					<div
						className={cn(
							"font-medium text-foreground",
							FW_TEXT_BODY,
							FW_LABEL_CASE,
						)}
					>
						{title}
					</div>
					{description ? (
						<div className="text-xs text-muted-foreground style-mira:text-[11px]">
							{description}
						</div>
					) : null}
					<div className="flex items-center justify-end gap-1.5">
						<Button
							type="button"
							size="xs"
							variant="outline"
							disabled={pending}
							onClick={() => setOpen(false)}
						>
							{cancelText}
						</Button>
						<Button
							type="button"
							size="xs"
							variant={variant === "destructive" ? "destructive" : "default"}
							disabled={pending}
							onClick={() => void handleConfirm()}
						>
							{pending ? (
								<IconPlaceholder
									lucide="Loader2Icon"
									tabler="IconLoader"
									hugeicons="Loading03Icon"
									phosphor="SpinnerIcon"
									remixicon="RiLoaderLine"
									className="animate-spin"
								/>
							) : null}
							{confirmText}
						</Button>
					</div>
				</div>
			</PopoverContent>
		</Popover>
	);
}
