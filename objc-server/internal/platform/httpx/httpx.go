// Package httpx 统一响应格式、错误码与中间件。
package httpx

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"
)

type Meta struct {
	Locale     string `json:"locale"`
	IsFallback bool   `json:"is_fallback"`
	RequestID  string `json:"request_id,omitempty"`
	Page       int    `json:"page,omitempty"`
	PageSize   int    `json:"page_size,omitempty"`
	Total      *int   `json:"total,omitempty"`
}

type envelope struct {
	Data any  `json:"data"`
	Meta Meta `json:"meta"`
}

type fieldError struct {
	Field   string `json:"field"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

type apiError struct {
	Code       string       `json:"code"`
	Message    string       `json:"message"`
	Fields     []fieldError `json:"fields,omitempty"`
	RequestID  string       `json:"request_id,omitempty"`
	Violations any          `json:"violations,omitempty"`
}

type errorEnvelope struct {
	Error apiError `json:"error"`
	Meta  Meta     `json:"meta"`
}

type ctxKey string

const (
	ctxRequestID ctxKey = "request_id"
	ctxLocale    ctxKey = "locale"
	ctxFallback  ctxKey = "locale_fallback"
)

func RequestID(r *http.Request) string {
	if v, ok := r.Context().Value(ctxRequestID).(string); ok {
		return v
	}
	return ""
}

func MetaFor(r *http.Request) Meta {
	m := Meta{RequestID: RequestID(r)}
	if v, ok := r.Context().Value(ctxLocale).(string); ok {
		m.Locale = v
	}
	if v, ok := r.Context().Value(ctxFallback).(bool); ok {
		m.IsFallback = v
	}
	return m
}

func Write(w http.ResponseWriter, r *http.Request, status int, data any, mutate func(*Meta)) {
	meta := MetaFor(r)
	if mutate != nil {
		mutate(&meta)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(envelope{Data: data, Meta: meta})
}

func OK(w http.ResponseWriter, r *http.Request, data any) {
	Write(w, r, http.StatusOK, data, nil)
}

func Created(w http.ResponseWriter, r *http.Request, data any) {
	Write(w, r, http.StatusCreated, data, nil)
}

func Fail(w http.ResponseWriter, r *http.Request, status int, code, message string) {
	meta := MetaFor(r)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(errorEnvelope{
		Error: apiError{Code: code, Message: message, RequestID: meta.RequestID},
		Meta:  meta,
	})
}

func FailFields(w http.ResponseWriter, r *http.Request, status int, code, message string, fields []fieldError) {
	meta := MetaFor(r)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(errorEnvelope{
		Error: apiError{Code: code, Message: message, Fields: fields, RequestID: meta.RequestID},
		Meta:  meta,
	})
}

func FailViolations(w http.ResponseWriter, r *http.Request, code, message string, violations any) {
	meta := MetaFor(r)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusConflict)
	_ = json.NewEncoder(w).Encode(errorEnvelope{
		Error: apiError{Code: code, Message: message, Violations: violations, RequestID: meta.RequestID},
		Meta:  meta,
	})
}

func Decode(r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 2<<20))
	dec.DisallowUnknownFields()
	return dec.Decode(v)
}

// Middleware 串联顺序：RequestID → Locale → Logger → Recoverer。
func Chain(h http.Handler, mws ...func(http.Handler) http.Handler) http.Handler {
	for i := len(mws) - 1; i >= 0; i-- {
		h = mws[i](h)
	}
	return h
}

func WithRequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-Id")
		if id == "" {
			b := make([]byte, 8)
			_, _ = rand.Read(b)
			id = hex.EncodeToString(b)
		}
		w.Header().Set("X-Request-Id", id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxRequestID, id)))
	})
}

// WithLocale 只做解析，不查库；具体内容回退由查询层决定。
func WithLocale(defaultLocale string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			loc, fb := resolveLocale(r, defaultLocale)
			ctx := context.WithValue(r.Context(), ctxLocale, loc)
			ctx = context.WithValue(ctx, ctxFallback, fb)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func resolveLocale(r *http.Request, def string) (string, bool) {
	if q := r.URL.Query().Get("locale"); q != "" {
		if q == "en" || q == "zh-Hans" {
			return q, false
		}
	}
	if al := r.Header.Get("Accept-Language"); al != "" && len(al) >= 2 {
		if al[:2] == "en" {
			return "en", false
		}
		if al[:2] == "zh" {
			return "zh-Hans", false
		}
	}
	return def, false
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func WithLogger(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			sw := &statusWriter{ResponseWriter: w, status: 200}
			next.ServeHTTP(sw, r)
			log.Info("http",
				"method", r.Method,
				"path", r.URL.Path,
				"status", sw.status,
				"dur_ms", time.Since(start).Milliseconds(),
				"request_id", RequestID(r),
			)
		})
	}
}

func WithRecoverer(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					log.Error("panic", "err", rec, "request_id", RequestID(r))
					Fail(w, r, http.StatusInternalServerError, "INTERNAL", "服务异常，请稍后重试")
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}
