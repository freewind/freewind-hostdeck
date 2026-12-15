package media

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"math"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
)

const (
	mediaAPIVersion  = 1
	maxScanDepth     = 12
	streamBatchSize  = 50
	streamFlushMs    = 120
	probeBatchSize   = 10
	probeFlushMs     = 200
)

var skipDirExcludes = []string{".git/", "node_modules/", ".Trash/", "$RECYCLE.BIN/"}
var trashSkipDirExcludes = []string{"node_modules/", ".git/", "$RECYCLE.BIN/"}

// MediaItemIDFor encodes a real file path as unpadded base64url (matches Node Buffer.toString("base64url")).
func MediaItemIDFor(_ MediaKind, realFilePath string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(realFilePath))
}

// DecodeMediaItemPath decodes a base64url media item ID back into an absolute path.
func DecodeMediaItemPath(itemID string) string {
	if itemID == "" {
		return ""
	}
	raw, err := base64.RawURLEncoding.DecodeString(itemID)
	if err != nil {
		return ""
	}
	decoded := string(raw)
	if decoded == "" || !filepath.IsAbs(decoded) {
		return ""
	}
	return decoded
}

func normalizeMediaPath(value string) string {
	abs, err := filepath.Abs(value)
	if err != nil {
		abs = filepath.Clean(value)
	}
	if len(abs) > 1 {
		abs = strings.TrimRight(abs, "/")
		if abs == "" {
			abs = "/"
		}
	}
	return abs
}

func isPathInsideRoot(target, root string) bool {
	nt := normalizeMediaPath(target)
	nr := normalizeMediaPath(root)
	if nt == nr {
		return true
	}
	if nr == "/" {
		return strings.HasPrefix(nt, "/")
	}
	return strings.HasPrefix(nt, nr+"/")
}

func asNonEmptyString(val string) *string {
	t := strings.TrimSpace(val)
	if t == "" {
		return nil
	}
	return &t
}

func parseFrameRate(raw string) *float64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	if idx := strings.IndexByte(raw, '/'); idx >= 0 {
		num, err1 := strconv.ParseFloat(raw[:idx], 64)
		den, err2 := strconv.ParseFloat(raw[idx+1:], 64)
		if err1 != nil || err2 != nil || math.IsNaN(num) || math.IsInf(num, 0) || math.IsNaN(den) || math.IsInf(den, 0) || den <= 0 || num <= 0 {
			return nil
		}
		v := math.Round((num/den)*100) / 100
		return &v
	}
	val, err := strconv.ParseFloat(raw, 64)
	if err != nil || math.IsNaN(val) || math.IsInf(val, 0) || val <= 0 {
		return nil
	}
	v := math.Round(val*100) / 100
	return &v
}

type detailedProbeResult struct {
	Width       *int
	Height      *int
	DurationSec *int
	Probe       MediaProbeInfo
}

func probeDetailedMedia(ctx context.Context, filePath string) *detailedProbeResult {
	res, err := cli.Run(
		ctx, 5*time.Second, "ffprobe",
		"-v", "error",
		"-show_entries", "format=duration,format_name,bit_rate:stream=width,height,codec_type,codec_name,avg_frame_rate,r_frame_rate",
		"-of", "json",
		filePath,
	)
	if err != nil {
		return nil
	}
	var parsed struct {
		Format struct {
			Duration   string `json:"duration"`
			FormatName string `json:"format_name"`
			BitRate    string `json:"bit_rate"`
		} `json:"format"`
		Streams []struct {
			Width        int    `json:"width"`
			Height       int    `json:"height"`
			CodecType    string `json:"codec_type"`
			CodecName    string `json:"codec_name"`
			AvgFrameRate string `json:"avg_frame_rate"`
			RFrameRate   string `json:"r_frame_rate"`
		} `json:"streams"`
	}
	if err := json.Unmarshal([]byte(res.Stdout), &parsed); err != nil {
		return nil
	}

	var durationSec *int
	if d, err := strconv.ParseFloat(parsed.Format.Duration, 64); err == nil && !math.IsNaN(d) && !math.IsInf(d, 0) && d > 0 {
		v := int(math.Round(d))
		durationSec = &v
	}
	var bitrate *int64
	if b, err := strconv.ParseFloat(parsed.Format.BitRate, 64); err == nil && !math.IsNaN(b) && !math.IsInf(b, 0) && b > 0 {
		v := int64(math.Round(b))
		bitrate = &v
	}

	var width, height *int
	var videoCodec, audioCodec *string
	var fps *float64
	hasAudio := false
	hasVideo := false
	for _, st := range parsed.Streams {
		if st.CodecType == "video" && !hasVideo {
			hasVideo = true
			if st.Width > 0 {
				v := st.Width
				width = &v
			}
			if st.Height > 0 {
				v := st.Height
				height = &v
			}
			videoCodec = asNonEmptyString(st.CodecName)
			fps = parseFrameRate(st.AvgFrameRate)
			if fps == nil {
				fps = parseFrameRate(st.RFrameRate)
			}
		}
		if st.CodecType == "audio" && !hasAudio {
			hasAudio = true
			audioCodec = asNonEmptyString(st.CodecName)
		}
	}

	return &detailedProbeResult{
		Width:       width,
		Height:      height,
		DurationSec: durationSec,
		Probe: MediaProbeInfo{
			VideoCodec: videoCodec,
			AudioCodec: audioCodec,
			Container:  asNonEmptyString(parsed.Format.FormatName),
			Bitrate:    bitrate,
			FPS:        fps,
			HasAudio:   hasAudio,
		},
	}
}

func probeVideoOrAudio(ctx context.Context, filePath string) (width, height, durationSec *int) {
	res, err := cli.Run(
		ctx, 3*time.Second, "ffprobe",
		"-v", "error",
		"-show_entries", "format=duration:stream=width,height,codec_type",
		"-of", "json",
		filePath,
	)
	if err != nil {
		return nil, nil, nil
	}
	var parsed struct {
		Format struct {
			Duration string `json:"duration"`
		} `json:"format"`
		Streams []struct {
			Width     *int   `json:"width"`
			Height    *int   `json:"height"`
			CodecType string `json:"codec_type"`
		} `json:"streams"`
	}
	if err := json.Unmarshal([]byte(res.Stdout), &parsed); err != nil {
		return nil, nil, nil
	}
	if d, err := strconv.ParseFloat(parsed.Format.Duration, 64); err == nil && !math.IsNaN(d) && !math.IsInf(d, 0) && d > 0 {
		v := int(math.Round(d))
		durationSec = &v
	}
	for _, st := range parsed.Streams {
		if st.CodecType == "video" {
			width = st.Width
			height = st.Height
			break
		}
	}
	return width, height, durationSec
}

