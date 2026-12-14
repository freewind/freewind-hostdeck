package mcpservers

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strings"
)

var validSchemaTypes = map[string]bool{
	"string":  true,
	"integer": true,
	"number":  true,
	"boolean": true,
	"array":   true,
	"object":  true,
}

var reTemplateVar = regexp.MustCompile(`\{([^}]+)\}`)

func asMap(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func asString(v any, fallback string) string {
	if s, ok := v.(string); ok {
		return s
	}
	return fallback
}

func clampChars(text string, maxChars int) string {
	runes := []rune(text)
	if len(runes) <= maxChars {
		return text
	}
	return string(runes[:maxChars]) + "…（已截断）"
}

func clampBytes(text string, maxBytes int) (string, bool) {
	b := []byte(text)
	if len(b) <= maxBytes {
		return text, false
	}
	return string(b[:maxBytes]), true
}

func safeDefault(v any) (any, bool) {
	if v == nil {
		return nil, false
	}
	b, err := json.Marshal(v)
	if err != nil || len(b) > 4096 {
		return nil, false
	}
	var out any
	if err := json.Unmarshal(b, &out); err != nil {
		return nil, false
	}
	return out, true
}

func normalizeProperty(raw any) JsonSchemaProperty {
	rec := asMap(raw)
	if rec == nil {
		return JsonSchemaProperty{Type: "object"}
	}
	typ := "object"
	if t, ok := rec["type"].(string); ok && validSchemaTypes[t] {
		typ = t
	}
	prop := JsonSchemaProperty{Type: typ}

	if desc := asString(rec["description"], ""); desc != "" {
		prop.Description = clampChars(desc, MaxDescriptionChars)
	}
	if def, ok := rec["default"]; ok {
		if safe, ok := safeDefault(def); ok {
			prop.Default = safe
		}
	}
	if enumRaw, ok := rec["enum"].([]any); ok {
		opts := make([]string, 0, len(enumRaw))
		allStr := true
		for _, item := range enumRaw {
			if s, ok := item.(string); ok {
				opts = append(opts, s)
			} else {
				allStr = false
				break
			}
		}
		if allStr && len(opts) <= 50 {
			prop.Enum = opts
		}
	}
	if typ == "array" {
		if items := asMap(rec["items"]); items != nil && asString(items["type"], "") == "string" {
			prop.Items = &JsonSchemaItems{Type: "string"}
		}
	}
	if minV, ok := rec["minimum"].(float64); ok && !math.IsNaN(minV) && !math.IsInf(minV, 0) {
		v := minV
		prop.Minimum = &v
	}
	if maxV, ok := rec["maximum"].(float64); ok && !math.IsNaN(maxV) && !math.IsInf(maxV, 0) {
		v := maxV
		prop.Maximum = &v
	}
	return prop
}

func normalizeInputSchema(raw any) JsonSchema {
	rec := asMap(raw)
	props := make(map[string]JsonSchemaProperty)
	if rec != nil {
		if rawProps := asMap(rec["properties"]); rawProps != nil {
			count := 0
			for name, val := range rawProps {
				if count >= MaxSchemaProperties {
					break
				}
				props[name] = normalizeProperty(val)
				count++
			}
		}
	}
	required := make([]string, 0)
	if rec != nil {
		if reqRaw, ok := rec["required"].([]any); ok {
			for _, item := range reqRaw {
				if s, ok := item.(string); ok {
					if _, exists := props[s]; exists {
						required = append(required, s)
					}
				}
			}
		}
	}
	return JsonSchema{
		Type:       "object",
		Properties: props,
		Required:   required,
	}
}

func normalizeAnnotations(raw any) ToolAnnotations {
	rec := asMap(raw)
	if rec != nil {
		if ro, ok := rec["readOnlyHint"].(bool); ok && ro {
			return ToolAnnotations{ReadOnly: true, Destructive: false, Idempotent: true}
		}
	}
	destructive := true
	idempotent := false
	if rec != nil {
		if d, ok := rec["destructiveHint"].(bool); ok && !d {
			destructive = false
		}
		if idem, ok := rec["idempotentHint"].(bool); ok && idem {
			idempotent = true
		}
	}
	return ToolAnnotations{
		ReadOnly:    false,
		Destructive: destructive,
		Idempotent:  idempotent,
	}
}

func normalizeTool(raw any) (Tool, bool) {
	rec := asMap(raw)
	if rec == nil {
		return Tool{}, false
	}
	name := asString(rec["name"], "")
	title := asString(rec["title"], "")
	if title == "" {
		if ann := asMap(rec["annotations"]); ann != nil {
			title = asString(ann["title"], "")
		}
	}
	if title == "" {
		title = name
	}
	return Tool{
		Name:        name,
		Title:       title,
		Description: clampChars(asString(rec["description"], ""), MaxDescriptionChars),
		InputSchema: normalizeInputSchema(rec["inputSchema"]),
		Annotations: normalizeAnnotations(rec["annotations"]),
	}, true
}

func normalizeResource(raw any) (Resource, bool) {
	rec := asMap(raw)
	if rec == nil {
		return Resource{}, false
	}
	uri := asString(rec["uri"], "")
	name := asString(rec["name"], uri)
	return Resource{
		URI:         uri,
		Name:        name,
		Description: clampChars(asString(rec["description"], ""), MaxDescriptionChars),
		MimeType:    asString(rec["mimeType"], "application/octet-stream"),
	}, true
}

func templateVariables(uriTemplate string) []string {
	matches := reTemplateVar.FindAllStringSubmatch(uriTemplate, -1)
	seen := make(map[string]bool)
	names := make([]string, 0, len(matches))
	for _, m := range matches {
		if len(m) < 2 {
			continue
		}
		n := strings.TrimSpace(m[1])
		if n != "" && !seen[n] {
			seen[n] = true
			names = append(names, n)
		}
	}
	return names
}

func normalizeResourceTemplate(raw any) (ResourceTemplate, bool) {
	rec := asMap(raw)
	if rec == nil {
		return ResourceTemplate{}, false
	}
	uriTemplate := asString(rec["uriTemplate"], "")
	return ResourceTemplate{
		URITemplate: uriTemplate,
		Name:        asString(rec["name"], uriTemplate),
		Description: clampChars(asString(rec["description"], ""), MaxDescriptionChars),
		MimeType:    asString(rec["mimeType"], "application/octet-stream"),
		Variables:   templateVariables(uriTemplate),
	}, true
}

func normalizePrompt(raw any) (Prompt, bool) {
	rec := asMap(raw)
	if rec == nil {
		return Prompt{}, false
	}
	name := asString(rec["name"], "")
	if name == "" {
		return Prompt{}, false
	}
	args := make([]PromptArgument, 0)
	if rawArgs, ok := rec["arguments"].([]any); ok {
		for _, item := range rawArgs {
			am := asMap(item)
			if am == nil {
				continue
			}
			aname := asString(am["name"], "")
			if aname == "" {
				continue
			}
			req, _ := am["required"].(bool)
			args = append(args, PromptArgument{
				Name:        aname,
				Description: clampChars(asString(am["description"], ""), MaxDescriptionChars),
				Required:    req,
			})
		}
	}
	return Prompt{
		Name:        name,
		Title:       asString(rec["title"], name),
		Description: clampChars(asString(rec["description"], ""), MaxDescriptionChars),
		Arguments:   args,
	}, true
}

func normalizeCapabilities(rawTools, rawResources, rawTemplates, rawPrompts []any, fetchedAt int64) Capabilities {
	tools := make([]Tool, 0, min(len(rawTools), MaxTools))
	for i, item := range rawTools {
		if i >= MaxTools {
			break
		}
		if t, ok := normalizeTool(item); ok {
			tools = append(tools, t)
		}
	}
	resources := make([]Resource, 0, min(len(rawResources), MaxResources))
	for i, item := range rawResources {
		if i >= MaxResources {
			break
		}
		if r, ok := normalizeResource(item); ok {
			resources = append(resources, r)
		}
	}
	templates := make([]ResourceTemplate, 0, min(len(rawTemplates), MaxResourceTemplates))
	for i, item := range rawTemplates {
		if i >= MaxResourceTemplates {
			break
		}
		if rt, ok := normalizeResourceTemplate(item); ok {
			templates = append(templates, rt)
		}
	}
	prompts := make([]Prompt, 0, min(len(rawPrompts), MaxPrompts))
	for i, item := range rawPrompts {
		if i >= MaxPrompts {
			break
		}
		if p, ok := normalizePrompt(item); ok {
			prompts = append(prompts, p)
		}
	}
	return Capabilities{
		Tools:             tools,
		Resources:         resources,
		ResourceTemplates: templates,
		Prompts:           prompts,
		FetchedAt:         fetchedAt,
	}
}

func textBlock(text string) ContentBlock {
	clamped, truncated := clampBytes(text, MaxTextBytes)
	if truncated {
		clamped = fmt.Sprintf("%s\n\n（内容超过 %d 字节，已截断）", clamped, MaxTextBytes)
	}
	return ContentBlock{Type: "text", Text: clamped}
}

func resourceBlock(uri, mimeType, text string) ContentBlock {
	clamped, truncated := clampBytes(text, MaxTextBytes)
	if truncated {
		clamped = fmt.Sprintf("%s\n\n（内容超过 %d 字节，已截断）", clamped, MaxTextBytes)
	}
	return ContentBlock{Type: "resource", URI: uri, MimeType: mimeType, Text: clamped}
}

func imageBlock(mimeType, data string) ContentBlock {
	bytes := (len(data) * 3) / 4
	if bytes > MaxImageBytes {
		return textBlock(fmt.Sprintf("图片内容为 %s，约 %d 字节，超过本页 %d 字节的预览上限，未返回图像数据。", mimeType, bytes, MaxImageBytes))
	}
	b := bytes
	return ContentBlock{
		Type:           "image",
		MimeType:       mimeType,
		Bytes:          &b,
		PreviewDataURL: fmt.Sprintf("data:%s;base64,%s", mimeType, data),
	}
}

func normalizeContentBlock(raw any) *ContentBlock {
	rec := asMap(raw)
	if rec == nil {
		return nil
	}
	switch asString(rec["type"], "") {
	case "text":
		b := textBlock(asString(rec["text"], ""))
		return &b
	case "image":
		b := imageBlock(asString(rec["mimeType"], "image/png"), asString(rec["data"], ""))
		return &b
	case "audio":
		b := textBlock(fmt.Sprintf("服务端返回了一段 %s 音频，本页不播放音频内容。", asString(rec["mimeType"], "audio")))
		return &b
	case "resource_link":
		uri := asString(rec["uri"], "")
		name := asString(rec["name"], uri)
		b := textBlock(fmt.Sprintf("资源链接：%s\n%s", name, uri))
		return &b
	case "resource":
		res := asMap(rec["resource"])
		if res == nil {
			return nil
		}
		uri := asString(res["uri"], "")
		mimeType := asString(res["mimeType"], "text/plain")
		if text, ok := res["text"].(string); ok {
			b := resourceBlock(uri, mimeType, text)
			return &b
		}
		blob := asString(res["blob"], "")
		bytes := (len(blob) * 3) / 4
		b := resourceBlock(uri, mimeType, fmt.Sprintf("二进制资源，约 %d 字节，本页不展示二进制内容。", bytes))
		return &b
	default:
		return nil
	}
}

func capContentBlocks(blocks []ContentBlock, maxBytes int) []ContentBlock {
	kept := make([]ContentBlock, 0, min(len(blocks), MaxContentBlocks))
	used := 0
	dropped := 0
	for _, block := range blocks {
		if len(kept) >= MaxContentBlocks {
			dropped++
			continue
		}
		encoded, _ := json.Marshal(block)
		if used+len(encoded) > maxBytes {
			dropped++
			continue
		}
		used += len(encoded)
		kept = append(kept, block)
	}
	if dropped > 0 {
		kept = append(kept, textBlock(fmt.Sprintf("另有 %d 个内容块超过展示上限，已省略。", dropped)))
	}
	return kept
}

func normalizeCallToolResult(result map[string]any, maxBytes int) ([]ContentBlock, bool) {
	blocks := make([]ContentBlock, 0)
	if rawList, ok := result["content"].([]any); ok {
		for _, item := range rawList {
			if b := normalizeContentBlock(item); b != nil {
				blocks = append(blocks, *b)
			}
		}
	}
	if len(blocks) == 0 {
		if sc, ok := result["structuredContent"]; ok && sc != nil {
			blocks = append(blocks, ContentBlock{Type: "json", Value: sc})
		}
	}
	isErr, _ := result["isError"].(bool)
	return capContentBlocks(blocks, maxBytes), isErr
}

func normalizeReadResourceResult(result map[string]any, maxBytes int) []ContentBlock {
	blocks := make([]ContentBlock, 0)
	if contents, ok := result["contents"].([]any); ok {
		for _, raw := range contents {
			item := asMap(raw)
			if item == nil {
				continue
			}
			uri := asString(item["uri"], "")
			mimeType := asString(item["mimeType"], "text/plain")
			if text, ok := item["text"].(string); ok {
				blocks = append(blocks, resourceBlock(uri, mimeType, text))
				continue
			}
			blob := asString(item["blob"], "")
			bytes := (len(blob) * 3) / 4
			blocks = append(blocks, resourceBlock(uri, mimeType, fmt.Sprintf("二进制资源，约 %d 字节，本页不展示二进制内容。", bytes)))
		}
	}
	return capContentBlocks(blocks, maxBytes)
}
