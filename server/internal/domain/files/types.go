package files

// FileEntry matches FileEntrySchema.
type FileEntry struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	Kind     string `json:"kind"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"`
}

// DirectoryResponse matches DirectoryResponseSchema.
type DirectoryResponse struct {
	Path    string      `json:"path"`
	Entries []FileEntry `json:"entries"`
}

// FileContentResponse matches FileContentResponseSchema.
type FileContentResponse struct {
	Path     string `json:"path"`
	Content  string `json:"content"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"`
}

// FileBatchFailure matches FileBatchFailureSchema.
type FileBatchFailure struct {
	Path    string `json:"path"`
	Message string `json:"message"`
}

// FileBatchPartial matches FileBatchPartialSchema.
type FileBatchPartial struct {
	Path        string `json:"path"`
	Destination string `json:"destination,omitempty"`
	Message     string `json:"message"`
}

// TrashedEntry records where a recycled item was moved in trash.
type TrashedEntry struct {
	SourcePath string `json:"sourcePath"`
	TrashPath  string `json:"trashPath"`
}

// RestoreEntriesBody matches RestoreEntriesBodySchema.
type RestoreEntriesBody struct {
	Entries []TrashedEntry `json:"entries"`
}

// FileBatchResult matches FileBatchResultSchema.
type FileBatchResult struct {
	Completed []string           `json:"completed"`
	Failed    []FileBatchFailure `json:"failed"`
	Partial   []FileBatchPartial `json:"partial,omitempty"`
	Skipped   []string           `json:"skipped"`
	Bytes     *int64             `json:"bytes"`
	Trashed   []TrashedEntry     `json:"trashed,omitempty"`
}

// TransferManifestFile matches TransferManifestFileSchema.
type TransferManifestFile struct {
	SourcePath   string `json:"sourcePath"`
	RelativePath string `json:"relativePath"`
	Size         int64  `json:"size"`
	Modified     int64  `json:"modified"`
}

// TransferManifestRoot matches TransferManifestRootSchema.
type TransferManifestRoot struct {
	SourcePath string                 `json:"sourcePath"`
	Name       string                 `json:"name"`
	Kind       string                 `json:"kind"`
	Dirs       []string               `json:"dirs"`
	Files      []TransferManifestFile `json:"files"`
}

// TransferManifestResponse matches TransferManifestResponseSchema.
type TransferManifestResponse struct {
	Roots      []TransferManifestRoot `json:"roots"`
	TotalFiles int                    `json:"totalFiles"`
	TotalBytes int64                  `json:"totalBytes"`
}

// UploadResponse matches UploadResponseSchema.
type UploadResponse struct {
	Message string    `json:"message"`
	File    FileEntry `json:"file"`
}

// FileSearchMatch matches FileSearchMatchSchema.
type FileSearchMatch struct {
	Path       string  `json:"path"`
	Name       string  `json:"name"`
	Kind       string  `json:"kind"`
	Size       int64   `json:"size"`
	Modified   int64   `json:"modified"`
	Source     string  `json:"source"`
	Snippet    *string `json:"snippet"`
	LineNumber *int    `json:"lineNumber"`
}

// FileSearchResponse matches FileSearchResponseSchema.
type FileSearchResponse struct {
	Root         string            `json:"root"`
	Query        string            `json:"query"`
	Matches      []FileSearchMatch `json:"matches"`
	ScannedFiles int64             `json:"scannedFiles"`
	Truncated    bool              `json:"truncated"`
	Engine       string            `json:"engine,omitempty"`
	IndexedAt    *int64            `json:"indexedAt,omitempty"`
	Debug        map[string]any    `json:"debug,omitempty"`
}

// CrossHostTransferBody matches CrossHostTransferBodySchema.
type CrossHostTransferBody struct {
	Mode           string   `json:"mode"`
	SourceHostID   string   `json:"sourceHostId"`
	DestHostID     string   `json:"destHostId"`
	Paths          []string `json:"paths"`
	DestPath       string   `json:"destPath"`
	ConflictPolicy string   `json:"conflictPolicy"`
}

// RemoteHostInfo describes a remote host endpoint for cross-host transfers.
type RemoteHostInfo struct {
	ID   string
	Name string
	Host string
	Port int
}

// OperationProgress is reported during long-running file operations.
type OperationProgress struct {
	Done          int64
	Total         *int64
	BytesDone     int64
	BytesTotal    *int64
	Stage         string
	CurrentTarget string
}

// PreviewFileInfo holds resolved metadata for inline file preview.
type PreviewFileInfo struct {
	ResolvedPath string
	Size         int64
	Name         string
	Mime         string
}
