package collaboration

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/httpx"
)

const (
	taskRequestIDHeader = "x-task-request-id"
	titleMaxLen         = 500
	bodyMaxLen          = 20000
	authorMaxLen        = 200
	idMaxLen            = 200
	reorderMaxLen       = 5000
)

var (
	requestIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
	ansiCSI1         = regexp.MustCompile(`\x1b\[[0-9;]*[a-zA-Z]`)
	ansiCSI2         = regexp.MustCompile(`\x1b\[<[0-9;]*[a-zA-Z]`)
	mouseSeq         = regexp.MustCompile(`\[[0-9;]*[Mm]`)
	tildeSeq         = regexp.MustCompile(`\[\d+~`)
	ctrlChars        = regexp.MustCompile(`[\x00-\x08\x0b\x0c\x0e-\x1f]`)
)

func sanitizeInputText(text string) string {
	s := ansiCSI1.ReplaceAllString(text, "")
	s = ansiCSI2.ReplaceAllString(s, "")
	// Replace \[[0-9;]*[Mm] when not followed by [a-zA-Z]
	s = replaceMouseSeq(s)
	s = tildeSeq.ReplaceAllString(s, "")
	s = ctrlChars.ReplaceAllString(s, "")
	return s
}

func replaceMouseSeq(s string) string {
	locs := mouseSeq.FindAllStringIndex(s, -1)
	if len(locs) == 0 {
		return s
	}
	var b strings.Builder
	b.Grow(len(s))
	last := 0
	for _, loc := range locs {
		start, end := loc[0], loc[1]
		if end < len(s) {
			next := s[end]
			if (next >= 'a' && next <= 'z') || (next >= 'A' && next <= 'Z') {
				continue
			}
		}
		b.WriteString(s[last:start])
		last = end
	}
	b.WriteString(s[last:])
	return b.String()
}

func nowISO() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}

type Service struct {
	store *Store
	bus   *EventBus
}

func New(cfg *config.Config) (*Service, error) {
	store, err := NewStore(cfg.SettingsDatabaseFile)
	if err != nil {
		return nil, err
	}
	return &Service{
		store: store,
		bus:   NewEventBus(),
	}, nil
}

func (s *Service) Store() *Store {
	return s.store
}

func (s *Service) Close() error {
	if s == nil || s.store == nil {
		return nil
	}
	return s.store.Close()
}

func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/collaboration/topics", s.handleListTopics)
	mux.HandleFunc("POST /api/collaboration/topics", s.handleCreateTopic)
	mux.HandleFunc("PATCH /api/collaboration/topics", s.handleReorderTopics)
	mux.HandleFunc("GET /api/collaboration/topics/{topicId}", s.handleGetTopic)
	mux.HandleFunc("PATCH /api/collaboration/topics/{topicId}", s.handleUpdateTopic)
	mux.HandleFunc("DELETE /api/collaboration/topics/{topicId}", s.handleDeleteTopic)

	mux.HandleFunc("GET /api/collaboration/topics/{topicId}/threads", s.handleListThreads)
	mux.HandleFunc("POST /api/collaboration/topics/{topicId}/threads", s.handleCreateThread)
	mux.HandleFunc("PATCH /api/collaboration/topics/{topicId}/threads", s.handleReorderThreads)
	mux.HandleFunc("GET /api/collaboration/topics/{topicId}/threads/{threadId}", s.handleGetThread)
	mux.HandleFunc("PATCH /api/collaboration/topics/{topicId}/threads/{threadId}", s.handleUpdateThread)
	mux.HandleFunc("DELETE /api/collaboration/topics/{topicId}/threads/{threadId}", s.handleDeleteThread)

	mux.HandleFunc("GET /api/collaboration/topics/{topicId}/threads/{threadId}/comments", s.handleListComments)
	mux.HandleFunc("POST /api/collaboration/topics/{topicId}/threads/{threadId}/comments", s.handleSendComment)
	mux.HandleFunc("PUT /api/collaboration/topics/{topicId}/threads/{threadId}/comments/{commentId}", s.handleUpdateComment)
	mux.HandleFunc("DELETE /api/collaboration/topics/{topicId}/threads/{threadId}/comments/{commentId}", s.handleDeleteComment)

	mux.HandleFunc("GET /api/collaboration/search", s.handleSearch)
	mux.HandleFunc("GET /api/collaboration/events", s.handleEvents)
}

