package traffic

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"path/filepath"
	"runtime"
	"sort"
	"sync"
	"time"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/tasks"
)

type pidTotals struct {
	bytesIn  int64
	bytesOut int64
}

type Service struct {
	store *Store

	mu         sync.Mutex
	lastTotals map[int]pidTotals
	lastError  string
	sampling   bool
	running    bool
	stopCh     chan struct{}
	wg         sync.WaitGroup
}

func NewService(cfg *config.Config, runner *tasks.Runner) (*Service, error) {
	store, err := NewStore(cfg.CacheDatabaseFile)
	if err != nil {
		return nil, err
	}
	legacyFile := filepath.Join(cfg.DataDir, "traffic.sqlite3")
	_ = store.MigrateLegacy(cfg.CacheDatabaseFile, legacyFile)

	svc := &Service{
		store:      store,
		lastTotals: make(map[int]pidTotals),
	}
	if runner != nil {
		svc.RegisterTasks(runner)
	}
	return svc, nil
}

func (s *Service) RegisterTasks(runner *tasks.Runner) {
	runner.Register(TaskKindSave, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		savedBy := "manual"
		if m, ok := payload.(map[string]any); ok {
			if v, ok := m["savedBy"].(string); ok && (v == "manual" || v == "scheduled") {
				savedBy = v
			}
		}
		res, err := s.CaptureSnapshot(ctx, savedBy, report)
		if err != nil {
			return tasks.Outcome{}, err
		}
		msg := fmt.Sprintf("已保存快照 %s", res.RangeText)
		return tasks.Outcome{Status: tasks.StatusDone, Result: res, Message: &msg}, nil
	})

	runner.Register(TaskKindMerge, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		ids := extractStringSlice(payload, "ids")
		if len(ids) < 2 {
			return tasks.Outcome{}, errors.New("合并快照至少需要选择 2 份快照")
		}
		remaining, err := s.MergeSnapshots(ids, report)
		if err != nil {
			return tasks.Outcome{}, err
		}
		msg := fmt.Sprintf("已把 %d 份快照合并成一份", len(ids))
		return tasks.Outcome{
			Status:  tasks.StatusDone,
			Result:  SnapshotMutationResult{SnapshotIDs: remaining},
			Message: &msg,
		}, nil
	})

	runner.Register(TaskKindDelete, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		ids := extractStringSlice(payload, "ids")
		if len(ids) < 1 {
			return tasks.Outcome{}, errors.New("请至少选择 1 份快照")
		}
		remaining, err := s.DeleteSnapshots(ids, report)
		if err != nil {
			return tasks.Outcome{}, err
		}
		msg := fmt.Sprintf("已删除 %d 份快照，受影响的后继快照已重新计算", len(ids))
		return tasks.Outcome{
			Status:  tasks.StatusDone,
			Result:  SnapshotMutationResult{SnapshotIDs: remaining},
			Message: &msg,
		}, nil
	})
}

func extractStringSlice(payload any, key string) []string {
	m, ok := payload.(map[string]any)
	if !ok {
		return nil
	}
	raw, ok := m[key]
	if !ok {
		return nil
	}
	switch v := raw.(type) {
	case []string:
		return v
	case []any:
		out := make([]string, 0, len(v))
		for _, item := range v {
			if s, ok := item.(string); ok {
				out = append(out, s)
			}
		}
		return out
	default:
		return nil
	}
}

func (s *Service) Start() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if runtime.GOOS != "darwin" {
		s.lastError = "当前系统不支持 nettop 进程流量采样"
		return
	}
	if s.running {
		return
	}
	s.running = true
	s.stopCh = make(chan struct{})
	stopCh := s.stopCh
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.SampleOnce(context.Background())
		ticker := time.NewTicker(time.Duration(SampleIntervalSeconds) * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-stopCh:
				return
			case <-ticker.C:
				s.SampleOnce(context.Background())
			}
		}
	}()
}

