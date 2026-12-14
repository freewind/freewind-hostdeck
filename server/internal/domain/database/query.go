package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

type listRecordsInput struct {
	Table    string
	Page     int
	PageSize int
	Filters  []Filter
	Sorts    []Sort
}

type getRecordInput struct {
	Table string
	Key   []RecordKeyPart
}

func assertPaging(in listRecordsInput) error {
	if in.PageSize < 1 || in.PageSize > PageSizeMax {
		return &QueryError{HTTPStatus: 400, Message: fmt.Sprintf("页大小必须在 1 到 %d 之间", PageSizeMax)}
	}
	if in.Page < 1 || in.Page > QueryPageMax {
		return &QueryError{HTTPStatus: 400, Message: fmt.Sprintf("页码必须在 1 到 %d 之间", QueryPageMax)}
	}
	if len(in.Filters) > FilterMax {
		return &QueryError{HTTPStatus: 400, Message: fmt.Sprintf("筛选条件最多 %d 个", FilterMax)}
	}
	if len(in.Sorts) > SortMax {
		return &QueryError{HTTPStatus: 400, Message: fmt.Sprintf("排序字段最多 %d 个", SortMax)}
	}
	return nil
}

func assertKnownColumns(meta *tableMeta, columns []string) error {
	known := make(map[string]struct{}, len(meta.Columns))
	for _, c := range meta.Columns {
		known[c.Name] = struct{}{}
	}
	for _, name := range columns {
		if _, ok := known[name]; !ok {
			return &QueryError{HTTPStatus: 400, Message: "列「" + name + "」不存在"}
		}
	}
	return nil
}

