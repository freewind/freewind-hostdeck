package database

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

type columnMeta struct {
	Name               string
	DeclaredType       string
	Affinity           string
	NotNull            bool
	DefaultValue       *SqliteValue
	PrimaryKeyPosition int
	Generated          bool
	Hidden             bool
}

type tableMeta struct {
	Name               string
	Type               string // "table" | "view" | "virtual" | "shadow"
	Kind               string // "table" | "view"
	WithoutRowID       bool
	Columns            []columnMeta
	PrimaryKey         []string
	ReliablePrimaryKey bool
	Capabilities       []Capability
	Triggers           []string
}

type tableListRow struct {
	Name         string
	Type         string
	WithoutRowID bool
}

type indexRow struct {
	Name    string
	Unique  bool
	Origin  string
	Partial bool
}

var (
	usingModuleRe    = regexp.MustCompile(`(?i)USING\s+([A-Za-z0-9_]+)`)
	defaultIntRe     = regexp.MustCompile(`^-?\d+$`)
	defaultRealRe    = regexp.MustCompile(`^-?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?$`)
)

func affinityOf(declaredType string) string {
	upper := strings.ToUpper(declaredType)
	if strings.Contains(upper, "INT") {
		return "integer"
	}
	if strings.Contains(upper, "CHAR") || strings.Contains(upper, "CLOB") || strings.Contains(upper, "TEXT") {
		return "text"
	}
	if strings.Contains(upper, "BLOB") || strings.TrimSpace(upper) == "" {
		return "blob"
	}
	if strings.Contains(upper, "REAL") || strings.Contains(upper, "FLOA") || strings.Contains(upper, "DOUB") {
		return "real"
	}
	return "numeric"
}

func parseDefaultValue(raw sql.NullString) *SqliteValue {
	if !raw.Valid {
		return nil
	}
	trimmed := strings.TrimSpace(raw.String)
	if strings.ToUpper(trimmed) == "NULL" {
		v := NullValue()
		return &v
	}
	if defaultIntRe.MatchString(trimmed) {
		if _, err := strconv.ParseInt(trimmed, 10, 64); err == nil {
			v := IntegerValue(trimmed)
			return &v
		}
		v := TextValue(trimmed)
		return &v
	}
	if defaultRealRe.MatchString(trimmed) {
		if parsed, err := strconv.ParseFloat(trimmed, 64); err == nil && !math.IsNaN(parsed) && !math.IsInf(parsed, 0) {
			v := RealValue(parsed)
			return &v
		}
	}
	if len(trimmed) >= 2 && strings.HasPrefix(trimmed, "'") && strings.HasSuffix(trimmed, "'") {
		v := TextValue(strings.ReplaceAll(trimmed[1:len(trimmed)-1], "''", "'"))
		return &v
	}
	v := TextValue(trimmed)
	return &v
}

type sqlQuerier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

func readTableRows(ctx context.Context, conn sqlQuerier) ([]tableListRow, error) {
	rows, err := conn.QueryContext(ctx, "SELECT name, type, wr FROM pragma_table_list WHERE schema = ? ORDER BY name", "main")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]tableListRow, 0)
	for rows.Next() {
		var name, typ string
		var wr int
		if err := rows.Scan(&name, &typ, &wr); err != nil {
			return nil, err
		}
		if typ != "view" && typ != "virtual" && typ != "shadow" {
			typ = "table"
		}
		out = append(out, tableListRow{
			Name:         name,
			Type:         typ,
			WithoutRowID: wr == 1,
		})
	}
	return out, rows.Err()
}

func readColumns(ctx context.Context, conn sqlQuerier, table string) ([]columnMeta, error) {
	rows, err := conn.QueryContext(ctx, `SELECT cid, name, type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(?) ORDER BY cid`, table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]columnMeta, 0)
	for rows.Next() {
		var cid, notnull, pk, hidden int
		var name, ctype string
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk, &hidden); err != nil {
			return nil, err
		}
		out = append(out, columnMeta{
			Name:               name,
			DeclaredType:       ctype,
			Affinity:           affinityOf(ctype),
			NotNull:            notnull == 1,
			DefaultValue:       parseDefaultValue(dflt),
			PrimaryKeyPosition: pk,
			Generated:          hidden == 2 || hidden == 3,
			Hidden:             hidden == 1,
		})
	}
	return out, rows.Err()
}