func deterministicHash(seed int, input string) uint32 {
	h := uint32(2166136261) ^ uint32(seed)
	for i := 0; i < len(input); i++ {
		h ^= uint32(input[i])
		h *= 16777619
	}
	return h
}

// compareNaturalFold compares two strings with natural numeric ordering and case-insensitivity.
func compareNaturalFold(a, b string) int {
	ar := []rune(a)
	br := []rune(b)
	ia, ib := 0, 0
	for ia < len(ar) && ib < len(br) {
		da := unicode.IsDigit(ar[ia])
		db := unicode.IsDigit(br[ib])
		if da && db {
			sa := ia
			for ia < len(ar) && unicode.IsDigit(ar[ia]) {
				ia++
			}
			sb := ib
			for ib < len(br) && unicode.IsDigit(br[ib]) {
				ib++
			}
			na := strings.TrimLeft(string(ar[sa:ia]), "0")
			nb := strings.TrimLeft(string(br[sb:ib]), "0")
			if len(na) != len(nb) {
				if len(na) < len(nb) {
					return -1
				}
				return 1
			}
			if na != nb {
				if na < nb {
					return -1
				}
				return 1
			}
			continue
		}
		la := unicode.ToLower(ar[ia])
		lb := unicode.ToLower(br[ib])
		if la != lb {
			if la < lb {
				return -1
			}
			return 1
		}
		ia++
		ib++
	}
	if len(ar) < len(br) {
		return -1
	}
	if len(ar) > len(br) {
		return 1
	}
	return 0
}

func (s *Service) ListMediaItemsFromIndex(ctx context.Context) ([]MediaItem, *int64, error) {
	folders, err := s.store.ListFolders()
	if err != nil {
		return nil, nil, err
	}
	if len(folders) == 0 {
		return []MediaItem{}, nil, nil
	}
	status, err := s.fsIndex.Status(ctx)
	if err != nil {
		return nil, nil, err
	}
	if !status.Ready {
		return []MediaItem{}, nil, nil
	}

	favSet, err := s.store.ListFavoritePaths()
	if err != nil {
		return nil, nil, err
	}
	items := make([]MediaItem, 0)
	seenIDs := make(map[string]struct{})

	for _, folder := range folders {
		if ctx.Err() != nil {
			break
		}
		err := s.fsIndex.SearchStream(ctx, FsIndexSearchOptions{
			Roots:    []string{folder.Path},
			Kind:     "file",
			NoHidden: true,
			Ext:      AllMediaExtensions,
			Exclude:  skipDirExcludes,
			MaxDepth: maxScanDepth,
			Limit:    0,
		}, func(file FsIndexEntry) {
			kind := DetectMediaKind(file.Name)
			if kind == "" {
				return
			}
			id := MediaItemIDFor(kind, file.Path)
			if _, dup := seenIDs[id]; dup {
				return
			}
			seenIDs[id] = struct{}{}
			meta := s.store.GetMeta(file.Path, file.Size, file.MtimeMs)
			var w, h, dur *int
			if meta != nil {
				w, h, dur = meta.Width, meta.Height, meta.DurationSec
			}
			_, isFav := favSet[normalizeMediaPath(file.Path)]
			items = append(items, BuildMediaItem(BuildMediaItemInput{
				ID:          id,
				Kind:        kind,
				FolderID:    folder.ID,
				Path:        file.Path,
				Name:        file.Name,
				Size:        file.Size,
				MtimeMs:     file.MtimeMs,
				Width:       w,
				Height:      h,
				DurationSec: dur,
				Favorite:    isFav,
			}))
		})
		if err != nil {
			return nil, nil, err
		}
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].MtimeMs != items[j].MtimeMs {
			return items[i].MtimeMs > items[j].MtimeMs
		}
		return items[i].Name < items[j].Name
	})
	return items, status.UpdatedAtMs, nil
}

type ScanOptions struct {
	DirPath      string
	ForceProbe   bool
	OnBatch      func(items []MediaItem, progress MediaScanProgress)
	OnProbeBatch func(items []MediaItem, progress MediaScanProgress)
	OnProgress   func(progress MediaScanProgress)
}

type ScanLibraryResult struct {
	Items       []MediaItem
	FolderCount int
	Counts      MediaScanCounts
	ScannedAt   int64
}

