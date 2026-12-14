package flclash

import (
	"fmt"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/oschwald/maxminddb-golang"
	"hostdeck/server/internal/httpx"
)

var (
	geositeCandidates = []string{"GeoSite.dat", "geosite.dat"}
	geoipCandidates   = []string{"GeoIP.dat", "geoip.dat"}
	geoipDbCandidates = []string{"GEOIP.metadb", "geoip.metadb", "Country.mmdb"}
	asnCandidates     = []string{"ASN.mmdb", "GeoLite2-ASN.mmdb"}
	geositeTypes      = []string{"plain", "regex", "rootdomain", "full"}
)

func resolveGeoFile(candidates []string, dataDir string) (string, os.FileInfo, error) {
	for _, name := range candidates {
		file := filepath.Join(dataDir, name)
		if info, err := os.Lstat(file); err == nil && info.Mode().IsRegular() {
			return file, info, nil
		}
	}
	tried := make([]string, len(candidates))
	for i, name := range candidates {
		tried[i] = filepath.Join(dataDir, name)
	}
	return "", nil, httpx.NotFound(fmt.Sprintf("找不到 %s（已查找：%s；请在 FlClash / Mihomo 运行目录维护 GEO 数据）", candidates[0], strings.Join(tried, " / ")))
}

// --- Minimal protobuf varint reader ---

func readVarint(buf []byte, start int) (uint64, int) {
	var val uint64
	var shift uint
	i := start
	for i < len(buf) {
		b := buf[i]
		i++
		val |= uint64(b&0x7f) << shift
		if b&0x80 == 0 {
			break
		}
		shift += 7
		if shift >= 64 {
			break
		}
	}
	return val, i
}

func skipField(buf []byte, start int, wire uint64) int {
	switch wire {
	case 0:
		_, next := readVarint(buf, start)
		return next
	case 1:
		return start + 8
	case 5:
		return start + 4
	case 2:
		ln, next := readVarint(buf, start)
		return next + int(ln)
	default:
		return len(buf)
	}
}

func readAttributeKey(buf []byte, start, end int) string {
	cur := start
	key := ""
	for cur < end {
		tag, next := readVarint(buf, cur)
		cur = next
		kind := tag >> 3
		wire := tag & 7
		if wire == 0 {
			_, cur = readVarint(buf, cur)
		} else if wire == 2 {
			ln, n := readVarint(buf, cur)
			cur = n
			nx := cur + int(ln)
			if nx > end {
				nx = end
			}
			if kind == 1 {
				key = string(buf[cur:nx])
			}
			cur = nx
		} else {
			break
		}
	}
	return key
}

type parsedGeositeCat struct {
	code    string
	domains []GeositeDomain
}

func parseGeositeDat(buf []byte) []parsedGeositeCat {
	var cats []parsedGeositeCat
	offset := 0
	for offset < len(buf) {
		outer, next := readVarint(buf, offset)
		offset = next
		field := outer >> 3
		wire := outer & 7
		if wire != 2 {
			break
		}
		ln, n := readVarint(buf, offset)
		offset = n
		end := offset + int(ln)
		if end > len(buf) {
			end = len(buf)
		}
		if field != 1 {
			offset = end
			continue
		}
		code := ""
		var domains []GeositeDomain
		for offset < end {
			inner, inNext := readVarint(buf, offset)
			offset = inNext
			inField := inner >> 3
			inWire := inner & 7
			if inWire != 2 {
				if inWire == 0 {
					_, offset = readVarint(buf, offset)
				}
				continue
			}
			inLen, inN := readVarint(buf, offset)
			offset = inN
			inEnd := offset + int(inLen)
			if inEnd > end {
				inEnd = end
			}
			if inField == 1 {
				code = string(buf[offset:inEnd])
			} else if inField == 2 {
				dType := "plain"
				val := ""
				attrs := make([]string, 0)
				cur := offset
				for cur < inEnd {
					ftag, fnext := readVarint(buf, cur)
					cur = fnext
					wtype := ftag & 7
					kind := ftag >> 3
					if wtype == 0 {
						num, nn := readVarint(buf, cur)
						cur = nn
						if kind == 1 && int(num) < len(geositeTypes) {
							dType = geositeTypes[num]
						}
					} else if wtype == 2 {
						flen, fn := readVarint(buf, cur)
						cur = fn
						nx := cur + int(flen)
						if nx > inEnd {
							nx = inEnd
						}
						if kind == 2 {
							val = string(buf[cur:nx])
						} else if kind == 3 {
							if ak := readAttributeKey(buf, cur, nx); ak != "" && len(attrs) < 10 {
								attrs = append(attrs, ak)
							}
						}
						cur = nx
					} else {
						break
					}
				}
				if val != "" {
					domains = append(domains, GeositeDomain{Type: dType, Value: val, Attributes: attrs})
				}
			}
			offset = inEnd
		}
		if code != "" {
			cats = append(cats, parsedGeositeCat{code: code, domains: domains})
		}
	}
	return cats
}