func validateID(v, label string) error {
	if len(v) == 0 || len(v) > idMaxLen {
		return httpx.BadRequest(label + " 长度非法")
	}
	return nil
}

func (s *Service) requireTopic(topicID string) (*TopicRecord, error) {
	if err := validateID(topicID, "topicId"); err != nil {
		return nil, err
	}
	t, err := s.store.FindTopic(topicID)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, httpx.NotFound("Topic 不存在")
	}
	return t, nil
}

func (s *Service) requireThread(topicID, threadID string) (*ThreadRecord, error) {
	if err := validateID(topicID, "topicId"); err != nil {
		return nil, err
	}
	if err := validateID(threadID, "threadId"); err != nil {
		return nil, err
	}
	th, err := s.store.FindThread(threadID)
	if err != nil {
		return nil, err
	}
	if th == nil || th.TopicID != topicID {
		return nil, httpx.NotFound("Thread 不存在或不属于该 Topic")
	}
	return th, nil
}

func (s *Service) requireUserComment(threadID, commentID string) (*Comment, error) {
	if err := validateID(threadID, "threadId"); err != nil {
		return nil, err
	}
	if err := validateID(commentID, "commentId"); err != nil {
		return nil, err
	}
	c, err := s.store.FindComment(commentID)
	if err != nil {
		return nil, err
	}
	if c == nil || c.ThreadID != threadID {
		return nil, httpx.NotFound("Comment 不存在或不属于该 Thread")
	}
	if c.Role != "user" {
		return nil, httpx.Forbidden("只能编辑或删除用户消息")
	}
	return c, nil
}

func (s *Service) topicDetail(topicID string) (map[string]any, error) {
	topic, err := s.store.GetTopic(topicID)
	if err != nil {
		return nil, err
	}
	if topic == nil {
		return nil, httpx.NotFound("Topic 不存在")
	}
	threads, err := s.store.ListThreads(topicID)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"topic":   topic,
		"threads": threads,
	}, nil
}

func (s *Service) threadDetail(topicID, threadID string) (map[string]any, error) {
	thread, err := s.store.GetThread(topicID, threadID)
	if err != nil {
		return nil, err
	}
	if thread == nil {
		return nil, httpx.NotFound("Thread 不存在")
	}
	comments, err := s.store.ListComments(threadID)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"thread":   thread,
		"comments": comments,
	}, nil
}

func cleanCommentBody(body string) (string, error) {
	if len(body) == 0 || len([]rune(body)) > bodyMaxLen {
		return "", httpx.BadRequest("消息长度非法")
	}
	trimmed := strings.TrimSpace(sanitizeInputText(body))
	if trimmed == "" {
		return "", httpx.BadRequest("消息不能为空")
	}
	return trimmed, nil
}

func (s *Service) handleListTopics(w http.ResponseWriter, r *http.Request) {
	topics, err := s.store.ListTopics()
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"topics": topics})
}

