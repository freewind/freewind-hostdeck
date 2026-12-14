package media

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const MediaVideoSamplesKind = "media_video_samples"

var videoSampleExts = map[string]struct{}{
	".mp4": {}, ".avi": {}, ".wmv": {}, ".mkv": {}, ".mov": {}, ".flv": {},
	".rmvb": {}, ".rm": {}, ".mpg": {}, ".mpeg": {}, ".m4v": {}, ".ts": {},
	".m2ts": {}, ".mts": {}, ".webm": {}, ".asf": {}, ".vob": {}, ".3gp": {},
	".ogm": {}, ".ogv": {}, ".divx": {}, ".xvid": {}, ".f4v": {}, ".dat": {},
}

type VideoSampleInputItem struct {
	Src         string
	NeedsOwnDir bool
}

type VideoSampleMeta struct {
	Duration float64
	Width    int
	Height   int
	SarNum   float64
	SarDen   float64
}

type videoSamplesPayload struct {
	DirPath   string `json:"dirPath"`
	Count     int    `json:"count"`
	MaxWidth  *int   `json:"maxWidth"`
	Jobs      int    `json:"jobs"`
	Overwrite bool   `json:"overwrite"`
}

func MediaVideoSamplesTaskTarget(dirPath string) string {
	return "media:video-samples:" + encodeURIComponent(dirPath)
}

// ResolveMediaVideoSamplesDir validates that rawDirPath is an existing real directory
// inside a configured media library folder.
func ResolveMediaVideoSamplesDir(store *Store, rawDirPath string) (string, error) {
	trimmed := strings.TrimSpace(rawDirPath)
	if trimmed == "" || !filepath.IsAbs(trimmed) {
		return "", httpx.BadRequest("目录路径必须为绝对路径")
	}
	lst, err := os.Lstat(trimmed)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", httpx.NotFound("目录不存在：" + trimmed)
		}
		return "", err
	}
	if lst.Mode()&os.ModeSymlink != 0 || !lst.IsDir() {
		return "", httpx.BadRequest("只能对真实存在的普通目录生成视频样图")
	}
	realTarget, err := filepath.EvalSymlinks(trimmed)
	if err != nil {
		return "", err
	}
	folders, err := store.ListFolders()
	if err != nil {
		return "", err
	}
	for _, folder := range folders {
		realRoot, err := filepath.EvalSymlinks(folder.Path)
		if err != nil {
			continue
		}
		if realTarget == realRoot || strings.HasPrefix(realTarget, realRoot+string(os.PathSeparator)) {
			return realTarget, nil
		}
	}
	return "", httpx.Forbidden("目录不在已配置的媒体库范围内")
}

func isVideoSampleFile(fullPath, name string) bool {
	if strings.HasPrefix(name, ".") || strings.HasSuffix(name, ".part.mp4") {
		return false
	}
	if _, ok := videoSampleExts[strings.ToLower(filepath.Ext(name))]; !ok {
		return false
	}
	st, err := os.Stat(fullPath)
	return err == nil && st.Mode().IsRegular()
}

func resolveUniqueSampleDir(parentDir, stem string) string {
	base := filepath.Join(parentDir, stem)
	if _, err := os.Stat(base); errors.Is(err, os.ErrNotExist) {
		return base
	}
	for n := 2; ; n++ {
		candidate := filepath.Join(parentDir, fmt.Sprintf("%s (%d)", stem, n))
		if _, err := os.Stat(candidate); errors.Is(err, os.ErrNotExist) {
			return candidate
		}
	}
}

func walkVideoSampleDir(dir string, items *[]VideoSampleInputItem) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	sort.Slice(entries, func(i, j int) bool {
		return compareNaturalFold(entries[i].Name(), entries[j].Name()) < 0
	})

	type vidEnt struct {
		name string
		full string
	}
	var subdirs []string
	var videosInDir []vidEnt

	for _, ent := range entries {
		name := ent.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		full := filepath.Join(dir, name)
		if ent.IsDir() {
			if strings.HasSuffix(name, ".samples") {
				continue
			}
			subdirs = append(subdirs, full)
			continue
		}
		mode := ent.Type()
		if (mode.IsRegular() || mode&os.ModeSymlink != 0) && isVideoSampleFile(full, name) {
			videosInDir = append(videosInDir, vidEnt{name: name, full: full})
		}
	}

	needsOwnDir := len(videosInDir) > 1
	sort.Slice(videosInDir, func(i, j int) bool {
		if len(videosInDir[i].name) != len(videosInDir[j].name) {
			return len(videosInDir[i].name) < len(videosInDir[j].name)
		}
		return compareNaturalFold(videosInDir[i].name, videosInDir[j].name) < 0
	})
	for _, v := range videosInDir {
		*items = append(*items, VideoSampleInputItem{Src: v.full, NeedsOwnDir: needsOwnDir})
	}
	for _, sub := range subdirs {
		walkVideoSampleDir(sub, items)
	}
}

