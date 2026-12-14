package aicall

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"log"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"hostdeck/server/internal/httpx"
)

const (
	defaultASRModelID = "senseaudio/senseaudio-asr-lite-1.5-260319"
	asrTimeout        = 25 * time.Second
	maxPCMBytes       = 1_920_000
	audioKeepLimit    = 200
)

type asrEndpoint struct {
	baseURL string
	apiKey  string
	model   string
}

func (s *Service) resolveASREndpoint() *asrEndpoint {
	model := strings.TrimSpace(s.cfg.ASRModel)
	if model == "" {
		model = defaultASRModelID
	}
	rawBytes, err := os.ReadFile(filepath.Join(s.cfg.PiAgentDir, "models.json"))
	if err != nil {
		return nil
	}
	var doc map[string]any
	if err := json.Unmarshal(rawBytes, &doc); err != nil {
		return nil
	}
	providers, ok := doc["providers"].(map[string]any)
	if !ok {
		return nil
	}
	for _, provVal := range providers {
		entry, ok := provVal.(map[string]any)
		if !ok {
			continue
		}
		baseURL, _ := entry["baseUrl"].(string)
		apiKey, _ := entry["apiKey"].(string)
		baseURL = strings.TrimSpace(baseURL)
		apiKey = strings.TrimSpace(apiKey)
		if baseURL == "" || apiKey == "" || strings.HasPrefix(apiKey, "!") {
			continue
		}
		modelsArr, ok := entry["models"].([]any)
		if !ok {
			continue
		}
		for _, item := range modelsArr {
			m, ok := item.(map[string]any)
			if !ok {
				continue
			}
			if id, _ := m["id"].(string); strings.TrimSpace(id) == model {
				return &asrEndpoint{
					baseURL: strings.TrimRight(baseURL, "/"),
					apiKey:  apiKey,
					model:   model,
				}
			}
		}
	}
	return nil
}

type audioRecord struct {
	base  string
	wav   []byte
	model string
}

func writeAudioMeta(rec *audioRecord, text string, errMsg *string) {
	if rec == nil {
		return
	}
	payload := map[string]any{
		"model": rec.model,
		"text":  text,
		"error": errMsg,
		"bytes": len(rec.wav),
	}
	b, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return
	}
	_ = os.WriteFile(rec.base+".json", append(b, '\n'), 0o644)
}

func (s *Service) saveAudioSample(wav []byte, model string) *audioRecord {
	audioDir := filepath.Join(s.cfg.DataDir, "ai-call-audio")
	if err := os.MkdirAll(audioDir, 0o755); err != nil {
		log.Printf("[hostdeck] 识别音频保存失败：%v", err)
		return nil
	}
	stamp := strings.NewReplacer(":", "-", ".", "-").Replace(time.Now().UTC().Format("2006-01-02T15:04:05.000Z"))
	base := filepath.Join(audioDir, stamp)
	if err := os.WriteFile(base+".wav", wav, 0o644); err != nil {
		log.Printf("[hostdeck] 识别音频保存失败：%v", err)
		return nil
	}
	rec := &audioRecord{base: base, wav: wav, model: model}
	writeAudioMeta(rec, "", nil)

	if entries, err := os.ReadDir(audioDir); err == nil {
		var wavs []string
		for _, e := range entries {
			if strings.HasSuffix(e.Name(), ".wav") {
				wavs = append(wavs, e.Name())
			}
		}
		sort.Strings(wavs)
		if len(wavs) > audioKeepLimit {
			for _, name := range wavs[:len(wavs)-audioKeepLimit] {
				old := filepath.Join(audioDir, name)
				_ = os.Remove(old)
				_ = os.Remove(strings.TrimSuffix(old, ".wav") + ".json")
			}
		}
	}
	return rec
}

func buildWav(pcm []byte, sampleRate uint32) []byte {
	header := make([]byte, 44)
	copy(header[0:4], "RIFF")
	binary.LittleEndian.PutUint32(header[4:8], uint32(36+len(pcm)))
	copy(header[8:12], "WAVE")
	copy(header[12:16], "fmt ")
	binary.LittleEndian.PutUint32(header[16:20], 16)
	binary.LittleEndian.PutUint16(header[20:22], 1) // PCM
	binary.LittleEndian.PutUint16(header[22:24], 1) // mono
	binary.LittleEndian.PutUint32(header[24:28], sampleRate)
	binary.LittleEndian.PutUint32(header[28:32], sampleRate*2)
	binary.LittleEndian.PutUint16(header[32:34], 2)
	binary.LittleEndian.PutUint16(header[34:36], 16)
	copy(header[36:40], "data")
	binary.LittleEndian.PutUint32(header[40:44], uint32(len(pcm)))
	out := make([]byte, 0, len(header)+len(pcm))
	out = append(out, header...)
	out = append(out, pcm...)
	return out
}

// TranscribePCM converts 16k mono Int16 PCM to WAV, persists a sample, and posts to the configured ASR endpoint.
func (s *Service) TranscribePCM(ctx context.Context, pcm []byte) (string, error) {
	if len(pcm) == 0 {
		return "", nil
	}
	if len(pcm) > maxPCMBytes {
		return "", httpx.BadRequest("这段录音太长，请分段说")
	}
	wav := buildWav(pcm, 16_000)
	endpoint := s.resolveASREndpoint()
	modelName := "unknown"
	if endpoint != nil {
		modelName = endpoint.model
	}
	rec := s.saveAudioSample(wav, modelName)
	if endpoint == nil {
		msg := "识别模型未配置"
		writeAudioMeta(rec, "", &msg)
		return "", httpx.Internal("语音识别模型未在 Pi 配置里找到，请先配置识别模型")
	}

	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, err := mw.CreateFormFile("file", "audio.wav")
	if err != nil {
		return "", httpx.Internal("语音识别失败，请再说一次")
	}
	_, _ = part.Write(wav)
	_ = mw.WriteField("model", endpoint.model)
	_ = mw.Close()

	reqCtx, cancel := context.WithTimeout(ctx, asrTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, endpoint.baseURL+"/audio/transcriptions", &buf)
	if err != nil {
		return "", httpx.Internal("语音识别失败，请再说一次")
	}
	req.Header.Set("Authorization", "Bearer "+endpoint.apiKey)
	req.Header.Set("Content-Type", mw.FormDataContentType())

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		errText := err.Error()
		writeAudioMeta(rec, "", &errText)
		if errors.Is(reqCtx.Err(), context.DeadlineExceeded) {
			return "", httpx.Internal("语音识别超时，请再说一次")
		}
		return "", httpx.Internal("语音识别失败，请再说一次")
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		msg := "语音识别服务暂时不可用"
		writeAudioMeta(rec, "", &msg)
		return "", httpx.Internal(msg)
	}
	var payload struct {
		Text string `json:"text"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&payload)
	text := strings.TrimSpace(payload.Text)
	writeAudioMeta(rec, text, nil)
	return text, nil
}