func (s *Service) handleCreateTopic(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Title          string  `json:"title"`
		CreatedByAgent *string `json:"createdByAgent"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if len(body.Title) == 0 || len([]rune(body.Title)) > titleMaxLen {
		httpx.WriteError(w, httpx.BadRequest("标题长度非法"))
		return
	}
	if body.CreatedByAgent != nil && (len(*body.CreatedByAgent) == 0 || len([]rune(*body.CreatedByAgent)) > authorMaxLen) {
		httpx.WriteError(w, httpx.BadRequest("createdByAgent 长度非法"))
		return
	}
	rec, err := s.store.CreateTopic("topic-"+uuid.NewString(), body.Title, body.CreatedByAgent, nowISO())
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	s.bus.Publish(Event{Type: "topic_created", TopicID: rec.ID})
	detail, err := s.topicDetail(rec.ID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, detail)
}

func (s *Service) handleReorderTopics(w http.ResponseWriter, r *http.Request) {
	var body struct {
		OrderedIDs []string `json:"orderedIds"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if body.OrderedIDs == nil || len(body.OrderedIDs) > reorderMaxLen {
		httpx.WriteError(w, httpx.BadRequest("orderedIds 非法"))
		return
	}
	for _, id := range body.OrderedIDs {
		if err := validateID(id, "orderedIds[]"); err != nil {
			httpx.WriteError(w, err)
			return
		}
	}
	if err := s.store.ReorderTopics(body.OrderedIDs); err != nil {
		httpx.WriteError(w, err)
		return
	}
	s.bus.Publish(Event{Type: "topics_reordered"})
	topics, err := s.store.ListTopics()
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"topics": topics})
}

