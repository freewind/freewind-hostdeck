package httpx

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"syscall"
)

// PublicError represents an expected domain/operation error mapped directly to an HTTP status.
type PublicError struct {
	Status  int
	Message string
}

func (e *PublicError) Error() string {
	return e.Message
}

func NewError(status int, message string) *PublicError {
	return &PublicError{Status: status, Message: message}
}

func BadRequest(msg string) *PublicError { return NewError(http.StatusBadRequest, msg) }
func Forbidden(msg string) *PublicError  { return NewError(http.StatusForbidden, msg) }
func NotFound(msg string) *PublicError   { return NewError(http.StatusNotFound, msg) }
func Conflict(msg string) *PublicError   { return NewError(http.StatusConflict, msg) }
func Internal(msg string) *PublicError   { return NewError(http.StatusInternalServerError, msg) }

// ErrorBody matches ApiErrorSchema: { message: string, issues?: unknown[] }
type ErrorBody struct {
	Message string `json:"message"`
	Issues  any    `json:"issues,omitempty"`
}

// ActionResponse matches ActionResponseSchema: { message: string }
type ActionResponse struct {
	Message string `json:"message"`
}

// WriteJSON serializes v as UTF-8 JSON with the given HTTP status.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if status == http.StatusNoContent || v == nil {
		return
	}
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
}

// WriteAction writes { "message": msg } with the given status (usually 200).
func WriteAction(w http.ResponseWriter, status int, msg string) {
	WriteJSON(w, status, ActionResponse{Message: msg})
}

// MapSystemError maps Go/syscall errors to HTTP status & user-facing message,
// mirroring TS publicSystemError.
func MapSystemError(err error) (int, ErrorBody) {
	if err == nil {
		return http.StatusInternalServerError, ErrorBody{Message: "操作未能完成（未知错误）"}
	}
	var pub *PublicError
	if errors.As(err, &pub) {
		return pub.Status, ErrorBody{Message: pub.Message}
	}
	detail := strings.TrimSpace(err.Error())
	switch {
	case errors.Is(err, os.ErrNotExist) || errors.Is(err, syscall.ENOENT):
		msg := "目标不存在"
		if detail != "" {
			msg = "目标不存在：" + detail
		}
		return http.StatusNotFound, ErrorBody{Message: msg}
	case errors.Is(err, os.ErrPermission) || errors.Is(err, syscall.EACCES) || errors.Is(err, syscall.EPERM):
		msg := "没有操作权限"
		if detail != "" {
			msg = "没有操作权限：" + detail
		}
		return http.StatusForbidden, ErrorBody{Message: msg}
	case errors.Is(err, os.ErrExist) || errors.Is(err, syscall.EEXIST) || errors.Is(err, syscall.EBUSY):
		msg := "目标存在冲突或正被占用"
		if detail != "" {
			msg = "目标存在冲突或正被占用：" + detail
		}
		return http.StatusConflict, ErrorBody{Message: msg}
	default:
		if detail == "" {
			detail = "操作未能完成（未知错误）"
		}
		return http.StatusInternalServerError, ErrorBody{Message: detail}
	}
}

// WriteError writes a PublicError or mapped system error as JSON.
func WriteError(w http.ResponseWriter, err error) {
	status, body := MapSystemError(err)
	WriteJSON(w, status, body)
}

// WriteCommonError maps 409 to 500 for read endpoints that don't declare 409.
func WriteCommonError(w http.ResponseWriter, err error) {
	status, body := MapSystemError(err)
	if status == http.StatusConflict {
		status = http.StatusInternalServerError
	}
	WriteJSON(w, status, body)
}

// DecodeJSON decodes the request body into dst, returning a 400 PublicError on invalid JSON.
func DecodeJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return BadRequest("请求体不能为空")
	}
	dec := json.NewDecoder(io.LimitReader(r.Body, 32<<20))
	if err := dec.Decode(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return BadRequest("请求体不能为空")
		}
		return BadRequest("请求 JSON 格式无效：" + err.Error())
	}
	return nil
}

// DecodeOptionalJSON decodes JSON if body is non-empty; empty body is a no-op.
func DecodeOptionalJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, 32<<20))
	if err != nil {
		return BadRequest("读取请求体失败：" + err.Error())
	}
	if len(strings.TrimSpace(string(data))) == 0 {
		return nil
	}
	if err := json.Unmarshal(data, dst); err != nil {
		return BadRequest("请求 JSON 格式无效：" + err.Error())
	}
	return nil
}

// QueryInt reads an integer query param with default and optional bounds.
func QueryInt(r *http.Request, key string, def int) int {
	raw := strings.TrimSpace(r.URL.Query().Get(key))
	if raw == "" {
		return def
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return def
	}
	return v
}

// QueryBool reads a boolean query param ("1", "true", "yes").
func QueryBool(r *http.Request, key string, def bool) bool {
	raw := strings.TrimSpace(strings.ToLower(r.URL.Query().Get(key)))
	if raw == "" {
		return def
	}
	switch raw {
	case "1", "true", "yes":
		return true
	case "0", "false", "no":
		return false
	default:
		return def
	}
}

// SSEWriter wraps http.ResponseWriter + http.Flusher for Server-Sent Events.
type SSEWriter struct {
	w       http.ResponseWriter
	flusher http.Flusher
}

// StartSSE initializes SSE headers and returns an SSEWriter.
func StartSSE(w http.ResponseWriter) (*SSEWriter, error) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		return nil, Internal("当前连接不支持流式响应")
	}
	h := w.Header()
	h.Set("Content-Type", "text/event-stream; charset=utf-8")
	h.Set("Cache-Control", "no-cache, no-transform")
	h.Set("Connection", "keep-alive")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()
	return &SSEWriter{w: w, flusher: flusher}, nil
}

// SendEvent writes an SSE event with optional event name and JSON-encoded data.
func (s *SSEWriter) SendEvent(event string, data any) error {
	payload, err := json.Marshal(data)
	if err != nil {
		return err
	}
	return s.SendRaw(event, string(payload))
}

// SendRaw writes an SSE event with raw string data.
func (s *SSEWriter) SendRaw(event, data string) error {
	var b strings.Builder
	if event != "" {
		b.WriteString("event: ")
		b.WriteString(event)
		b.WriteByte('\n')
	}
	for _, line := range strings.Split(data, "\n") {
		b.WriteString("data: ")
		b.WriteString(line)
		b.WriteByte('\n')
	}
	b.WriteByte('\n')
	if _, err := io.WriteString(s.w, b.String()); err != nil {
		return err
	}
	s.flusher.Flush()
	return nil
}

// SendComment writes an SSE comment (useful for keep-alive pings).
func (s *SSEWriter) SendComment(comment string) error {
	if _, err := fmt.Fprintf(s.w, ": %s\n\n", comment); err != nil {
		return err
	}
	s.flusher.Flush()
	return nil
}
