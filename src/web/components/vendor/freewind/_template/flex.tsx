import { cn } from "cn";
import type { ComponentProps } from "react";

/** horizontal 排成一行，vertical 排成一列 */
type FlexDirection = "horizontal" | "vertical";

/** 主轴对齐；不传时保持浏览器默认的 flex-start */
type FlexJustify = "start" | "center" | "end" | "between" | "around" | "evenly";

/** 交叉轴对齐；不传时保持浏览器默认的 stretch */
type FlexAlign = "start" | "center" | "end" | "stretch" | "baseline";

/** 折行后多条轴线之间的分布；不传时保持浏览器默认的 stretch */
type FlexAlignContent =
	| "start"
	| "center"
	| "end"
	| "between"
	| "around"
	| "evenly"
	| "stretch";

/** 组件自己的方向词映射到 CSS 的 flex-direction 取值 */
const CSS_DIRECTION: Record<FlexDirection, "row" | "column"> = {
	horizontal: "row",
	vertical: "column",
};

const JUSTIFY_CLASS: Record<FlexJustify, string> = {
	start: "justify-start",
	center: "justify-center",
	end: "justify-end",
	between: "justify-between",
	around: "justify-around",
	evenly: "justify-evenly",
};

const ALIGN_CLASS: Record<FlexAlign, string> = {
	start: "items-start",
	center: "items-center",
	end: "items-end",
	stretch: "items-stretch",
	baseline: "items-baseline",
};

const ALIGN_CONTENT_CLASS: Record<FlexAlignContent, string> = {
	start: "content-start",
	center: "content-center",
	end: "content-end",
	between: "content-between",
	around: "content-around",
	evenly: "content-evenly",
	stretch: "content-stretch",
};

/** 数字按 px 处理，字符串原样交给 CSS */
function toCssLength(value: number | string): string {
	return typeof value === "number" ? `${value}px` : value;
}

interface FlexProps extends ComponentProps<"div"> {
	direction?: FlexDirection;
	/** 一行放不下时换行，对应 flex-wrap */
	wrap?: boolean;
	/**
	 * 主轴对齐，对应 justify-content。横排时沿水平方向分布，
	 * 纵向时沿垂直方向分布；between / around / evenly 需要容器有富余空间才看得出效果。
	 */
	justify?: FlexJustify;
	/**
	 * 交叉轴对齐，对应 align-items。横排尺寸不一时要传 center，
	 * 否则会按默认的 stretch 把矮的元素拉到和最高的等高。
	 */
	align?: FlexAlign;
	/** 折行后多条轴线之间的分布，对应 align-content；容器要有确定高度才生效 */
	alignContent?: FlexAlignContent;
	/**
	 * 元素之间的间距。数字按 px 处理，也可以直接写 "0.5rem" 这类字符串。
	 *
	 * 用 flex 的 gap 而不是给子元素加 margin：不用多包一层 DOM，
	 * 末尾也不会留下多余间距，子元素数量变化时不用重新算。
	 * gap 是运行时变量，Tailwind 拼不出对应类名，只能写在 style 上。
	 */
	gap?: number | string;
	/**
	 * 折行之后行与行之间的距离，对应 row-gap；不传时与 gap 相同。
	 * 元素多的横排想让行距比列距更松一点时用。
	 */
	rowGap?: number | string;
	/** 列与列之间的距离，对应 column-gap；不传时与 gap 相同 */
	columnGap?: number | string;
}

/** 布局容器：方向、间距、换行与三种对齐，其余属性透传给根元素。 */
function Flex({
	direction = "horizontal",
	wrap = false,
	justify,
	align,
	alignContent,
	gap = 8,
	rowGap,
	columnGap,
	className,
	style,
	...props
}: FlexProps) {
	return (
		<div
			data-slot="flex"
			data-direction={direction}
			className={cn(
				"flex",
				wrap && "flex-wrap",
				justify && JUSTIFY_CLASS[justify],
				align && ALIGN_CLASS[align],
				alignContent && ALIGN_CONTENT_CLASS[alignContent],
				className,
			)}
			style={{
				flexDirection: CSS_DIRECTION[direction],
				gap: toCssLength(gap),
				...(rowGap === undefined ? null : { rowGap: toCssLength(rowGap) }),
				...(columnGap === undefined
					? null
					: { columnGap: toCssLength(columnGap) }),
				...style,
			}}
			{...props}
		/>
	);
}

export type {
	FlexAlign,
	FlexAlignContent,
	FlexDirection,
	FlexJustify,
	FlexProps,
};
export { Flex };
