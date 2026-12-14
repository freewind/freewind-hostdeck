//go:build !darwin

package dashboard

import (
	"os"
	"strconv"
	"strings"
)

func readCPUTicks() []cpuTick {
	raw, err := os.ReadFile("/proc/stat")
	if err != nil {
		return nil
	}
	var ticks []cpuTick
	for _, line := range strings.Split(string(raw), "\n") {
		if !strings.HasPrefix(line, "cpu") || strings.HasPrefix(line, "cpu ") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 5 {
			continue
		}
		var vals []float64
		for _, f := range fields[1:] {
			v, _ := strconv.ParseFloat(f, 64)
			vals = append(vals, v)
		}
		idle := vals[3]
		if len(vals) > 4 {
			idle += vals[4] // iowait
		}
		var total float64
		for _, v := range vals {
			total += v
		}
		busy := total - idle
		if busy < 0 {
			busy = 0
		}
		ticks = append(ticks, cpuTick{busy: busy, total: total})
	}
	return ticks
}
