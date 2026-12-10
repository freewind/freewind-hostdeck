import { cn } from "cn";
import type { ComponentProps } from "react";

interface HighlightProps extends Omit<ComponentProps<"mark">, "children"> {
	children: string;
	/** 保留外层文字颜色（如改/写/删语义色）；默认使用主题高亮前景色。 */
	inheritColor?: boolean;
}

/** 搜索命中词的统一高亮标记，只包裹需要高亮的纯文本。 */
function Highlight({
	children,
	inheritColor = false,
	className,
	...props
}: HighlightProps) {
	return (
		<mark
			data-slot="highlight"
			className={cn(
				"bg-highlight",
				inheritColor ? "text-inherit" : "text-highlight-foreground",
				className,
			)}
			{...props}
		>
			{children}
		</mark>
	);
}

export type { HighlightProps };
export { Highlight };
