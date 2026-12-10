/**
 * Freewind 组件共享的 8 套 shadcn 风格样式片段（vega / nova / maia / lyra / mira / luma / rhea / sera），
 * 确保非 shadcn 原语自绘区域（容器边框、圆角、浮层、输入条、列表项、焦点环、字号）与原生 shadcn / ReUI 保持一致。
 */

/** 代码块 / Diff / 双栏等边框容器的圆角与描边。 */
export const FW_FRAME_SURFACE =
	"style-vega:rounded-lg style-vega:border style-vega:border-border " +
	"style-nova:rounded-lg style-nova:border style-nova:border-border " +
	"style-maia:rounded-xl style-maia:border style-maia:border-border " +
	"style-lyra:rounded-none style-lyra:border style-lyra:border-border " +
	"style-mira:rounded-lg style-mira:border style-mira:border-border " +
	"style-luma:rounded-2xl style-luma:border style-luma:border-transparent style-luma:ring-1 style-luma:ring-foreground/5 style-luma:dark:ring-foreground/10 " +
	"style-rhea:rounded-2xl style-rhea:border style-rhea:border-transparent style-rhea:ring-1 style-rhea:ring-foreground/5 style-rhea:dark:ring-foreground/10 " +
	"style-sera:rounded-none style-sera:border style-sera:border-border";

/** 卡片 / 看板列等较大容器的圆角与描边。 */
export const FW_CARD_SURFACE =
	"style-vega:rounded-xl style-vega:border style-vega:border-border " +
	"style-nova:rounded-xl style-nova:border style-nova:border-border " +
	"style-maia:rounded-2xl style-maia:border style-maia:border-border " +
	"style-lyra:rounded-none style-lyra:border style-lyra:border-border " +
	"style-mira:rounded-lg style-mira:border style-mira:border-border " +
	"style-luma:rounded-3xl style-luma:border style-luma:border-transparent style-luma:ring-1 style-luma:ring-foreground/5 style-luma:dark:ring-foreground/10 " +
	"style-rhea:rounded-2xl style-rhea:border style-rhea:border-transparent style-rhea:ring-1 style-rhea:ring-foreground/5 style-rhea:dark:ring-foreground/10 " +
	"style-sera:rounded-none style-sera:border style-sera:border-border";

/** 悬浮面板 / 列表弹层容器（对齐 .cn-popover-content）。 */
export const FW_POPOVER_SURFACE =
	"bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-md " +
	"style-vega:rounded-lg style-nova:rounded-lg style-maia:rounded-2xl style-lyra:rounded-none style-mira:rounded-lg " +
	"style-luma:rounded-3xl style-luma:shadow-lg style-luma:ring-foreground/5 style-luma:dark:ring-foreground/10 " +
	"style-rhea:rounded-3xl style-rhea:shadow-lg style-rhea:ring-foreground/5 style-rhea:dark:ring-foreground/10 " +
	"style-sera:rounded-none";

