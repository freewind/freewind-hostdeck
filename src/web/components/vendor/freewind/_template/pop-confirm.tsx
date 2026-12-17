import { cn } from "cn";
import { type ReactElement, useState } from "react";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";
import { Button } from "@/registry/bases/base/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/registry/bases/base/ui/popover";

export interface PopConfirmProps {
	/** 弹出层内确认按钮的文案。 */
	actionLabel: string;
	/** 点击确认后的回调；返回 Promise 时自动进入加载态并防止重复点击。 */
	onConfirm: () => void | Promise<void>;
	/**
	 * 弹出确认按钮的配色风格：
	 * - `default`：高对比度实底反色（亮色下黑底白字，暗色下白底黑字）
	 * - `destructive`：高对比度实底红白字
	 */
	variant?: "default" | "destructive";
	/** 触发弹出确认的元素。 */
	children: ReactElement;
}

/**
 * 轻量就地气泡确认：接收任意触发元素作为 `children`，点击后自适应弹出仅含单个高对比度反色确认按钮的 Popover，
 * 文案后固定附带确认勾图标，原生支持异步确认加载守卫。
 */
export function PopConfirm({
	actionLabel,
	onConfirm,
	variant = "default",
	children,
}: PopConfirmProps) {
	const [open, setOpen] = useState(false);
	const [pending, setPending] = useState(false);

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

	return (
		<Popover
			open={open}
			onOpenChange={(nextOpen) => {
				if (!nextOpen && pending) return;
				setOpen(nextOpen);
			}}
		>
			<PopoverTrigger render={children} />
			<PopoverContent
				data-slot="pop-confirm"
				side="top"
				sideOffset={6}
				className="w-auto min-w-0 p-1.5"
				onClick={(e) => e.stopPropagation()}
			>
				<Button
					type="button"
					size="sm"
					disabled={pending}
					className={cn(
						"cursor-pointer font-semibold whitespace-nowrap",
						variant === "destructive"
							? "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/40"
							: "bg-foreground text-background hover:bg-foreground/90",
					)}
					onClick={() => void handleConfirm()}
				>
					{actionLabel}
					{pending ? (
						<IconPlaceholder
							lucide="Loader2Icon"
							tabler="IconLoader"
							hugeicons="Loading03Icon"
							phosphor="SpinnerIcon"
							remixicon="RiLoaderLine"
							className="animate-spin"
						/>
					) : (
						<IconPlaceholder
							lucide="CheckIcon"
							tabler="IconCheck"
							hugeicons="Tick02Icon"
							phosphor="CheckIcon"
							remixicon="RiCheckLine"
						/>
					)}
				</Button>
			</PopoverContent>
		</Popover>
	);
}
