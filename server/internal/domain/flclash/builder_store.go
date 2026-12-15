package flclash

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

const flclashBuilderStoreSchema = `
CREATE TABLE IF NOT EXISTS flclash_subscriptions (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  interval_sec INTEGER NOT NULL DEFAULT 3600,
  filter TEXT NOT NULL DEFAULT '',
  exclude_filter TEXT NOT NULL DEFAULT '',
  health_check_enabled INTEGER NOT NULL DEFAULT 1,
  health_check_url TEXT NOT NULL DEFAULT 'https://www.gstatic.com/generate_204',
  health_check_interval INTEGER NOT NULL DEFAULT 600,
  file_path TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS flclash_proxy_groups (
  name TEXT PRIMARY KEY,
  group_type TEXT NOT NULL DEFAULT 'url-test',
  use_json TEXT NOT NULL DEFAULT '[]',
  proxies_json TEXT NOT NULL DEFAULT '[]',
  filter TEXT NOT NULL DEFAULT '',
  exclude_filter TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT 'https://www.gstatic.com/generate_204',
  interval_sec INTEGER NOT NULL DEFAULT 300,
  tolerance INTEGER,
  lazy INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS flclash_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  subscription_ids_json TEXT NOT NULL DEFAULT '[]',
  proxy_group_names_json TEXT NOT NULL DEFAULT '[]',
  rule_set_bindings_json TEXT NOT NULL DEFAULT '[]',
  match_target TEXT NOT NULL DEFAULT 'DIRECT',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_applied_at INTEGER
);
CREATE TABLE IF NOT EXISTS flclash_builder_state (
  id TEXT PRIMARY KEY,
  active_profile_id TEXT,
  last_applied_at INTEGER,
  last_backup_path TEXT
);
`

type builderState struct {
	activeProfileID *string
	lastAppliedAt   *int64
	lastBackupPath  *string
}

func decodeStringArrayJSON(raw string) []string {
	var parsed []string
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return make([]string, 0)
	}
	return normalizeUniqueStringList(parsed)
}

func decodeRuleBindingsJSON(raw string) []ProfileRuleBinding {
	var parsed []ProfileRuleBinding
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return make([]ProfileRuleBinding, 0)
	}
	return normalizeRuleBindings(parsed)
}

func normalizeUniqueStringList(items []string) []string {
	seen := make(map[string]struct{}, len(items))
	out := make([]string, 0, len(items))
	for _, item := range items {
		trimmed := strings.TrimSpace(item)
		if trimmed == "" {
			continue
		}
		if _, dup := seen[trimmed]; dup {
			continue
		}
		seen[trimmed] = struct{}{}
		out = append(out, trimmed)
	}
	return out
}

func normalizeRuleBindings(items []ProfileRuleBinding) []ProfileRuleBinding {
	seen := make(map[string]struct{}, len(items))
	out := make([]ProfileRuleBinding, 0, len(items))
	for _, item := range items {
		slug := strings.TrimSpace(item.Slug)
		if !isValidRuleSetSlug(slug) {
			continue
		}
		if _, dup := seen[slug]; dup {
			continue
		}
		seen[slug] = struct{}{}
		var targetPtr *string
		if item.Target != nil {
			t := strings.TrimSpace(*item.Target)
			if t != "" {
				targetPtr = &t
			}
		}
		out = append(out, ProfileRuleBinding{Slug: slug, Target: targetPtr})
	}
	return out
}

func replaceInSlice(items []string, oldVal, newVal string) []string {
	if oldVal == "" || oldVal == newVal {
		return items
	}
	out := make([]string, 0, len(items))
	seen := make(map[string]struct{}, len(items))
	for _, item := range items {
		v := item
		if v == oldVal {
			v = newVal
		}
		if v == "" {
			continue
		}
		if _, dup := seen[v]; dup {
			continue
		}
		seen[v] = struct{}{}
		out = append(out, v)
	}
	return out
}

func removeFromSlice(items []string, target string) []string {
	out := make([]string, 0, len(items))
	for _, item := range items {
		if item != target {
			out = append(out, item)
		}
	}
	return out
}

