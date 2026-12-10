import { cn } from "cn";
import type { ComponentProps } from "react";
import { FW_TEXT_BODY } from "./style-variants";

/** 控件与它的值之间留出的那点距离；字号跟 shadcn 控件旁的文字一致，可被 className 覆盖。 */
function Gap({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="gap"
			className={cn("mt-2", FW_TEXT_BODY, className)}
			{...props}
		/>
	);
}

export { Gap };
