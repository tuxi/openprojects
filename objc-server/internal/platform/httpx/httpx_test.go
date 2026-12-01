package httpx

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestResolveLocale(t *testing.T) {
	cases := []struct {
		name       string
		url        string
		acceptLang string
		want       string
	}{
		{name: "query en wins", url: "/?locale=en", acceptLang: "zh-CN", want: "en"},
		{name: "accept en", url: "/", acceptLang: "en-US,en;q=0.9", want: "en"},
		{name: "accept zh", url: "/", acceptLang: "zh-CN,zh;q=0.9", want: "zh-Hans"},
		{name: "fallback default", url: "/", acceptLang: "fr-FR", want: "zh-Hans"},
		{name: "unsupported query falls back", url: "/?locale=fr", acceptLang: "en-US", want: "en"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, tc.url, nil)
			if tc.acceptLang != "" {
				r.Header.Set("Accept-Language", tc.acceptLang)
			}
			got, fallback := resolveLocale(r, "zh-Hans")
			if got != tc.want || fallback {
				t.Fatalf("resolveLocale() = (%q, %v), want (%q, false)", got, fallback, tc.want)
			}
		})
	}
}

func TestDecodeRejectsUnknownFields(t *testing.T) {
	body := strings.NewReader(`{"email":"a@b.c","unknown":true}`)
	r := httptest.NewRequest(http.MethodPost, "/", body)
	var in struct {
		Email string `json:"email"`
	}
	if err := Decode(r, &in); err == nil {
		t.Fatal("unknown JSON fields must be rejected")
	}
}
