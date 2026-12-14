package aiassistant

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
)

const (
	CallHostDeckAPIToolName = "call_hostdeck_api"

	maxAPIBodyBytes     = 256 * 1024
	maxAPIResponseBytes = 64 * 1024
	apiRequestTimeout   = 60 * time.Second
	maxToolOutputBytes  = 64 * 1024
)

type ToolResult struct {
	Output  string
	IsError bool
}

type ToolDef struct {
	Name        string
	Description string
	Parameters  map[string]any
	Execute     func(ctx context.Context, toolCallID string, args map[string]any) ToolResult
}

// TopicRunContext holds mutable per-run state for topic tools.
type TopicRunContext struct {
	CurrentThreadID *string
	UserText        *string
	Replied         bool
}

// --- call_hostdeck_api ---

type resolvedAPIRequest struct {
	Method string
	URL    string
	Path   string
	Write  bool
}

func resolveAPIRequest(methodRaw, pathRaw string, body any, port int) (resolvedAPIRequest, string) {
	method := strings.ToUpper(strings.TrimSpace(methodRaw))
	switch method {
	case "GET", "POST", "PUT", "PATCH", "DELETE":
	default:
		return resolvedAPIRequest{}, fmt.Sprintf("不支持的 method：%s（只允许 GET/POST/PUT/PATCH/DELETE）", methodRaw)
	}
	if pathRaw == "" {
		return resolvedAPIRequest{}, "path 必须是非空字符串"
	}
	base, _ := url.Parse(fmt.Sprintf("http://127.0.0.1:%d", port))
	rel, err := url.Parse(pathRaw)
	if err != nil {
		return resolvedAPIRequest{}, "path 不是合法的接口路径"
	}
	resolved := base.ResolveReference(rel)
	expectedHost := fmt.Sprintf("127.0.0.1:%d", port)
	if resolved.Host != expectedHost {
		return resolvedAPIRequest{}, fmt.Sprintf("只允许访问本应用（%s），拒绝 %s", expectedHost, resolved.Host)
	}
	cleanedPath := filepath.ToSlash(filepath.Clean(resolved.Path))
	if !strings.HasPrefix(cleanedPath, "/") {
		cleanedPath = "/" + cleanedPath
	}
	resolved.Path = cleanedPath
	if !strings.HasPrefix(resolved.Path, "/api/") {
		return resolvedAPIRequest{}, "path 必须以 /api/ 开头"
	}
	if strings.HasPrefix(resolved.Path, "/api/ai-assistant/") {
		return resolvedAPIRequest{}, "禁止调用 /api/ai-assistant/ 下的端点"
	}
	if body != nil {
		b, err := json.Marshal(body)
		if err == nil && len(b) > maxAPIBodyBytes {
			return resolvedAPIRequest{}, "请求体超过 256KB 限制"
		}
	}
	norm := resolved.Path
	if resolved.RawQuery != "" {
		norm += "?" + resolved.RawQuery
	}
	return resolvedAPIRequest{
		Method: method,
		URL:    resolved.String(),
		Path:   norm,
		Write:  method != "GET",
	}, ""
}

func requestIDForToolCall(toolCallID string) string {
	sum := sha256.Sum256([]byte(toolCallID))
	return "req_" + hex.EncodeToString(sum[:])[:32]
}

