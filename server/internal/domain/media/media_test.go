package media

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"hostdeck/server/internal/config"
)

func TestStoreLegacyMigrationAndMetaCache(t *testing.T) {
	dir := t.TempDir()
	settingsDB := filepath.Join(dir, "settings.sqlite3")
	cacheDB := filepath.Join(dir, "cache.sqlite3")

	st, err := NewStore(settingsDB, cacheDB)
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	defer st.Close()

	// Insert legacy kind rows directly and re-open to verify migration.
	_, err = st.settingsDB.Exec(`
		INSERT INTO media_folder (id, kind, path, label, created_at) VALUES
		('leg-1', 'photos', '/tmp/a', 'A', 100),
		('leg-2', 'videos', '/tmp/a', 'A-dup', 200),
		('leg-3', 'music',  '/tmp/b', 'B', 300)
	`)
	if err != nil {
		t.Fatalf("insert legacy: %v", err)
	}
	if err := st.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}

	st, err = NewStore(settingsDB, cacheDB)
	if err != nil {
		t.Fatalf("reopen NewStore: %v", err)
	}
	defer st.Close()

	folders, err := st.ListFolders()
	if err != nil {
		t.Fatalf("ListFolders: %v", err)
	}
	if len(folders) != 2 || folders[0].Path != "/tmp/a" || folders[1].Path != "/tmp/b" {
		t.Fatalf("unexpected migrated folders: %+v", folders)
	}

	// Test media_meta upsert preserving detail_probed when fingerprint unchanged.
	w, h, dur := 1920, 1080, 60
	vc := "h264"
	if err := st.UpsertMetaBatch([]MediaMetaUpsertInput{{
		Path:         "/tmp/a/video.mp4",
		Size:         1024,
		MtimeMs:      1000,
		Width:        &w,
		Height:       &h,
		DurationSec:  &dur,
		DetailProbed: true,
		Probe:        &MediaProbeInfo{VideoCodec: &vc, HasAudio: true},
	}}); err != nil {
		t.Fatalf("UpsertMetaBatch detail: %v", err)
	}

	// Basic upsert with same fingerprint should preserve detail_probed & probe.
	if err := st.UpsertMetaBatch([]MediaMetaUpsertInput{{
		Path:        "/tmp/a/video.mp4",
		Size:        1024,
		MtimeMs:     1000,
		Width:       &w,
		Height:      &h,
		DurationSec: &dur,
	}}); err != nil {
		t.Fatalf("UpsertMetaBatch basic: %v", err)
	}
	rec := st.GetMeta("/tmp/a/video.mp4", 1024, 1000)
	if rec == nil || !rec.DetailProbed || rec.Probe == nil || rec.Probe.VideoCodec == nil || *rec.Probe.VideoCodec != "h264" {
		t.Fatalf("expected preserved probe, got %+v", rec)
	}

	// Stale fingerprint returns nil.
	if stale := st.GetMeta("/tmp/a/video.mp4", 2048, 1000); stale != nil {
		t.Fatalf("expected nil for stale fingerprint, got %+v", stale)
	}

	// Prefix delete removes record.
	if err := st.DeleteMetaByPrefix("/tmp/a"); err != nil {
		t.Fatalf("DeleteMetaByPrefix: %v", err)
	}
	if gone := st.GetMeta("/tmp/a/video.mp4", 1024, 1000); gone != nil {
		t.Fatalf("expected deleted meta, got %+v", gone)
	}
}