func (s *Service) ScanMediaLibrary(ctx context.Context, opts ScanOptions) (ScanLibraryResult, error) {
	folders, err := s.store.ListFolders()
	if err != nil {
		return ScanLibraryResult{}, err
	}

	type searchTarget struct {
		folderID string
		rootPath string
	}
	var searchTargets []searchTarget
	if rawDir := strings.TrimSpace(opts.DirPath); rawDir != "" {
		normalizedDir := normalizeMediaPath(rawDir)
		var matched *MediaFolder
		for i := range folders {
			if isPathInsideRoot(normalizedDir, folders[i].Path) {
				matched = &folders[i]
				break
			}
		}
		if matched == nil {
			return ScanLibraryResult{}, httpx.BadRequest("指定目录不在已配置的媒体库目录内")
		}
		searchTargets = []searchTarget{{folderID: matched.ID, rootPath: normalizedDir}}
	} else {
		for _, f := range folders {
			searchTargets = append(searchTargets, searchTarget{folderID: f.ID, rootPath: f.Path})
		}
	}

	status, err := s.fsIndex.Status(ctx)
	if err != nil {
		return ScanLibraryResult{}, err
	}
	if !status.Ready {
		return ScanLibraryResult{}, httpx.BadRequest("尚未建立文件索引，请先在「文件索引」页执行全量重建")
	}

	discovered := make([]MediaItem, 0)
	seenIDs := make(map[string]struct{})
	type probeJob struct {
		idx        int
		rawMtimeMs int64
	}
	var needProbe []probeJob
	var counts MediaScanCounts
	streamEnabled := opts.OnBatch != nil || opts.OnProbeBatch != nil || opts.OnProgress != nil
	var pendingBatch []MediaItem
	var lastBatchFlushAt time.Time
	probedCount := 0

	var mu sync.Mutex
	snapshotProgress := func(stage string, currentPath *string) MediaScanProgress {
		return MediaScanProgress{
			Stage:        stage,
			ScannedCount: len(discovered),
			ProbedCount:  probedCount,
			ProbeTotal:   len(needProbe),
			CurrentPath:  currentPath,
			Counts:       counts,
		}
	}

	flushScanBatch := func(force bool) {
		if !streamEnabled || len(pendingBatch) == 0 {
			return
		}
		now := time.Now()
		if !force && len(pendingBatch) < streamBatchSize && now.Sub(lastBatchFlushAt) < streamFlushMs*time.Millisecond {
			return
		}
		batch := pendingBatch
		pendingBatch = nil
		lastBatchFlushAt = now
		if opts.OnBatch != nil {
			opts.OnBatch(batch, snapshotProgress("scanning", nil))
		}
	}

	seenExisting := make(map[string]struct{})
	var existingFolderPaths []string
	for _, t := range searchTargets {
		if _, ok := seenExisting[t.rootPath]; ok {
			continue
		}
		if _, err := os.Stat(t.rootPath); err == nil {
			seenExisting[t.rootPath] = struct{}{}
			existingFolderPaths = append(existingFolderPaths, t.rootPath)
		}
	}
	if len(existingFolderPaths) > 0 {
		first := existingFolderPaths[0]
		if opts.OnProgress != nil {
			opts.OnProgress(snapshotProgress("indexing", &first))
		}
		if err := s.fsIndex.Update(ctx, existingFolderPaths, func(p FsIndexUpdateProgress) {
			if opts.OnProgress != nil {
				cur := p.CurrentPath
				if cur == nil {
					cur = &first
				}
				opts.OnProgress(snapshotProgress("indexing", cur))
			}
		}); err != nil {
			return ScanLibraryResult{}, err
		}
	}

	if opts.OnProgress != nil {
		opts.OnProgress(snapshotProgress("scanning", nil))
	}

	pushCandidate := func(folderID, filePath, entryName string, size, mtimeMs int64) {
		kind := DetectMediaKind(entryName)
		if kind == "" {
			return
		}
		id := MediaItemIDFor(kind, filePath)
		if _, dup := seenIDs[id]; dup {
			return
		}
		seenIDs[id] = struct{}{}

		meta := s.store.GetMeta(filePath, size, mtimeMs)
		var w, h, dur *int
		if meta != nil {
			w, h, dur = meta.Width, meta.Height, meta.DurationSec
		}
		isFav, _ := s.store.IsFavorite(normalizeMediaPath(filePath))
		item := BuildMediaItem(BuildMediaItemInput{
			ID:          id,
			Kind:        kind,
			FolderID:    folderID,
			Path:        filePath,
			Name:        entryName,
			Size:        size,
			MtimeMs:     mtimeMs,
			Width:       w,
			Height:      h,
			DurationSec: dur,
			Favorite:    isFav,
		})
		discovered = append(discovered, item)
		switch kind {
		case KindPhotos:
			counts.Photos++
		case KindVideos:
			counts.Videos++
		case KindMusic:
			counts.Music++
		}
		if (opts.ForceProbe || meta == nil) && (kind == KindVideos || kind == KindMusic) {
			needProbe = append(needProbe, probeJob{idx: len(discovered) - 1, rawMtimeMs: mtimeMs})
		}
		if streamEnabled {
			pendingBatch = append(pendingBatch, item)
			flushScanBatch(false)
		}
	}

	for _, target := range searchTargets {
		if ctx.Err() != nil {
			break
		}
		err := s.fsIndex.SearchStream(ctx, FsIndexSearchOptions{
			Roots:    []string{target.rootPath},
			Kind:     "file",
			NoHidden: true,
			Ext:      AllMediaExtensions,
			Exclude:  skipDirExcludes,
			MaxDepth: maxScanDepth,
			Limit:    0,
		}, func(file FsIndexEntry) {
			pushCandidate(target.folderID, file.Path, file.Name, file.Size, file.MtimeMs)
		})
		if err != nil {
			return ScanLibraryResult{}, err
		}
		flushScanBatch(true)
	}
	flushScanBatch(true)

	// Bounded concurrent metadata probing with batched media_meta upserts.
	if len(needProbe) > 0 && ctx.Err() == nil {
		if opts.OnProgress != nil {
			opts.OnProgress(snapshotProgress("probing", nil))
		}
		var pendingProbeBatch []MediaItem
		var pendingMetaWrites []MediaMetaUpsertInput
		var lastProbeFlushAt time.Time

		flushProbeBatchLocked := func(force bool) {
			if len(pendingMetaWrites) == 0 && len(pendingProbeBatch) == 0 {
				return
			}
			now := time.Now()
			if !force && len(pendingMetaWrites) < probeBatchSize && now.Sub(lastProbeFlushAt) < probeFlushMs*time.Millisecond {
				return
			}
			metaBatch := pendingMetaWrites
			pendingMetaWrites = nil
			uiBatch := pendingProbeBatch
			pendingProbeBatch = nil
			lastProbeFlushAt = now
			prog := snapshotProgress("probing", nil)
			mu.Unlock()
			if len(metaBatch) > 0 {
				_ = s.store.UpsertMetaBatch(metaBatch)
			}
			if streamEnabled && len(uiBatch) > 0 && opts.OnProbeBatch != nil {
				opts.OnProbeBatch(uiBatch, prog)
			}
			mu.Lock()
		}

		jobsCh := make(chan probeJob, len(needProbe))
		for _, j := range needProbe {
			jobsCh <- j
		}
		close(jobsCh)

		workers := 4
		if len(needProbe) < workers {
			workers = len(needProbe)
		}
		var wg sync.WaitGroup
		for i := 0; i < workers; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for job := range jobsCh {
					if ctx.Err() != nil {
						return
					}
					filePath := discovered[job.idx].Path
					w, h, dur := probeVideoOrAudio(ctx, filePath)

					mu.Lock()
					discovered[job.idx].Width = w
					discovered[job.idx].Height = h
					discovered[job.idx].DurationSec = dur
					probedCount++
					itemCopy := discovered[job.idx]
					pendingMetaWrites = append(pendingMetaWrites, MediaMetaUpsertInput{
						Path:        itemCopy.Path,
						Size:        itemCopy.Size,
						MtimeMs:     job.rawMtimeMs,
						Width:       w,
						Height:      h,
						DurationSec: dur,
					})
					if streamEnabled {
						pendingProbeBatch = append(pendingProbeBatch, itemCopy)
					}
					flushProbeBatchLocked(false)
					mu.Unlock()
				}
			}()
		}
		wg.Wait()
		mu.Lock()
		flushProbeBatchLocked(true)
		mu.Unlock()
	}

	sort.Slice(discovered, func(i, j int) bool {
		if discovered[i].MtimeMs != discovered[j].MtimeMs {
			return discovered[i].MtimeMs > discovered[j].MtimeMs
		}
		return discovered[i].Name < discovered[j].Name
	})

	return ScanLibraryResult{
		Items:       discovered,
		FolderCount: len(searchTargets),
		Counts:      counts,
		ScannedAt:   time.Now().UnixMilli(),
	}, nil
}