func readIndexes(ctx context.Context, conn sqlQuerier, table string) ([]indexRow, error) {
	rows, err := conn.QueryContext(ctx, `SELECT name, "unique", origin, partial FROM pragma_index_list(?) ORDER BY seq`, table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]indexRow, 0)
	for rows.Next() {
		var name, origin string
		var uniq, partial int
		if err := rows.Scan(&name, &uniq, &origin, &partial); err != nil {
			return nil, err
		}
		out = append(out, indexRow{
			Name:    name,
			Unique:  uniq == 1,
			Origin:  origin,
			Partial: partial == 1,
		})
	}
	return out, rows.Err()
}

func readIndexColumns(ctx context.Context, conn sqlQuerier, index string) ([]string, bool, error) {
	rows, err := conn.QueryContext(ctx, `SELECT name FROM pragma_index_xinfo(?) WHERE "key" = 1 ORDER BY seqno`, index)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	var names []string
	for rows.Next() {
		var name sql.NullString
		if err := rows.Scan(&name); err != nil {
			return nil, false, err
		}
		if !name.Valid {
			return nil, false, nil
		}
		names = append(names, name.String)
	}
	return names, true, rows.Err()
}

func readForeignKeys(ctx context.Context, conn sqlQuerier, table string, primaryKeyOf func(string) []string) ([]ForeignKey, error) {
	rows, err := conn.QueryContext(ctx, `SELECT id, seq, "table", "from", "to", on_update, on_delete FROM pragma_foreign_key_list(?) ORDER BY id, seq`, table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	order := make([]int, 0)
	grouped := make(map[int]*ForeignKey)
	for rows.Next() {
		var id, seq int
		var refTable, fromCol, onUpdate, onDelete string
		var toCol sql.NullString
		if err := rows.Scan(&id, &seq, &refTable, &fromCol, &toCol, &onUpdate, &onDelete); err != nil {
			return nil, err
		}
		entry, ok := grouped[id]
		if !ok {
			entry = &ForeignKey{
				ID:                id,
				Columns:           make([]string, 0),
				ReferencedTable:   refTable,
				ReferencedColumns: make([]string, 0),
				OnDelete:          onDelete,
				OnUpdate:          onUpdate,
			}
			grouped[id] = entry
			order = append(order, id)
		}
		entry.Columns = append(entry.Columns, fromCol)
		if toCol.Valid {
			entry.ReferencedColumns = append(entry.ReferencedColumns, toCol.String)
		} else if len(entry.ReferencedColumns) == 0 {
			entry.ReferencedColumns = append(entry.ReferencedColumns, primaryKeyOf(refTable)...)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]ForeignKey, 0, len(order))
	for _, id := range order {
		entry := grouped[id]
		if len(entry.ReferencedColumns) > 0 {
			out = append(out, *entry)
		}
	}
	return out, nil
}

func readTriggers(ctx context.Context, conn sqlQuerier, table string) ([]string, error) {
	rows, err := conn.QueryContext(ctx, "SELECT name FROM sqlite_schema WHERE type = 'trigger' AND tbl_name = ? ORDER BY name", table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]string, 0)
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		out = append(out, name)
	}
	return out, rows.Err()
}

func readTableSQL(ctx context.Context, conn sqlQuerier, name string) string {
	var sqlText sql.NullString
	_ = conn.QueryRowContext(ctx, "SELECT sql FROM sqlite_schema WHERE name = ?", name).Scan(&sqlText)
	if !sqlText.Valid {
		return ""
	}
	return sqlText.String
}

func isReliablePrimaryKey(withoutRowID bool, pkCols []columnMeta, hasPKIndex bool) bool {
	if len(pkCols) == 0 {
		return false
	}
	if withoutRowID {
		return true
	}
	if len(pkCols) == 1 && strings.ToUpper(strings.TrimSpace(pkCols[0].DeclaredType)) == "INTEGER" && !hasPKIndex {
		return true
	}
	for _, c := range pkCols {
		if !c.NotNull {
			return false
		}
	}
	return true
}

