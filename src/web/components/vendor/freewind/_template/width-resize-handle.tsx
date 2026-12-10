import { cn } from "cn";
import { useRef, useState } from "react";
import { FW_SHARP_IF_STRICT } from "./style-variants";

interface WidthResizeHandleProps {
	label: string;
	value: number;
	min: number;
	max: number;
	onValueChange: (value: number) => void;
	className?: string;
}

/** 独立调宽，不从相邻面板借宽度；由调用方决定布局与持久化。 */
export function WidthResizeHandle({
	label,
	value,
	min,
	max,
	onValueChange,
	className,
}: WidthResizeHandleProps) {
	const drag = useRef<{ pointerId: number; x: number; width: number } | null>(
		null,
	);
	const [resizing, setResizing] = useState(false);
	const change = (next: number) =>
		onValueChange(Math.min(max, Math.max(min, Math.round(next))));

	return (
		// biome-ignore lint/a11y/useSemanticElements: 可调节分隔符没有对应的原生元素
		<div
			role="separator"
			aria-label={label}
			aria-orientation="vertical"
			aria-valuemin={min}
			aria-valuemax={max}
			aria-valuenow={value}
			tabIndex={0}
			data-resizing={resizing || undefined}
			className={cn(
				"relative flex h-full w-2 shrink-0 cursor-col-resize touch-none items-center justify-center select-none outline-none focus-visible:ring-1 focus-visible:ring-ring",
				className,
			)}
			onPointerDown={(event) => {
				if (!event.isPrimary || event.button !== 0) return;
				event.preventDefault();
				event.currentTarget.focus();
				event.currentTarget.setPointerCapture(event.pointerId);
				drag.current = {
					pointerId: event.pointerId,
					x: event.clientX,
					width: value,
				};
				setResizing(true);
			}}
			onPointerMove={(event) => {
				const start = drag.current;
				if (start?.pointerId === event.pointerId)
					change(start.width + event.clientX - start.x);
			}}
			onPointerUp={(event) => {
				if (drag.current?.pointerId !== event.pointerId) return;
				drag.current = null;
				setResizing(false);
				event.currentTarget.releasePointerCapture(event.pointerId);
			}}
			onLostPointerCapture={() => {
				drag.current = null;
				setResizing(false);
			}}
			onKeyDown={(event) => {
				const next = {
					ArrowLeft: value - 10,
					ArrowRight: value + 10,
					Home: min,
					End: max,
				}[event.key];
				if (next === undefined) return;
				event.preventDefault();
				change(next);
			}}
		>
			<span
				aria-hidden="true"
				className="pointer-events-none absolute inset-y-0 w-px bg-border"
			/>
			<span
				aria-hidden="true"
				className={cn(
					"pointer-events-none z-10 h-6 w-1 rounded-lg bg-border",
					FW_SHARP_IF_STRICT,
				)}
			/>
		</div>
	);
}