func (s *Service) Stop() {
	s.mu.Lock()
	if !s.running {
		s.mu.Unlock()
		return
	}
	s.running = false
	close(s.stopCh)
	s.mu.Unlock()
	s.wg.Wait()
}

func (s *Service) Close() error {
	s.Stop()
	return s.store.Close()
}

func (s *Service) SampleOnce(ctx context.Context) {
	s.mu.Lock()
	if s.sampling {
		s.mu.Unlock()
		return
	}
	s.sampling = true
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		s.sampling = false
		s.mu.Unlock()
	}()

	var (
		traffic   []ProcessTraffic
		trafficEr error
		procs     map[int]ProcessDetails
		wg        sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		traffic, trafficEr = snapshotTraffic(ctx)
	}()
	go func() {
		defer wg.Done()
		p, err := snapshotProcesses(ctx)
		if err == nil {
			procs = p
		} else {
			procs = map[int]ProcessDetails{}
		}
	}()
	wg.Wait()

	if trafficEr != nil {
		s.mu.Lock()
		s.lastError = trafficEr.Error()
		s.mu.Unlock()
		return
	}

	ts := time.Now().Unix()
	nextTotals := make(map[int]pidTotals, len(traffic))
	var rows []SampleRow

	s.mu.Lock()
	prevTotals := s.lastTotals
	s.mu.Unlock()

	for _, item := range traffic {
		nextTotals[item.PID] = pidTotals{bytesIn: item.BytesIn, bytesOut: item.BytesOut}
		prev, existed := prevTotals[item.PID]
		var deltaIn, deltaOut int64
		if existed {
			deltaIn = maxInt64(item.BytesIn-prev.bytesIn, 0)
			deltaOut = maxInt64(item.BytesOut-prev.bytesOut, 0)
		} else {
			deltaIn = item.BytesIn
			deltaOut = item.BytesOut
		}
		if deltaIn == 0 && deltaOut == 0 {
			continue
		}
		details := procs[item.PID]
		rows = append(rows, SampleRow{
			TS:       ts,
			Name:     item.Name,
			Label:    processLabel(item.Name, details.Command),
			Parent:   details.ParentName,
			Command:  details.Command,
			PID:      item.PID,
			BytesIn:  deltaIn,
			BytesOut: deltaOut,
		})
	}

	s.mu.Lock()
	s.lastTotals = nextTotals
	s.mu.Unlock()

	if err := s.store.InsertSamples(rows); err != nil {
		s.mu.Lock()
		s.lastError = err.Error()
		s.mu.Unlock()
		return
	}

	s.mu.Lock()
	s.lastError = ""
	s.mu.Unlock()
}

func (s *Service) Status() TrafficStatus {
	bytesIn, bytesOut := s.store.LatestSampleDelta()
	s.mu.Lock()
	running := s.running
	s.mu.Unlock()
	return TrafficStatus{
		Running:         running,
		IntervalSeconds: SampleIntervalSeconds,
		SampledAt:       s.store.LatestSampleTimestamp(),
		DownloadRate:    float64(bytesOut) / float64(SampleIntervalSeconds),
		UploadRate:      float64(bytesIn) / float64(SampleIntervalSeconds),
	}
}

