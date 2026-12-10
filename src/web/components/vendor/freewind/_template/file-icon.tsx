import { memo } from "react";
import {
	FileIcon as MaterialFileIcon,
	Image as MaterialImageIcon,
	Svg as MaterialSvgIcon,
} from "react-material-vscode-icons";
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder";

const IMAGE_EXTENSIONS = new Set([
	"svg",
	"png",
	"jpg",
	"jpeg",
	"gif",
	"webp",
	"ico",
	"bmp",
	"avif",
]);
const MIME_TO_EXT: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/jpg": "jpg",
	"image/gif": "gif",
	"image/webp": "webp",
	"image/svg+xml": "svg",
	"image/bmp": "bmp",
	"image/x-icon": "ico",
	"image/avif": "avif",
};
const RASTER_BADGE_SPEC: Record<string, { label: string; color: string }> = {
	png: { label: "PNG", color: "#0284c7" },
	jpg: { label: "JPG", color: "#d97706" },
	jpeg: { label: "JPG", color: "#d97706" },
	gif: { label: "GIF", color: "#9333ea" },
	webp: { label: "WEBP", color: "#059669" },
};

function resolveImageExt(
	fileName: string,
	mimeType?: string,
	url?: string,
): string | undefined {
	const fromName = fileName.includes(".")
		? fileName.split(".").pop()?.toLowerCase()
		: undefined;
	if (fromName && IMAGE_EXTENSIONS.has(fromName)) return fromName;
	if (url) {
		const cleanUrl = url.split("?")[0]?.split("#")[0] ?? "";
		const fromUrl = cleanUrl.includes(".")
			? cleanUrl.split(".").pop()?.toLowerCase()
			: undefined;
		if (fromUrl && IMAGE_EXTENSIONS.has(fromUrl)) return fromUrl;
	}
	if (mimeType) return MIME_TO_EXT[mimeType.toLowerCase()];
	return undefined;
}

function ImageFormatBadgeIcon({
	label,
	color,
	size,
}: {
	label: string;
	color: string;
	size: number;
}) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 16 16"
			fill="none"
			aria-hidden="true"
		>
			<path
				d="M3 1.5h6.5L13 5v9.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z"
				fill="#f8fafc"
				stroke="#94a3b8"
				strokeWidth="1"
			/>
			<path d="M9.5 1.5V5H13" fill="#e2e8f0" />
			<rect x="1.5" y="7" width="13" height="6.5" rx="1.5" fill={color} />
			<text
				x="8"
				y="11.8"
				textAnchor="middle"
				fill="#ffffff"
				fontSize={label.length >= 4 ? 4.2 : 5}
				fontWeight="700"
				fontFamily="ui-sans-serif, system-ui, sans-serif"
			>
				{label}
			</text>
		</svg>
	);
}

export type FileIconProps = {
	fileName: string;
	fileTypeIcons?: boolean;
	mimeType?: string;
	url?: string;
	size?: number;
};

// 破例：统一通用图标和后缀类型图标。原因：两项目共用图标能力而不依赖业务组件。用户要求：默认通用文件图标，布尔属性开启类型图标。
export const FileIcon = memo(function FileIcon({
	fileName,
	fileTypeIcons = false,
	mimeType,
	url,
	size = 16,
}: FileIconProps) {
	const imageExt = fileTypeIcons
		? resolveImageExt(fileName, mimeType, url)
		: undefined;
	const spec = imageExt ? RASTER_BADGE_SPEC[imageExt] : undefined;

	return (
		<span
			aria-hidden="true"
			className="inline-flex shrink-0 items-center leading-none"
		>
			{!fileTypeIcons ? (
				<IconPlaceholder
					lucide="FileIcon"
					tabler="IconFile"
					hugeicons="File01Icon"
					phosphor="FileIcon"
					remixicon="RiFileLine"
					width={size}
					height={size}
					className="text-muted-foreground"
				/>
			) : imageExt === "svg" ? (
				<MaterialSvgIcon width={size} height={size} />
			) : spec ? (
				<ImageFormatBadgeIcon
					label={spec.label}
					color={spec.color}
					size={size}
				/>
			) : imageExt ? (
				<MaterialImageIcon width={size} height={size} />
			) : (
				<MaterialFileIcon fileName={fileName} size={size} />
			)}
		</span>
	);
});
