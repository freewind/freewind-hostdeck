package frp

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"

	toml "github.com/pelletier/go-toml/v2"
)

type Proxy struct {
	Name       string `json:"name"`
	Type       string `json:"type"`
	LocalIP    string `json:"localIP"`
	LocalPort  int    `json:"localPort"`
	RemotePort int    `json:"remotePort"`
}

type ServerInput struct {
	ServerAddr string `json:"serverAddr"`
	ServerPort int    `json:"serverPort"`
	AuthMethod string `json:"authMethod"`
	AuthToken  string `json:"authToken"`
}

type Server struct {
	ServerAddr   string `json:"serverAddr"`
	ServerPort   int    `json:"serverPort"`
	AuthMethod   string `json:"authMethod"`
	AuthToken    string `json:"authToken"`
	ConfigPath   string `json:"configPath"`
	BinaryPath   string `json:"binaryPath"`
	LaunchdLabel string `json:"launchdLabel"`
	State        string `json:"state"`
	PID          *int   `json:"pid"`
	StartedAt    *int64 `json:"startedAt"`
}

type ConfigResponse struct {
	Server         Server  `json:"server"`
	Proxies        []Proxy `json:"proxies"`
	SavedSignature string  `json:"savedSignature"`
}

type ConfigInput struct {
	Server  ServerInput `json:"server"`
	Proxies []Proxy     `json:"proxies"`
}

type ProbeBody struct {
	ServerAddr string `json:"serverAddr"`
	RemotePort int    `json:"remotePort"`
}

type ProbeResponse struct {
	Reachable bool   `json:"reachable"`
	LatencyMs int64  `json:"latencyMs"`
	Message   string `json:"message"`
	CheckedAt int64  `json:"checkedAt"`
}

type ServiceActionBody struct {
	Action string `json:"action"`
}

func isValidProxyType(t string) bool {
	switch t {
	case "tcp", "udp", "http", "https":
		return true
	default:
		return false
	}
}

func asString(v any) string {
	s, _ := v.(string)
	return s
}

func asIntValue(v any) (int, bool) {
	switch n := v.(type) {
	case int64:
		return int(n), true
	case int:
		return n, true
	case float64:
		if math.Trunc(n) == n && !math.IsNaN(n) && !math.IsInf(n, 0) {
			return int(n), true
		}
	}
	return 0, false
}

func parseFrpcConfig(text string) (ConfigInput, error) {
	var doc map[string]any
	if err := toml.Unmarshal([]byte(text), &doc); err != nil {
		return ConfigInput{}, fmt.Errorf("frpc 配置不是合法的 TOML：%w", err)
	}
	if doc == nil {
		return ConfigInput{}, errors.New("frpc 配置不是 TOML 表")
	}

	serverAddr := asString(doc["serverAddr"])
	if serverAddr == "" {
		return ConfigInput{}, errors.New("frpc 配置缺少 serverAddr")
	}
	serverPort, ok := asIntValue(doc["serverPort"])
	if !ok {
		return ConfigInput{}, errors.New("frpc 配置缺少 serverPort")
	}

	authMap, _ := doc["auth"].(map[string]any)
	authMethod := asString(authMap["method"])
	if authMethod == "" {
		authMethod = "token"
	}
	authToken := asString(authMap["token"])

	proxies := make([]Proxy, 0)
	if rawProxies, exists := doc["proxies"]; exists && rawProxies != nil {
		list, ok := rawProxies.([]any)
		if !ok {
			return ConfigInput{}, errors.New("frpc 配置的 proxies 不是数组")
		}
		for i, item := range list {
			label := fmt.Sprintf("第 %d 条 [[proxies]]", i+1)
			m, ok := item.(map[string]any)
			if !ok {
				return ConfigInput{}, fmt.Errorf("%s 不是 TOML 表", label)
			}
			name := asString(m["name"])
			if name == "" {
				return ConfigInput{}, fmt.Errorf("%s 缺少 name", label)
			}
			typ := asString(m["type"])
			if !isValidProxyType(typ) {
				return ConfigInput{}, fmt.Errorf("%s（%s）的 type 不是 tcp / udp / http / https", label, name)
			}
			localPort, okL := asIntValue(m["localPort"])
			remotePort, okR := asIntValue(m["remotePort"])
			if !okL || !okR {
				return ConfigInput{}, fmt.Errorf("%s（%s）的 localPort / remotePort 必须是整数", label, name)
			}
			localIP := asString(m["localIP"])
			if localIP == "" {
				localIP = "127.0.0.1"
			}
			proxies = append(proxies, Proxy{
				Name:       name,
				Type:       typ,
				LocalIP:    localIP,
				LocalPort:  localPort,
				RemotePort: remotePort,
			})
		}
	}

	return ConfigInput{
		Server: ServerInput{
			ServerAddr: serverAddr,
			ServerPort: serverPort,
			AuthMethod: authMethod,
			AuthToken:  authToken,
		},
		Proxies: proxies,
	}, nil
}

type signaturePayload struct {
	ServerAddr string  `json:"serverAddr"`
	ServerPort int     `json:"serverPort"`
	AuthMethod string  `json:"authMethod"`
	AuthToken  string  `json:"authToken"`
	Proxies    []Proxy `json:"proxies"`
}

func configSignature(cfg ConfigInput) string {
	proxies := cfg.Proxies
	if proxies == nil {
		proxies = make([]Proxy, 0)
	}
	b, _ := json.Marshal(signaturePayload{
		ServerAddr: cfg.Server.ServerAddr,
		ServerPort: cfg.Server.ServerPort,
		AuthMethod: cfg.Server.AuthMethod,
		AuthToken:  cfg.Server.AuthToken,
		Proxies:    proxies,
	})
	return string(b)
}

func serializeFrpcToml(input ConfigInput, originalText string) (string, error) {
	var base map[string]any
	if originalText != "" {
		var parsed map[string]any
		if err := toml.Unmarshal([]byte(originalText), &parsed); err == nil && parsed != nil {
			base = parsed
		}
	}

	doc := make(map[string]any)
	for k, v := range base {
		doc[k] = v
	}
	doc["serverAddr"] = input.Server.ServerAddr
	doc["serverPort"] = input.Server.ServerPort

	auth := make(map[string]any)
	if base != nil {
		if prevAuth, ok := base["auth"].(map[string]any); ok {
			for k, v := range prevAuth {
				auth[k] = v
			}
		}
	}
	auth["method"] = input.Server.AuthMethod
	auth["token"] = input.Server.AuthToken
	doc["auth"] = auth

	prevByName := make(map[string]map[string]any)
	if base != nil {
		if prevList, ok := base["proxies"].([]any); ok {
			for _, item := range prevList {
				if m, ok := item.(map[string]any); ok {
					if name := asString(m["name"]); name != "" {
						prevByName[name] = m
					}
				}
			}
		}
	}

	outProxies := make([]map[string]any, 0, len(input.Proxies))
	for _, p := range input.Proxies {
		entry := make(map[string]any)
		if prev, ok := prevByName[p.Name]; ok {
			for k, v := range prev {
				entry[k] = v
			}
		}
		entry["name"] = p.Name
		entry["type"] = p.Type
		entry["localIP"] = p.LocalIP
		entry["localPort"] = p.LocalPort
		entry["remotePort"] = p.RemotePort
		outProxies = append(outProxies, entry)
	}
	doc["proxies"] = outProxies

	b, err := toml.Marshal(doc)
	if err != nil {
		return "", err
	}
	return string(b), nil
}