func formatCIDRBytes(ipBytes []byte, prefix int) string {
	ip := net.IP(ipBytes)
	return fmt.Sprintf("%s/%d", ip.String(), prefix)
}

func parseGeoipDat(buf []byte, previewLimit int) []GeoipCategory {
	cats := make([]GeoipCategory, 0)
	offset := 0
	for offset < len(buf) {
		tag, next := readVarint(buf, offset)
		offset = next
		field := tag >> 3
		wire := tag & 7
		if wire != 2 {
			offset = skipField(buf, offset, wire)
			if offset > len(buf) {
				break
			}
			continue
		}
		ln, n := readVarint(buf, offset)
		offset = n
		end := offset + int(ln)
		if end > len(buf) {
			end = len(buf)
		}
		if field != 1 {
			offset = end
			continue
		}
		code := ""
		count := 0
		preview := make([]string, 0, previewLimit)
		for offset < end {
			inner, inNext := readVarint(buf, offset)
			offset = inNext
			inField := inner >> 3
			inWire := inner & 7
			if inWire != 2 {
				offset = skipField(buf, offset, inWire)
				if offset > end {
					break
				}
				continue
			}
			inLen, inN := readVarint(buf, offset)
			offset = inN
			inEnd := offset + int(inLen)
			if inEnd > end {
				inEnd = end
			}
			if inField == 1 {
				code = string(buf[offset:inEnd])
			} else if inField == 2 {
				var ipBytes []byte
				prefix := 0
				cur := offset
				for cur < inEnd {
					ftag, fnext := readVarint(buf, cur)
					cur = fnext
					kind := ftag >> 3
					wtype := ftag & 7
					if wtype == 0 {
						num, nn := readVarint(buf, cur)
						cur = nn
						if kind == 2 {
							prefix = int(num)
						}
					} else if wtype == 2 {
						sz, sn := readVarint(buf, cur)
						cur = sn
						nx := cur + int(sz)
						if nx > inEnd {
							nx = inEnd
						}
						if kind == 1 {
							ipBytes = buf[cur:nx]
						}
						cur = nx
					} else {
						cur = skipField(buf, cur, wtype)
					}
				}
				if len(ipBytes) == 4 || len(ipBytes) == 16 {
					count++
					if len(preview) < previewLimit {
						preview = append(preview, formatCIDRBytes(ipBytes, prefix))
					}
				}
			}
			offset = inEnd
		}
		if code != "" {
			cats = append(cats, GeoipCategory{Code: code, Count: count, Preview: preview})
		}
	}
	return cats
}

type geoCache struct {
	mu          sync.Mutex
	geositeFile string
	geositeMod  int64
	geositeCats []parsedGeositeCat

	geoipFile string
	geoipMod  int64
	geoipCats []GeoipCategory

	mmdb map[string]MmdbResponse
}

func newGeoCache() *geoCache {
	return &geoCache{mmdb: make(map[string]MmdbResponse)}
}

func (g *geoCache) loadGeositeCategories(dataDir string) (string, int64, int64, []parsedGeositeCat, error) {
	file, info, err := resolveGeoFile(geositeCandidates, dataDir)
	if err != nil {
		return "", 0, 0, nil, err
	}
	mod := info.ModTime().Unix()
	g.mu.Lock()
	if g.geositeFile == file && g.geositeMod == mod && g.geositeCats != nil {
		cats := g.geositeCats
		g.mu.Unlock()
		return file, info.Size(), mod, cats, nil
	}
	g.mu.Unlock()

	raw, err := os.ReadFile(file)
	if err != nil {
		return "", 0, 0, nil, httpx.BadRequest(fmt.Sprintf("读取或解析 GEO 文件失败（%s）：%s", file, err.Error()))
	}
	cats := parseGeositeDat(raw)
	g.mu.Lock()
	g.geositeFile = file
	g.geositeMod = mod
	g.geositeCats = cats
	g.mu.Unlock()
	return file, info.Size(), mod, cats, nil
}

func (g *geoCache) readGeosite(dataDir string) (GeositeResponse, error) {
	file, size, mod, cats, err := g.loadGeositeCategories(dataDir)
	if err != nil {
		return GeositeResponse{}, err
	}
	totalDomains := 0
	outCats := make([]GeositeCategory, 0, len(cats))
	for _, c := range cats {
		totalDomains += len(c.domains)
		lim := len(c.domains)
		if lim > geoPreviewLimit {
			lim = geoPreviewLimit
		}
		preview := make([]GeositeDomain, lim)
		copy(preview, c.domains[:lim])
		outCats = append(outCats, GeositeCategory{
			Code:    c.code,
			Count:   len(c.domains),
			Preview: preview,
		})
	}
	return GeositeResponse{
		Path:            file,
		Size:            size,
		Modified:        mod,
		TotalCategories: len(outCats),
		TotalDomains:    totalDomains,
		Categories:      outCats,
	}, nil
}

