package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	sqlite3 "github.com/mattn/go-sqlite3"
)

var (
	constraintFailedRe = regexp.MustCompile(`failed: (.+)$`)
	constraintMessages = map[sqlite3.ErrNoExtended]string{
		sqlite3.ErrConstraintPrimaryKey: "违反主键约束",
		sqlite3.ErrConstraintUnique:     "违反唯一约束",
		sqlite3.ErrConstraintNotNull:    "违反非空约束",
		sqlite3.ErrConstraintCheck:      "违反 CHECK 约束",
		sqlite3.ErrConstraintForeignKey: "违反外键约束",
		sqlite3.ErrConstraintTrigger:    "触发器拒绝了写入",
	}
	opLabels = map[string]string{
		"insert": "新增",
		"update": "修改",
		"delete": "删除",
	}
)

func classifyDatabaseError(err error) *MutationError {
	var merr *MutationError
	if errors.As(err, &merr) {
		return merr
	}
	var qerr *QueryError
	if errors.As(err, &qerr) {
		return newMutationError(qerr.HTTPStatus, qerr.Message)
	}
	var serr sqlite3.Error
	if errors.As(err, &serr) {
		if serr.Code == sqlite3.ErrConstraint {
			label, ok := constraintMessages[serr.ExtendedCode]
			if !ok {
				label = "违反数据库约束"
			}
			detail := ""
			if serr.ExtendedCode != sqlite3.ErrConstraintTrigger {
				if m := constraintFailedRe.FindStringSubmatch(serr.Error()); len(m) > 1 {
					s := m[1]
					if len(s) > 120 {
						s = s[:120]
					}
					detail = "（" + s + "）"
				}
			}
			return newMutationError(409, label+detail)
		}
		switch serr.Code {
		case sqlite3.ErrBusy, sqlite3.ErrLocked:
			return newMutationError(409, "数据库正忙，请稍后重试")
		case sqlite3.ErrPerm, sqlite3.ErrReadonly, sqlite3.ErrAuth:
			return newMutationError(403, "数据库拒绝写入")
		case sqlite3.ErrTooBig, sqlite3.ErrMismatch, sqlite3.ErrRange:
			return newMutationError(400, "写入参数不合法")
		case sqlite3.ErrError:
			return newMutationError(409, "数据库结构已变化，请重新读取后再操作")
		default:
			return newMutationError(500, "写入失败")
		}
	}
	return newMutationError(500, "写入失败")
}

func withWriteTransaction[T any](ctx context.Context, conn *sql.DB, fn func(c *sql.Conn) (T, error)) (T, error) {
	var zero T
	c, err := conn.Conn(ctx)
	if err != nil {
		return zero, classifyDatabaseError(err)
	}
	defer c.Close()

	if _, err := c.ExecContext(ctx, "PRAGMA foreign_keys = ON"); err != nil {
		return zero, classifyDatabaseError(err)
	}
	if _, err := c.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return zero, classifyDatabaseError(err)
	}
	res, err := fn(c)
	if err != nil {
		if _, rbErr := c.ExecContext(context.Background(), "ROLLBACK"); rbErr != nil {
			return zero, newMutationError(500, "写入失败且事务未能回滚，结果未知，请重新读取确认", "unknown")
		}
		return zero, classifyDatabaseError(err)
	}
	if _, err := c.ExecContext(ctx, "COMMIT"); err != nil {
		if _, rbErr := c.ExecContext(context.Background(), "ROLLBACK"); rbErr != nil {
			return zero, newMutationError(500, "写入失败且事务未能回滚，结果未知，请重新读取确认", "unknown")
		}
		return zero, classifyDatabaseError(err)
	}
	return res, nil
}

func requireWritable(meta *tableMeta, op string) error {
	for _, cap := range meta.Capabilities {
		if cap.Operation == op {
			if cap.Allowed {
				return nil
			}
			reason := cap.Message
			if reason == "" {
				reason = "不可写"
			}
			return newMutationError(403, fmt.Sprintf("表「%s」不能%s：%s", meta.Name, opLabels[op], reason))
		}
	}
	return newMutationError(403, fmt.Sprintf("表「%s」不能%s：不可写", meta.Name, opLabels[op]))
}

