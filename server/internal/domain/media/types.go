package media

import (
	"net/url"
	"path/filepath"
	"strings"
)

// MediaKind represents a supported media category: photos, videos, or music.
type MediaKind string

const (
	KindPhotos         MediaKind = "photos"
	KindVideos         MediaKind = "videos"
	KindMusic          MediaKind = "music"
	MediaTrashFolderID           = "__trash__"
)

var (
	PhotoExtensions = []string{
		"jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "avif",
		"bmp", "tiff", "tif", "svg",
	}
	VideoExtensions = []string{
		"mp4", "mov", "m4v", "webm", "mkv", "avi", "flv", "ts",
	}
	MusicExtensions = []string{
		"mp3", "flac", "wav", "m4a", "aac", "ogg", "opus", "aiff", "alac",
	}
	AllMediaExtensions []string
	extToKind          map[string]MediaKind
)

func init() {
	extToKind = make(map[string]MediaKind, len(PhotoExtensions)+len(VideoExtensions)+len(MusicExtensions))
	seen := make(map[string]struct{})
	add := func(kind MediaKind, exts []string) {
		for _, ext := range exts {
			extToKind[ext] = kind
			if _, ok := seen[ext]; !ok {
				seen[ext] = struct{}{}
				AllMediaExtensions = append(AllMediaExtensions, ext)
			}
		}
	}
	add(KindPhotos, PhotoExtensions)
	add(KindVideos, VideoExtensions)
	add(KindMusic, MusicExtensions)
}

// IsValidMediaKind reports whether k is one of photos, videos, or music.
func IsValidMediaKind(k MediaKind) bool {
	return k == KindPhotos || k == KindVideos || k == KindMusic
}

// DetectMediaKind returns the MediaKind for a filename based on its extension,
// or "" if the filename is not a supported media file.
func DetectMediaKind(filename string) MediaKind {
	dot := strings.LastIndexByte(filename, '.')
	if dot <= 0 {
		return ""
	}
	ext := strings.ToLower(filename[dot+1:])
	return extToKind[ext]
}

// ExtensionsForKinds returns the deduplicated extension list for the given kinds.
func ExtensionsForKinds(kinds []MediaKind) []string {
	if len(kinds) == 0 {
		out := make([]string, len(AllMediaExtensions))
		copy(out, AllMediaExtensions)
		return out
	}
	seen := make(map[string]struct{})
	var out []string
	appendExts := func(exts []string) {
		for _, e := range exts {
			if _, ok := seen[e]; !ok {
				seen[e] = struct{}{}
				out = append(out, e)
			}
		}
	}
	for _, k := range kinds {
		switch k {
		case KindPhotos:
			appendExts(PhotoExtensions)
		case KindVideos:
			appendExts(VideoExtensions)
		case KindMusic:
			appendExts(MusicExtensions)
		}
	}
	return out
}

// encodeURIComponent matches JavaScript's encodeURIComponent.
func encodeURIComponent(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	const hex = "0123456789ABCDEF"
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'A' && c <= 'Z') ||
			(c >= 'a' && c <= 'z') ||
			(c >= '0' && c <= '9') ||
			c == '-' || c == '_' || c == '.' || c == '!' || c == '~' || c == '*' || c == '\'' || c == '(' || c == ')' {
			b.WriteByte(c)
		} else {
			b.WriteByte('%')
			b.WriteByte(hex[c>>4])
			b.WriteByte(hex[c&0x0F])
		}
	}
	return b.String()
}

// --- API schemas ---

type MediaFolder struct {
	ID        string `json:"id"`
	Path      string `json:"path"`
	Label     string `json:"label"`
	CreatedAt int64  `json:"createdAt"`
}

type MediaFolderCounts struct {
	Videos int `json:"videos"`
	Photos int `json:"photos"`
	Audio  int `json:"audio"`
}

type MediaFolderSummary struct {
	MediaFolder
	Counts    MediaFolderCounts `json:"counts"`
	TotalSize int64             `json:"totalSize"`
}

type MediaFoldersResponse struct {
	Folders       []MediaFolderSummary `json:"folders"`
	LastScannedAt *int64               `json:"lastScannedAt"`
}

type MediaCapabilitiesFlags struct {
	RangeStream bool `json:"rangeStream"`
	ThumbResize bool `json:"thumbResize"`
	FFprobe     bool `json:"ffprobe"`
}

type MediaCapabilitiesResponse struct {
	APIVersion    int                    `json:"apiVersion"`
	HostName      string                 `json:"hostName"`
	FsIndexReady  bool                   `json:"fsIndexReady"`
	LastScannedAt *int64                 `json:"lastScannedAt"`
	FolderCount   int                    `json:"folderCount"`
	Capabilities  MediaCapabilitiesFlags `json:"capabilities"`
}

