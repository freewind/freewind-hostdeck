package traffic

import (
	"strings"
	"unicode/utf8"
)

var interpreters = map[string]struct{}{
	"node":    {},
	"nodejs":  {},
	"bun":     {},
	"deno":    {},
	"python":  {},
	"python3": {},
	"ruby":    {},
	"perl":    {},
	"php":     {},
	"ts-node": {},
	"tsx":     {},
}

var genericFileNames = map[string]struct{}{
	"index.js":  {},
	"main.js":   {},
	"cli.js":    {},
	"server.js": {},
	"app.js":    {},
	"index.mjs": {},
	"main.mjs":  {},
	"index.cjs": {},
	"main.cjs":  {},
	"index.ts":  {},
	"main.ts":   {},
}

var genericDirectoryNames = map[string]struct{}{
	"dist":     {},
	"build":    {},
	"out":      {},
	"lib":      {},
	"libs":     {},
	"bin":      {},
	"src":      {},
	"esm":      {},
	"cjs":      {},
	"release":  {},
	"binaries": {},
}

const maxDetailLength = 32

func baseName(value string) string {
	idx := strings.LastIndex(value, "/")
	if idx < 0 {
		return value
	}
	return value[idx+1:]
}

func cmdTokens(command string) []string {
	return strings.Fields(command)
}

func processName(command string) string {
	parts := cmdTokens(command)
	if len(parts) == 0 {
		return ""
	}
	return baseName(parts[0])
}

func scriptArgument(command string) string {
	parts := cmdTokens(command)
	for i := 1; i < len(parts); i++ {
		tok := parts[i]
		if tok == "" {
			continue
		}
		if strings.HasPrefix(tok, "-") || strings.HasPrefix(tok, `"`) || strings.HasPrefix(tok, `'`) {
			continue
		}
		return tok
	}
	return ""
}

func distinguishingName(scriptPath string) string {
	file := baseName(scriptPath)
	if file == "" {
		return ""
	}
	if _, generic := genericFileNames[strings.ToLower(file)]; !generic {
		return file
	}
	parts := strings.Split(scriptPath, "/")
	for i := len(parts) - 2; i >= 0; i-- {
		dir := parts[i]
		if dir == "" {
			continue
		}
		if _, generic := genericDirectoryNames[strings.ToLower(dir)]; !generic {
			return dir
		}
	}
	return file
}

func truncateDetail(value string) string {
	if utf8.RuneCountInString(value) <= maxDetailLength {
		return value
	}
	runes := []rune(value)
	return string(runes[:maxDetailLength-1]) + "…"
}

func processLabel(name, command string) string {
	if _, ok := interpreters[strings.ToLower(name)]; !ok {
		return name
	}
	argv0 := processName(command)
	if argv0 != "" && !strings.EqualFold(argv0, name) {
		return name + " · " + truncateDetail(argv0)
	}
	script := scriptArgument(command)
	if script != "" {
		if detail := distinguishingName(script); detail != "" {
			return name + " · " + truncateDetail(detail)
		}
	}
	return name
}

func scriptName(label, name string) string {
	parts := strings.Split(label, " · ")
	if len(parts) > 1 {
		return strings.Join(parts[1:], " · ")
	}
	return name
}
