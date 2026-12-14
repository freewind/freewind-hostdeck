package aicall

import (
	"strings"

	"hostdeck/server/internal/domain/aiassistant"
)

const (
	TitleMax      = 200
	PromptMax     = 10_000
	BodyMax       = 20_000
	MessageLimit  = 500
	EntriesMaxLen = 16 * 1024 * 1024
)

const SpeakRules = `说话规则（必须遵守）：
1. 用口语说话，像真人打电话那样。每次只说一两句，说完就停。
2. 不要用 markdown、列表、编号、代码块、括号注释、表情符号。
3. 不要复述用户的原话，不要开场白式的客气话。
4. 需要查东西时，先说一句很短的过渡话（比如「我看一下」），再去查，查完用一两句说结论。
5. 数字、路径、命令这类内容要说清楚，必要时重复一遍关键数字。
6. 你的回答会被朗读出来，所以别写没人念得出来的符号。`

func BuildCallSystemPrompt(custom string) string {
	trimmed := strings.TrimSpace(custom)
	if trimmed == "" {
		return SpeakRules
	}
	return trimmed + "\n\n" + SpeakRules
}

type Persona struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	SystemPrompt string  `json:"systemPrompt"`
	ProviderID   *string `json:"providerId"`
	ModelID      *string `json:"modelId"`
	CreatedAt    int64   `json:"createdAt"`
	UpdatedAt    int64   `json:"updatedAt"`
}

type PersonaInput struct {
	Name         string  `json:"name"`
	SystemPrompt string  `json:"systemPrompt"`
	ProviderID   *string `json:"providerId,omitempty"`
	ModelID      *string `json:"modelId,omitempty"`
}

type CallMessage struct {
	ID          string `json:"id"`
	Role        string `json:"role"`
	Body        string `json:"body"`
	Interrupted bool   `json:"interrupted"`
	CreatedAt   int64  `json:"createdAt"`
}

type CallSession struct {
	ID            string  `json:"id"`
	Title         string  `json:"title"`
	Status        string  `json:"status"`
	MessageCount  int     `json:"messageCount"`
	CreatedAt     int64   `json:"createdAt"`
	UpdatedAt     int64   `json:"updatedAt"`
	FinishedAt    *int64  `json:"finishedAt"`
	InterruptedAt *int64  `json:"interruptedAt"`
	PersonaID     *string `json:"personaId"`
}

type SessionDetail struct {
	Session  CallSession   `json:"session"`
	Messages []CallMessage `json:"messages"`
}

type ExecutionResponse struct {
	Execution *aiassistant.ExecutionSnapshot `json:"execution"`
}

type TranscribeRequest struct {
	Audio      string `json:"audio"`
	SampleRate int    `json:"sampleRate"`
}

type TranscribeResponse struct {
	Text string `json:"text"`
}