/** 输入框外框（对齐 .cn-input / .cn-input-group 的圆角、填充、边框与 focus-within 环）。 */
export const FW_INPUT_BOX =
	"style-vega:rounded-md style-vega:border style-vega:border-input style-vega:bg-transparent style-vega:dark:bg-input/30 style-vega:shadow-xs " +
	"style-nova:rounded-lg style-nova:border style-nova:border-input style-nova:bg-transparent style-nova:dark:bg-input/30 " +
	"style-maia:rounded-4xl style-maia:border style-maia:border-input style-maia:bg-input/30 " +
	"style-lyra:rounded-none style-lyra:border style-lyra:border-input style-lyra:bg-transparent style-lyra:dark:bg-input/30 " +
	"style-mira:rounded-md style-mira:border style-mira:border-input style-mira:bg-input/20 style-mira:dark:bg-input/30 " +
	"style-luma:rounded-3xl style-luma:border style-luma:border-transparent style-luma:bg-input/50 " +
	"style-rhea:rounded-2xl style-rhea:border style-rhea:border-transparent style-rhea:bg-input/50 " +
	"style-sera:rounded-none style-sera:border style-sera:border-transparent style-sera:border-b-input style-sera:bg-transparent " +
	"style-vega:focus-within:border-ring style-vega:focus-within:ring-3 style-vega:focus-within:ring-ring/50 " +
	"style-nova:focus-within:border-ring style-nova:focus-within:ring-3 style-nova:focus-within:ring-ring/50 " +
	"style-maia:focus-within:border-ring style-maia:focus-within:ring-[3px] style-maia:focus-within:ring-ring/50 " +
	"style-lyra:focus-within:border-ring style-lyra:focus-within:ring-1 style-lyra:focus-within:ring-ring/50 " +
	"style-mira:focus-within:border-ring style-mira:focus-within:ring-2 style-mira:focus-within:ring-ring/30 " +
	"style-luma:focus-within:border-ring style-luma:focus-within:ring-3 style-luma:focus-within:ring-ring/30 " +
	"style-rhea:focus-within:border-ring style-rhea:focus-within:ring-3 style-rhea:focus-within:ring-ring/30 " +
	"style-sera:focus-within:border-b-ring";

/** 列表行 / 菜单项圆角（对齐 .cn-select-item / ReUI TreeItemLabel）。 */
export const FW_ITEM_RADIUS =
	"style-vega:rounded-sm style-nova:rounded-md style-maia:rounded-xl style-lyra:rounded-none style-mira:rounded-md style-luma:rounded-2xl style-rhea:rounded-xl style-sera:rounded-none";

/** 可排序条目 / 内容块圆角。 */
export const FW_ROW_CARD_RADIUS =
	"style-vega:rounded-lg style-nova:rounded-lg style-maia:rounded-2xl style-lyra:rounded-none style-mira:rounded-md style-luma:rounded-2xl style-rhea:rounded-xl style-sera:rounded-none";

/** 小按钮 / 把手 / 导轨圆角。 */
export const FW_CONTROL_RADIUS =
	"style-vega:rounded-sm style-nova:rounded-md style-maia:rounded-lg style-lyra:rounded-none style-mira:rounded-sm style-luma:rounded-lg style-rhea:rounded-lg style-sera:rounded-none";

/** 焦点环（对齐 .cn-button / .cn-input 的 8 套 focus-visible 表现）。 */
export const FW_FOCUS_RING =
	"style-vega:focus-visible:border-ring style-vega:focus-visible:ring-3 style-vega:focus-visible:ring-ring/50 " +
	"style-nova:focus-visible:border-ring style-nova:focus-visible:ring-3 style-nova:focus-visible:ring-ring/50 " +
	"style-maia:focus-visible:border-ring style-maia:focus-visible:ring-[3px] style-maia:focus-visible:ring-ring/50 " +
	"style-lyra:focus-visible:border-ring style-lyra:focus-visible:ring-1 style-lyra:focus-visible:ring-ring/50 " +
	"style-mira:focus-visible:border-ring style-mira:focus-visible:ring-2 style-mira:focus-visible:ring-ring/30 " +
	"style-luma:focus-visible:border-ring style-luma:focus-visible:ring-3 style-luma:focus-visible:ring-ring/30 " +
	"style-rhea:focus-visible:border-ring style-rhea:focus-visible:ring-3 style-rhea:focus-visible:ring-ring/30 " +
	"style-sera:focus-visible:border-ring style-sera:focus-visible:ring-2 style-sera:focus-visible:ring-ring/30";

/** 正文字号（lyra / mira 自动收紧）。 */
export const FW_TEXT_BODY =
	"text-sm style-lyra:text-xs style-mira:text-xs/relaxed";

/** 标题/标签辅助字样（sera 自动大写加字距）。 */
export const FW_LABEL_CASE = "style-sera:uppercase style-sera:tracking-wider";

/** 锐角模式下取消小圆角的高亮/指示条。 */
export const FW_SHARP_IF_STRICT =
	"style-lyra:rounded-none style-sera:rounded-none";
