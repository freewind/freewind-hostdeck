package files

import (
	"context"
	"errors"
	"os"
	"regexp"
	"strings"

	"hostdeck/server/internal/domain/fsindex"
	"hostdeck/server/internal/httpx"
)

const (
	SearchScannedFileLimit = 2000
	SearchMaxFileBytes     = 2 * 1024 * 1024
	SearchSnippetMaxChars  = 200
)

// SearchInput holds validated parameters for GET /api/files/search.
type SearchInput struct {
	Root          string
	Query         string
	Mode          string
	CaseSensitive bool
	SearchContent bool
	Scope         string
	MaxDepth      int
	Limit         int
}

func matchFuzzySubsequence(haystack, needle string) bool {
	if needle == "" {
		return true
	}
	hRunes := []rune(haystack)
	nRunes := []rune(needle)
	j := 0
	for i := 0; i < len(hRunes) && j < len(nRunes); i++ {
		if hRunes[i] == nRunes[j] {
			j++
		}
	}
	return j == len(nRunes)
}

// MatchFileName matches a file name using fuzzy, substring, wildcard, or exact mode.
func MatchFileName(name, query, mode string, caseSensitive bool) bool {
	haystack := name
	needle := query
	if !caseSensitive {
		haystack = strings.ToLower(haystack)
		needle = strings.ToLower(needle)
	}
	switch mode {
	case "fuzzy":
		return matchFuzzySubsequence(haystack, needle)
	case "exact":
		return haystack == needle
	case "substring", "":
		return strings.Contains(haystack, needle)
	case "wildcard":
		var b strings.Builder
		b.WriteByte('^')
		for _, r := range needle {
			switch r {
			case '*':
				b.WriteString(".*")
			case '?':
				b.WriteByte('.')
			default:
				b.WriteString(regexp.QuoteMeta(string(r)))
			}
		}
		b.WriteByte('$')
		re, err := regexp.Compile(b.String())
		if err != nil {
			return false
		}
		return re.MatchString(haystack)
	default:
		return strings.Contains(haystack, needle)
	}
}

// FindSnippet returns the first matching line (1-based, truncated) or nil.
func FindSnippet(content, query string, caseSensitive bool) (int, string, bool) {
	needle := query
	if !caseSensitive {
		needle = strings.ToLower(needle)
	}
	lines := strings.Split(content, "\n")
	for idx, line := range lines {
		haystack := line
		if !caseSensitive {
			haystack = strings.ToLower(haystack)
		}
		if strings.Contains(haystack, needle) {
			runes := []rune(line)
			if len(runes) > SearchSnippetMaxChars {
				runes = runes[:SearchSnippetMaxChars]
			}
			return idx + 1, string(runes), true
		}
	}
	return 0, "", false
}

func mapSearchIndexError(err error) error {
	var cliErr *fsindex.CLIError
	if errors.As(err, &cliErr) && cliErr.IsNotReady() {
		return httpx.Conflict("文件索引尚未建立，请先在「文件索引」中初始化")
	}
	return err
}

// SearchFiles executes file name or content search strictly via freewind-fs-index.
func (s *Service) SearchFiles(ctx context.Context, input SearchInput) (*FileSearchResponse, error) {
	rootPath, _ := s.effectiveFilesSettings()
	scope := input.Scope
	if scope == "" {
		if input.MaxDepth <= 1 {
			scope = "current"
		} else {
			scope = "subtree"
		}
	}

	var root string
	var err error
	if scope == "global" {
		root, err = s.ResolveExistingDirectory(rootPath)
	} else {
		root, err = s.ResolveExistingDirectory(input.Root)
	}
	if err != nil {
		return nil, err
	}

	client := s.fsIndex
	if client == nil {
		client = fsindex.NewClient("", "")
	}

	if !input.SearchContent {
		var maxDepth *int
		if scope == "current" {
			d := 1
			maxDepth = &d
		}
		limit := input.Limit
		res, err := client.Search(ctx, fsindex.SearchOptions{
			Keyword:       input.Query,
			Roots:         []string{root},
			Mode:          input.Mode,
			CaseSensitive: input.CaseSensitive,
			MaxDepth:      maxDepth,
			Kind:          "all",
			Limit:         &limit,
		})
		if err != nil {
			return nil, mapSearchIndexError(err)
		}

		matches := make([]FileSearchMatch, 0, len(res.Items))
		for _, item := range res.Items {
			if !IsInside(root, item.Path) {
				continue
			}
			matches = append(matches, FileSearchMatch{
				Path:       item.Path,
				Name:       item.Name,
				Kind:       item.Kind,
				Size:       item.Size,
				Modified:   item.MtimeMs / 1000,
				Source:     "name",
				Snippet:    nil,
				LineNumber: nil,
			})
		}

		scannedCandidates := res.TotalMatches
		if res.Debug != nil {
			if rawVal, ok := res.Debug["scanned_candidates"]; ok {
				if num, ok := rawVal.(float64); ok {
					scannedCandidates = int64(num)
				}
			}
		}

		var indexedAt *int64
		if res.IndexedAtMs != nil {
			v := *res.IndexedAtMs / 1000
			indexedAt = &v
		}

		return &FileSearchResponse{
			Root:         root,
			Query:        input.Query,
			Matches:      matches,
			ScannedFiles: scannedCandidates,
			Truncated:    res.Truncated,
			Engine:       "index",
			IndexedAt:    indexedAt,
			Debug:        res.Debug,
		}, nil
	}

	contentMaxDepth := input.MaxDepth
	if scope == "current" {
		contentMaxDepth = 1
	} else if scope == "global" && contentMaxDepth > 4 {
		contentMaxDepth = 4
	}
	candidateLimit := SearchScannedFileLimit
	candidateRes, err := client.Search(ctx, fsindex.SearchOptions{
		Roots:    []string{root},
		Kind:     "file",
		MaxDepth: &contentMaxDepth,
		Limit:    &candidateLimit,
	})
	if err != nil {
		return nil, mapSearchIndexError(err)
	}

	matches := make([]FileSearchMatch, 0)
	var scannedFiles int64
	truncated := candidateRes.Truncated

	for _, item := range candidateRes.Items {
		if len(matches) >= input.Limit {
			truncated = true
			break
		}
		if scannedFiles >= SearchScannedFileLimit {
			truncated = true
			break
		}
		if !IsInside(root, item.Path) {
			continue
		}
		info, err := os.Stat(item.Path)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		scannedFiles++

		base := FileSearchMatch{
			Path:     item.Path,
			Name:     item.Name,
			Kind:     "file",
			Size:     info.Size(),
			Modified: info.ModTime().Unix(),
		}

		if MatchFileName(base.Name, input.Query, input.Mode, input.CaseSensitive) {
			base.Source = "name"
			matches = append(matches, base)
			continue
		}
		if info.Size() > SearchMaxFileBytes {
			continue
		}
		raw, err := os.ReadFile(item.Path)
		if err != nil {
			continue
		}
		if lineNo, snippet, ok := FindSnippet(string(raw), input.Query, input.CaseSensitive); ok {
			base.Source = "content"
			base.Snippet = &snippet
			base.LineNumber = &lineNo
			matches = append(matches, base)
		}
	}

	var indexedAt *int64
	if candidateRes.IndexedAtMs != nil {
		v := *candidateRes.IndexedAtMs / 1000
		indexedAt = &v
	}

	return &FileSearchResponse{
		Root:         root,
		Query:        input.Query,
		Matches:      matches,
		ScannedFiles: scannedFiles,
		Truncated:    truncated,
		Engine:       "index",
		IndexedAt:    indexedAt,
	}, nil
}