func requireReliablePrimaryKey(meta *tableMeta, action string) ([]columnMeta, error) {
	cols := primaryKeyColumnsOf(meta)
	if !meta.ReliablePrimaryKey || len(cols) == 0 {
		return nil, newMutationError(403, fmt.Sprintf("表「%s」没有可靠主键，不能%s", meta.Name, action))
	}
	return cols, nil
}

func columnOf(meta *tableMeta, name string) (columnMeta, error) {
	for _, c := range meta.Columns {
		if c.Name == name {
			return c, nil
		}
	}
	return columnMeta{}, newMutationError(400, "列「"+name+"」不存在")
}

func assertWritableColumns(meta *tableMeta, values map[string]SqliteValue, allowPrimaryKey bool) error {
	for name, val := range values {
		col, err := columnOf(meta, name)
		if err != nil {
			return err
		}
		if col.Generated {
			return newMutationError(400, "生成列「"+name+"」由数据库计算，不能写入")
		}
		if col.Hidden {
			return newMutationError(400, "隐藏列「"+name+"」不能写入")
		}
		if col.Affinity == "blob" || val.Type == "blob" {
			return newMutationError(400, "BLOB 列「"+name+"」首期只读")
		}
		if !allowPrimaryKey && col.PrimaryKeyPosition > 0 {
			return newMutationError(400, "主键列「"+name+"」不能修改")
		}
		if val.Type == "text" && len(val.Text) > TextMaxLength {
			return newMutationError(400, fmt.Sprintf("列「%s」的文本 %d 字节超过单值上限 %d 字节", name, len(val.Text), TextMaxLength))
		}
	}
	return nil
}

type resolvedKeyPart struct {
	Column columnMeta
	Value  SqliteValue
}

func resolveKey(pkCols []columnMeta, key []RecordKeyPart) ([]resolvedKeyPart, error) {
	given := make(map[string]SqliteValue, len(key))
	pkSet := make(map[string]struct{}, len(pkCols))
	for _, c := range pkCols {
		pkSet[c.Name] = struct{}{}
	}
	for _, part := range key {
		if _, dup := given[part.Column]; dup {
			return nil, newMutationError(400, "主键列「"+part.Column+"」重复给出")
		}
		if _, ok := pkSet[part.Column]; !ok {
			return nil, newMutationError(400, "「"+part.Column+"」不是主键列")
		}
		given[part.Column] = part.Value
	}
	resolved := make([]resolvedKeyPart, len(pkCols))
	pkNames := make([]string, len(pkCols))
	for i, c := range pkCols {
		pkNames[i] = c.Name
	}
	for i, c := range pkCols {
		val, ok := given[c.Name]
		if !ok {
			return nil, newMutationError(400, "主键必须完整给出："+strings.Join(pkNames, ", "))
		}
		resolved[i] = resolvedKeyPart{Column: c, Value: val}
	}
	return resolved, nil
}

func keyWhereAndParams(key []resolvedKeyPart) (string, []any, error) {
	if len(key) == 0 {
		return "", nil, newMutationError(500, "拒绝执行没有定位条件的写入")
	}
	parts := make([]string, len(key))
	params := make([]any, len(key))
	for i, p := range key {
		parts[i] = quoteIdentifier(p.Column.Name) + " = ?"
		v, err := decodeSqliteValue(p.Value)
		if err != nil {
			return "", nil, err
		}
		params[i] = v
	}
	return strings.Join(parts, " AND "), params, nil
}

func readRowOnConn(ctx context.Context, c *sql.Conn, meta *tableMeta, selectCols, pkCols []columnMeta, key []resolvedKeyPart) (*Record, error) {
	where, params, err := keyWhereAndParams(key)
	if err != nil {
		return nil, err
	}
	querySQL := fmt.Sprintf("SELECT %s FROM %s WHERE %s LIMIT 1", selectExprs(selectCols), quoteIdentifier(meta.Name), where)
	rows, err := c.QueryContext(ctx, querySQL, params...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return nil, nil
	}
	rec, err := scanRecordValues(rows, selectCols, pkCols)
	if err != nil {
		return nil, err
	}
	return &rec, nil
}