func (s *Store) GetBuilderState() (builderState, error) {
	var st builderState
	var activeID, backupPath sql.NullString
	var lastApplied sql.NullInt64
	err := s.conn.QueryRow(
		`SELECT active_profile_id, last_applied_at, last_backup_path
		 FROM flclash_builder_state WHERE id = 'default'`,
	).Scan(&activeID, &lastApplied, &backupPath)
	if err != nil {
		if err == sql.ErrNoRows {
			return st, nil
		}
		return st, err
	}
	if activeID.Valid && strings.TrimSpace(activeID.String) != "" {
		v := activeID.String
		st.activeProfileID = &v
	}
	if lastApplied.Valid && lastApplied.Int64 > 0 {
		v := lastApplied.Int64
		st.lastAppliedAt = &v
	}
	if backupPath.Valid && strings.TrimSpace(backupPath.String) != "" {
		v := backupPath.String
		st.lastBackupPath = &v
	}
	return st, nil
}

func (s *Store) SaveBuilderAppliedState(profileID string, appliedAt int64, backupPath string) error {
	tx, err := s.conn.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(
		`INSERT INTO flclash_builder_state (id, active_profile_id, last_applied_at, last_backup_path)
		 VALUES ('default', ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   active_profile_id = excluded.active_profile_id,
		   last_applied_at = excluded.last_applied_at,
		   last_backup_path = excluded.last_backup_path`,
		profileID, appliedAt, backupPath,
	); err != nil {
		return err
	}
	if _, err := tx.Exec(
		`UPDATE flclash_profiles SET last_applied_at = ? WHERE id = ?`,
		appliedAt, profileID,
	); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) ListSubscriptions() ([]SubscriptionItem, error) {
	rows, err := s.conn.Query(
		`SELECT id, url, interval_sec, filter, exclude_filter,
		        health_check_enabled, health_check_url, health_check_interval,
		        file_path, created_at, updated_at
		 FROM flclash_subscriptions
		 ORDER BY updated_at DESC, id ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]SubscriptionItem, 0)
	for rows.Next() {
		var item SubscriptionItem
		var hcEnabled int
		if err := rows.Scan(
			&item.ID, &item.URL, &item.Interval, &item.Filter, &item.ExcludeFilter,
			&hcEnabled, &item.HealthCheckURL, &item.HealthCheckInterval,
			&item.FilePath, &item.CreatedAt, &item.UpdatedAt,
		); err != nil {
			return nil, err
		}
		item.HealthCheckEnabled = hcEnabled != 0
		out = append(out, item)
	}
	return out, rows.Err()
}

func (s *Store) UpsertSubscription(item SubscriptionItem, originalID string) (SubscriptionItem, error) {
	now := time.Now().Unix()
	tx, err := s.conn.Begin()
	if err != nil {
		return SubscriptionItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	lookupID := item.ID
	if originalID != "" && originalID != item.ID {
		lookupID = originalID
	}
	var existingCreatedAt sql.NullInt64
	_ = tx.QueryRow(`SELECT created_at FROM flclash_subscriptions WHERE id = ?`, lookupID).Scan(&existingCreatedAt)
	createdAt := now
	if existingCreatedAt.Valid && existingCreatedAt.Int64 > 0 {
		createdAt = existingCreatedAt.Int64
	}
	item.CreatedAt = createdAt
	item.UpdatedAt = now

	hcFlag := 0
	if item.HealthCheckEnabled {
		hcFlag = 1
	}

	if originalID != "" && originalID != item.ID {
		if _, err := tx.Exec(`DELETE FROM flclash_subscriptions WHERE id = ?`, originalID); err != nil {
			return SubscriptionItem{}, err
		}
		if err := cascadeRenameSubscriptionInTx(tx, originalID, item.ID); err != nil {
			return SubscriptionItem{}, err
		}
	}

	if _, err := tx.Exec(
		`INSERT INTO flclash_subscriptions (
		   id, url, interval_sec, filter, exclude_filter,
		   health_check_enabled, health_check_url, health_check_interval,
		   file_path, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   url = excluded.url,
		   interval_sec = excluded.interval_sec,
		   filter = excluded.filter,
		   exclude_filter = excluded.exclude_filter,
		   health_check_enabled = excluded.health_check_enabled,
		   health_check_url = excluded.health_check_url,
		   health_check_interval = excluded.health_check_interval,
		   file_path = excluded.file_path,
		   updated_at = excluded.updated_at`,
		item.ID, item.URL, item.Interval, item.Filter, item.ExcludeFilter,
		hcFlag, item.HealthCheckURL, item.HealthCheckInterval,
		item.FilePath, item.CreatedAt, item.UpdatedAt,
	); err != nil {
		return SubscriptionItem{}, err
	}

	if err := tx.Commit(); err != nil {
		return SubscriptionItem{}, err
	}
	return item, nil
}

func (s *Store) RemoveSubscription(id string) (bool, error) {
	tx, err := s.conn.Begin()
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec(`DELETE FROM flclash_subscriptions WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return false, nil
	}
	if err := cascadeRenameSubscriptionInTx(tx, id, ""); err != nil {
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}

func cascadeRenameSubscriptionInTx(tx *sql.Tx, oldID, newID string) error {
	rows, err := tx.Query(`SELECT name, use_json FROM flclash_proxy_groups`)
	if err != nil {
		return err
	}
	type groupUpdate struct {
		name string
		use  string
	}
	var gUpdates []groupUpdate
	for rows.Next() {
		var name, raw string
		if err := rows.Scan(&name, &raw); err != nil {
			_ = rows.Close()
			return err
		}
		list := decodeStringArrayJSON(raw)
		var next []string
		if newID == "" {
			next = removeFromSlice(list, oldID)
		} else {
			next = replaceInSlice(list, oldID, newID)
		}
		encoded, _ := json.Marshal(next)
		if string(encoded) != raw {
			gUpdates = append(gUpdates, groupUpdate{name: name, use: string(encoded)})
		}
	}
	_ = rows.Close()
	for _, u := range gUpdates {
		if _, err := tx.Exec(`UPDATE flclash_proxy_groups SET use_json = ? WHERE name = ?`, u.use, u.name); err != nil {
			return err
		}
	}

	pRows, err := tx.Query(`SELECT id, subscription_ids_json FROM flclash_profiles`)
	if err != nil {
		return err
	}
	type profUpdate struct {
		id  string
		ids string
	}
	var pUpdates []profUpdate
	for pRows.Next() {
		var id, raw string
		if err := pRows.Scan(&id, &raw); err != nil {
			_ = pRows.Close()
			return err
		}
		list := decodeStringArrayJSON(raw)
		var next []string
		if newID == "" {
			next = removeFromSlice(list, oldID)
		} else {
			next = replaceInSlice(list, oldID, newID)
		}
		encoded, _ := json.Marshal(next)
		if string(encoded) != raw {
			pUpdates = append(pUpdates, profUpdate{id: id, ids: string(encoded)})
		}
	}
	_ = pRows.Close()
	for _, u := range pUpdates {
		if _, err := tx.Exec(`UPDATE flclash_profiles SET subscription_ids_json = ? WHERE id = ?`, u.ids, u.id); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) ListProxyGroups() ([]ProxyGroupItem, error) {
	rows, err := s.conn.Query(
		`SELECT name, group_type, use_json, proxies_json, filter, exclude_filter,
		        url, interval_sec, tolerance, lazy, created_at, updated_at
		 FROM flclash_proxy_groups
		 ORDER BY sort_order ASC, name ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]ProxyGroupItem, 0)
	for rows.Next() {
		var g ProxyGroupItem
		var useJSON, proxiesJSON string
		var tol sql.NullInt64
		var lazyFlag int
		if err := rows.Scan(
			&g.Name, &g.Type, &useJSON, &proxiesJSON, &g.Filter, &g.ExcludeFilter,
			&g.URL, &g.Interval, &tol, &lazyFlag, &g.CreatedAt, &g.UpdatedAt,
		); err != nil {
			return nil, err
		}
		g.Use = decodeStringArrayJSON(useJSON)
		g.Proxies = decodeStringArrayJSON(proxiesJSON)
		g.Lazy = lazyFlag != 0
		if tol.Valid {
			v := int(tol.Int64)
			g.Tolerance = &v
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

func (s *Store) UpsertProxyGroup(item ProxyGroupItem, originalName string, sortOrder int) (ProxyGroupItem, error) {
	now := time.Now().Unix()
	tx, err := s.conn.Begin()
	if err != nil {
		return ProxyGroupItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	lookupName := item.Name
	if originalName != "" && originalName != item.Name {
		lookupName = originalName
	}
	var existingCreatedAt, existingOrder sql.NullInt64
	_ = tx.QueryRow(`SELECT created_at, sort_order FROM flclash_proxy_groups WHERE name = ?`, lookupName).Scan(&existingCreatedAt, &existingOrder)
	createdAt := now
	if existingCreatedAt.Valid && existingCreatedAt.Int64 > 0 {
		createdAt = existingCreatedAt.Int64
	}
	if sortOrder < 0 {
		if existingOrder.Valid {
			sortOrder = int(existingOrder.Int64)
		} else {
			var maxOrder sql.NullInt64
			_ = tx.QueryRow(`SELECT COALESCE(MAX(sort_order), -1) FROM flclash_proxy_groups`).Scan(&maxOrder)
			sortOrder = int(maxOrder.Int64) + 1
		}
	}

	item.Use = normalizeUniqueStringList(item.Use)
	item.Proxies = normalizeUniqueStringList(item.Proxies)
	item.CreatedAt = createdAt
	item.UpdatedAt = now

	useJSON, _ := json.Marshal(item.Use)
	proxiesJSON, _ := json.Marshal(item.Proxies)
	lazyFlag := 0
	if item.Lazy {
		lazyFlag = 1
	}
	var tolArg any
	if item.Tolerance != nil {
		tolArg = *item.Tolerance
	}

	if originalName != "" && originalName != item.Name {
		if _, err := tx.Exec(`DELETE FROM flclash_proxy_groups WHERE name = ?`, originalName); err != nil {
			return ProxyGroupItem{}, err
		}
		if err := cascadeRenameProxyGroupInTx(tx, originalName, item.Name); err != nil {
			return ProxyGroupItem{}, err
		}
	}

	if _, err := tx.Exec(
		`INSERT INTO flclash_proxy_groups (
		   name, group_type, use_json, proxies_json, filter, exclude_filter,
		   url, interval_sec, tolerance, lazy, sort_order, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(name) DO UPDATE SET
		   group_type = excluded.group_type,
		   use_json = excluded.use_json,
		   proxies_json = excluded.proxies_json,
		   filter = excluded.filter,
		   exclude_filter = excluded.exclude_filter,
		   url = excluded.url,
		   interval_sec = excluded.interval_sec,
		   tolerance = excluded.tolerance,
		   lazy = excluded.lazy,
		   sort_order = excluded.sort_order,
		   updated_at = excluded.updated_at`,
		item.Name, item.Type, string(useJSON), string(proxiesJSON), item.Filter, item.ExcludeFilter,
		item.URL, item.Interval, tolArg, lazyFlag, sortOrder, item.CreatedAt, item.UpdatedAt,
	); err != nil {
		return ProxyGroupItem{}, err
	}

	if err := tx.Commit(); err != nil {
		return ProxyGroupItem{}, err
	}
	return item, nil
}

func (s *Store) RemoveProxyGroup(name string) (bool, error) {
	tx, err := s.conn.Begin()
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec(`DELETE FROM flclash_proxy_groups WHERE name = ?`, name)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return false, nil
	}
	if err := cascadeRenameProxyGroupInTx(tx, name, ""); err != nil {
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}

func cascadeRenameProxyGroupInTx(tx *sql.Tx, oldName, newName string) error {
	// 更新其它代理组中的 proxies 引用
	gRows, err := tx.Query(`SELECT name, proxies_json FROM flclash_proxy_groups`)
	if err != nil {
		return err
	}
	type gUpdate struct {
		name    string
		proxies string
	}
	var gUpdates []gUpdate
	for gRows.Next() {
		var name, raw string
		if err := gRows.Scan(&name, &raw); err != nil {
			_ = gRows.Close()
			return err
		}
		list := decodeStringArrayJSON(raw)
		var next []string
		if newName == "" {
			next = removeFromSlice(list, oldName)
		} else {
			next = replaceInSlice(list, oldName, newName)
		}
		encoded, _ := json.Marshal(next)
		if string(encoded) != raw {
			gUpdates = append(gUpdates, gUpdate{name: name, proxies: string(encoded)})
		}
	}
	_ = gRows.Close()
	for _, u := range gUpdates {
		if _, err := tx.Exec(`UPDATE flclash_proxy_groups SET proxies_json = ? WHERE name = ?`, u.proxies, u.name); err != nil {
			return err
		}
	}

	// 更新规则集默认出口
	if newName != "" {
		if _, err := tx.Exec(`UPDATE flclash_rule_sets SET default_target = ? WHERE default_target = ?`, newName, oldName); err != nil {
			return err
		}
	}

	// 更新方案中的组名列表、规则集覆写目标和 MATCH 目标
	pRows, err := tx.Query(`SELECT id, proxy_group_names_json, rule_set_bindings_json, match_target FROM flclash_profiles`)
	if err != nil {
		return err
	}
	type pUpdate struct {
		id       string
		groups   string
		bindings string
		match    string
	}
	var pUpdates []pUpdate
	for pRows.Next() {
		var id, groupsRaw, bindingsRaw, matchTarget string
		if err := pRows.Scan(&id, &groupsRaw, &bindingsRaw, &matchTarget); err != nil {
			_ = pRows.Close()
			return err
		}
		groups := decodeStringArrayJSON(groupsRaw)
		if newName == "" {
			groups = removeFromSlice(groups, oldName)
		} else {
			groups = replaceInSlice(groups, oldName, newName)
		}
		bindings := decodeRuleBindingsJSON(bindingsRaw)
		for i := range bindings {
			if bindings[i].Target != nil && *bindings[i].Target == oldName {
				if newName == "" {
					bindings[i].Target = nil
				} else {
					v := newName
					bindings[i].Target = &v
				}
			}
		}
		nextMatch := matchTarget
		if nextMatch == oldName && newName != "" {
			nextMatch = newName
		}
		nextGroupsJSON, _ := json.Marshal(groups)
		nextBindingsJSON, _ := json.Marshal(bindings)
		if string(nextGroupsJSON) != groupsRaw || string(nextBindingsJSON) != bindingsRaw || nextMatch != matchTarget {
			pUpdates = append(pUpdates, pUpdate{
				id:       id,
				groups:   string(nextGroupsJSON),
				bindings: string(nextBindingsJSON),
				match:    nextMatch,
			})
		}
	}
	_ = pRows.Close()
	for _, u := range pUpdates {
		if _, err := tx.Exec(
			`UPDATE flclash_profiles SET proxy_group_names_json = ?, rule_set_bindings_json = ?, match_target = ? WHERE id = ?`,
			u.groups, u.bindings, u.match, u.id,
		); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) removeRuleSetFromProfiles(slug string) error {
	rows, err := s.conn.Query(`SELECT id, rule_set_bindings_json FROM flclash_profiles`)
	if err != nil {
		return err
	}
	type pUpdate struct {
		id       string
		bindings string
	}
	var updates []pUpdate
	for rows.Next() {
		var id, raw string
		if err := rows.Scan(&id, &raw); err != nil {
			_ = rows.Close()
			return err
		}
		bindings := decodeRuleBindingsJSON(raw)
		filtered := make([]ProfileRuleBinding, 0, len(bindings))
		changed := false
		for _, b := range bindings {
			if b.Slug == slug {
				changed = true
				continue
			}
			filtered = append(filtered, b)
		}
		if changed {
			encoded, _ := json.Marshal(filtered)
			updates = append(updates, pUpdate{id: id, bindings: string(encoded)})
		}
	}
	_ = rows.Close()
	for _, u := range updates {
		if _, err := s.conn.Exec(`UPDATE flclash_profiles SET rule_set_bindings_json = ? WHERE id = ?`, u.bindings, u.id); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) ListProfiles() ([]ConfigProfile, error) {
	rows, err := s.conn.Query(
		`SELECT id, name, description, subscription_ids_json, proxy_group_names_json,
		        rule_set_bindings_json, match_target, created_at, updated_at, last_applied_at
		 FROM flclash_profiles
		 ORDER BY updated_at DESC, id ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]ConfigProfile, 0)
	for rows.Next() {
		p, err := scanProfileRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) GetProfile(id string) (*ConfigProfile, error) {
	if !isValidRuleSetSlug(id) {
		return nil, nil
	}
	row := s.conn.QueryRow(
		`SELECT id, name, description, subscription_ids_json, proxy_group_names_json,
		        rule_set_bindings_json, match_target, created_at, updated_at, last_applied_at
		 FROM flclash_profiles WHERE id = ?`,
		id,
	)
	p, err := scanProfileRow(row)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

type profileScanner interface {
	Scan(dest ...any) error
}

func scanProfileRow(scanner profileScanner) (ConfigProfile, error) {
	var p ConfigProfile
	var subJSON, grpJSON, bindJSON string
	var lastApplied sql.NullInt64
	if err := scanner.Scan(
		&p.ID, &p.Name, &p.Description, &subJSON, &grpJSON,
		&bindJSON, &p.MatchTarget, &p.CreatedAt, &p.UpdatedAt, &lastApplied,
	); err != nil {
		return ConfigProfile{}, err
	}
	p.SubscriptionIDs = decodeStringArrayJSON(subJSON)
	p.ProxyGroupNames = decodeStringArrayJSON(grpJSON)
	p.RuleSetBindings = decodeRuleBindingsJSON(bindJSON)
	if lastApplied.Valid && lastApplied.Int64 > 0 {
		v := lastApplied.Int64
		p.LastAppliedAt = &v
	}
	return p, nil
}

func (s *Store) UpsertProfile(id string, body UpsertProfileBody) (ConfigProfile, error) {
	if !isValidRuleSetSlug(id) {
		return ConfigProfile{}, fmt.Errorf("invalid profile id: %s", id)
	}
	now := time.Now().Unix()
	existing, err := s.GetProfile(id)
	if err != nil {
		return ConfigProfile{}, err
	}
	createdAt := now
	var lastAppliedAt *int64
	if existing != nil {
		createdAt = existing.CreatedAt
		lastAppliedAt = existing.LastAppliedAt
	}

	subs := normalizeUniqueStringList(body.SubscriptionIDs)
	groups := normalizeUniqueStringList(body.ProxyGroupNames)
	bindings := normalizeRuleBindings(body.RuleSetBindings)
	matchTarget := strings.TrimSpace(body.MatchTarget)
	if matchTarget == "" {
		matchTarget = "DIRECT"
	}

	subJSON, _ := json.Marshal(subs)
	grpJSON, _ := json.Marshal(groups)
	bindJSON, _ := json.Marshal(bindings)

	if _, err := s.conn.Exec(
		`INSERT INTO flclash_profiles (
		   id, name, description, subscription_ids_json, proxy_group_names_json,
		   rule_set_bindings_json, match_target, created_at, updated_at, last_applied_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   name = excluded.name,
		   description = excluded.description,
		   subscription_ids_json = excluded.subscription_ids_json,
		   proxy_group_names_json = excluded.proxy_group_names_json,
		   rule_set_bindings_json = excluded.rule_set_bindings_json,
		   match_target = excluded.match_target,
		   updated_at = excluded.updated_at`,
		id, strings.TrimSpace(body.Name), strings.TrimSpace(body.Description),
		string(subJSON), string(grpJSON), string(bindJSON), matchTarget,
		createdAt, now, lastAppliedAt,
	); err != nil {
		return ConfigProfile{}, err
	}
	return ConfigProfile{
		ID:              id,
		Name:            strings.TrimSpace(body.Name),
		Description:     strings.TrimSpace(body.Description),
		SubscriptionIDs: subs,
		ProxyGroupNames: groups,
		RuleSetBindings: bindings,
		MatchTarget:     matchTarget,
		CreatedAt:       createdAt,
		UpdatedAt:       now,
		LastAppliedAt:   lastAppliedAt,
	}, nil
}

func (s *Store) RemoveProfile(id string) (bool, error) {
	if !isValidRuleSetSlug(id) {
		return false, nil
	}
	tx, err := s.conn.Begin()
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec(`DELETE FROM flclash_profiles WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		_, _ = tx.Exec(`UPDATE flclash_builder_state SET active_profile_id = NULL WHERE active_profile_id = ?`, id)
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return n > 0, nil
}
