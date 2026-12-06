# Music 音乐播放器规范（SSOT）

本目录是 `freewind-computer-manager`「音乐播放器」页面（`music`）的唯一真实来源规范，底层复用 [spec/_shared/media.ts](../_shared/media.ts)。

## 核心业务边界

- **多目录扫描与常见音频支持**：扫描配置目录中的常见音频格式（`mp3/flac/wav/m4a/aac/ogg/opus/aiff/alac`），支持上传、搜索、单选/多选/Shift 连续选择、下载与批量删除。
- **播放器核心能力**：支持 HTTP `Range` 分片音频流播放、播放/暂停、上一首/下一首、进度条拖动、音量调节与三种播放模式（顺序/列表循环 `sequence`、单曲循环 `loop-one`、随机 `shuffle`）。

## 验证命令

```bash
pnpm exec tsc -p spec/music/tsconfig.json --noEmit
pnpm exec vitest run spec/music/tests
pnpm exec biome check spec/music
```