func CollectVideoSampleInputs(rootDir string) []VideoSampleInputItem {
	var items []VideoSampleInputItem
	walkVideoSampleDir(rootDir, &items)
	return items
}

func BuildVideoSampleFilter(meta VideoSampleMeta, maxWidth *int) string {
	var filters []string
	hasNonSquareSar := meta.SarNum != meta.SarDen
	dispW := meta.Width
	if hasNonSquareSar && meta.Width > 0 {
		dispW = int(math.Round((float64(meta.Width) * meta.SarNum) / meta.SarDen))
	}
	if hasNonSquareSar {
		filters = append(filters, "scale=trunc(iw*sar/2)*2:ih,setsar=1")
	}
	if maxWidth != nil && *maxWidth > 0 && dispW > *maxWidth {
		filters = append(filters, fmt.Sprintf("scale=%d:-2", *maxWidth))
	}
	return strings.Join(filters, ",")
}

func ComputeSampleTimestamps(duration float64, count int) []float64 {
	res := make([]float64, 0, count)
	maxT := math.Max(0, duration-0.05)
	for i := 1; i <= count; i++ {
		t := (duration * float64(i)) / float64(count+1)
		res = append(res, math.Min(math.Max(0, t), maxT))
	}
	return res
}

func probeVideoSampleMeta(ctx context.Context, ffprobeBin, filePath string) (*VideoSampleMeta, string) {
	res, err := cli.Run(ctx, 30*time.Second, ffprobeBin,
		"-v", "error",
		"-show_format",
		"-show_streams",
		"-select_streams", "v:0",
		"-of", "json",
		filePath,
	)
	if err != nil {
		msg := strings.TrimSpace(res.Stderr)
		if msg == "" {
			msg = "ffprobe 读取失败"
		}
		return nil, msg
	}
	var data struct {
		Format struct {
			Duration string `json:"duration"`
		} `json:"format"`
		Streams []struct {
			Width             int    `json:"width"`
			Height            int    `json:"height"`
			Duration          string `json:"duration"`
			SampleAspectRatio string `json:"sample_aspect_ratio"`
		} `json:"streams"`
	}
	if err := json.Unmarshal([]byte(res.Stdout), &data); err != nil {
		return nil, "ffprobe 输出 JSON 解析失败"
	}
	if len(data.Streams) == 0 {
		return nil, "未找到视频流"
	}
	st := data.Streams[0]
	durStr := data.Format.Duration
	if durStr == "" {
		durStr = st.Duration
	}
	durRaw, err := strconv.ParseFloat(durStr, 64)
	if err != nil || math.IsNaN(durRaw) || math.IsInf(durRaw, 0) || durRaw <= 0 {
		return nil, "无法获取有效视频时长"
	}
	sarNum, sarDen := 1.0, 1.0
	if idx := strings.IndexByte(st.SampleAspectRatio, ':'); idx >= 0 {
		a, err1 := strconv.ParseFloat(st.SampleAspectRatio[:idx], 64)
		b, err2 := strconv.ParseFloat(st.SampleAspectRatio[idx+1:], 64)
		if err1 == nil && err2 == nil && !math.IsNaN(a) && !math.IsInf(a, 0) && !math.IsNaN(b) && !math.IsInf(b, 0) && a > 0 && b > 0 {
			sarNum = a
			sarDen = b
		}
	}
	return &VideoSampleMeta{
		Duration: durRaw,
		Width:    st.Width,
		Height:   st.Height,
		SarNum:   sarNum,
		SarDen:   sarDen,
	}, ""
}

