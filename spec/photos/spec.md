# Photos 图片相册规范（SSOT）

本目录是 `freewind-computer-manager`「图片相册」页面（`photos`）的唯一真实来源规范，底层复用 [spec/_shared/media.ts](../_shared/media.ts)。

## 核心业务边界

- **多目录配置与手动扫描**：用户配置任意个本机（或当前激活远程主机）目录存入 `settings.sqlite3`（`media_folder`），点击「扫描」递归索引常见图片格式（`jpg/jpeg/png/webp/gif/heic/heif/avif/bmp/tiff/tif/svg`）写入 `cache.sqlite3`（`media_item`）。
- **缩略图缓存与可调列数网格**：服务端按文件 `path + mtimeMs` 缓存缩略图；前端支持指定每行展示数量（`2..10` 列，网格尺寸随之缩放），类似 Google 相册体验。
- **单选 / 多选 / Shift 连续选与批量操作**：支持点击选、复选框多选与 Shift 连续区间选择；支持上传到指定目录、单张/批量下载（多张打包 zip）及批量删除（二次确认且严格校验路径位于已配置目录内）。
- **灯箱大图预览**：点击图片打开全屏灯箱，支持放大/适应、上一张/下一张切换（含键盘左右方向键）、原图下载与信息展示。

## 验证命令

```bash
pnpm exec tsc -p spec/photos/tsconfig.json --noEmit
pnpm exec vitest run spec/photos/tests
pnpm exec biome check spec/photos
```
