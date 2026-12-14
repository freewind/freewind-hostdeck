package database

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"hostdeck/server/internal/tasks"
)

const (
	backupUploadTimeout     = 60 * time.Minute
	receiveCheckpointBytes  = 64 * 1024 * 1024
)

type backupUploadReceived struct {
	TempFile         string
	SizeBytes        int64
	OriginalFileName *string
}

func sanitizeOriginalFileName(raw string) *string {
	idx := strings.LastIndexAny(raw, `/\`)
	base := raw
	if idx >= 0 {
		base = raw[idx+1:]
	}
	var b strings.Builder
	for _, r := range base {
		if r >= 32 && r != 127 {
			b.WriteRune(r)
		}
	}
	cleaned := strings.TrimSpace(b.String())
	if len(cleaned) > 200 {
		cleaned = cleaned[:200]
	}
	if cleaned == "" {
		return nil
	}
	return &cleaned
}

func toUploadError(err error) error {
	var berr *BackupError
	if errors.As(err, &berr) {
		return berr
	}
	if errors.Is(err, syscall.ENOSPC) {
		return newBackupError("too_large", "接收上传时磁盘空间不足，已清理临时文件")
	}
	if errors.Is(err, os.ErrPermission) || errors.Is(err, syscall.EACCES) || errors.Is(err, syscall.EPERM) {
		return newBackupError("backup_invalid", "没有权限写入备份目录，已中止这次上传")
	}
	return newBackupError("backup_invalid", "接收上传失败："+err.Error())
}

func receiveBackupUpload(
	ctx context.Context,
	backupDir string,
	source io.Reader,
	declaredLength int64, // <= 0 means unknown
	originalFileName string,
	report func(tasks.Progress),
) (*backupUploadReceived, error) {
	if err := ensurePrivateDirectory(backupDir); err != nil {
		return nil, toUploadError(err)
	}
	if declaredLength > BackupUploadMaxBytes {
		return nil, newBackupError("too_large", fmt.Sprintf("上传文件超过 %s 上限", formatBytes(BackupUploadMaxBytes)))
	}
	if declaredLength > 0 {
		needed := requiredBytesFor(declaredLength)
		avail, err := freeBytesAt(backupDir)
		if err != nil {
			return nil, toUploadError(err)
		}
		if avail < needed {
			return nil, newBackupError("too_large", fmt.Sprintf("备份目录空间不足：接收需要约 %s，可用 %s", formatBytes(needed), formatBytes(avail)))
		}
	}

	origName := sanitizeOriginalFileName(originalFileName)
	tempFile := tempFilePathFor(backupDir, "upload.sqlite3")
	f, err := os.OpenFile(tempFile, os.O_CREATE|os.O_EXCL|os.O_WRONLY, backupFileMode)
	if err != nil {
		return nil, toUploadError(err)
	}

	var totalPtr *int64
	if declaredLength > 0 {
		d := declaredLength
		totalPtr = &d
	}
	if report != nil {
		zero := int64(0)
		report(tasks.Progress{Stage: "接收上传文件", Current: &zero, Total: totalPtr})
	}

	uploadCtx, cancel := context.WithTimeout(ctx, backupUploadTimeout)
	defer cancel()

	buf := make([]byte, 256*1024)
	var written int64
	var nextCheckpoint int64 = receiveCheckpointBytes

	cleanup := func(e error) (*backupUploadReceived, error) {
		_ = f.Close()
		removeFileIfExists(tempFile)
		return nil, toUploadError(e)
	}

	for {
		if err := uploadCtx.Err(); err != nil {
			return cleanup(fmt.Errorf("上传超时或已取消：%w", err))
		}
		n, rerr := source.Read(buf)
		if n > 0 {
			if int64(n) > BackupUploadMaxBytes-written {
				return cleanup(newBackupError("too_large", fmt.Sprintf("上传文件超过 %s 上限", formatBytes(BackupUploadMaxBytes))))
			}
			if _, werr := f.Write(buf[:n]); werr != nil {
				return cleanup(werr)
			}
			written += int64(n)
			if written >= nextCheckpoint {
				nextCheckpoint += receiveCheckpointBytes
				needed := requiredBytesFor(written) + written
				avail, ferr := freeBytesAt(backupDir)
				if ferr == nil && avail < needed {
					return cleanup(newBackupError("too_large", fmt.Sprintf("备份目录空间不足：已接收 %s，还需约 %s", formatBytes(written), formatBytes(needed-avail))))
				}
				if report != nil {
					w := written
					report(tasks.Progress{Stage: "接收上传文件", Current: &w, Total: totalPtr})
				}
			}
		}
		if rerr != nil {
			if rerr == io.EOF {
				break
			}
			return cleanup(rerr)
		}
	}

	if err := f.Close(); err != nil {
		removeFileIfExists(tempFile)
		return nil, toUploadError(err)
	}
	if written == 0 {
		removeFileIfExists(tempFile)
		return nil, newBackupError("backup_invalid", "上传内容为空，已拒绝")
	}
	if report != nil {
		w := written
		report(tasks.Progress{Stage: "接收上传文件", Current: &w, Total: &w})
	}
	return &backupUploadReceived{
		TempFile:         tempFile,
		SizeBytes:        written,
		OriginalFileName: origName,
	}, nil
}

type BackupDownloadHandle struct {
	File        *os.File
	SizeBytes   int64
	FileName    string
	ContentType string
	ContentLen  string
	Disposition string
}

func openBackupDownload(backupDir, backupID string) (*BackupDownloadHandle, error) {
	entry := findEntry(loadManifest(backupDir), backupID)
	if entry == nil || entry.Status != "published" {
		return nil, newBackupError("backup_not_found", "备份不存在")
	}
	file, err := backupFilePathOf(backupDir, entry.FileName)
	if err != nil {
		return nil, err
	}
	current, err := assertBackupFileInDirectory(backupDir, file)
	if err != nil {
		return nil, err
	}
	if entry.Identity == nil || !sameFileIdentity(*entry.Identity, current) {
		return nil, newBackupError("backup_invalid", "备份文件在发布后被改动，已拒绝下载")
	}
	f, err := openVerifiedBackupFile(backupDir, file)
	if err != nil {
		return nil, err
	}
	return &BackupDownloadHandle{
		File:        f,
		SizeBytes:   current.Size,
		FileName:    entry.FileName,
		ContentType: "application/octet-stream",
		ContentLen:  strconv.FormatInt(current.Size, 10),
		Disposition: fmt.Sprintf(`attachment; filename="%s"`, filepath.Base(entry.FileName)),
	}, nil
}