func (s *Service) DiscoverMediaDirectories(ctx context.Context, onProgress func(MediaDiscoverProgress)) (MediaDiscoverResponse, error) {
	status, err := s.fsIndex.Status(ctx)
	if err != nil {
		return MediaDiscoverResponse{}, err
	}
	if !status.Ready {
		return MediaDiscoverResponse{}, httpx.BadRequest("尚未建立文件索引，请先在「文件索引」页执行全量重建")
	}

	totalNodes := status.DirCount + status.FileCount
	folders, err := s.store.ListFolders()
	if err != nil {
		return MediaDiscoverResponse{}, err
	}
	existingPaths := make(map[string]struct{}, len(folders))
	for _, f := range folders {
		existingPaths[f.Path] = struct{}{}
	}

	dirMap := make(map[string]*MediaDiscoverDir)
	var ensureDirNode func(dirPath string) *MediaDiscoverDir
	ensureDirNode = func(dirPath string) *MediaDiscoverDir {
		if node, ok := dirMap[dirPath]; ok {
			return node
		}
		var parent *string
		if dirPath != "/" {
			d := path.Dir(dirPath)
			if d == "." {
				d = "/"
			}
			parent = &d
		}
		name := "/"
		if dirPath != "/" {
			name = path.Base(dirPath)
		}
		_, already := existingPaths[dirPath]
		node := &MediaDiscoverDir{
			Path:         dirPath,
			ParentPath:   parent,
			Name:         name,
			AlreadyAdded: already,
		}
		dirMap[dirPath] = node
		if parent != nil {
			ensureDirNode(*parent)
		}
		return node
	}

	matchedFiles := 0
	var lastProgressAt time.Time

	if onProgress != nil {
		onProgress(MediaDiscoverProgress{
			Stage:        "scanning",
			ScannedNodes: 0,
			TotalNodes:   totalNodes,
			MatchedFiles: 0,
			Percent:      5,
		})
	}

	err = s.fsIndex.SearchStream(ctx, FsIndexSearchOptions{
		Kind:     "file",
		NoHidden: true,
		Ext:      AllMediaExtensions,
		Exclude:  skipDirExcludes,
		MaxDepth: 64,
		Limit:    0,
	}, func(file FsIndexEntry) {
		matchedFiles++
		dirPath := path.Dir(file.Path)
		if dirPath == "" || dirPath == "." {
			dirPath = "/"
		}
		leaf := ensureDirNode(dirPath)
		leaf.DirectCount++
		leaf.DirectSize += file.Size

		cur := dirPath
		for {
			node := ensureDirNode(cur)
			node.TotalCount++
			node.TotalSize += file.Size
			if node.ParentPath == nil {
				break
			}
			cur = *node.ParentPath
		}

		now := time.Now()
		if onProgress != nil && now.Sub(lastProgressAt) >= 150*time.Millisecond {
			lastProgressAt = now
			scannedNodes := int64(matchedFiles)
			if scannedNodes > totalNodes {
				scannedNodes = totalNodes
			}
			pct := 10 + int(math.Round((float64(matchedFiles)/math.Max(float64(totalNodes), 1))*80))
			if pct > 90 {
				pct = 90
			}
			onProgress(MediaDiscoverProgress{
				Stage:        "scanning",
				ScannedNodes: scannedNodes,
				TotalNodes:   totalNodes,
				MatchedFiles: matchedFiles,
				Percent:      pct,
			})
		}
	})
	if err != nil {
		return MediaDiscoverResponse{}, err
	}

	if onProgress != nil {
		onProgress(MediaDiscoverProgress{
			Stage:        "aggregating",
			ScannedNodes: totalNodes,
			TotalNodes:   totalNodes,
			MatchedFiles: matchedFiles,
			Percent:      98,
		})
	}

	dirs := make([]MediaDiscoverDir, 0, len(dirMap))
	for _, n := range dirMap {
		dirs = append(dirs, *n)
	}
	sort.Slice(dirs, func(i, j int) bool {
		return dirs[i].Path < dirs[j].Path
	})

	var indexedAt *int64
	if status.UpdatedAtMs != nil {
		v := *status.UpdatedAtMs / 1000
		indexedAt = &v
	}

	return MediaDiscoverResponse{
		RootPath:   "/",
		TotalFiles: matchedFiles,
		TotalDirs:  len(dirs),
		Truncated:  false,
		IndexedAt:  indexedAt,
		Dirs:       dirs,
	}, nil
}

func (s *Service) GetMediaCapabilities(ctx context.Context) (MediaCapabilitiesResponse, error) {
	folders, err := s.store.ListFolders()
	if err != nil {
		return MediaCapabilitiesResponse{}, err
	}
	fsReady := false
	var lastScannedAt *int64
	if st, err := s.fsIndex.Status(ctx); err == nil {
		fsReady = st.Ready
		lastScannedAt = st.UpdatedAtMs
	}
	hostName, _ := os.Hostname()
	return MediaCapabilitiesResponse{
		APIVersion:    mediaAPIVersion,
		HostName:      hostName,
		FsIndexReady:  fsReady,
		LastScannedAt: lastScannedAt,
		FolderCount:   len(folders),
		Capabilities: MediaCapabilitiesFlags{
			RangeStream: true,
			ThumbResize: true,
			FFprobe:     cli.FindBin("ffprobe") != "",
		},
	}, nil
}