func assertMutationResponseSize(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if len(b) > QueryResponseMaxBytes {
		return newMutationError(400, fmt.Sprintf("结果超过 %dMiB，请减少一次写入的列数", QueryResponseMaxBytes/(1024*1024)))
	}
	return nil
}

type insertRecordInput struct {
	Table  string
	Values map[string]SqliteValue
}

func insertRecord(ctx context.Context, conn *sql.DB, in insertRecordInput) (*RecordResponse, error) {
	return withWriteTransaction(ctx, conn, func(c *sql.Conn) (*RecordResponse, error) {
		meta, err := requireTable(ctx, c, in.Table)
		if err != nil {
			return nil, err
		}
		if err := requireWritable(meta, "insert"); err != nil {
			return nil, err
		}
		pkCols, err := requireReliablePrimaryKey(meta, "回读新增记录")
		if err != nil {
			return nil, err
		}
		if err := assertWritableColumns(meta, in.Values, true); err != nil {
			return nil, err
		}
		selectCols, err := selectColumnsOf(meta)
		if err != nil {
			return nil, err
		}
		names := make([]string, 0, len(in.Values))
		for k := range in.Values {
			names = append(names, k)
		}
		var querySQL string
		var params []any
		ret := selectExprs(selectCols)
		if len(names) == 0 {
			querySQL = fmt.Sprintf("INSERT INTO %s DEFAULT VALUES RETURNING %s", quoteIdentifier(meta.Name), ret)
		} else {
			quoted := make([]string, len(names))
			ph := make([]string, len(names))
			params = make([]any, len(names))
			for i, name := range names {
				quoted[i] = quoteIdentifier(name)
				ph[i] = "?"
				v, err := decodeSqliteValue(in.Values[name])
				if err != nil {
					return nil, err
				}
				params[i] = v
			}
			querySQL = fmt.Sprintf("INSERT INTO %s (%s) VALUES (%s) RETURNING %s", quoteIdentifier(meta.Name), strings.Join(quoted, ", "), strings.Join(ph, ", "), ret)
		}
		rows, err := c.QueryContext(ctx, querySQL, params...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		if !rows.Next() {
			if err := rows.Err(); err != nil {
				return nil, err
			}
			return nil, newMutationError(500, "新增后没有回读到记录")
		}
		rec, err := scanRecordValues(rows, selectCols, pkCols)
		if err != nil {
			return nil, err
		}
		resp := &RecordResponse{Table: meta.Name, Record: rec}
		if err := assertMutationResponseSize(resp); err != nil {
			return nil, err
		}
		return resp, nil
	})
}

type updateRecordInput struct {
	Table             string
	Key               []RecordKeyPart
	ExpectedSignature string
	Values            map[string]SqliteValue
}

func updateRecord(ctx context.Context, conn *sql.DB, in updateRecordInput) (*RecordResponse, error) {
	return withWriteTransaction(ctx, conn, func(c *sql.Conn) (*RecordResponse, error) {
		meta, err := requireTable(ctx, c, in.Table)
		if err != nil {
			return nil, err
		}
		if err := requireWritable(meta, "update"); err != nil {
			return nil, err
		}
		pkCols, err := requireReliablePrimaryKey(meta, "按主键定位记录")
		if err != nil {
			return nil, err
		}
		if len(in.Values) == 0 {
			return nil, newMutationError(400, "至少要修改一列")
		}
		if err := assertWritableColumns(meta, in.Values, false); err != nil {
			return nil, err
		}
		resolved, err := resolveKey(pkCols, in.Key)
		if err != nil {
			return nil, err
		}
		selectCols, err := selectColumnsOf(meta)
		if err != nil {
			return nil, err
		}
		current, err := readRowOnConn(ctx, c, meta, selectCols, pkCols, resolved)
		if err != nil {
			return nil, err
		}
		if current == nil {
			return nil, newMutationError(404, "记录不存在")
		}
		if current.Signature != in.ExpectedSignature {
			return nil, newMutationError(409, "记录已变化，请重新读取后再修改")
		}
		names := make([]string, 0, len(in.Values))
		for k := range in.Values {
			names = append(names, k)
		}
		setParts := make([]string, len(names))
		params := make([]any, 0, len(names)+len(resolved))
		for i, name := range names {
			setParts[i] = quoteIdentifier(name) + " = ?"
			v, err := decodeSqliteValue(in.Values[name])
			if err != nil {
				return nil, err
			}
			params = append(params, v)
		}
		where, whereParams, err := keyWhereAndParams(resolved)
		if err != nil {
			return nil, err
		}
		params = append(params, whereParams...)
		querySQL := fmt.Sprintf("UPDATE %s SET %s WHERE %s RETURNING %s", quoteIdentifier(meta.Name), strings.Join(setParts, ", "), where, selectExprs(selectCols))
		rows, err := c.QueryContext(ctx, querySQL, params...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		if !rows.Next() {
			if err := rows.Err(); err != nil {
				return nil, err
			}
			return nil, newMutationError(409, "记录已变化，请重新读取后再修改")
		}
		rec, err := scanRecordValues(rows, selectCols, pkCols)
		if err != nil {
			return nil, err
		}
		resp := &RecordResponse{Table: meta.Name, Record: rec}
		if err := assertMutationResponseSize(resp); err != nil {
			return nil, err
		}
		return resp, nil
	})
}

type deleteRecordsInput struct {
	Table string
	Items []DeleteItem
}

func deleteRecords(ctx context.Context, conn *sql.DB, in deleteRecordsInput) (*DeleteResult, error) {
	return withWriteTransaction(ctx, conn, func(c *sql.Conn) (*DeleteResult, error) {
		meta, err := requireTable(ctx, c, in.Table)
		if err != nil {
			return nil, err
		}
		if err := requireWritable(meta, "delete"); err != nil {
			return nil, err
		}
		pkCols, err := requireReliablePrimaryKey(meta, "按主键定位记录")
		if err != nil {
			return nil, err
		}
		if len(in.Items) == 0 {
			return nil, newMutationError(400, "至少要删除一条记录")
		}
		if len(in.Items) > DeleteMax {
			return nil, newMutationError(400, fmt.Sprintf("一次最多删除 %d 条记录", DeleteMax))
		}
		selectCols, err := selectColumnsOf(meta)
		if err != nil {
			return nil, err
		}
		seen := make(map[string]struct{}, len(in.Items))
		keys := make([][]resolvedKeyPart, len(in.Items))
		for i, item := range in.Items {
			resolved, err := resolveKey(pkCols, item.Key)
			if err != nil {
				return nil, err
			}
			fpParts := make([]any, len(resolved))
			for j, p := range resolved {
				fpParts[j] = []any{p.Column.Name, p.Value}
			}
			fpBytes, _ := json.Marshal(fpParts)
			fp := string(fpBytes)
			if _, dup := seen[fp]; dup {
				return nil, newMutationError(400, fmt.Sprintf("第 %d 条与前面的目标重复，同一个目标不能提交两次", i+1))
			}
			seen[fp] = struct{}{}
			keys[i] = resolved
		}
		for i, item := range in.Items {
			current, err := readRowOnConn(ctx, c, meta, selectCols, pkCols, keys[i])
			if err != nil {
				return nil, err
			}
			if current == nil {
				return nil, newMutationError(404, fmt.Sprintf("第 %d 条记录不存在", i+1))
			}
			if current.Signature != item.ExpectedSignature {
				return nil, newMutationError(409, fmt.Sprintf("第 %d 条记录已变化，请重新读取后再删除", i+1))
			}
			where, params, err := keyWhereAndParams(keys[i])
			if err != nil {
				return nil, err
			}
			res, err := c.ExecContext(ctx, fmt.Sprintf("DELETE FROM %s WHERE %s", quoteIdentifier(meta.Name), where), params...)
			if err != nil {
				return nil, err
			}
			n, _ := res.RowsAffected()
			if n != 1 {
				return nil, newMutationError(409, fmt.Sprintf("第 %d 条记录没有按主键删除成功，事务已回滚", i+1))
			}
		}
		deleted := make([][]RecordKeyPart, len(in.Items))
		for i, item := range in.Items {
			deleted[i] = item.Key
		}
		return &DeleteResult{
			Deleted:   deleted,
			Conflicts: make([][]RecordKeyPart, 0),
			Failed:    make([]DeleteFailure, 0),
		}, nil
	})
}