func TestHTTPFoldersUploadStreamAndDelete(t *testing.T) {
	root := t.TempDir()
	mediaDir := filepath.Join(root, "library")
	if err := os.MkdirAll(mediaDir, 0o755); err != nil {
		t.Fatal(err)
	}
	trashDir := filepath.Join(root, "trash")
	t.Setenv("HOSTDECK_TRASH_DIR", trashDir)

	cfg := &config.Config{
		DataDir:              filepath.Join(root, "data"),
		SettingsDatabaseFile: filepath.Join(root, "data", "settings.sqlite3"),
		CacheDatabaseFile:    filepath.Join(root, "data", "cache.sqlite3"),
	}
	svc, err := NewService(cfg, nil)
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	defer svc.Close()

	mux := http.NewServeMux()
	svc.RegisterRoutes(mux)

	// 1. Add folder
	addBody, _ := json.Marshal(AddMediaFolderBody{Path: mediaDir, Label: "TestLib"})
	req := httptest.NewRequest(http.MethodPost, "/api/media/folders", bytes.NewReader(addBody))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("add folder status=%d body=%s", rec.Code, rec.Body.String())
	}
	var folder MediaFolder
	if err := json.Unmarshal(rec.Body.Bytes(), &folder); err != nil {
		t.Fatalf("decode folder: %v", err)
	}

	// 2. Upload file
	content := []byte("0123456789abcdef")
	upReq := httptest.NewRequest(http.MethodPost, "/api/media/upload?folderId="+folder.ID+"&fileName=clip.mp4", bytes.NewReader(content))
	upRec := httptest.NewRecorder()
	mux.ServeHTTP(upRec, upReq)
	if upRec.Code != http.StatusCreated {
		t.Fatalf("upload status=%d body=%s", upRec.Code, upRec.Body.String())
	}
	var uploaded MediaItem
	if err := json.Unmarshal(upRec.Body.Bytes(), &uploaded); err != nil {
		t.Fatalf("decode uploaded: %v", err)
	}
	if uploaded.Kind != KindVideos || uploaded.Size != int64(len(content)) {
		t.Fatalf("unexpected uploaded item: %+v", uploaded)
	}

	// 3. Range stream (206)
	stReq := httptest.NewRequest(http.MethodGet, uploaded.StreamPath, nil)
	stReq.Header.Set("Range", "bytes=2-5")
	stRec := httptest.NewRecorder()
	mux.ServeHTTP(stRec, stReq)
	if stRec.Code != http.StatusPartialContent || stRec.Body.String() != "2345" {
		t.Fatalf("range status=%d body=%q", stRec.Code, stRec.Body.String())
	}
	if cr := stRec.Header().Get("Content-Range"); cr != "bytes 2-5/16" {
		t.Fatalf("unexpected Content-Range: %q", cr)
	}

	// 4. HEAD request on stream
	headReq := httptest.NewRequest(http.MethodHead, uploaded.StreamPath, nil)
	headRec := httptest.NewRecorder()
	mux.ServeHTTP(headRec, headReq)
	if headRec.Code != http.StatusOK || headRec.Body.Len() != 0 || headRec.Header().Get("Content-Length") != "16" {
		t.Fatalf("HEAD status=%d len=%d cl=%s", headRec.Code, headRec.Body.Len(), headRec.Header().Get("Content-Length"))
	}

	// 5. Get item detail
	detReq := httptest.NewRequest(http.MethodGet, "/api/media/items/"+uploaded.ID, nil)
	detRec := httptest.NewRecorder()
	mux.ServeHTTP(detRec, detReq)
	if detRec.Code != http.StatusOK {
		t.Fatalf("detail status=%d body=%s", detRec.Code, detRec.Body.String())
	}

	// 6. Delete root directory must be forbidden (403)
	delRootBody, _ := json.Marshal(DeleteMediaDirectoryBody{DirPath: folder.Path})
	delRootReq := httptest.NewRequest(http.MethodPost, "/api/media/directories/delete", bytes.NewReader(delRootBody))
	delRootRec := httptest.NewRecorder()
	mux.ServeHTTP(delRootRec, delRootReq)
	if delRootRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 deleting root dir, got %d: %s", delRootRec.Code, delRootRec.Body.String())
	}

	// 7. Delete item to trash (also patches fake fs-index binary if configured)
	logFile := filepath.Join(root, "fsindex-patch.log")
	fakeBin := filepath.Join(root, "freewind-fs-index")
	script := "#!/bin/sh\nif [ \"$1\" = \"patch\" ]; then\n  cat >> \"" + logFile + "\"\n  echo '{\"applied\":1}'\n  exit 0\nfi\necho '{\"ready\":false}'\n"
	if err := os.WriteFile(fakeBin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	svc.fsIndex.Bin = fakeBin

	delItemBody, _ := json.Marshal(DeleteMediaItemsBody{IDs: []string{uploaded.ID}})
	delItemReq := httptest.NewRequest(http.MethodPost, "/api/media/items/delete", bytes.NewReader(delItemBody))
	delItemRec := httptest.NewRecorder()
	mux.ServeHTTP(delItemRec, delItemReq)
	if delItemRec.Code != http.StatusOK {
		t.Fatalf("delete item status=%d body=%s", delItemRec.Code, delItemRec.Body.String())
	}
	var delRes DeleteMediaItemsResponse
	if err := json.Unmarshal(delItemRec.Body.Bytes(), &delRes); err != nil {
		t.Fatalf("decode delete item: %v", err)
	}
	if len(delRes.DeletedIDs) != 1 || len(delRes.Failed) != 0 {
		t.Fatalf("unexpected delete response: %+v", delRes)
	}
	patchRaw, err := os.ReadFile(logFile)
	if err != nil {
		t.Fatalf("expected fs-index patch call: %v", err)
	}
	var patchOps []FsIndexPatchOp
	if err := json.Unmarshal(patchRaw, &patchOps); err != nil || len(patchOps) != 1 || patchOps[0].Op != "delete" {
		t.Fatalf("unexpected patch ops: %s (err=%v)", string(patchRaw), err)
	}

	// 8. Delete subdirectory to trash also patches fs-index
	subDir := filepath.Join(mediaDir, "sub")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(subDir, "a.jpg"), []byte("jpg"), 0o644); err != nil {
		t.Fatal(err)
	}
	_ = os.Remove(logFile)
	delSubBody, _ := json.Marshal(DeleteMediaDirectoryBody{DirPath: subDir})
	delSubReq := httptest.NewRequest(http.MethodPost, "/api/media/directories/delete", bytes.NewReader(delSubBody))
	delSubRec := httptest.NewRecorder()
	mux.ServeHTTP(delSubRec, delSubReq)
	if delSubRec.Code != http.StatusOK {
		t.Fatalf("delete subdir status=%d body=%s", delSubRec.Code, delSubRec.Body.String())
	}
	patchSubRaw, err := os.ReadFile(logFile)
	if err != nil {
		t.Fatalf("expected fs-index patch call for dir: %v", err)
	}
	var subOps []FsIndexPatchOp
	if err := json.Unmarshal(patchSubRaw, &subOps); err != nil || len(subOps) != 1 || subOps[0].Op != "delete" {
		t.Fatalf("unexpected dir patch ops: %s (err=%v)", string(patchSubRaw), err)
	}

	// 9. GET /api/media/trash lists trashed media and allows permanent delete
	trashedPhoto := filepath.Join(trashDir, "trashed.jpg")
	if err := os.WriteFile(trashedPhoto, []byte("fake-jpg"), 0o644); err != nil {
		t.Fatal(err)
	}
	trashScript := "#!/bin/sh\ncase \"$*\" in\n  *\" status \"*) echo '{\"ready\":true,\"updated_at_ms\":1700000000000,\"dir_count\":1,\"file_count\":1,\"skipped_paths\":[]}' ;;\n  *\" search \"*) echo '{\"path\":\"" + trashedPhoto + "\",\"name\":\"trashed.jpg\",\"kind\":\"file\",\"size\":8,\"mtime_ms\":1700000000000,\"hidden\":false}' ;;\n  *\" patch\"*) echo '{\"applied\":1}' ;;\nesac\n"
	if err := os.WriteFile(fakeBin, []byte(trashScript), 0o755); err != nil {
		t.Fatal(err)
	}
	svc.fsIndex.DataDir = filepath.Join(root, "fsidx-data")

	trashReq := httptest.NewRequest(http.MethodGet, "/api/media/trash", nil)
	trashRec := httptest.NewRecorder()
	mux.ServeHTTP(trashRec, trashReq)
	if trashRec.Code != http.StatusOK {
		t.Fatalf("GET /api/media/trash status=%d body=%s", trashRec.Code, trashRec.Body.String())
	}
	var trashRes MediaTrashResponse
	if err := json.Unmarshal(trashRec.Body.Bytes(), &trashRes); err != nil {
		t.Fatalf("decode trash: %v", err)
	}
	if !trashRes.Readable || len(trashRes.Items) != 1 || trashRes.Items[0].FolderID != MediaTrashFolderID {
		t.Fatalf("unexpected trash response: %+v", trashRes)
	}
	trashedID := trashRes.Items[0].ID

	trashDetReq := httptest.NewRequest(http.MethodGet, "/api/media/items/"+trashedID, nil)
	trashDetRec := httptest.NewRecorder()
	mux.ServeHTTP(trashDetRec, trashDetReq)
	if trashDetRec.Code != http.StatusOK {
		t.Fatalf("GET trashed item detail status=%d body=%s", trashDetRec.Code, trashDetRec.Body.String())
	}

	permDelBody, _ := json.Marshal(DeleteMediaItemsBody{IDs: []string{trashedID}, Permanent: true})
	permDelReq := httptest.NewRequest(http.MethodPost, "/api/media/items/delete", bytes.NewReader(permDelBody))
	permDelRec := httptest.NewRecorder()
	mux.ServeHTTP(permDelRec, permDelReq)
	if permDelRec.Code != http.StatusOK {
		t.Fatalf("permanent delete trash item status=%d body=%s", permDelRec.Code, permDelRec.Body.String())
	}
	if _, err := os.Stat(trashedPhoto); !os.IsNotExist(err) {
		t.Fatalf("expected trashed photo removed, stat err=%v", err)
	}
}