func (s *Service) ListMediaFoldersWithStats(ctx context.Context) (MediaFoldersResponse, error) {
	configured, err := s.store.ListFolders()
	if err != nil {
		return MediaFoldersResponse{}, err
	}
	if len(configured) == 0 {
		return MediaFoldersResponse{Folders: []MediaFolderSummary{}, LastScannedAt: nil}, nil
	}

	st, err := s.fsIndex.Status(ctx)
	if err != nil {
		st = FsIndexStatus{Ready: false, UpdatedAtMs: nil}
	}

	summaries := make([]MediaFolderSummary, len(configured))
	for i, f := range configured {
		summaries[i] = MediaFolderSummary{
			MediaFolder: f,
			Counts:      MediaFolderCounts{},
			TotalSize:   0,
		}
	}
	if !st.Ready {
		return MediaFoldersResponse{Folders: summaries, LastScannedAt: st.UpdatedAtMs}, nil
	}

	for i := range summaries {
		if ctx.Err() != nil {
			break
		}
		seenIDs := make(map[string]struct{})
		err := s.fsIndex.SearchStream(ctx, FsIndexSearchOptions{
			Roots:    []string{summaries[i].Path},
			Kind:     "file",
			NoHidden: true,
			Ext:      AllMediaExtensions,
			Exclude:  skipDirExcludes,
			MaxDepth: maxScanDepth,
			Limit:    0,
		}, func(file FsIndexEntry) {
			kind := DetectMediaKind(file.Name)
			if kind == "" {
				return
			}
			id := MediaItemIDFor(kind, file.Path)
			if _, dup := seenIDs[id]; dup {
				return
			}
			seenIDs[id] = struct{}{}
			switch kind {
			case KindVideos:
				summaries[i].Counts.Videos++
			case KindPhotos:
				summaries[i].Counts.Photos++
			case KindMusic:
				summaries[i].Counts.Audio++
			}
			summaries[i].TotalSize += file.Size
		})
		if err != nil {
			return MediaFoldersResponse{}, err
		}
	}

	return MediaFoldersResponse{Folders: summaries, LastScannedAt: st.UpdatedAtMs}, nil
}

func (s *Service) ListMediaDirectories(ctx context.Context, query MediaDirectoriesQuery) (MediaDirectoriesResponse, error) {
	allFolders, err := s.store.ListFolders()
	if err != nil {
		return MediaDirectoriesResponse{}, err
	}
	var activeFolders []MediaFolder
	if query.FolderID != "" {
		for _, f := range allFolders {
			if f.ID == query.FolderID {
				activeFolders = append(activeFolders, f)
			}
		}
		if len(activeFolders) == 0 {
			return MediaDirectoriesResponse{}, httpx.NotFound("媒体目录不存在")
		}
	} else {
		activeFolders = allFolders
	}

	var normalizedParentPath string
	if query.ParentPath != "" {
		normalizedParentPath = normalizeMediaPath(query.ParentPath)
		inside := false
		for _, f := range activeFolders {
			if isPathInsideRoot(normalizedParentPath, f.Path) {
				inside = true
				break
			}
		}
		if !inside {
			return MediaDirectoriesResponse{}, httpx.BadRequest("指定目录不在已配置的媒体库目录内")
		}
	}

	if len(activeFolders) == 0 {
		return MediaDirectoriesResponse{IndexedAt: nil, Directories: []MediaDirectoryItem{}}, nil
	}

	status, err := s.fsIndex.Status(ctx)
	if err != nil {
		return MediaDirectoriesResponse{}, err
	}
	if !status.Ready {
		return MediaDirectoriesResponse{IndexedAt: nil, Directories: []MediaDirectoryItem{}}, nil
	}

	var targetKinds []MediaKind
	if query.Kind != "" && query.Kind != "all" {
		targetKinds = []MediaKind{MediaKind(query.Kind)}
	}
	extensions := ExtensionsForKinds(targetKinds)

	type dirAccum struct {
		MediaDirectoryItem
		coverMtimeMs int64
	}
	dirMap := make(map[string]*dirAccum)
	var ensureDir func(dirPath, folderRoot, folderID string) *dirAccum
	ensureDir = func(dirPath, folderRoot, folderID string) *dirAccum {
		norm := normalizeMediaPath(dirPath)
		if existing, ok := dirMap[norm]; ok {
			return existing
		}
		normRoot := normalizeMediaPath(folderRoot)
		isRoot := norm == normRoot
		var parent *string
		if !isRoot {
			p := normalizeMediaPath(filepath.Dir(norm))
			parent = &p
		}
		name := filepath.Base(norm)
		if name == "" || name == "." {
			name = norm
		}
		node := &dirAccum{
			MediaDirectoryItem: MediaDirectoryItem{
				Path:       norm,
				ParentPath: parent,
				FolderID:   folderID,
				Name:       name,
			},
			coverMtimeMs: -1,
		}
		dirMap[norm] = node
		if parent != nil && isPathInsideRoot(*parent, normRoot) {
			ensureDir(*parent, normRoot, folderID)
		}
		return node
	}

	type targetSpec struct {
		folderID   string
		folderRoot string
		searchRoot string
	}
	var searchTargets []targetSpec
	if normalizedParentPath != "" {
		for _, f := range activeFolders {
			if isPathInsideRoot(normalizedParentPath, f.Path) {
				searchTargets = append(searchTargets, targetSpec{
					folderID:   f.ID,
					folderRoot: normalizeMediaPath(f.Path),
					searchRoot: normalizedParentPath,
				})
			}
		}
	} else {
		for _, f := range activeFolders {
			nr := normalizeMediaPath(f.Path)
			searchTargets = append(searchTargets, targetSpec{
				folderID:   f.ID,
				folderRoot: nr,
				searchRoot: nr,
			})
		}
	}

	seenIDs := make(map[string]struct{})
	for _, target := range searchTargets {
		if ctx.Err() != nil {
			break
		}
		err := s.fsIndex.SearchStream(ctx, FsIndexSearchOptions{
			Roots:    []string{target.searchRoot},
			Kind:     "file",
			NoHidden: true,
			Ext:      extensions,
			Exclude:  skipDirExcludes,
			MaxDepth: maxScanDepth,
			Limit:    0,
		}, func(file FsIndexEntry) {
			kind := DetectMediaKind(file.Name)
			if kind == "" {
				return
			}
			if len(targetKinds) > 0 && targetKinds[0] != kind {
				return
			}
			id := MediaItemIDFor(kind, file.Path)
			if _, dup := seenIDs[id]; dup {
				return
			}
			seenIDs[id] = struct{}{}

			itemDir := normalizeMediaPath(filepath.Dir(file.Path))
			if !isPathInsideRoot(itemDir, target.folderRoot) {
				return
			}
			leaf := ensureDir(itemDir, target.folderRoot, target.folderID)
			leaf.DirectCount++

			cur := itemDir
			for {
				node := ensureDir(cur, target.folderRoot, target.folderID)
				node.TotalCount++
				node.TotalSize += file.Size
				if file.MtimeMs > node.coverMtimeMs {
					node.coverMtimeMs = file.MtimeMs
					idCopy := id
					node.CoverItemID = &idCopy
				}
				if node.ParentPath == nil {
					break
				}
				cur = *node.ParentPath
			}
		})
		if err != nil {
			return MediaDirectoriesResponse{}, err
		}
	}

	nodes := make([]MediaDirectoryItem, 0, len(dirMap))
	for _, n := range dirMap {
		if query.Flat {
			if n.DirectCount > 0 && (normalizedParentPath == "" || isPathInsideRoot(n.Path, normalizedParentPath)) {
				nodes = append(nodes, n.MediaDirectoryItem)
			}
		} else if normalizedParentPath != "" {
			if n.ParentPath != nil && *n.ParentPath == normalizedParentPath {
				nodes = append(nodes, n.MediaDirectoryItem)
			}
		} else {
			nodes = append(nodes, n.MediaDirectoryItem)
		}
	}
	sort.Slice(nodes, func(i, j int) bool {
		return nodes[i].Path < nodes[j].Path
	})

	return MediaDirectoriesResponse{
		IndexedAt:   status.UpdatedAtMs,
		Directories: nodes,
	}, nil
}