func shortStamp(unixSec int64) string {
	return time.Unix(unixSec, 0).Local().Format("01-02 15:04")
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

func runningPIDs(ctx context.Context) map[int]struct{} {
	procs, err := snapshotProcesses(ctx)
	if err != nil {
		return nil
	}
	out := make(map[int]struct{}, len(procs))
	for pid := range procs {
		out[pid] = struct{}{}
	}
	return out
}

type aggregateInput struct {
	name     string
	label    string
	parent   string
	command  string
	pid      int
	bytesIn  int64
	bytesOut int64
}

func aggregate(rows []aggregateInput, activePIDs map[int]struct{}, ports map[int][]int) []TrafficGroup {
	type childAcc struct {
		label      string
		scriptName string
		parent     string
		pids       []int
		pidSeen    map[int]struct{}
		bytesIn    int64
		bytesOut   int64
		command    string
	}
	type groupAcc struct {
		bytesIn    int64
		bytesOut   int64
		childOrder []string
		children   map[string]*childAcc
	}

	var groupOrder []string
	groups := make(map[string]*groupAcc)

	for _, row := range rows {
		g := groups[row.name]
		if g == nil {
			g = &groupAcc{children: make(map[string]*childAcc)}
			groups[row.name] = g
			groupOrder = append(groupOrder, row.name)
		}
		g.bytesIn += row.bytesIn
		g.bytesOut += row.bytesOut

		childKey := row.label + "\x01" + row.parent + "\x01" + row.command
		c := g.children[childKey]
		if c == nil {
			c = &childAcc{
				label:      row.label,
				scriptName: scriptName(row.label, row.name),
				parent:     row.parent,
				pidSeen:    make(map[int]struct{}),
				command:    row.command,
			}
			g.children[childKey] = c
			g.childOrder = append(g.childOrder, childKey)
		}
		c.bytesIn += row.bytesIn
		c.bytesOut += row.bytesOut
		if _, ok := c.pidSeen[row.pid]; !ok {
			c.pidSeen[row.pid] = struct{}{}
			c.pids = append(c.pids, row.pid)
		}
	}

	out := make([]TrafficGroup, 0, len(groupOrder))
	for _, name := range groupOrder {
		g := groups[name]
		children := make([]TrafficChild, 0, len(g.childOrder))
		for _, ck := range g.childOrder {
			c := g.children[ck]
			sortedPIDs := append([]int{}, c.pids...)
			sort.Ints(sortedPIDs)
			if len(sortedPIDs) > 64 {
				sortedPIDs = sortedPIDs[:64]
			}
			portSet := make(map[int]struct{})
			for _, pid := range sortedPIDs {
				for _, p := range ports[pid] {
					portSet[p] = struct{}{}
				}
			}
			childPorts := make([]int, 0, len(portSet))
			for p := range portSet {
				childPorts = append(childPorts, p)
			}
			sort.Ints(childPorts)

			var isRunning *bool
			if activePIDs != nil {
				alive := false
				for _, pid := range sortedPIDs {
					if _, ok := activePIDs[pid]; ok {
						alive = true
						break
					}
				}
				isRunning = &alive
			}
			children = append(children, TrafficChild{
				Label:      c.label,
				ScriptName: c.scriptName,
				Parent:     c.parent,
				PIDs:       sortedPIDs,
				Ports:      childPorts,
				Running:    isRunning,
				BytesIn:    c.bytesIn,
				BytesOut:   c.bytesOut,
				Command:    c.command,
			})
		}
		sort.SliceStable(children, func(i, j int) bool {
			return (children[i].BytesIn + children[i].BytesOut) > (children[j].BytesIn + children[j].BytesOut)
		})
		out = append(out, TrafficGroup{
			Name:     name,
			BytesIn:  g.bytesIn,
			BytesOut: g.bytesOut,
			Children: children,
		})
	}
	return out
}

func entryFromSamples(samples []SampleRow, portMap map[int][]int) []SnapshotEntryRow {
	inputs := make([]aggregateInput, len(samples))
	for i, r := range samples {
		inputs[i] = aggregateInput{
			name:     r.Name,
			label:    r.Label,
			parent:   r.Parent,
			command:  r.Command,
			pid:      r.PID,
			bytesIn:  r.BytesIn,
			bytesOut: r.BytesOut,
		}
	}
	groups := aggregate(inputs, nil, portMap)
	var out []SnapshotEntryRow
	for _, g := range groups {
		for _, c := range g.Children {
			out = append(out, SnapshotEntryRow{
				Name:     g.Name,
				Label:    c.Label,
				Parent:   c.Parent,
				Command:  c.Command,
				Ports:    c.Ports,
				PIDs:     c.PIDs,
				BytesIn:  c.BytesIn,
				BytesOut: c.BytesOut,
			})
		}
	}
	return out
}

func mergeEntries(base, extra []SnapshotEntryRow) []SnapshotEntryRow {
	var order []string
	merged := make(map[string]*SnapshotEntryRow)
	all := make([]SnapshotEntryRow, 0, len(base)+len(extra))
	all = append(all, base...)
	all = append(all, extra...)

	for _, e := range all {
		key := e.Name + "\x01" + e.Label + "\x01" + e.Parent + "\x01" + e.Command
		existing := merged[key]
		if existing == nil {
			cp := e
			cp.Ports = append([]int{}, e.Ports...)
			cp.PIDs = append([]int{}, e.PIDs...)
			merged[key] = &cp
			order = append(order, key)
			continue
		}
		existing.BytesIn += e.BytesIn
		existing.BytesOut += e.BytesOut
		existing.Ports = unionInts(existing.Ports, e.Ports)
		existing.PIDs = unionInts(existing.PIDs, e.PIDs)
	}
	out := make([]SnapshotEntryRow, 0, len(order))
	for _, k := range order {
		out = append(out, *merged[k])
	}
	return out
}

func unionInts(a, b []int) []int {
	seen := make(map[int]struct{}, len(a)+len(b))
	out := make([]int, 0, len(a)+len(b))
	for _, v := range a {
		if _, ok := seen[v]; !ok {
			seen[v] = struct{}{}
			out = append(out, v)
		}
	}
	for _, v := range b {
		if _, ok := seen[v]; !ok {
			seen[v] = struct{}{}
			out = append(out, v)
		}
	}
	return out
}

func toSnapshot(row SnapshotRow, entries []SnapshotEntryRow, activePIDs map[int]struct{}, ports map[int][]int) TrafficSnapshot {
	inputs := make([]aggregateInput, len(entries))
	for i, e := range entries {
		pid := 0
		if len(e.PIDs) > 0 {
			pid = e.PIDs[0]
		}
		inputs[i] = aggregateInput{
			name:     e.Name,
			label:    e.Label,
			parent:   e.Parent,
			command:  e.Command,
			pid:      pid,
			bytesIn:  e.BytesIn,
			bytesOut: e.BytesOut,
		}
	}
	groups := aggregate(inputs, activePIDs, ports)
	return TrafficSnapshot{
		ID:        row.ID,
		SavedAt:   row.SavedAt,
		FromAt:    row.FromAt,
		ToAt:      row.ToAt,
		RangeText: fmt.Sprintf("%s ~ %s", shortStamp(row.FromAt), shortStamp(row.ToAt)),
		SavedBy:   row.SavedBy,
		BytesIn:   row.BytesIn,
		BytesOut:  row.BytesOut,
		Groups:    groups,
	}
}

func (s *Service) ListSnapshots(ctx context.Context) ([]TrafficSnapshot, error) {
	rows, err := s.store.ListSnapshotRows()
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return []TrafficSnapshot{}, nil
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	entries, err := s.store.ListEntries(ids)
	if err != nil {
		return nil, err
	}
	bySnap := make(map[string][]SnapshotEntryRow)
	var allPIDs []int
	for _, e := range entries {
		bySnap[e.SnapshotID] = append(bySnap[e.SnapshotID], e)
		allPIDs = append(allPIDs, e.PIDs...)
	}

	var (
		active  map[int]struct{}
		ports   map[int][]int
		portsEr error
		wg      sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		active = runningPIDs(ctx)
	}()
	go func() {
		defer wg.Done()
		ports, portsEr = snapshotPorts(ctx, allPIDs, nil)
	}()
	wg.Wait()
	if portsEr != nil {
		return nil, portsEr
	}

	out := make([]TrafficSnapshot, len(rows))
	for i, r := range rows {
		out[i] = toSnapshot(r, bySnap[r.ID], active, ports)
	}
	return out, nil
}

func (s *Service) RealtimeGroups(ctx context.Context) (TrafficGroupsResponse, error) {
	ts := s.store.LatestSampleTimestamp()
	if ts == nil {
		return TrafficGroupsResponse{
			Scope:  "实时（还没有采样）",
			Groups: []TrafficGroup{},
		}, nil
	}
	samples, err := s.store.ListSamples(*ts, *ts+1)
	if err != nil {
		return TrafficGroupsResponse{}, err
	}
	pids := make([]int, len(samples))
	for i, r := range samples {
		pids[i] = r.PID
	}
	var (
		active  map[int]struct{}
		ports   map[int][]int
		portsEr error
		wg      sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		active = runningPIDs(ctx)
	}()
	go func() {
		defer wg.Done()
		ports, portsEr = snapshotPorts(ctx, pids, nil)
	}()
	wg.Wait()
	if portsEr != nil {
		return TrafficGroupsResponse{}, portsEr
	}
	inputs := make([]aggregateInput, len(samples))
	for i, r := range samples {
		inputs[i] = aggregateInput{
			name:     r.Name,
			label:    r.Label,
			parent:   r.Parent,
			command:  r.Command,
			pid:      r.PID,
			bytesIn:  r.BytesIn,
			bytesOut: r.BytesOut,
		}
	}
	return TrafficGroupsResponse{
		Scope:  fmt.Sprintf("实时（%s 起 %d 秒）", shortStamp(*ts), SampleIntervalSeconds),
		Groups: aggregate(inputs, active, ports),
	}, nil
}

func (s *Service) GroupsForSnapshots(ctx context.Context, ids []string) (TrafficGroupsResponse, error) {
	allRows, err := s.store.ListSnapshotRows()
	if err != nil {
		return TrafficGroupsResponse{}, err
	}
	want := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		want[id] = struct{}{}
	}
	var rows []SnapshotRow
	for _, r := range allRows {
		if _, ok := want[r.ID]; ok {
			rows = append(rows, r)
		}
	}
	if len(rows) == 0 {
		return TrafficGroupsResponse{Scope: "未选择快照", Groups: []TrafficGroup{}}, nil
	}
	snapIDs := make([]string, len(rows))
	for i, r := range rows {
		snapIDs[i] = r.ID
	}
	entries, err := s.store.ListEntries(snapIDs)
	if err != nil {
		return TrafficGroupsResponse{}, err
	}
	var pids []int
	for _, e := range entries {
		pids = append(pids, e.PIDs...)
	}
	var (
		active  map[int]struct{}
		ports   map[int][]int
		portsEr error
		wg      sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		active = runningPIDs(ctx)
	}()
	go func() {
		defer wg.Done()
		ports, portsEr = snapshotPorts(ctx, pids, nil)
	}()
	wg.Wait()
	if portsEr != nil {
		return TrafficGroupsResponse{}, portsEr
	}

	merged := mergeEntries(nil, entries)
	inputs := make([]aggregateInput, len(merged))
	for i, e := range merged {
		pid := 0
		if len(e.PIDs) > 0 {
			pid = e.PIDs[0]
		}
		inputs[i] = aggregateInput{
			name:     e.Name,
			label:    e.Label,
			parent:   e.Parent,
			command:  e.Command,
			pid:      pid,
			bytesIn:  e.BytesIn,
			bytesOut: e.BytesOut,
		}
	}
	oldest := rows[0].FromAt
	newest := rows[0].ToAt
	for _, r := range rows[1:] {
		if r.FromAt < oldest {
			oldest = r.FromAt
		}
		if r.ToAt > newest {
			newest = r.ToAt
		}
	}
	scope := fmt.Sprintf("快照合计（%d 份）", len(rows))
	if len(rows) == 1 {
		scope = fmt.Sprintf("快照 %s ~ %s", shortStamp(oldest), shortStamp(newest))
	}
	return TrafficGroupsResponse{
		Scope:  scope,
		Groups: aggregate(inputs, active, ports),
	}, nil
}