func buildCapabilities(name, typ string, reliablePK bool, moduleName string) []Capability {
	var reason, msg string
	switch {
	case typ == "view":
		reason, msg = "view", "视图没有可直接写入的存储，只读"
	case typ == "virtual":
		reason = "virtual_table"
		if moduleName != "" {
			msg = "虚拟表（" + moduleName + "）没有普通存储，只读"
		} else {
			msg = "虚拟表没有普通存储，只读"
		}
	case typ == "shadow":
		reason, msg = "shadow_table", "虚拟表的影子表是实现细节，只读"
	case strings.HasPrefix(name, "sqlite_"):
		reason, msg = "system_table", "SQLite 内部表，只读"
	case !reliablePK:
		reason, msg = "no_primary_key", "没有显式可靠的非空唯一主键，无法安全定位单条记录，只读"
	}
	if reason == "" {
		return []Capability{
			{Operation: "read", Allowed: true},
			{Operation: "insert", Allowed: true},
			{Operation: "update", Allowed: true},
			{Operation: "delete", Allowed: true},
		}
	}
	return []Capability{
		{Operation: "read", Allowed: true},
		{Operation: "insert", Allowed: false, Reason: reason, Message: msg},
		{Operation: "update", Allowed: false, Reason: reason, Message: msg},
		{Operation: "delete", Allowed: false, Reason: reason, Message: msg},
	}
}

func writeCapabilityOf(col columnMeta) ColumnWrite {
	if col.Hidden {
		return ColumnWrite{Allowed: false, Reason: "hidden", Message: "虚拟表隐藏列，不参与普通读写"}
	}
	if col.Generated {
		return ColumnWrite{Allowed: false, Reason: "generated", Message: "生成列由数据库计算，不能写入"}
	}
	if col.Affinity == "blob" {
		return ColumnWrite{Allowed: false, Reason: "blob_read_only", Message: "首期 BLOB 只读"}
	}
	return ColumnWrite{Allowed: true}
}

func readTableMeta(ctx context.Context, conn sqlQuerier, table string) (*tableMeta, error) {
	rows, err := readTableRows(ctx, conn)
	if err != nil {
		return nil, err
	}
	var found *tableListRow
	for i := range rows {
		if rows[i].Name == table {
			found = &rows[i]
			break
		}
	}
	if found == nil {
		return nil, nil
	}
	cols, err := readColumns(ctx, conn, found.Name)
	if err != nil {
		return nil, err
	}
	pkCols := make([]columnMeta, 0)
	for _, c := range cols {
		if c.PrimaryKeyPosition > 0 {
			pkCols = append(pkCols, c)
		}
	}
	sort.Slice(pkCols, func(i, j int) bool {
		return pkCols[i].PrimaryKeyPosition < pkCols[j].PrimaryKeyPosition
	})
	indexes, err := readIndexes(ctx, conn, found.Name)
	if err != nil {
		return nil, err
	}
	hasPKIndex := false
	for _, idx := range indexes {
		if idx.Origin == "pk" {
			hasPKIndex = true
			break
		}
	}
	reliablePK := isReliablePrimaryKey(found.WithoutRowID, pkCols, hasPKIndex)
	ddl := readTableSQL(ctx, conn, found.Name)
	moduleName := ""
	if m := usingModuleRe.FindStringSubmatch(ddl); len(m) > 1 {
		moduleName = m[1]
	}
	triggers, err := readTriggers(ctx, conn, found.Name)
	if err != nil {
		return nil, err
	}
	pkNames := make([]string, len(pkCols))
	for i, c := range pkCols {
		pkNames[i] = c.Name
	}
	kind := "table"
	if found.Type == "view" {
		kind = "view"
	}
	return &tableMeta{
		Name:               found.Name,
		Type:               found.Type,
		Kind:               kind,
		WithoutRowID:       found.WithoutRowID,
		Columns:            cols,
		PrimaryKey:         pkNames,
		ReliablePrimaryKey: reliablePK,
		Capabilities:       buildCapabilities(found.Name, found.Type, reliablePK, moduleName),
		Triggers:           triggers,
	}, nil
}