func attrInt(attrs map[string]any, keys ...string) *int {
	if attrs == nil {
		return nil
	}
	for _, key := range keys {
		raw, ok := attrs[key]
		if !ok || raw == nil {
			continue
		}
		switch v := raw.(type) {
		case float64:
			if !math.IsNaN(v) && !math.IsInf(v, 0) {
				n := int(v)
				return &n
			}
		case int:
			n := v
			return &n
		case int64:
			n := int(v)
			return &n
		case string:
			t := strings.TrimSpace(v)
			if t != "" {
				if f, err := strconv.ParseFloat(t, 64); err == nil && !math.IsNaN(f) && !math.IsInf(f, 0) {
					n := int(f)
					return &n
				}
			}
		}
	}
	return nil
}

func (s *Service) QueryMediaItems(ctx context.Context, body MediaItemsQueryBody) (MediaItemsQueryResponse, error) {
	allFolders, err := s.store.ListFolders()
	if err != nil {
		return MediaItemsQueryResponse{}, err
	}

	recursive := true
	if body.Recursive != nil {
		recursive = *body.Recursive
	}
	sortBy := body.SortBy
	if sortBy == "" {
		sortBy = "mtime"
	}
	sortOrder := body.SortOrder
	if sortOrder == "" {
		sortOrder = "desc"
	}

	var activeFolders []MediaFolder
	if len(body.FolderIDs) > 0 {
		idSet := make(map[string]struct{}, len(body.FolderIDs))
		for _, id := range body.FolderIDs {
			idSet[id] = struct{}{}
		}
		for _, f := range allFolders {
			if _, ok := idSet[f.ID]; ok {
				activeFolders = append(activeFolders, f)
			}
		}
	} else {
		activeFolders = allFolders
	}

	normalizedDirs := make([]string, 0, len(body.Dirs))
	for _, d := range body.Dirs {
		nd := normalizeMediaPath(d)
		inside := false
		for _, f := range allFolders {
			if isPathInsideRoot(nd, f.Path) {
				inside = true
				break
			}
		}
		if !inside {
			return MediaItemsQueryResponse{}, httpx.BadRequest("指定目录不在已配置的媒体库目录内")
		}
		normalizedDirs = append(normalizedDirs, nd)
	}

	defaultLimit := 0
	if body.Limit != nil {
		defaultLimit = *body.Limit
	}
	if len(activeFolders) == 0 {
		return MediaItemsQueryResponse{
			Items:         []MediaItem{},
			Total:         0,
			Offset:        body.Offset,
			Limit:         defaultLimit,
			HasMore:       false,
			LastScannedAt: nil,
		}, nil
	}

	status, err := s.fsIndex.Status(ctx)
	if err != nil {
		return MediaItemsQueryResponse{}, err
	}
	if !status.Ready {
		return MediaItemsQueryResponse{
			Items:         []MediaItem{},
			Total:         0,
			Offset:        body.Offset,
			Limit:         defaultLimit,
			HasMore:       false,
			LastScannedAt: nil,
		}, nil
	}

	type searchTarget struct {
		folderID   string
		folderRoot string
		searchRoot string
	}
	var searchTargets []searchTarget
	if len(normalizedDirs) > 0 {
		seenRoots := make(map[string]struct{})
		for _, dir := range normalizedDirs {
			if _, dup := seenRoots[dir]; dup {
				continue
			}
			var matched *MediaFolder
			for i := range activeFolders {
				if isPathInsideRoot(dir, activeFolders[i].Path) {
					matched = &activeFolders[i]
					break
				}
			}
			if matched == nil {
				continue
			}
			seenRoots[dir] = struct{}{}
			searchTargets = append(searchTargets, searchTarget{
				folderID:   matched.ID,
				folderRoot: normalizeMediaPath(matched.Path),
				searchRoot: dir,
			})
		}
	} else {
		for _, f := range activeFolders {
			nr := normalizeMediaPath(f.Path)
			searchTargets = append(searchTargets, searchTarget{
				folderID:   f.ID,
				folderRoot: nr,
				searchRoot: nr,
			})
		}
	}

	if len(searchTargets) == 0 {
		return MediaItemsQueryResponse{
			Items:         []MediaItem{},
			Total:         0,
			Offset:        body.Offset,
			Limit:         defaultLimit,
			HasMore:       false,
			LastScannedAt: status.UpdatedAtMs,
		}, nil
	}

	var kindFilter map[MediaKind]struct{}
	if len(body.Kinds) > 0 {
		kindFilter = make(map[MediaKind]struct{}, len(body.Kinds))
		for _, k := range body.Kinds {
			kindFilter[k] = struct{}{}
		}
	}
	extensions := ExtensionsForKinds(body.Kinds)
	favSet, err := s.store.ListFavoritePaths()
	if err != nil {
		return MediaItemsQueryResponse{}, err
	}
	keywordLower := strings.ToLower(strings.TrimSpace(body.Keyword))
	collected := make([]MediaItem, 0)
	seenIDs := make(map[string]struct{})

	maxDepth := 1
	if recursive {
		maxDepth = maxScanDepth
	}

	for _, target := range searchTargets {
		if ctx.Err() != nil {
			break
		}
		err := s.fsIndex.SearchStream(ctx, FsIndexSearchOptions{
			Roots:     []string{target.searchRoot},
			Kind:      "file",
			NoHidden:  true,
			Ext:       extensions,
			Exclude:   skipDirExcludes,
			MaxDepth:  maxDepth,
			Limit:     0,
			WithAttrs: body.WithAttrs,
		}, func(file FsIndexEntry) {
			kind := DetectMediaKind(file.Name)
			if kind == "" {
				return
			}
			if kindFilter != nil {
				if _, ok := kindFilter[kind]; !ok {
					return
				}
			}

			itemDir := normalizeMediaPath(filepath.Dir(file.Path))
			if !recursive && itemDir != target.searchRoot {
				return
			}

			if keywordLower != "" {
				relPath, err := filepath.Rel(target.folderRoot, file.Path)
				if err != nil {
					relPath = file.Path
				}
				if !strings.Contains(strings.ToLower(file.Name), keywordLower) &&
					!strings.Contains(strings.ToLower(relPath), keywordLower) {
					return
				}
			}

			_, isFav := favSet[normalizeMediaPath(file.Path)]
			if body.FavoriteOnly && !isFav {
				return
			}
			if body.ExcludeFavorites && isFav {
				return
			}

			id := MediaItemIDFor(kind, file.Path)
			if _, dup := seenIDs[id]; dup {
				return
			}
			seenIDs[id] = struct{}{}

			meta := s.store.GetMeta(file.Path, file.Size, file.MtimeMs)
			var w, h, dur *int
			if meta != nil {
				w, h, dur = meta.Width, meta.Height, meta.DurationSec
			}
			if w == nil {
				w = attrInt(file.Attrs, "width")
			}
			if h == nil {
				h = attrInt(file.Attrs, "height")
			}
			if dur == nil {
				dur = attrInt(file.Attrs, "durationSec", "duration_sec", "duration")
			}

			var attrsPtr *map[string]any
			if body.WithAttrs {
				merged := make(map[string]any)
				if meta != nil && meta.Probe != nil {
					merged["videoCodec"] = meta.Probe.VideoCodec
					merged["audioCodec"] = meta.Probe.AudioCodec
					merged["container"] = meta.Probe.Container
					merged["bitrate"] = meta.Probe.Bitrate
					merged["fps"] = meta.Probe.FPS
					merged["hasAudio"] = meta.Probe.HasAudio
				}
				if meta != nil && meta.Width != nil {
					merged["width"] = *meta.Width
				}
				if meta != nil && meta.Height != nil {
					merged["height"] = *meta.Height
				}
				if meta != nil && meta.DurationSec != nil {
					merged["durationSec"] = *meta.DurationSec
				}
				for k, v := range file.Attrs {
					merged[k] = v
				}
				attrsPtr = &merged
			}

			collected = append(collected, BuildMediaItem(BuildMediaItemInput{
				ID:          id,
				Kind:        kind,
				FolderID:    target.folderID,
				Path:        file.Path,
				Name:        file.Name,
				Size:        file.Size,
				MtimeMs:     file.MtimeMs,
				Width:       w,
				Height:      h,
				DurationSec: dur,
				Favorite:    isFav,
				Attrs:       attrsPtr,
			}))
		})
		if err != nil {
			return MediaItemsQueryResponse{}, err
		}
	}

	dirFactor := -1
	if sortOrder == "asc" {
		dirFactor = 1
	}

	if sortBy == "random" {
		seed := 0
		if body.RandomSeed != nil {
			seed = *body.RandomSeed
		}
		sort.Slice(collected, func(i, j int) bool {
			ha := deterministicHash(seed, collected[i].ID)
			hb := deterministicHash(seed, collected[j].ID)
			if ha != hb {
				if dirFactor > 0 {
					return ha < hb
				}
				return ha > hb
			}
			return collected[i].ID < collected[j].ID
		})
	} else {
		sort.Slice(collected, func(i, j int) bool {
			a, b := collected[i], collected[j]
			cmp := 0
			switch sortBy {
			case "mtime":
				if a.MtimeMs < b.MtimeMs {
					cmp = -dirFactor
				} else if a.MtimeMs > b.MtimeMs {
					cmp = dirFactor
				}
			case "name":
				cmp = compareNaturalFold(a.Name, b.Name) * dirFactor
			case "size":
				if a.Size < b.Size {
					cmp = -dirFactor
				} else if a.Size > b.Size {
					cmp = dirFactor
				}
			case "duration":
				if a.DurationSec == nil && b.DurationSec == nil {
					cmp = 0
				} else if a.DurationSec == nil {
					cmp = 1
				} else if b.DurationSec == nil {
					cmp = -1
				} else if *a.DurationSec < *b.DurationSec {
					cmp = -dirFactor
				} else if *a.DurationSec > *b.DurationSec {
					cmp = dirFactor
				}
			}
			if cmp != 0 {
				return cmp < 0
			}
			return a.Name < b.Name
		})
	}

	total := len(collected)
	var effectiveLimit *int
	if body.Limit != nil && *body.Limit > 0 {
		v := *body.Limit
		effectiveLimit = &v
	}

	start := body.Offset
	if start > total {
		start = total
	}
	var paged []MediaItem
	if effectiveLimit == nil {
		paged = collected[start:]
	} else {
		end := start + *effectiveLimit
		if end > total {
			end = total
		}
		paged = collected[start:end]
	}
	if paged == nil {
		paged = []MediaItem{}
	}

	respLimit := total
	hasMore := false
	if effectiveLimit != nil {
		respLimit = *effectiveLimit
		hasMore = body.Offset+len(paged) < total
	}

	return MediaItemsQueryResponse{
		Items:         paged,
		Total:         total,
		Offset:        body.Offset,
		Limit:         respLimit,
		HasMore:       hasMore,
		LastScannedAt: status.UpdatedAtMs,
	}, nil
}