type MediaItem struct {
	ID          string          `json:"id"`
	Kind        MediaKind       `json:"kind"`
	FolderID    string          `json:"folderId"`
	Path        string          `json:"path"`
	DirPath     string          `json:"dirPath"`
	Name        string          `json:"name"`
	Ext         string          `json:"ext"`
	Size        int64           `json:"size"`
	MtimeMs     int64           `json:"mtimeMs"`
	Width       *int            `json:"width"`
	Height      *int            `json:"height"`
	DurationSec *int            `json:"durationSec"`
	StreamPath  string          `json:"streamPath"`
	ThumbPath   string          `json:"thumbPath"`
	Favorite    bool            `json:"favorite"`
	Attrs       *map[string]any `json:"attrs,omitempty"`
}

type MediaDirectoryItem struct {
	Path        string  `json:"path"`
	ParentPath  *string `json:"parentPath"`
	FolderID    string  `json:"folderId"`
	Name        string  `json:"name"`
	DirectCount int     `json:"directCount"`
	TotalCount  int     `json:"totalCount"`
	TotalSize   int64   `json:"totalSize"`
	CoverItemID *string `json:"coverItemId"`
}

type MediaDirectoriesResponse struct {
	IndexedAt   *int64               `json:"indexedAt"`
	Directories []MediaDirectoryItem `json:"directories"`
}

type MediaDirectoriesQuery struct {
	FolderID   string
	ParentPath string
	Kind       string // "all" | "photos" | "videos" | "music"
	Flat       bool
}

type MediaItemsQueryBody struct {
	Kinds            []MediaKind `json:"kinds,omitempty"`
	FolderIDs        []string    `json:"folderIds,omitempty"`
	Dirs             []string    `json:"dirs,omitempty"`
	Recursive        *bool       `json:"recursive,omitempty"`
	Keyword          string      `json:"keyword,omitempty"`
	SortBy           string      `json:"sortBy,omitempty"`
	SortOrder        string      `json:"sortOrder,omitempty"`
	RandomSeed       *int        `json:"randomSeed,omitempty"`
	Offset           int         `json:"offset,omitempty"`
	Limit            *int        `json:"limit,omitempty"`
	WithAttrs        bool        `json:"withAttrs,omitempty"`
	FavoriteOnly     bool        `json:"favoriteOnly,omitempty"`
	ExcludeFavorites bool        `json:"excludeFavorites,omitempty"`
}

type SetMediaFavoritesBody struct {
	IDs      []string `json:"ids"`
	Favorite bool     `json:"favorite"`
}

type SetMediaFavoritesResponse struct {
	UpdatedIDs []string `json:"updatedIds"`
	Favorite   bool     `json:"favorite"`
}

type MediaItemsQueryResponse struct {
	Items         []MediaItem `json:"items"`
	Total         int         `json:"total"`
	Offset        int         `json:"offset"`
	Limit         int         `json:"limit"`
	HasMore       bool        `json:"hasMore"`
	LastScannedAt *int64      `json:"lastScannedAt"`
}

type MediaProbeInfo struct {
	VideoCodec *string  `json:"videoCodec"`
	AudioCodec *string  `json:"audioCodec"`
	Container  *string  `json:"container"`
	Bitrate    *int64   `json:"bitrate"`
	FPS        *float64 `json:"fps"`
	HasAudio   bool     `json:"hasAudio"`
}

type MediaItemDetailResponse struct {
	Item  MediaItem       `json:"item"`
	Probe *MediaProbeInfo `json:"probe"`
}

type MediaLibraryResponse struct {
	Folders       []MediaFolder `json:"folders"`
	Items         []MediaItem   `json:"items"`
	LastScannedAt *int64        `json:"lastScannedAt"`
}

type MediaTrashResponse struct {
	TrashDir      string      `json:"trashDir"`
	Items         []MediaItem `json:"items"`
	LastScannedAt *int64      `json:"lastScannedAt"`
	Readable      bool        `json:"readable"`
	Error         *string     `json:"error,omitempty"`
}

type AddMediaFolderBody struct {
	Path  string `json:"path"`
	Label string `json:"label,omitempty"`
}

type MediaScanBody struct {
	DirPath    string `json:"dirPath,omitempty"`
	ForceProbe bool   `json:"forceProbe,omitempty"`
}

type MediaScanCounts struct {
	Photos int `json:"photos"`
	Videos int `json:"videos"`
	Music  int `json:"music"`
}

type MediaScanResponse struct {
	ScannedCount int             `json:"scannedCount"`
	FolderCount  int             `json:"folderCount"`
	Counts       MediaScanCounts `json:"counts"`
	ScannedAt    int64           `json:"scannedAt"`
	Items        []MediaItem     `json:"items"`
}

type MediaScanProgress struct {
	Stage        string          `json:"stage"`
	ScannedCount int             `json:"scannedCount"`
	ProbedCount  int             `json:"probedCount"`
	ProbeTotal   int             `json:"probeTotal"`
	CurrentPath  *string         `json:"currentPath,omitempty"`
	Counts       MediaScanCounts `json:"counts"`
}