func constraintsOf(ctx context.Context, conn *sql.DB, meta *tableMeta) (Constraints, error) {
	indexes, err := readIndexes(ctx, conn, meta.Name)
	if err != nil {
		return Constraints{}, err
	}
	uniques := make([]UniqueConstraint, 0)
	for _, idx := range indexes {
		if !idx.Unique || idx.Partial || idx.Origin == "pk" {
			continue
		}
		cols, ok, err := readIndexColumns(ctx, conn, idx.Name)
		if err != nil {
			return Constraints{}, err
		}
		if !ok || len(cols) == 0 {
			continue
		}
		uniques = append(uniques, UniqueConstraint{Name: idx.Name, Columns: cols})
	}
	pkOf := func(name string) []string {
		m, err := readTableMeta(ctx, conn, name)
		if err != nil || m == nil {
			return nil
		}
		return m.PrimaryKey
	}
	fks, err := readForeignKeys(ctx, conn, meta.Name, pkOf)
	if err != nil {
		return Constraints{}, err
	}
	pk := meta.PrimaryKey
	if pk == nil {
		pk = make([]string, 0)
	}
	return Constraints{
		PrimaryKey:  pk,
		Unique:      uniques,
		ForeignKeys: fks,
		Checks:      make([]string, 0),
	}, nil
}

func signatureOf(meta *tableMeta, constraints Constraints) string {
	cols := make([]any, len(meta.Columns))
	for i, c := range meta.Columns {
		var def any = "none"
		if c.DefaultValue != nil {
			def = *c.DefaultValue
		}
		cols[i] = []any{
			c.Name,
			c.DeclaredType,
			c.NotNull,
			def,
			c.PrimaryKeyPosition,
			c.Generated,
			c.Hidden,
		}
	}
	payload := struct {
		Name         string      `json:"name"`
		Type         string      `json:"type"`
		WithoutRowID bool        `json:"withoutRowId"`
		Columns      []any       `json:"columns"`
		Constraints  Constraints `json:"constraints"`
		Triggers     []string    `json:"triggers"`
	}{
		Name:         meta.Name,
		Type:         meta.Type,
		WithoutRowID: meta.WithoutRowID,
		Columns:      cols,
		Constraints:  constraints,
		Triggers:     meta.Triggers,
	}
	b, _ := json.Marshal(payload)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])[:32]
}

func tableSignature(ctx context.Context, conn *sql.DB, meta *tableMeta) (string, error) {
	c, err := constraintsOf(ctx, conn, meta)
	if err != nil {
		return "", err
	}
	return signatureOf(meta, c), nil
}

func readIncomingForeignKeys(ctx context.Context, conn *sql.DB, table string, primaryKey []string) ([]IncomingForeignKey, error) {
	rows, err := readTableRows(ctx, conn)
	if err != nil {
		return nil, err
	}
	incoming := make([]IncomingForeignKey, 0)
	for _, r := range rows {
		if r.Type != "table" {
			continue
		}
		fkRows, err := conn.QueryContext(ctx, `SELECT id, seq, "table", "from", "to", on_update, on_delete FROM pragma_foreign_key_list(?) ORDER BY id, seq`, r.Name)
		if err != nil {
			return nil, err
		}
		order := make([]int, 0)
		grouped := make(map[int]*IncomingForeignKey)
		for fkRows.Next() {
			var id, seq int
			var refTable, fromCol, onUpdate, onDelete string
			var toCol sql.NullString
			if err := fkRows.Scan(&id, &seq, &refTable, &fromCol, &toCol, &onUpdate, &onDelete); err != nil {
				_ = fkRows.Close()
				return nil, err
			}
			if refTable != table {
				continue
			}
			entry, ok := grouped[id]
			if !ok {
				entry = &IncomingForeignKey{
					Table:             r.Name,
					Columns:           make([]string, 0),
					ReferencedColumns: make([]string, 0),
					OnDelete:          onDelete,
					OnUpdate:          onUpdate,
				}
				grouped[id] = entry
				order = append(order, id)
			}
			entry.Columns = append(entry.Columns, fromCol)
			if toCol.Valid {
				entry.ReferencedColumns = append(entry.ReferencedColumns, toCol.String)
			} else {
				entry.ReferencedColumns = append(entry.ReferencedColumns, primaryKey...)
			}
		}
		_ = fkRows.Close()
		for _, id := range order {
			entry := grouped[id]
			if len(entry.Columns) > 0 && len(entry.ReferencedColumns) > 0 {
				incoming = append(incoming, *entry)
				if len(incoming) >= 64 {
					return incoming, nil
				}
			}
		}
	}
	return incoming, nil
}