func (s *Service) ListMediaTrashItems(ctx context.Context) (MediaTrashResponse, error) {
	trashDir := normalizeMediaPath(cli.ResolveTrashDir(""))
	status, err := s.fsIndex.Status(ctx)
	if err != nil {
		return MediaTrashResponse{}, err
	}
	if !status.Ready {
		msg := "文件索引尚未就绪，请先在「文件索引」中建立索引"
		return MediaTrashResponse{
			TrashDir:      trashDir,
			Items:         make([]MediaItem, 0),
			LastScannedAt: nil,
			Readable:      false,
			Error:         &msg,
		}, nil
	}
	for _, entry := range status.SkippedPaths {
		if normalizeMediaPath(entry.Path) == trashDir {
			msg := "文件索引无权读取系统废纸篓，请在系统设置「隐私与安全性 → 完全磁盘访问权限」中为 freewind-fs-index 授权后刷新"
			return MediaTrashResponse{
				TrashDir:      trashDir,
				Items:         make([]MediaItem, 0),
				LastScannedAt: status.UpdatedAtMs,
				Readable:      false,
				Error:         &msg,
			}, nil
		}
	}

	items := make([]MediaItem, 0)
	seenIDs := make(map[string]struct{})
	err = s.fsIndex.SearchStream(ctx, FsIndexSearchOptions{
		Roots:    []string{trashDir},
		Kind:     "file",
		NoHidden: false,
		Ext:      AllMediaExtensions,
		Exclude:  trashSkipDirExcludes,
		MaxDepth: maxScanDepth,
		Limit:    0,
	}, func(file FsIndexEntry) {
		kind := DetectMediaKind(file.Name)
		if kind == "" {
			return
		}
		id := MediaItemIDFor(kind, file.Path)
		if _, dup := seenIDs[id]; dup {
			return
		}
		seenIDs[id] = struct{}{}
		meta := s.store.GetMeta(file.Path, file.Size, file.MtimeMs)
		var w, h, dur *int
		if meta != nil {
			w, h, dur = meta.Width, meta.Height, meta.DurationSec
		}
		items = append(items, BuildMediaItem(BuildMediaItemInput{
			ID:          id,
			Kind:        kind,
			FolderID:    MediaTrashFolderID,
			Path:        file.Path,
			Name:        file.Name,
			Size:        file.Size,
			MtimeMs:     file.MtimeMs,
			Width:       w,
			Height:      h,
			DurationSec: dur,
		}))
	})
	if err != nil {
		return MediaTrashResponse{}, err
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].MtimeMs != items[j].MtimeMs {
			return items[i].MtimeMs > items[j].MtimeMs
		}
		return items[i].Name < items[j].Name
	})

	return MediaTrashResponse{
		TrashDir:      trashDir,
		Items:         items,
		LastScannedAt: status.UpdatedAtMs,
		Readable:      true,
		Error:         nil,
	}, nil
}

