package collaboration

import (
	"net/http"
	"sync"

	"hostdeck/server/internal/httpx"
)

const sseEventChange = "change"

type Event struct {
	Type      string `json:"type"`
	TopicID   string `json:"topicId,omitempty"`
	ThreadID  string `json:"threadId,omitempty"`
	CommentID string `json:"commentId,omitempty"`
}

type EventBus struct {
	mu        sync.RWMutex
	listeners map[chan Event]struct{}
}

func NewEventBus() *EventBus {
	return &EventBus{
		listeners: make(map[chan Event]struct{}),
	}
}

func (b *EventBus) Publish(ev Event) {
	b.mu.RLock()
	defer b.mu.RUnlock()
	for ch := range b.listeners {
		select {
		case ch <- ev:
		default:
			// Drop if subscriber buffer is full; client refreshes from source of truth.
		}
	}
}

func (b *EventBus) Subscribe() (chan Event, func()) {
	ch := make(chan Event, 32)
	b.mu.Lock()
	b.listeners[ch] = struct{}{}
	b.mu.Unlock()
	var once sync.Once
	return ch, func() {
		once.Do(func() {
			b.mu.Lock()
			delete(b.listeners, ch)
			b.mu.Unlock()
		})
	}
}

func (s *Service) handleEvents(w http.ResponseWriter, r *http.Request) {
	sse, err := httpx.StartSSE(w)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if err := sse.SendRaw("ready", "{}"); err != nil {
		return
	}
	ch, unsubscribe := s.bus.Subscribe()
	defer unsubscribe()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case ev := <-ch:
			if err := sse.SendEvent(sseEventChange, ev); err != nil {
				return
			}
		}
	}
}