func (s *Service) snapshotStartTime() int64 {
	rows, err := s.store.ListSnapshotRows()
	if err == nil && len(rows) > 0 {
		return rows[0].ToAt
	}
	if ts := s.store.LatestSampleTimestamp(); ts != nil {
		return *ts
	}
	return time.Now().Unix()
}

func (s *Service) CaptureSnapshot(ctx context.Context, savedBy string, report func(tasks.Progress)) (SnapshotSaveResult, error) {
	now := time.Now().Unix()
	fromAt := s.snapshotStartTime()
	if report != nil {
		zero := int64(0)
		report(tasks.Progress{Stage: "读取采样", Current: &zero})
	}
	samples, err := s.store.ListSamples(fromAt, now+1)
	if err != nil {
		return SnapshotSaveResult{}, err
	}
	pids := make([]int, len(samples))
	for i, r := range samples {
		pids[i] = r.PID
	}
	if report != nil {
		zero := int64(0)
		tot := int64(len(pids))
		report(tasks.Progress{Stage: fmt.Sprintf("查询 %d 个进程的端口", len(pids)), Current: &zero, Total: &tot})
	}
	ports, err := snapshotPorts(ctx, pids, func(done, total int) {
		if report != nil {
			d, t := int64(done), int64(total)
			report(tasks.Progress{Stage: "查询进程端口", Current: &d, Total: &t})
		}
	})
	if err != nil {
		return SnapshotSaveResult{}, err
	}
	entries := entryFromSamples(samples, ports)
	var sumIn, sumOut int64
	for _, e := range entries {
		sumIn += e.BytesIn
		sumOut += e.BytesOut
	}
	b := make([]byte, 3)
	_, _ = rand.Read(b)
	row := SnapshotRow{
		ID:       fmt.Sprintf("snapshot-%d-%s", now, hex.EncodeToString(b)),
		SavedAt:  now,
		FromAt:   fromAt,
		ToAt:     now,
		SavedBy:  savedBy,
		BytesIn:  sumIn,
		BytesOut: sumOut,
	}
	if report != nil {
		zero := int64(0)
		tot := int64(len(entries))
		report(tasks.Progress{Stage: fmt.Sprintf("写入 %d 条明细", len(entries)), Current: &zero, Total: &tot})
	}
	if err := s.store.InsertSnapshot(row, entries); err != nil {
		return SnapshotSaveResult{}, err
	}
	if report != nil {
		tot := int64(len(entries))
		report(tasks.Progress{Stage: "写入完成", Current: &tot, Total: &tot})
	}
	return SnapshotSaveResult{
		SnapshotID: row.ID,
		RangeText:  fmt.Sprintf("%s ~ %s", shortStamp(row.FromAt), shortStamp(row.ToAt)),
	}, nil
}

