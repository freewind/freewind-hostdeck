import { cn } from "cn";
import type { ComponentProps } from "react";

/** horizontal 横线占满宽，vertical 竖线靠父级高度拉伸 */
type SeparatorOrientation = "horizontal" | "vertical";

interface SeparatorProps extends ComponentProps<"hr"> {
	orientation?: SeparatorOrientation;
}

/** demo 布局用的分隔线：横竖通用，颜色跟随主题边框。 */
function Separator({
	orientation = "horizontal",
	className,
	...props
}: SeparatorProps) {
	return (
		<hr
			data-slot="separator"
			data-orientation={orientation}
			aria-orientation={orientation}
			className={cn(
				"shrink-0 border-dashed border-border",
				orientation === "horizontal"
					? "my-3 w-full border-t"
					: "mx-3 self-stretch border-l",
				className,
			)}
			{...props}
		/>
	);
}

export type { SeparatorOrientation, SeparatorProps };
export { Separator };
