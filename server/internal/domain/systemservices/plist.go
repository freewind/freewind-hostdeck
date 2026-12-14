package systemservices

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"hostdeck/server/internal/cli"
)

func readPlistText(file string) (string, error) {
	b, err := os.ReadFile(file)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func readPlistJSON(ctx context.Context, file string) (map[string]any, error) {
	resolved, err := filepath.Abs(file)
	if err != nil {
		resolved = file
	}
	res, err := cli.Run(ctx, 10*time.Second, "/usr/bin/plutil", "-convert", "json", "-o", "-", resolved)
	if err != nil {
		return nil, fmt.Errorf("读取或转换 plist 文件失败（%s）：%w", resolved, err)
	}
	var parsed map[string]any
	if err := json.Unmarshal([]byte(res.Stdout), &parsed); err != nil {
		return nil, fmt.Errorf("解析 plist JSON 失败（%s）：%w", resolved, err)
	}
	if parsed == nil {
		return nil, fmt.Errorf("%s 不是合法的 plist 字典", resolved)
	}
	return parsed, nil
}

func asStringPtr(v any) *string {
	if s, ok := v.(string); ok {
		return &s
	}
	return nil
}

func asFloatPtr(v any) *float64 {
	if f, ok := v.(float64); ok {
		return &f
	}
	return nil
}

func asBool(v any) bool {
	b, ok := v.(bool)
	return ok && b
}

func toPlistFields(m map[string]any) PlistFields {
	var program string
	args := []string{}
	if rawArgs, ok := m["ProgramArguments"].([]any); ok {
		var strArgs []string
		for _, item := range rawArgs {
			if s, ok := item.(string); ok {
				strArgs = append(strArgs, s)
			}
		}
		if len(strArgs) > 0 {
			program = strArgs[0]
			if len(strArgs) > 1 {
				args = strArgs[1:]
			}
		}
	}
	if program == "" {
		if p, ok := m["Program"].(string); ok {
			program = p
		}
	}

	env := make(map[string]string)
	if rawEnv, ok := m["EnvironmentVariables"].(map[string]any); ok {
		for k, v := range rawEnv {
			if s, ok := v.(string); ok {
				env[k] = s
			}
		}
	}

	keepAlive := false
	if v, exists := m["KeepAlive"]; exists {
		if b, ok := v.(bool); ok {
			keepAlive = b
		} else if v != nil {
			keepAlive = true
		}
	}

	return PlistFields{
		Label:            asStringPtr(m["Label"]),
		Program:          program,
		Args:             args,
		RunAtLoad:        asBool(m["RunAtLoad"]),
		KeepAlive:        keepAlive,
		StartInterval:    asFloatPtr(m["StartInterval"]),
		WorkingDirectory: asStringPtr(m["WorkingDirectory"]),
		StdoutPath:       asStringPtr(m["StandardOutPath"]),
		StderrPath:       asStringPtr(m["StandardErrorPath"]),
		Environment:      env,
		ProcessType:      asStringPtr(m["ProcessType"]),
		ThrottleInterval: asFloatPtr(m["ThrottleInterval"]),
	}
}