func (s *Service) DeleteSnapshots(ids []string, report func(tasks.Progress)) ([]string, error) {
	want := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		want[id] = struct{}{}
	}
	var remaining []string
	var total int
	err := s.store.WithTx(func(tx *sql.Tx) error {
		rows, err := listSnapshotRowsQ(tx)
		if err != nil {
			return err
		}
		ascending := append([]SnapshotRow{}, rows...)
		sort.Slice(ascending, func(i, j int) bool { return ascending[i].SavedAt < ascending[j].SavedAt })

		var targets []SnapshotRow
		for _, r := range ascending {
			if _, ok := want[r.ID]; ok {
				targets = append(targets, r)
			}
		}
		total = len(targets)

		for idx, row := range targets {
			if report != nil {
				cur, tot := int64(idx), int64(total)
				report(tasks.Progress{Stage: "重算增量链", Current: &cur, Total: &tot, Message: row.ID})
			}
			current, err := listSnapshotRowsQ(tx)
			if err != nil {
				return err
			}
			sort.Slice(current, func(i, j int) bool { return current[i].SavedAt < current[j].SavedAt })

			pos := -1
			for i, item := range current {
				if item.ID == row.ID {
					pos = i
					break
				}
			}
			if pos < 0 {
				return errors.New("快照在重算时不存在")
			}
			actualRow := current[pos]
			if pos+1 >= len(current) {
				if err := deleteSnapshotQ(tx, row.ID); err != nil {
					return err
				}
				continue
			}
			following := current[pos+1]
			followingEntries, err := listEntriesQ(tx, []string{following.ID})
			if err != nil {
				return err
			}
			removedEntries, err := listEntriesQ(tx, []string{row.ID})
			if err != nil {
				return err
			}
			merged := mergeEntries(followingEntries, removedEntries)
			var sumIn, sumOut int64
			for _, e := range merged {
				sumIn += e.BytesIn
				sumOut += e.BytesOut
			}
			updated := following
			updated.FromAt = actualRow.FromAt
			updated.BytesIn = sumIn
			updated.BytesOut = sumOut
			if err := replaceSnapshotQ(tx, updated, merged); err != nil {
				return err
			}
			if err := deleteSnapshotQ(tx, row.ID); err != nil {
				return err
			}
		}

		finalRows, err := listSnapshotRowsQ(tx)
		if err != nil {
			return err
		}
		remaining = make([]string, len(finalRows))
		for i, r := range finalRows {
			remaining[i] = r.ID
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if report != nil {
		tot := int64(total)
		report(tasks.Progress{Stage: "完成", Current: &tot, Total: &tot})
	}
	if remaining == nil {
		remaining = []string{}
	}
	return remaining, nil
}

func (s *Service) MergeSnapshots(ids []string, report func(tasks.Progress)) ([]string, error) {
	want := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		want[id] = struct{}{}
	}
	var remaining []string
	var total int
	err := s.store.WithTx(func(tx *sql.Tx) error {
		allRows, err := listSnapshotRowsQ(tx)
		if err != nil {
			return err
		}
		var rows []SnapshotRow
		for _, r := range allRows {
			if _, ok := want[r.ID]; ok {
				rows = append(rows, r)
			}
		}
		total = len(rows)
		if len(rows) < 2 {
			remaining = make([]string, len(allRows))
			for i, r := range allRows {
				remaining[i] = r.ID
			}
			return nil
		}
		if report != nil {
			zero := int64(0)
			tot := int64(len(rows))
			report(tasks.Progress{Stage: fmt.Sprintf("合并 %d 份快照", len(rows)), Current: &zero, Total: &tot})
		}

		newest := rows[0]
		oldestFromAt := rows[0].FromAt
		rowIDs := make([]string, len(rows))
		for i, r := range rows {
			rowIDs[i] = r.ID
			if r.SavedAt > newest.SavedAt {
				newest = r
			}
			if r.FromAt < oldestFromAt {
				oldestFromAt = r.FromAt
			}
		}
		entries, err := listEntriesQ(tx, rowIDs)
		if err != nil {
			return err
		}
		merged := mergeEntries(nil, entries)
		var sumIn, sumOut int64
		for _, e := range merged {
			sumIn += e.BytesIn
			sumOut += e.BytesOut
		}
		updated := newest
		updated.FromAt = oldestFromAt
		updated.BytesIn = sumIn
		updated.BytesOut = sumOut
		if err := replaceSnapshotQ(tx, updated, merged); err != nil {
			return err
		}
		for _, r := range rows {
			if r.ID != newest.ID {
				if err := deleteSnapshotQ(tx, r.ID); err != nil {
					return err
				}
			}
		}
		finalRows, err := listSnapshotRowsQ(tx)
		if err != nil {
			return err
		}
		remaining = make([]string, len(finalRows))
		for i, r := range finalRows {
			remaining[i] = r.ID
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if report != nil {
		tot := int64(total)
		report(tasks.Progress{Stage: "完成", Current: &tot, Total: &tot})
	}
	if remaining == nil {
		remaining = []string{}
	}
	return remaining, nil
}