func captureSampleFrame(ctx context.Context, ffmpegBin, src string, timestamp float64, outPng, vfilter string) bool {
	tmpPng := outPng + ".part.png"
	tryCapture := func(ss float64, fastSeek bool) bool {
		_ = os.Remove(tmpPng)
		var args []string
		if fastSeek {
			args = []string{
				"-hide_banner", "-loglevel", "error", "-y",
				"-ss", fmt.Sprintf("%.3f", ss),
				"-i", src,
				"-map", "0:v:0", "-frames:v", "1", "-an", "-sn", "-dn",
			}
		} else {
			args = []string{
				"-hide_banner", "-loglevel", "error", "-y",
				"-ss", fmt.Sprintf("%.3f", math.Max(0, ss-1.5)),
				"-noaccurate_seek",
				"-i", src,
				"-map", "0:v:0", "-frames:v", "1", "-an", "-sn", "-dn",
			}
		}
		if vfilter != "" {
			args = append(args, "-vf", vfilter)
		}
		args = append(args, "-f", "image2", "-vcodec", "png", tmpPng)
		_, err := cli.Run(ctx, 60*time.Second, ffmpegBin, args...)
		if err == nil {
			if st, statErr := os.Stat(tmpPng); statErr == nil && st.Size() > 0 {
				if renErr := os.Rename(tmpPng, outPng); renErr == nil {
					return true
				}
			}
		}
		_ = os.Remove(tmpPng)
		return false
	}

	if tryCapture(timestamp, true) {
		return true
	}
	return tryCapture(timestamp, false)
}