// NewCallHostDeckAPITool creates the call_hostdeck_api tool bound to the server port.
func (s *Service) NewCallHostDeckAPITool() ToolDef {
	return ToolDef{
		Name: CallHostDeckAPIToolName,
		Description: "通过 freewind-hostdeck 自己的 HTTP API（只允许 127.0.0.1 当前端口）调用应用能力，覆盖只读与写操作端点，例如流量、磁盘、进程、端口、文件、系统服务、Docker、Caddy、FRP、任务。这是操作本应用功能的首选方式：入参由助手侧与应用侧各校验一次。写操作会带上任务请求标识并走任务运行时，返回 202 只表示任务已被接收，完成与否必须再用 GET /api/tasks 查任务状态核实，不能当成已完成；4xx/5xx 一律是失败。这个接口不会替你确认危险动作：杀进程、删文件、重启服务、覆盖配置前，必须先把目标和影响告诉用户并拿到明确同意。path 必须是本应用的真实接口路径，如 /api/docker/containers；不要调用 /api/ai-assistant/*。",
		Parameters: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"method": map[string]any{
					"type": "string",
					"enum": []string{"GET", "POST", "PUT", "PATCH", "DELETE"},
				},
				"path": map[string]any{"type": "string"},
				"body": map[string]any{},
			},
			"required": []string{"method", "path"},
		},
		Execute: func(ctx context.Context, toolCallID string, args map[string]any) ToolResult {
			methodStr, _ := args["method"].(string)
			pathStr, _ := args["path"].(string)
			bodyVal := args["body"]
			reqInfo, reason := resolveAPIRequest(methodStr, pathStr, bodyVal, s.ResolvePort())
			if reason != "" {
				return ToolResult{Output: "调用被拒绝：" + reason, IsError: true}
			}

			reqCtx, cancel := context.WithTimeout(ctx, apiRequestTimeout)
			defer cancel()

			var bodyReader io.Reader
			if reqInfo.Method != "GET" && bodyVal != nil {
				b, err := json.Marshal(bodyVal)
				if err == nil {
					bodyReader = bytes.NewReader(b)
				}
			}
			req, err := http.NewRequestWithContext(reqCtx, reqInfo.Method, reqInfo.URL, bodyReader)
			if err != nil {
				return ToolResult{Output: "请求构造失败：" + err.Error(), IsError: true}
			}
			req.Header.Set("Content-Type", "application/json")
			if reqInfo.Write {
				req.Header.Set(TaskRequestIDHeader, requestIDForToolCall(toolCallID))
			}

			client := &http.Client{
				CheckRedirect: func(*http.Request, []*http.Request) error {
					return http.ErrUseLastResponse
				},
			}
			resp, err := client.Do(req)
			if err != nil {
				timedOut := errors.Is(reqCtx.Err(), context.DeadlineExceeded)
				interrupted := ctx.Err() != nil
				var msg string
				if reqInfo.Write {
					if timedOut {
						msg = "写操作调用超时（60 秒），结果未知，请重新读取目标核实"
					} else if interrupted {
						msg = "写操作调用被中止，结果未知，请重新读取目标核实"
					} else {
						msg = "写操作网络中断，结果未知，请重新读取目标核实"
					}
				} else {
					if timedOut {
						msg = "只读调用超时（60 秒），未产生副作用"
					} else {
						msg = "只读调用失败，未产生副作用"
					}
				}
				return ToolResult{Output: fmt.Sprintf("%s：%s %s", msg, reqInfo.Method, reqInfo.Path), IsError: true}
			}
			defer resp.Body.Close()

			limited, _ := io.ReadAll(io.LimitReader(resp.Body, maxAPIResponseBytes+1))
			truncated := len(limited) > maxAPIResponseBytes
			if truncated {
				limited = limited[:maxAPIResponseBytes]
			}
			var parsedBody any
			if len(limited) > 0 {
				if err := json.Unmarshal(limited, &parsedBody); err != nil {
					parsedBody = string(limited)
				}
			}
			out := map[string]any{
				"status": resp.StatusCode,
				"body":   parsedBody,
			}
			if truncated {
				out["truncated"] = true
				out["note"] = "响应超过 64KB，已截断"
			}
			if resp.StatusCode == http.StatusAccepted {
				out["note"] = "任务已接收（202），完成与否要用 GET /api/tasks 核实"
			}
			encoded, _ := json.Marshal(out)
			return ToolResult{
				Output:  string(encoded),
				IsError: resp.StatusCode >= 400,
			}
		},
	}
}

// --- Built-in tools (read, write, edit, ls, grep, bash) ---

func resolveWorkingPath(cwd, p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return cwd
	}
	if filepath.IsAbs(p) {
		return filepath.Clean(p)
	}
	return filepath.Join(cwd, p)
}

