package hosts

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"hostdeck/server/internal/httpx"
)

var hopByHopRequestHeaders = map[string]bool{
	"host":                true,
	"connection":          true,
	"keep-alive":          true,
	"proxy-authenticate":  true,
	"proxy-authorization": true,
	"te":                  true,
	"trailers":            true,
	"transfer-encoding":   true,
	"upgrade":             true,
	"cookie":              true,
	"authorization":       true,
}

var hopByHopResponseHeaders = map[string]bool{
	"connection":          true,
	"keep-alive":          true,
	"proxy-authenticate":  true,
	"proxy-authorization": true,
	"te":                  true,
	"trailers":            true,
	"transfer-encoding":   true,
	"upgrade":             true,
	"set-cookie":          true,
}

var reProxyPrefix = regexp.MustCompile(`^/api/hosts/[^/]+/proxy`)

func isStreamingOrLongUpload(method, targetPath, acceptHeader string) bool {
	if strings.Contains(strings.ToLower(acceptHeader), "text/event-stream") {
		return true
	}
	if strings.ToUpper(method) == http.MethodPost {
		for _, prefix := range []string{
			"/api/files/uploads",
			"/api/files/transfer-receive",
			"/api/database/backups/upload",
			"/api/ai-assistant/",
			"/api/ai-topics/",
			"/api/ai-call/",
		} {
			if strings.HasPrefix(targetPath, prefix) {
				return true
			}
		}
	}
	return false
}

func newProxyTransport(responseHeaderTimeout time.Duration) *http.Transport {
	return &http.Transport{
		DialContext: (&net.Dialer{
			Timeout:   15 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ResponseHeaderTimeout: responseHeaderTimeout,
		ForceAttemptHTTP2:     false,
		DisableCompression:    true,
	}
}

func handleProxy(w http.ResponseWriter, r *http.Request, store *Store) {
	if r.Header.Get(ProxyHopHeader) != "" {
		httpx.WriteJSON(w, http.StatusBadRequest, httpx.ErrorBody{Message: "检测到代理循环请求，已拒绝"})
		return
	}

	hostID := strings.TrimSpace(r.PathValue("hostId"))
	if hostID == "" {
		httpx.WriteJSON(w, http.StatusBadRequest, httpx.ErrorBody{Message: "缺少目标主机 ID"})
		return
	}

	tailPath := reProxyPrefix.ReplaceAllString(r.URL.Path, "")
	if tailPath == "" {
		tailPath = "/"
	}
	rawTailWithQuery := tailPath
	if r.URL.RawQuery != "" {
		rawTailWithQuery += "?" + r.URL.RawQuery
	}
	safeTarget, errMsg := ExtractSafeProxyTargetPath(rawTailWithQuery)
	if errMsg != "" {
		httpx.WriteJSON(w, http.StatusBadRequest, httpx.ErrorBody{Message: errMsg})
		return
	}

	remoteHost, err := store.GetRemoteHostByID(hostID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if remoteHost == nil {
		httpx.WriteJSON(w, http.StatusNotFound, httpx.ErrorBody{Message: "目标主机不存在"})
		return
	}

	targetURLStr := BuildProxyTargetURL(remoteHost.Host, remoteHost.Port, safeTarget)
	parsedTarget, err := url.Parse(targetURLStr)
	if err != nil {
		httpx.WriteJSON(w, http.StatusBadRequest, httpx.ErrorBody{Message: "目标主机地址无效"})
		return
	}

	method := strings.ToUpper(r.Method)
	var body io.Reader
	if method != http.MethodGet && method != http.MethodHead {
		body = r.Body
	}
	outReq, err := http.NewRequestWithContext(r.Context(), method, targetURLStr, body)
	if err != nil {
		httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
		return
	}
	if r.ContentLength >= 0 {
		outReq.ContentLength = r.ContentLength
	}
	outReq.Host = parsedTarget.Host

	for k, vals := range r.Header {
		if hopByHopRequestHeaders[strings.ToLower(k)] {
			continue
		}
		for _, v := range vals {
			outReq.Header.Add(k, v)
		}
	}
	outReq.Header.Set(ProxyHopHeader, "1")

	waitTimeout := ProxyTimeout
	if isStreamingOrLongUpload(method, safeTarget, r.Header.Get("Accept")) {
		waitTimeout = LongProxyTimeout
	}

	transport := newProxyTransport(waitTimeout)
	defer transport.CloseIdleConnections()

	resp, err := transport.RoundTrip(outReq)
	if err != nil {
		if r.Context().Err() != nil {
			return
		}
		w.Header().Set(ProxyUpstreamHeader, "1")
		var netErr net.Error
		if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()) {
			httpx.WriteJSON(w, http.StatusGatewayTimeout, httpx.ErrorBody{
				Message: fmt.Sprintf("等待目标主机「%s」响应超时", remoteHost.Name),
			})
			return
		}
		httpx.WriteJSON(w, http.StatusBadGateway, httpx.ErrorBody{
			Message: fmt.Sprintf("无法连接目标主机「%s」（%s:%d）：%s", remoteHost.Name, remoteHost.Host, remoteHost.Port, err.Error()),
		})
		return
	}
	defer resp.Body.Close()

	dstHeaders := w.Header()
	dstHeaders.Set(ProxyUpstreamHeader, "1")
	for k, vals := range resp.Header {
		if hopByHopResponseHeaders[strings.ToLower(k)] {
			continue
		}
		for _, v := range vals {
			dstHeaders.Add(k, v)
		}
	}

	status := resp.StatusCode
	w.WriteHeader(status)

	if method == http.MethodHead || status == http.StatusNoContent || status == http.StatusNotModified {
		return
	}

	flusher, canFlush := w.(http.Flusher)
	isSSE := strings.Contains(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream")
	if isSSE && canFlush {
		flusher.Flush()
		buf := make([]byte, 32*1024)
		for {
			n, readErr := resp.Body.Read(buf)
			if n > 0 {
				if _, wErr := w.Write(buf[:n]); wErr != nil {
					return
				}
				flusher.Flush()
			}
			if readErr != nil {
				return
			}
		}
	}

	_, _ = io.Copy(w, resp.Body)
}