func runMediaVideoSamplesExecutor(ctx context.Context, rawPayload any, reportProgress func(tasks.Progress)) (tasks.Outcome, error) {
	payload, ok := rawPayload.(videoSamplesPayload)
	if !ok {
		b, _ := json.Marshal(rawPayload)
		if err := json.Unmarshal(b, &payload); err != nil {
			return tasks.Outcome{}, httpx.BadRequest("视频样图任务参数无效")
		}
	}

	ffmpegBin := cli.FindBin("ffmpeg")
	ffprobeBin := cli.FindBin("ffprobe")
	if ffmpegBin == "" || ffprobeBin == "" {
		return tasks.Outcome{}, httpx.Internal("未找到 ffmpeg 或 ffprobe，无法生成视频样图")
	}

	dirPath := payload.DirPath
	count := payload.Count
	if count <= 0 {
		count = 12
	}
	jobs := payload.Jobs
	if jobs <= 0 {
		jobs = 4
	}
	maxWidth := payload.MaxWidth
	overwrite := payload.Overwrite

	zero := int64(0)
	reportProgress(tasks.Progress{
		Stage:   "扫描视频文件",
		Current: &zero,
		Message: dirPath,
	})

	st, err := os.Stat(dirPath)
	if err != nil || !st.IsDir() {
		return tasks.Outcome{}, httpx.NotFound("目录不存在：" + dirPath)
	}

	items := CollectVideoSampleInputs(dirPath)
	if len(items) == 0 {
		msg := "该目录下未找到可处理的视频文件"
		return tasks.Outcome{
			Status: tasks.StatusDone,
			Result: MediaVideoSamplesResult{
				DirPath: dirPath,
				Errors:  []MediaVideoSamplesErrorItem{},
				Message: msg,
			},
			Message: &msg,
		}, nil
	}

	okVideos := 0
	failVideos := 0
	movedVideos := 0
	createdImages := 0
	skippedImages := 0
	failedImages := 0
	errs := make([]MediaVideoSamplesErrorItem, 0)
	totalVideos := int64(len(items))

	for idx, item := range items {
		if ctx.Err() != nil {
			return tasks.Outcome{}, ctx.Err()
		}
		label, relErr := filepath.Rel(dirPath, item.Src)
		if relErr != nil || label == "" {
			label = filepath.Base(item.Src)
		}
		cur := int64(idx)
		reportProgress(tasks.Progress{
			Stage:   "生成视频样图",
			Current: &cur,
			Total:   &totalVideos,
			Message: label,
		})

		meta, probeErr := probeVideoSampleMeta(ctx, ffprobeBin, item.Src)
		if meta == nil {
			failVideos++
			if probeErr == "" {
				probeErr = "ffprobe 读取失败"
			}
			errs = append(errs, MediaVideoSamplesErrorItem{
				VideoPath: label,
				Message:   probeErr,
			})
			continue
		}

		timestamps := ComputeSampleTimestamps(meta.Duration, count)
		dir := filepath.Dir(item.Src)
		baseName := filepath.Base(item.Src)
		ext := filepath.Ext(baseName)
		stem := strings.TrimSuffix(baseName, ext)

		targetDir := dir
		targetVideoPath := item.Src
		if item.NeedsOwnDir {
			targetDir = resolveUniqueSampleDir(dir, stem)
			targetVideoPath = filepath.Join(targetDir, baseName)
		}

		type frameTarget struct {
			index   int
			ts      float64
			outPath string
		}
		var pending []frameTarget
		for i, ts := range timestamps {
			outPath := filepath.Join(targetDir, fmt.Sprintf("Sample-%d.png", i+1))
			if !overwrite && !item.NeedsOwnDir {
				if fst, err := os.Stat(outPath); err == nil && fst.Size() > 0 {
					continue
				}
			}
			pending = append(pending, frameTarget{index: i + 1, ts: ts, outPath: outPath})
		}
		already := len(timestamps) - len(pending)

		if !item.NeedsOwnDir && len(pending) == 0 {
			skippedImages += already
			okVideos++
			continue
		}

		if item.NeedsOwnDir {
			if err := os.MkdirAll(targetDir, 0o755); err != nil {
				failVideos++
				errs = append(errs, MediaVideoSamplesErrorItem{VideoPath: label, Message: err.Error()})
				continue
			}
			if err := os.Rename(item.Src, targetVideoPath); err != nil {
				failVideos++
				errs = append(errs, MediaVideoSamplesErrorItem{VideoPath: label, Message: err.Error()})
				continue
			}
			movedVideos++
		}

		vfilter := BuildVideoSampleFilter(*meta, maxWidth)
		results := make([]bool, len(pending))
		sem := make(chan struct{}, jobs)
		var wg sync.WaitGroup
		for i, t := range pending {
			wg.Add(1)
			go func(pos int, ft frameTarget) {
				defer wg.Done()
				select {
				case sem <- struct{}{}:
					defer func() { <-sem }()
				case <-ctx.Done():
					return
				}
				results[pos] = captureSampleFrame(ctx, ffmpegBin, targetVideoPath, ft.ts, ft.outPath, vfilter)
			}(i, t)
		}
		wg.Wait()

		okCount := 0
		var failedIndices []string
		for i, ok := range results {
			if ok {
				okCount++
			} else {
				failedIndices = append(failedIndices, fmt.Sprintf("#%d", pending[i].index))
			}
		}
		createdImages += okCount
		skippedImages += already
		failedImages += len(failedIndices)

		if len(failedIndices) == 0 {
			okVideos++
		} else {
			failVideos++
			errs = append(errs, MediaVideoSamplesErrorItem{
				VideoPath: label,
				Message:   fmt.Sprintf("部分帧截取失败（%s）", strings.Join(failedIndices, ",")),
			})
		}
	}

	reportProgress(tasks.Progress{
		Stage:   "完成",
		Current: &totalVideos,
		Total:   &totalVideos,
		Message: dirPath,
	})

	failSuffix := ""
	if failVideos > 0 {
		failSuffix = fmt.Sprintf("，异常 %d", failVideos)
	}
	parts := []string{
		fmt.Sprintf("处理 %d 个视频（成功 %d%s）", len(items), okVideos, failSuffix),
		fmt.Sprintf("新生成 %d 张样图", createdImages),
	}
	if skippedImages > 0 {
		parts = append(parts, fmt.Sprintf("跳过已有 %d 张", skippedImages))
	}
	if movedVideos > 0 {
		parts = append(parts, fmt.Sprintf("归档 %d 个视频到独立目录", movedVideos))
	}
	if failedImages > 0 {
		parts = append(parts, fmt.Sprintf("失败 %d 张", failedImages))
	}
	msg := strings.Join(parts, "，")

	status := tasks.StatusDone
	if failVideos > 0 {
		status = tasks.StatusPartial
	}
	return tasks.Outcome{
		Status: status,
		Result: MediaVideoSamplesResult{
			DirPath:       dirPath,
			TotalVideos:   len(items),
			OkVideos:      okVideos,
			FailVideos:    failVideos,
			MovedVideos:   movedVideos,
			CreatedImages: createdImages,
			SkippedImages: skippedImages,
			FailedImages:  failedImages,
			Errors:        errs,
			Message:       msg,
		},
		Message: &msg,
	}, nil
}
