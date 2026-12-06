# Videos 视频库规范（SSOT）

本目录是 `freewind-computer-manager`「视频库」页面（`videos`）的唯一真实来源规范，底层复用 [spec/_shared/media.ts](../_shared/media.ts)。

## 核心业务边界

- **多目录扫描与封面生成**：扫描配置目录中的常见视频格式（`mp4/mov/m4v/webm/mkv/avi/flv/ts`），使用 `ffmpeg`/`ffprobe` 生成并缓存视频首帧缩略图与时长/分辨率元信息。
- **可调列数网格、搜索与批量选择**：支持 `2..8` 列调节、按文件名/路径搜索、单选/多选/Shift 连续选择、上传、单条/批量下载与批量删除。
- **HTTP Range 流式播放**：视频播放端点支持 `Range` 字节分段请求（`206 Partial Content`），点击视频打开播放器弹窗支持进度条拖拽、上一条/下一条与原视频下载。

## 验证命令

```bash
pnpm exec tsc -p spec/videos/tsconfig.json --noEmit
pnpm exec vitest run spec/videos/tests
pnpm exec biome check spec/videos
```