func listTables(ctx context.Context, conn *sql.DB) ([]TableSummary, error) {
	rows, err := readTableRows(ctx, conn)
	if err != nil {
		return nil, err
	}
	out := make([]TableSummary, 0, len(rows))
	for _, r := range rows {
		meta, err := readTableMeta(ctx, conn, r.Name)
		if err != nil {
			return nil, err
		}
		if meta == nil {
			continue
		}
		out = append(out, TableSummary{
			Name:         r.Name,
			Kind:         meta.Kind,
			RowCount:     nil,
			Capabilities: meta.Capabilities,
		})
	}
	return out, nil
}

func getTable(ctx context.Context, conn *sql.DB, table string) (*Table, error) {
	meta, err := readTableMeta(ctx, conn, table)
	if err != nil || meta == nil {
		return nil, err
	}
	constraints, err := constraintsOf(ctx, conn, meta)
	if err != nil {
		return nil, err
	}
	incoming, err := readIncomingForeignKeys(ctx, conn, meta.Name, meta.PrimaryKey)
	if err != nil {
		return nil, err
	}
	cols := make([]Column, len(meta.Columns))
	for i, c := range meta.Columns {
		cols[i] = Column{
			Name:               c.Name,
			DeclaredType:       c.DeclaredType,
			Affinity:           c.Affinity,
			NotNull:            c.NotNull,
			DefaultValue:       c.DefaultValue,
			PrimaryKeyPosition: c.PrimaryKeyPosition,
			Generated:          c.Generated,
			Hidden:             c.Hidden,
			Write:              writeCapabilityOf(c),
		}
	}
	return &Table{
		Name:         meta.Name,
		Kind:         meta.Kind,
		RowCount:     nil,
		Capabilities: meta.Capabilities,
		Columns:      cols,
		Constraints:  constraints,
		Signature:    signatureOf(meta, constraints),
		WithoutRowID: meta.WithoutRowID,
		Triggers:     meta.Triggers,
		ReferencedBy: incoming,
	}, nil
}

func requireTable(ctx context.Context, conn sqlQuerier, table string) (*tableMeta, error) {
	meta, err := readTableMeta(ctx, conn, table)
	if err != nil {
		return nil, err
	}
	if meta == nil {
		return nil, &QueryError{HTTPStatus: 404, Message: "表或视图「" + table + "」不存在"}
	}
	return meta, nil
}

func primaryKeyColumnsOf(meta *tableMeta) []columnMeta {
	cols := make([]columnMeta, 0, len(meta.PrimaryKey))
	for _, name := range meta.PrimaryKey {
		for _, c := range meta.Columns {
			if c.Name == name {
				cols = append(cols, c)
				break
			}
		}
	}
	return cols
}

func selectColumnsOf(meta *tableMeta) ([]columnMeta, error) {
	cols := make([]columnMeta, 0, len(meta.Columns))
	seen := make(map[string]struct{}, len(meta.Columns))
	for _, c := range meta.Columns {
		if !c.Hidden {
			cols = append(cols, c)
			seen[c.Name] = struct{}{}
		}
	}
	for _, c := range primaryKeyColumnsOf(meta) {
		if _, ok := seen[c.Name]; !ok {
			cols = append(cols, c)
			seen[c.Name] = struct{}{}
		}
	}
	if len(cols) == 0 {
		return nil, &QueryError{HTTPStatus: 400, Message: "表「" + meta.Name + "」没有可读的列"}
	}
	return cols, nil
}