func (s *Service) GetMediaItemDetail(ctx context.Context, itemID string, probe bool) (MediaItemDetailResponse, error) {
	decoded := DecodeMediaItemPath(itemID)
	if decoded == "" {
		return MediaItemDetailResponse{}, httpx.NotFound("媒体文件不存在")
	}
	normalizedPath := normalizeMediaPath(decoded)
	folders, err := s.store.ListFolders()
	if err != nil {
		return MediaItemDetailResponse{}, err
	}
	effectiveFolderID := ""
	for i := range folders {
		if isPathInsideRoot(normalizedPath, folders[i].Path) {
			effectiveFolderID = folders[i].ID
			break
		}
	}
	if effectiveFolderID == "" {
		trashDir := normalizeMediaPath(cli.ResolveTrashDir(""))
		if isPathInsideRoot(normalizedPath, trashDir) {
			effectiveFolderID = MediaTrashFolderID
		}
	}
	if effectiveFolderID == "" {
		return MediaItemDetailResponse{}, httpx.NotFound("媒体文件不存在")
	}
	st, err := os.Stat(normalizedPath)
	if err != nil || !st.Mode().IsRegular() {
		return MediaItemDetailResponse{}, httpx.NotFound("媒体文件不存在")
	}

	name := filepath.Base(normalizedPath)
	kind := DetectMediaKind(name)
	if kind == "" {
		return MediaItemDetailResponse{}, httpx.NotFound("媒体文件不存在")
	}

	mtimeMs := st.ModTime().UnixMilli()
	cached := s.store.GetMeta(normalizedPath, st.Size(), mtimeMs)
	var width, height, durationSec *int
	var probeInfo *MediaProbeInfo
	if cached != nil {
		width = cached.Width
		height = cached.Height
		durationSec = cached.DurationSec
		probeInfo = cached.Probe
	}

	if probe && probeInfo == nil && (kind == KindVideos || kind == KindMusic) {
		if probed := probeDetailedMedia(ctx, normalizedPath); probed != nil {
			if probed.Width != nil {
				width = probed.Width
			}
			if probed.Height != nil {
				height = probed.Height
			}
			if probed.DurationSec != nil {
				durationSec = probed.DurationSec
			}
			p := probed.Probe
			probeInfo = &p
			_ = s.store.UpsertMetaBatch([]MediaMetaUpsertInput{{
				Path:         normalizedPath,
				Size:         st.Size(),
				MtimeMs:      mtimeMs,
				Width:        width,
				Height:       height,
				DurationSec:  durationSec,
				DetailProbed: true,
				Probe:        probeInfo,
			}})
		}
	}

	isFav, _ := s.store.IsFavorite(normalizedPath)
	item := BuildMediaItem(BuildMediaItemInput{
		ID:          MediaItemIDFor(kind, normalizedPath),
		Kind:        kind,
		FolderID:    effectiveFolderID,
		Path:        normalizedPath,
		Name:        name,
		Size:        st.Size(),
		MtimeMs:     mtimeMs,
		Width:       width,
		Height:      height,
		DurationSec: durationSec,
		Favorite:    isFav,
	})
	return MediaItemDetailResponse{Item: item, Probe: probeInfo}, nil
}
