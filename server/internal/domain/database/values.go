package database

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"hash"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

func quoteIdentifier(name string) string {
	return `"` + strings.ReplaceAll(name, `"`, `""`) + `"`
}

func escapeLike(value string) string {
	r := strings.ReplaceAll(value, `\`, `\\`)
	r = strings.ReplaceAll(r, `%`, `\%`)
	r = strings.ReplaceAll(r, `_`, `\_`)
	return r
}

func encodeSqliteValue(raw any) (SqliteValue, error) {
	if raw == nil {
		return NullValue(), nil
	}
	switch v := raw.(type) {
	case int64:
		return IntegerValue(strconv.FormatInt(v, 10)), nil
	case int:
		return IntegerValue(strconv.Itoa(v)), nil
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return SqliteValue{}, &QueryError{HTTPStatus: 400, Message: "实数值不是有限数，无法返回"}
		}
		return RealValue(v), nil
	case string:
		if len(v) > TextMaxLength {
			return SqliteValue{}, &QueryError{
				HTTPStatus: 400,
				Message:    fmt.Sprintf("文本值 %d 字节超过单值上限 %d 字节，请缩小页大小或加筛选条件", len(v), TextMaxLength),
			}
		}
		return TextValue(v), nil
	case []byte:
		if len(v) > BlobMaxBytes {
			return SqliteValue{}, &QueryError{
				HTTPStatus: 400,
				Message:    fmt.Sprintf("BLOB 值 %d 字节超过单值上限 %d 字节，请缩小页大小或加筛选条件", len(v), BlobMaxBytes),
			}
		}
		return BlobValue(base64.StdEncoding.EncodeToString(v)), nil
	case time.Time:
		s := v.UTC().Format(time.RFC3339Nano)
		return TextValue(s), nil
	default:
		return SqliteValue{}, &QueryError{HTTPStatus: 500, Message: "查询结果里出现了无法表示的值类型"}
	}
}

func decodeSqliteValue(v SqliteValue) (any, error) {
	switch v.Type {
	case "null":
		return nil, nil
	case "text":
		return v.Text, nil
	case "integer":
		n, err := strconv.ParseInt(v.IntStr, 10, 64)
		if err != nil {
			return nil, &QueryError{HTTPStatus: 400, Message: "整数超出 SQLite 的 int64 范围"}
		}
		return n, nil
	case "real":
		return v.Real, nil
	case "blob":
		b, err := base64.StdEncoding.DecodeString(v.Base64)
		if err != nil {
			return nil, &QueryError{HTTPStatus: 400, Message: "BLOB 不是合法的 base64"}
		}
		return b, nil
	default:
		return nil, &QueryError{HTTPStatus: 400, Message: "不支持的值类型：" + v.Type}
	}
}

func writeHashChunk(h hash.Hash, text string) {
	_, _ = h.Write([]byte(strconv.Itoa(len(text)) + ":"))
	_, _ = h.Write([]byte(text))
}

// rowSignature computes the exact same 32-char hex SHA-256 prefix as TS rowSignature.
func rowSignature(values map[string]SqliteValue) string {
	keys := make([]string, 0, len(values))
	for k := range values {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	h := sha256.New()
	for _, col := range keys {
		val := values[col]
		writeHashChunk(h, col)
		writeHashChunk(h, val.Type)
		switch val.Type {
		case "null":
		case "text":
			writeHashChunk(h, val.Text)
		case "integer":
			writeHashChunk(h, val.IntStr)
		case "real":
			writeHashChunk(h, strconv.FormatFloat(val.Real, 'g', -1, 64))
		case "blob":
			writeHashChunk(h, val.Base64)
		}
	}
	return hex.EncodeToString(h.Sum(nil))[:32]
}