func buildWhere(filters []Filter) (string, []any, error) {
	clauses := make([]string, 0, len(filters))
	params := make([]any, 0, len(filters))
	for _, f := range filters {
		col := quoteIdentifier(f.Column)
		switch f.Operator {
		case "isNull":
			if f.Value != nil {
				return "", nil, &QueryError{HTTPStatus: 400, Message: "isNull/isNotNull 不得带取值"}
			}
			clauses = append(clauses, col+" IS NULL")
		case "isNotNull":
			if f.Value != nil {
				return "", nil, &QueryError{HTTPStatus: 400, Message: "isNull/isNotNull 不得带取值"}
			}
			clauses = append(clauses, col+" IS NOT NULL")
		case "gt", "gte", "lt", "lte":
			if f.Value == nil {
				return "", nil, &QueryError{HTTPStatus: 400, Message: "算子 " + f.Operator + " 必须提供取值"}
			}
			op := map[string]string{"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[f.Operator]
			p, err := decodeSqliteValue(*f.Value)
			if err != nil {
				return "", nil, err
			}
			clauses = append(clauses, col+" "+op+" ?")
			params = append(params, p)
		case "eq", "ne":
			if f.Value == nil {
				return "", nil, &QueryError{HTTPStatus: 400, Message: "算子 " + f.Operator + " 必须提供取值"}
			}
			if f.Value.Type == "null" {
				if f.Operator == "eq" {
					clauses = append(clauses, col+" IS NULL")
				} else {
					clauses = append(clauses, col+" IS NOT NULL")
				}
				continue
			}
			p, err := decodeSqliteValue(*f.Value)
			if err != nil {
				return "", nil, err
			}
			if f.Operator == "eq" {
				clauses = append(clauses, col+" = ?")
			} else {
				clauses = append(clauses, col+" <> ?")
			}
			params = append(params, p)
		case "contains", "startsWith":
			if f.Value == nil {
				return "", nil, &QueryError{HTTPStatus: 400, Message: "算子 " + f.Operator + " 必须提供取值"}
			}
			if f.Value.Type != "text" {
				return "", nil, &QueryError{HTTPStatus: 400, Message: "算子 " + f.Operator + " 只支持文本取值"}
			}
			var pattern string
			if f.Operator == "contains" {
				pattern = "%" + escapeLike(f.Value.Text) + "%"
			} else {
				pattern = escapeLike(f.Value.Text) + "%"
			}
			clauses = append(clauses, col+` LIKE ? ESCAPE '\'`)
			params = append(params, pattern)
		default:
			return "", nil, &QueryError{HTTPStatus: 400, Message: "不支持的筛选算子：" + f.Operator}
		}
	}
	if len(clauses) == 0 {
		return "", params, nil
	}
	return " WHERE " + strings.Join(clauses, " AND "), params, nil
}

func buildOrderBy(meta *tableMeta, sorts []Sort) (string, error) {
	terms := make([]string, 0, len(sorts)+len(meta.PrimaryKey))
	seen := make(map[string]struct{})
	for _, s := range sorts {
		if _, ok := seen[s.Column]; ok {
			continue
		}
		seen[s.Column] = struct{}{}
		dir := "ASC"
		if s.Direction == "desc" {
			dir = "DESC"
		} else if s.Direction != "asc" {
			return "", &QueryError{HTTPStatus: 400, Message: "不支持的排序方向：" + s.Direction}
		}
		terms = append(terms, quoteIdentifier(s.Column)+" "+dir)
	}
	for _, col := range meta.PrimaryKey {
		if _, ok := seen[col]; ok {
			continue
		}
		seen[col] = struct{}{}
		terms = append(terms, quoteIdentifier(col)+" ASC")
	}
	if len(terms) == 0 {
		return "", &QueryError{HTTPStatus: 400, Message: "表「" + meta.Name + "」没有主键，必须指定排序字段才能稳定分页"}
	}
	return " ORDER BY " + strings.Join(terms, ", "), nil
}

// selectExprs wraps each column in CASE WHEN 1 THEN "col" END so go-sqlite3 sees
// no declared column type and returns raw SQLite storage classes without coercing
// TEXT into time.Time.
func selectExprs(cols []columnMeta) string {
	parts := make([]string, len(cols))
	for i, c := range cols {
		parts[i] = "CASE WHEN 1 THEN " + quoteIdentifier(c.Name) + " END"
	}
	return strings.Join(parts, ", ")
}

func scanRecordValues(rows *sql.Rows, selectCols []columnMeta, pkCols []columnMeta) (Record, error) {
	rawVals := make([]any, len(selectCols))
	dests := make([]any, len(selectCols))
	for i := range rawVals {
		dests[i] = &rawVals[i]
	}
	if err := rows.Scan(dests...); err != nil {
		return Record{}, err
	}
	values := make(map[string]SqliteValue, len(selectCols))
	for i, c := range selectCols {
		encoded, err := encodeSqliteValue(rawVals[i])
		if err != nil {
			var qerr *QueryError
			if errors.As(err, &qerr) {
				return Record{}, &QueryError{HTTPStatus: qerr.HTTPStatus, Message: "列「" + c.Name + "」：" + qerr.Message}
			}
			return Record{}, err
		}
		values[c.Name] = encoded
	}
	key := make([]RecordKeyPart, len(pkCols))
	for i, c := range pkCols {
		key[i] = RecordKeyPart{
			Column: c.Name,
			Value:  values[c.Name],
		}
	}
	return Record{
		Key:       key,
		Values:    values,
		Signature: rowSignature(values),
	}, nil
}

func countRowsBounded(ctx context.Context, conn *sql.DB, table, whereSQL string, params []any) *int {
	started := time.Now()
	qArgs := append(append([]any{}, params...), QueryCountRowLimit+1)
	rows, err := conn.QueryContext(ctx, "SELECT 1 FROM "+quoteIdentifier(table)+whereSQL+" LIMIT ?", qArgs...)
	if err != nil {
		return nil
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		count++
		if count > QueryCountRowLimit {
			return nil
		}
		if time.Since(started) > QueryCountBudgetMs*time.Millisecond {
			return nil
		}
	}
	if err := rows.Err(); err != nil {
		return nil
	}
	return &count
}

func assertResponseSize(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if len(b) > QueryResponseMaxBytes {
		return &QueryError{
			HTTPStatus: 400,
			Message:    fmt.Sprintf("结果超过 %dMiB，请缩小页大小或加筛选条件", QueryResponseMaxBytes/(1024*1024)),
		}
	}
	return nil
}

func listRecords(ctx context.Context, conn *sql.DB, in listRecordsInput) (*RecordsResponse, error) {
	if err := assertPaging(in); err != nil {
		return nil, err
	}
	meta, err := requireTable(ctx, conn, in.Table)
	if err != nil {
		return nil, err
	}
	checkCols := make([]string, 0, len(in.Filters)+len(in.Sorts))
	for _, f := range in.Filters {
		checkCols = append(checkCols, f.Column)
	}
	for _, s := range in.Sorts {
		checkCols = append(checkCols, s.Column)
	}
	if err := assertKnownColumns(meta, checkCols); err != nil {
		return nil, err
	}
	selectCols, err := selectColumnsOf(meta)
	if err != nil {
		return nil, err
	}
	pkCols := primaryKeyColumnsOf(meta)
	whereSQL, params, err := buildWhere(in.Filters)
	if err != nil {
		return nil, err
	}
	orderBy, err := buildOrderBy(meta, in.Sorts)
	if err != nil {
		return nil, err
	}
	offset := (in.Page - 1) * in.PageSize
	qArgs := append(append([]any{}, params...), in.PageSize, offset)
	querySQL := fmt.Sprintf("SELECT %s FROM %s%s%s LIMIT ? OFFSET ?", selectExprs(selectCols), quoteIdentifier(meta.Name), whereSQL, orderBy)
	rows, err := conn.QueryContext(ctx, querySQL, qArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	records := make([]Record, 0)
	for rows.Next() {
		rec, err := scanRecordValues(rows, selectCols, pkCols)
		if err != nil {
			return nil, err
		}
		records = append(records, rec)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sig, err := tableSignature(ctx, conn, meta)
	if err != nil {
		return nil, err
	}
	resp := &RecordsResponse{
		Table:     meta.Name,
		Records:   records,
		Page:      in.Page,
		PageSize:  in.PageSize,
		Total:     countRowsBounded(ctx, conn, meta.Name, whereSQL, params),
		Signature: sig,
	}
	if err := assertResponseSize(resp); err != nil {
		return nil, err
	}
	return resp, nil
}

func getRecord(ctx context.Context, conn *sql.DB, in getRecordInput) (*RecordResponse, error) {
	meta, err := requireTable(ctx, conn, in.Table)
	if err != nil {
		return nil, err
	}
	pkCols := primaryKeyColumnsOf(meta)
	if !meta.ReliablePrimaryKey || len(pkCols) == 0 {
		return nil, &QueryError{HTTPStatus: 400, Message: "表「" + meta.Name + "」没有可靠主键，不能按主键定位记录"}
	}
	given := make(map[string]SqliteValue, len(in.Key))
	for _, part := range in.Key {
		given[part.Column] = part.Value
	}
	if len(given) != len(pkCols) {
		return nil, &QueryError{HTTPStatus: 400, Message: "主键必须完整给出：" + strings.Join(meta.PrimaryKey, ", ")}
	}
	for _, c := range pkCols {
		if _, ok := given[c.Name]; !ok {
			return nil, &QueryError{HTTPStatus: 400, Message: "主键必须完整给出：" + strings.Join(meta.PrimaryKey, ", ")}
		}
	}
	selectCols, err := selectColumnsOf(meta)
	if err != nil {
		return nil, err
	}
	whereParts := make([]string, len(pkCols))
	params := make([]any, len(pkCols))
	for i, c := range pkCols {
		whereParts[i] = quoteIdentifier(c.Name) + " = ?"
		p, err := decodeSqliteValue(given[c.Name])
		if err != nil {
			return nil, err
		}
		params[i] = p
	}
	querySQL := fmt.Sprintf("SELECT %s FROM %s WHERE %s LIMIT 1", selectExprs(selectCols), quoteIdentifier(meta.Name), strings.Join(whereParts, " AND "))
	rows, err := conn.QueryContext(ctx, querySQL, params...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return nil, &QueryError{HTTPStatus: 404, Message: "记录不存在"}
	}
	rec, err := scanRecordValues(rows, selectCols, pkCols)
	if err != nil {
		return nil, err
	}
	resp := &RecordResponse{
		Table:  meta.Name,
		Record: rec,
	}
	if err := assertResponseSize(resp); err != nil {
		return nil, err
	}
	return resp, nil
}