func (s *Service) handleGetTopic(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	if _, err := s.requireTopic(topicID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	detail, err := s.topicDetail(topicID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, detail)
}

func (s *Service) handleUpdateTopic(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	if _, err := s.requireTopic(topicID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	var raw map[string]json.RawMessage
	if err := httpx.DecodeJSON(r, &raw); err != nil {
		httpx.WriteError(w, err)
		return
	}
	_, hasTitle := raw["title"]
	_, hasCompleted := raw["completed"]
	if !hasTitle && !hasCompleted {
		httpx.WriteError(w, httpx.BadRequest("至少提供 title 或 completed 之一"))
		return
	}
	if hasTitle {
		var title string
		if err := json.Unmarshal(raw["title"], &title); err != nil || len(title) == 0 || len([]rune(title)) > titleMaxLen {
			httpx.WriteError(w, httpx.BadRequest("标题长度非法"))
			return
		}
		if _, err := s.store.UpdateTopicTitle(topicID, title); err != nil {
			httpx.WriteError(w, err)
			return
		}
	}
	if hasCompleted {
		var completed bool
		if err := json.Unmarshal(raw["completed"], &completed); err != nil {
			httpx.WriteError(w, httpx.BadRequest("completed 必须为布尔值"))
			return
		}
		var completedAt *string
		if completed {
			ts := nowISO()
			completedAt = &ts
		}
		if _, err := s.store.SetTopicCompleted(topicID, completedAt); err != nil {
			httpx.WriteError(w, err)
			return
		}
	}
	s.bus.Publish(Event{Type: "topic_updated", TopicID: topicID})
	detail, err := s.topicDetail(topicID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, detail)
}

func (s *Service) handleDeleteTopic(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	if _, err := s.requireTopic(topicID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if _, err := s.store.DeleteTopic(topicID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	s.bus.Publish(Event{Type: "topic_deleted", TopicID: topicID})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Service) handleListThreads(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	if _, err := s.requireTopic(topicID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	threads, err := s.store.ListThreads(topicID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"threads": threads})
}

func (s *Service) handleCreateThread(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	if _, err := s.requireTopic(topicID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	var body struct {
		Title          string  `json:"title"`
		CreatedByAgent *string `json:"createdByAgent"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if len(body.Title) == 0 || len([]rune(body.Title)) > titleMaxLen {
		httpx.WriteError(w, httpx.BadRequest("标题长度非法"))
		return
	}
	if body.CreatedByAgent != nil && (len(*body.CreatedByAgent) == 0 || len([]rune(*body.CreatedByAgent)) > authorMaxLen) {
		httpx.WriteError(w, httpx.BadRequest("createdByAgent 长度非法"))
		return
	}
	rec, err := s.store.CreateThread("thread-"+uuid.NewString(), topicID, body.Title, body.CreatedByAgent, nowISO())
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	s.bus.Publish(Event{Type: "thread_created", TopicID: topicID, ThreadID: rec.ID})
	detail, err := s.threadDetail(topicID, rec.ID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, detail)
}

func (s *Service) handleReorderThreads(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	if _, err := s.requireTopic(topicID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	var body struct {
		OrderedIDs []string `json:"orderedIds"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if body.OrderedIDs == nil || len(body.OrderedIDs) > reorderMaxLen {
		httpx.WriteError(w, httpx.BadRequest("orderedIds 非法"))
		return
	}
	for _, id := range body.OrderedIDs {
		if err := validateID(id, "orderedIds[]"); err != nil {
			httpx.WriteError(w, err)
			return
		}
	}
	if err := s.store.ReorderThreads(topicID, body.OrderedIDs); err != nil {
		httpx.WriteError(w, err)
		return
	}
	s.bus.Publish(Event{Type: "threads_reordered", TopicID: topicID})
	threads, err := s.store.ListThreads(topicID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"threads": threads})
}

func (s *Service) handleGetThread(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	threadID := r.PathValue("threadId")
	if _, err := s.requireThread(topicID, threadID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	detail, err := s.threadDetail(topicID, threadID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, detail)
}

func (s *Service) handleUpdateThread(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	threadID := r.PathValue("threadId")
	if _, err := s.requireThread(topicID, threadID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	var raw map[string]json.RawMessage
	if err := httpx.DecodeJSON(r, &raw); err != nil {
		httpx.WriteError(w, err)
		return
	}
	_, hasTitle := raw["title"]
	_, hasCompleted := raw["completed"]
	_, hasLastRead := raw["userLastReadCommentId"]
	if !hasTitle && !hasCompleted && !hasLastRead {
		httpx.WriteError(w, httpx.BadRequest("至少提供 title、completed 或 userLastReadCommentId 之一"))
		return
	}
	if hasTitle {
		var title string
		if err := json.Unmarshal(raw["title"], &title); err != nil || len(title) == 0 || len([]rune(title)) > titleMaxLen {
			httpx.WriteError(w, httpx.BadRequest("标题长度非法"))
			return
		}
		if _, err := s.store.UpdateThreadTitle(topicID, threadID, title); err != nil {
			httpx.WriteError(w, err)
			return
		}
	}
	if hasCompleted {
		var completed bool
		if err := json.Unmarshal(raw["completed"], &completed); err != nil {
			httpx.WriteError(w, httpx.BadRequest("completed 必须为布尔值"))
			return
		}
		var completedAt *string
		if completed {
			ts := nowISO()
			completedAt = &ts
		}
		if _, err := s.store.SetThreadCompleted(topicID, threadID, completedAt); err != nil {
			httpx.WriteError(w, err)
			return
		}
	}
	if hasLastRead {
		var lastRead *string
		if string(raw["userLastReadCommentId"]) != "null" {
			var v string
			if err := json.Unmarshal(raw["userLastReadCommentId"], &v); err != nil || len(v) == 0 || len(v) > idMaxLen {
				httpx.WriteError(w, httpx.BadRequest("userLastReadCommentId 非法"))
				return
			}
			lastRead = &v
		}
		if _, err := s.store.SetThreadReadPosition(topicID, threadID, lastRead); err != nil {
			httpx.WriteError(w, err)
			return
		}
	}
	s.bus.Publish(Event{Type: "thread_updated", TopicID: topicID, ThreadID: threadID})
	detail, err := s.threadDetail(topicID, threadID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, detail)
}

func (s *Service) handleDeleteThread(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	threadID := r.PathValue("threadId")
	if _, err := s.requireThread(topicID, threadID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if _, err := s.store.DeleteThread(topicID, threadID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	s.bus.Publish(Event{Type: "thread_deleted", TopicID: topicID, ThreadID: threadID})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Service) handleListComments(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	threadID := r.PathValue("threadId")
	if _, err := s.requireThread(topicID, threadID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	comments, err := s.store.ListComments(threadID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"comments": comments})
}

func (s *Service) handleSendComment(w http.ResponseWriter, r *http.Request) {
	topicID := r.PathValue("topicId")
	threadID := r.PathValue("threadId")
	requestID := strings.TrimSpace(r.Header.Get(taskRequestIDHeader))
	if !requestIDPattern.MatchString(requestID) {
		httpx.WriteError(w, httpx.BadRequest("请求标识只能包含字母、数字、下划线和连字符，且长度在 16-64 之间"))
		return
	}
	var body struct {
		Body        string  `json:"body"`
		Role        string  `json:"role"`
		AuthorAgent *string `json:"authorAgent"`
		ReadByAgent *bool   `json:"readByAgent"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if body.Role == "" {
		body.Role = "user"
	}
	if body.Role != "user" && body.Role != "agent" {
		httpx.WriteError(w, httpx.BadRequest("role 必须为 user 或 agent"))
		return
	}
	if body.AuthorAgent != nil && (len(*body.AuthorAgent) == 0 || len([]rune(*body.AuthorAgent)) > authorMaxLen) {
		httpx.WriteError(w, httpx.BadRequest("authorAgent 长度非法"))
		return
	}
	if _, err := s.requireThread(topicID, threadID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	existing, err := s.store.FindCommentByRequestID(requestID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if existing != nil {
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"comment": existing})
		return
	}
	cleaned, err := cleanCommentBody(body.Body)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	var readByAgent *bool
	if body.Role == "user" {
		v := false
		if body.ReadByAgent != nil {
			v = *body.ReadByAgent
		}
		readByAgent = &v
	}
	rid := requestID
	comment, err := s.store.AppendComment(
		"comment-"+uuid.NewString(),
		threadID,
		body.Role,
		cleaned,
		nowISO(),
		body.AuthorAgent,
		readByAgent,
		&rid,
	)
	if err != nil {
		// Handle concurrent duplicate request_id race.
		if dup, derr := s.store.FindCommentByRequestID(requestID); derr == nil && dup != nil {
			httpx.WriteJSON(w, http.StatusOK, map[string]any{"comment": dup})
			return
		}
		httpx.WriteError(w, err)
		return
	}
	s.bus.Publish(Event{
		Type:      "comment_created",
		TopicID:   topicID,
		ThreadID:  threadID,
		CommentID: comment.ID,
	})
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"comment": comment})
}

func (s *Service) handleUpdateComment(w http.ResponseWriter, r *http.Request) {
	threadID := r.PathValue("threadId")
	commentID := r.PathValue("commentId")
	var body struct {
		Body string `json:"body"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if _, err := s.requireUserComment(threadID, commentID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	th, err := s.store.FindThread(threadID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if th == nil {
		httpx.WriteError(w, httpx.NotFound("Thread 不存在"))
		return
	}
	cleaned, err := cleanCommentBody(body.Body)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	readByAgent := false
	updated, err := s.store.UpdateCommentBody(threadID, commentID, cleaned, nowISO(), &readByAgent)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if updated == nil {
		httpx.WriteError(w, httpx.NotFound("Comment 不存在"))
		return
	}
	s.bus.Publish(Event{
		Type:      "comment_updated",
		TopicID:   th.TopicID,
		ThreadID:  threadID,
		CommentID: commentID,
	})
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"comment": updated})
}

func (s *Service) handleDeleteComment(w http.ResponseWriter, r *http.Request) {
	threadID := r.PathValue("threadId")
	commentID := r.PathValue("commentId")
	if _, err := s.requireUserComment(threadID, commentID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	th, err := s.store.FindThread(threadID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if th == nil {
		httpx.WriteError(w, httpx.NotFound("Thread 不存在"))
		return
	}
	if _, err := s.store.DeleteComment(threadID, commentID); err != nil {
		httpx.WriteError(w, err)
		return
	}
	s.bus.Publish(Event{
		Type:      "comment_deleted",
		TopicID:   th.TopicID,
		ThreadID:  threadID,
		CommentID: commentID,
	})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Service) handleSearch(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	if len(q) == 0 || len([]rune(q)) > idMaxLen {
		httpx.WriteError(w, httpx.BadRequest("搜索关键词长度非法"))
		return
	}
	res, err := s.store.Search(q)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}