func (g *geoCache) readGeoip(dataDir string) (GeoipResponse, error) {
	file, info, err := resolveGeoFile(geoipCandidates, dataDir)
	if err != nil {
		return GeoipResponse{}, err
	}
	mod := info.ModTime().Unix()
	g.mu.Lock()
	if g.geoipFile == file && g.geoipMod == mod && g.geoipCats != nil {
		cats := g.geoipCats
		g.mu.Unlock()
		total := 0
		for _, c := range cats {
			total += c.Count
		}
		return GeoipResponse{
			Path:            file,
			Size:            info.Size(),
			Modified:        mod,
			TotalCategories: len(cats),
			TotalCidrs:      total,
			Categories:      cats,
		}, nil
	}
	g.mu.Unlock()

	raw, err := os.ReadFile(file)
	if err != nil {
		return GeoipResponse{}, httpx.BadRequest(fmt.Sprintf("读取或解析 GEO 文件失败（%s）：%s", file, err.Error()))
	}
	cats := parseGeoipDat(raw, geoPreviewLimit)
	g.mu.Lock()
	g.geoipFile = file
	g.geoipMod = mod
	g.geoipCats = cats
	g.mu.Unlock()

	total := 0
	for _, c := range cats {
		total += c.Count
	}
	return GeoipResponse{
		Path:            file,
		Size:            info.Size(),
		Modified:        mod,
		TotalCategories: len(cats),
		TotalCidrs:      total,
		Categories:      cats,
	}, nil
}

func (g *geoCache) readMmdb(candidates []string, kind, dataDir string) (MmdbResponse, error) {
	file, info, err := resolveGeoFile(candidates, dataDir)
	if err != nil {
		return MmdbResponse{}, err
	}
	mod := info.ModTime().Unix()
	g.mu.Lock()
	if cached, ok := g.mmdb[file]; ok && cached.Modified == mod {
		g.mu.Unlock()
		return cached, nil
	}
	g.mu.Unlock()

	reader, err := maxminddb.Open(file)
	if err != nil {
		return MmdbResponse{}, httpx.BadRequest(fmt.Sprintf("读取或解析 MMDB 文件失败（%s）：%s", file, err.Error()))
	}
	defer reader.Close()

	langs := reader.Metadata.Languages
	if langs == nil {
		langs = make([]string, 0)
	}
	meta := MmdbMeta{
		DatabaseType: reader.Metadata.DatabaseType,
		BuildTime:    uint64(reader.Metadata.BuildEpoch),
		NodeCount:    reader.Metadata.NodeCount,
		RecordSize:   reader.Metadata.RecordSize,
		IPVersion:    reader.Metadata.IPVersion,
		Languages:    langs,
	}

	type acc struct {
		label   string
		count   int
		preview []string
	}
	byKey := make(map[string]*acc)
	totalNetworks := 0

	addEntry := func(key, label string, cidrFn func() string) {
		ex := byKey[key]
		if ex == nil {
			byKey[key] = &acc{label: label, count: 1, preview: []string{cidrFn()}}
			return
		}
		ex.count++
		if ex.label == "" && label != "" {
			ex.label = label
		}
		if len(ex.preview) < geoPreviewLimit {
			ex.preview = append(ex.preview, cidrFn())
		}
	}

	networks := reader.Networks(maxminddb.SkipAliasedNetworks)
	for networks.Next() {
		var record any
		subnet, err := networks.Network(&record)
		if err != nil {
			continue
		}
		totalNetworks++
		cidrFn := func() string { return subnet.String() }
		if kind == "asn" {
			var asn uint64
			org := ""
			if m, ok := record.(map[string]any); ok {
				switch v := m["autonomous_system_number"].(type) {
				case uint64:
					asn = v
				case int64:
					asn = uint64(v)
				case float64:
					asn = uint64(v)
				}
				org, _ = m["autonomous_system_organization"].(string)
			}
			addEntry(fmt.Sprintf("AS%d", asn), org, cidrFn)
		} else {
			for _, lbl := range extractGeoIPDbLabels(record) {
				addEntry(lbl.key, lbl.label, cidrFn)
			}
		}
	}

	groups := make([]MmdbGroup, 0, len(byKey))
	for k, v := range byKey {
		groups = append(groups, MmdbGroup{
			Key:     k,
			Label:   v.label,
			Count:   v.count,
			Preview: v.preview,
		})
	}
	sort.Slice(groups, func(i, j int) bool {
		if groups[i].Count != groups[j].Count {
			return groups[i].Count > groups[j].Count
		}
		return groups[i].Key < groups[j].Key
	})
	if len(groups) > mmdbGroupLimit {
		groups = groups[:mmdbGroupLimit]
	}

	res := MmdbResponse{
		Path:          file,
		Size:          info.Size(),
		Modified:      mod,
		Meta:          meta,
		TotalNetworks: totalNetworks,
		TotalGroups:   len(byKey),
		Groups:        groups,
	}
	g.mu.Lock()
	g.mmdb[file] = res
	g.mu.Unlock()
	return res, nil
}