func buildBuiltinTools(cwd string, enabled []string) []ToolDef {
	allow := make(map[string]bool, len(enabled))
	for _, name := range enabled {
		allow[name] = true
	}
	var out []ToolDef

	if allow["read"] {
		out = append(out, ToolDef{
			Name:        "read",
			Description: "读取指定路径的文本文件内容，支持可选 offset（起始行，1-based）和 limit（最大行数）。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path":   map[string]any{"type": "string", "description": "文件路径（相对项目根或绝对路径）"},
					"offset": map[string]any{"type": "integer", "description": "起始行号（1-based）"},
					"limit":  map[string]any{"type": "integer", "description": "最大读取行数"},
				},
				"required": []string{"path"},
			},
			Execute: func(_ context.Context, _ string, args map[string]any) ToolResult {
				p, _ := args["path"].(string)
				if strings.TrimSpace(p) == "" {
					return ToolResult{Output: "path 不能为空", IsError: true}
				}
				full := resolveWorkingPath(cwd, p)
				data, err := os.ReadFile(full)
				if err != nil {
					return ToolResult{Output: err.Error(), IsError: true}
				}
				lines := strings.Split(string(data), "\n")
				start := 0
				if off, ok := args["offset"].(float64); ok && off >= 1 {
					start = int(off) - 1
				}
				if start > len(lines) {
					start = len(lines)
				}
				end := len(lines)
				if lim, ok := args["limit"].(float64); ok && lim > 0 && start+int(lim) < end {
					end = start + int(lim)
				}
				content := strings.Join(lines[start:end], "\n")
				if len(content) > maxToolOutputBytes {
					content = content[:maxToolOutputBytes] + "\n...[truncated]"
				}
				return ToolResult{Output: content}
			},
		})
	}

	if allow["write"] {
		out = append(out, ToolDef{
			Name:        "write",
			Description: "写入文本内容到指定路径（自动创建父目录，覆盖已有文件）。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path":    map[string]any{"type": "string"},
					"content": map[string]any{"type": "string"},
				},
				"required": []string{"path", "content"},
			},
			Execute: func(_ context.Context, _ string, args map[string]any) ToolResult {
				p, _ := args["path"].(string)
				content, _ := args["content"].(string)
				if strings.TrimSpace(p) == "" {
					return ToolResult{Output: "path 不能为空", IsError: true}
				}
				full := resolveWorkingPath(cwd, p)
				if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
					return ToolResult{Output: err.Error(), IsError: true}
				}
				if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
					return ToolResult{Output: err.Error(), IsError: true}
				}
				return ToolResult{Output: fmt.Sprintf("已写入 %s（%d 字节）", full, len(content))}
			},
		})
	}

	if allow["edit"] {
		out = append(out, ToolDef{
			Name:        "edit",
			Description: "精确替换文件中的一段文本（oldText 必须唯一匹配）。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path":    map[string]any{"type": "string"},
					"oldText": map[string]any{"type": "string"},
					"newText": map[string]any{"type": "string"},
				},
				"required": []string{"path", "oldText", "newText"},
			},
			Execute: func(_ context.Context, _ string, args map[string]any) ToolResult {
				p, _ := args["path"].(string)
				oldText, _ := args["oldText"].(string)
				newText, _ := args["newText"].(string)
				if strings.TrimSpace(p) == "" || oldText == "" {
					return ToolResult{Output: "path 与 oldText 必填", IsError: true}
				}
				full := resolveWorkingPath(cwd, p)
				raw, err := os.ReadFile(full)
				if err != nil {
					return ToolResult{Output: err.Error(), IsError: true}
				}
				src := string(raw)
				count := strings.Count(src, oldText)
				if count == 0 {
					return ToolResult{Output: "未找到匹配的 oldText", IsError: true}
				}
				if count > 1 {
					return ToolResult{Output: fmt.Sprintf("oldText 匹配了 %d 处，请提供更多上下文使其唯一", count), IsError: true}
				}
				updated := strings.Replace(src, oldText, newText, 1)
				if err := os.WriteFile(full, []byte(updated), 0o644); err != nil {
					return ToolResult{Output: err.Error(), IsError: true}
				}
				return ToolResult{Output: fmt.Sprintf("已编辑 %s", full)}
			},
		})
	}

	if allow["ls"] {
		out = append(out, ToolDef{
			Name:        "ls",
			Description: "列出目录中的文件与子目录。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path": map[string]any{"type": "string", "description": "目录路径（默认项目根）"},
				},
			},
			Execute: func(_ context.Context, _ string, args map[string]any) ToolResult {
				p, _ := args["path"].(string)
				full := resolveWorkingPath(cwd, p)
				entries, err := os.ReadDir(full)
				if err != nil {
					return ToolResult{Output: err.Error(), IsError: true}
				}
				var b strings.Builder
				for _, e := range entries {
					b.WriteString(e.Name())
					if e.IsDir() {
						b.WriteByte('/')
					}
					b.WriteByte('\n')
				}
				return ToolResult{Output: b.String()}
			},
		})
	}

	if allow["grep"] {
		out = append(out, ToolDef{
			Name:        "grep",
			Description: "在目录中按文本或正则搜索文件内容。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"pattern": map[string]any{"type": "string"},
					"path":    map[string]any{"type": "string"},
				},
				"required": []string{"pattern"},
			},
			Execute: func(ctx context.Context, _ string, args map[string]any) ToolResult {
				pattern, _ := args["pattern"].(string)
				if strings.TrimSpace(pattern) == "" {
					return ToolResult{Output: "pattern 不能为空", IsError: true}
				}
				p, _ := args["path"].(string)
				target := resolveWorkingPath(cwd, p)
				rgBin := cli.FindBin("rg")
				var cmd *exec.Cmd
				runCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
				defer cancel()
				if rgBin != "" {
					cmd = exec.CommandContext(runCtx, rgBin, "--no-heading", "--line-number", "--max-count=100", pattern, target)
				} else {
					cmd = exec.CommandContext(runCtx, cli.ResolveBin("grep"), "-rn", "-m", "100", pattern, target)
				}
				cmd.Dir = cwd
				outBytes, err := cmd.CombinedOutput()
				text := string(outBytes)
				if len(text) > maxToolOutputBytes {
					text = text[:maxToolOutputBytes] + "\n...[truncated]"
				}
				if err != nil {
					var exitErr *exec.ExitError
					if errors.As(err, &exitErr) && exitErr.ExitCode() == 1 {
						return ToolResult{Output: "未找到匹配项"}
					}
					return ToolResult{Output: strings.TrimSpace(text + "\n" + err.Error()), IsError: true}
				}
				return ToolResult{Output: text}
			},
		})
	}

	if allow["bash"] {
		out = append(out, ToolDef{
			Name:        "bash",
			Description: "在项目根目录下执行 shell 命令。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"command": map[string]any{"type": "string"},
				},
				"required": []string{"command"},
			},
			Execute: func(ctx context.Context, _ string, args map[string]any) ToolResult {
				command, _ := args["command"].(string)
				if strings.TrimSpace(command) == "" {
					return ToolResult{Output: "command 不能为空", IsError: true}
				}
				runCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
				defer cancel()
				cmd := exec.CommandContext(runCtx, "/bin/sh", "-c", command)
				cmd.Dir = cwd
				outBytes, err := cmd.CombinedOutput()
				text := string(outBytes)
				if len(text) > maxToolOutputBytes {
					text = text[:maxToolOutputBytes] + "\n...[truncated]"
				}
				if err != nil {
					return ToolResult{Output: strings.TrimSpace(text + "\n" + err.Error()), IsError: true}
				}
				return ToolResult{Output: text}
			},
		})
	}

	return out
}