type DeleteMediaItemsBody struct {
	IDs       []string `json:"ids"`
	Permanent bool     `json:"permanent"`
}

type DeleteMediaItemFailure struct {
	ID     string `json:"id"`
	Reason string `json:"reason"`
}

type MediaTrashedEntry struct {
	SourcePath string `json:"sourcePath"`
	TrashPath  string `json:"trashPath"`
}

type DeleteMediaItemsResponse struct {
	DeletedIDs []string                 `json:"deletedIds"`
	Failed     []DeleteMediaItemFailure `json:"failed"`
	Message    string                   `json:"message"`
	Trashed    []MediaTrashedEntry      `json:"trashed,omitempty"`
}

type DeleteMediaDirectoryBody struct {
	DirPath   string `json:"dirPath"`
	Permanent bool   `json:"permanent"`
}

type DeleteMediaDirectoryResponse struct {
	DeletedDirPath   string `json:"deletedDirPath"`
	RemovedItemCount int    `json:"removedItemCount"`
	Message          string `json:"message"`
	TrashPath        string `json:"trashPath,omitempty"`
}

type MediaDiscoverDir struct {
	Path         string  `json:"path"`
	ParentPath   *string `json:"parentPath"`
	Name         string  `json:"name"`
	DirectCount  int     `json:"directCount"`
	TotalCount   int     `json:"totalCount"`
	DirectSize   int64   `json:"directSize"`
	TotalSize    int64   `json:"totalSize"`
	AlreadyAdded bool    `json:"alreadyAdded"`
}

type MediaDiscoverResponse struct {
	RootPath   string             `json:"rootPath"`
	TotalFiles int                `json:"totalFiles"`
	TotalDirs  int                `json:"totalDirs"`
	Truncated  bool               `json:"truncated"`
	IndexedAt  *int64             `json:"indexedAt"`
	Dirs       []MediaDiscoverDir `json:"dirs"`
}

type MediaDiscoverProgress struct {
	Stage        string `json:"stage"`
	ScannedNodes int64  `json:"scannedNodes"`
	TotalNodes   int64  `json:"totalNodes"`
	MatchedFiles int    `json:"matchedFiles"`
	Percent      int    `json:"percent"`
}

type MediaVideoSamplesBody struct {
	DirPath   string `json:"dirPath"`
	Count     *int   `json:"count,omitempty"`
	MaxWidth  *int   `json:"maxWidth,omitempty"`
	Jobs      *int   `json:"jobs,omitempty"`
	Overwrite bool   `json:"overwrite,omitempty"`
}

type MediaVideoSamplesErrorItem struct {
	VideoPath string `json:"videoPath"`
	Message   string `json:"message"`
}

type MediaVideoSamplesResult struct {
	DirPath       string                       `json:"dirPath"`
	TotalVideos   int                          `json:"totalVideos"`
	OkVideos      int                          `json:"okVideos"`
	FailVideos    int                          `json:"failVideos"`
	MovedVideos   int                          `json:"movedVideos"`
	CreatedImages int                          `json:"createdImages"`
	SkippedImages int                          `json:"skippedImages"`
	FailedImages  int                          `json:"failedImages"`
	Errors        []MediaVideoSamplesErrorItem `json:"errors"`
	Message       string                       `json:"message"`
}

// BuildMediaItemPaths constructs the streamPath and thumbPath for a media item ID.
func BuildMediaItemPaths(id string) (streamPath, thumbPath string) {
	encoded := url.PathEscape(id)
	return "/api/media/stream/" + encoded, "/api/media/thumb/" + encoded
}

// BuildMediaItemInput holds fields for constructing a MediaItem.
type BuildMediaItemInput struct {
	ID          string
	Kind        MediaKind
	FolderID    string
	Path        string
	Name        string
	Size        int64
	MtimeMs     int64
	Width       *int
	Height      *int
	DurationSec *int
	Favorite    bool
	Attrs       *map[string]any
}

// BuildMediaItem constructs a MediaItem with derived dirPath, ext, streamPath, and thumbPath.
func BuildMediaItem(in BuildMediaItemInput) MediaItem {
	streamPath, thumbPath := BuildMediaItemPaths(in.ID)
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(in.Name), "."))
	return MediaItem{
		ID:          in.ID,
		Kind:        in.Kind,
		FolderID:    in.FolderID,
		Path:        in.Path,
		DirPath:     filepath.Dir(in.Path),
		Name:        in.Name,
		Ext:         ext,
		Size:        in.Size,
		MtimeMs:     in.MtimeMs,
		Width:       in.Width,
		Height:      in.Height,
		DurationSec: in.DurationSec,
		StreamPath:  streamPath,
		ThumbPath:   thumbPath,
		Favorite:    in.Favorite,
		Attrs:       in.Attrs,
	}
}