// --- Topic tools ---

func (s *Service) createTopicToolset(topicID string, runCtx *TopicRunContext) []ToolDef {
	fail := func(err error) ToolResult {
		var pub *httpx.PublicError
		if errors.As(err, &pub) {
			return ToolResult{Output: "操作失败：" + pub.Message, IsError: true}
		}
		if err != nil {
			return ToolResult{Output: "操作失败：" + err.Error(), IsError: true}
		}
		return ToolResult{Output: "操作失败：工具执行失败", IsError: true}
	}

	threadIDOf := func(provided string) (string, error) {
		id := strings.TrimSpace(provided)
		if id == "" && runCtx.CurrentThreadID != nil {
			id = *runCtx.CurrentThreadID
		}
		if id == "" {
			return "", httpx.BadRequest("没有指定线程，也不知道当前线程；请先用 list_threads 查线程 id")
		}
		return id, nil
	}

	return []ToolDef{
		{
			Name:        "create_thread",
			Description: "在当前话题下新建一个线程，用来单独讨论一个具体问题。返回新线程的 id。把一个问题拆到新线程后，必须再用 reply_thread 把回答写进那个线程。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"title": map[string]any{"type": "string", "description": "线程标题，简短说明这个问题"},
				},
				"required": []string{"title"},
			},
			Execute: func(_ context.Context, _ string, args map[string]any) ToolResult {
				title, _ := args["title"].(string)
				th, err := s.CreateThread(topicID, title, "agent")
				if err != nil {
					return fail(err)
				}
				b, _ := json.Marshal(map[string]any{"id": th.ID, "title": th.Title})
				return ToolResult{Output: string(b)}
			},
		},
		{
			Name:        "reply_thread",
			Description: "把一条回答写进指定线程。threadId 省略时写入本次提问所在的线程。回答用户问题时必须用它写入，不要只在正文里说。可以分多次调用，把不同问题的答案分别写进不同线程。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"content":  map[string]any{"type": "string", "description": "要写入该线程的完整内容"},
					"threadId": map[string]any{"type": "string", "description": "目标线程 id；省略表示本次提问所在线程"},
				},
				"required": []string{"content"},
			},
			Execute: func(_ context.Context, _ string, args map[string]any) ToolResult {
				content, _ := args["content"].(string)
				provID, _ := args["threadId"].(string)
				threadID, err := threadIDOf(provID)
				if err != nil {
					return fail(err)
				}
				th, err := s.GetThread(topicID, threadID)
				if err != nil {
					return fail(err)
				}
				msg, err := s.AppendTopicMessage(topicID, threadID, "agent", content, nil)
				if err != nil {
					return fail(err)
				}
				runCtx.Replied = true
				b, _ := json.Marshal(map[string]any{
					"threadId":  th.ID,
					"title":     th.Title,
					"messageId": msg.ID,
					"seq":       msg.Seq,
				})
				return ToolResult{Output: string(b)}
			},
		},
		{
			Name:        "rename_thread",
			Description: "修改线程标题。当线程标题不再能说明内容时使用，例如讨论范围发生变化。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"threadId": map[string]any{"type": "string", "description": "线程 id"},
					"title":    map[string]any{"type": "string", "description": "新的线程标题"},
				},
				"required": []string{"threadId", "title"},
			},
			Execute: func(_ context.Context, _ string, args map[string]any) ToolResult {
				threadID, _ := args["threadId"].(string)
				title, _ := args["title"].(string)
				th, err := s.UpdateThread(topicID, threadID, ThreadPatch{Title: &title})
				if err != nil {
					return fail(err)
				}
				b, _ := json.Marshal(map[string]any{"id": th.ID, "title": th.Title})
				return ToolResult{Output: string(b)}
			},
		},
		{
			Name:        "archive_thread",
			Description: "归档或恢复线程。已完成、不再需要跟进的问题可以归档；archived 传 false 表示恢复。删除线程只能由用户在界面上确认，你不能删除。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"threadId": map[string]any{"type": "string", "description": "线程 id"},
					"archived": map[string]any{"type": "boolean", "description": "true 归档（默认），false 恢复"},
				},
				"required": []string{"threadId"},
			},
			Execute: func(_ context.Context, _ string, args map[string]any) ToolResult {
				threadID, _ := args["threadId"].(string)
				archived := true
				if v, ok := args["archived"].(bool); ok {
					archived = v
				}
				th, err := s.UpdateThread(topicID, threadID, ThreadPatch{Archived: &archived})
				if err != nil {
					return fail(err)
				}
				b, _ := json.Marshal(map[string]any{"id": th.ID, "archived": th.ArchivedAt != nil})
				return ToolResult{Output: string(b)}
			},
		},
		{
			Name:        "list_threads",
			Description: "列出当前话题的全部线程及其 id、标题、归档状态。需要确认线程 id 或回顾话题结构时使用。",
			Parameters: map[string]any{
				"type":       "object",
				"properties": map[string]any{},
			},
			Execute: func(_ context.Context, _ string, _ map[string]any) ToolResult {
				threads, err := s.ListThreads(topicID)
				if err != nil {
					return fail(err)
				}
				items := make([]map[string]any, 0, len(threads))
				for _, th := range threads {
					items = append(items, map[string]any{
						"id":           th.ID,
						"title":        th.Title,
						"archived":     th.ArchivedAt != nil,
						"messageCount": th.MessageCount,
					})
				}
				b, _ := json.Marshal(map[string]any{"threads": items})
				return ToolResult{Output: string(b)}
			},
		},
	}
}
