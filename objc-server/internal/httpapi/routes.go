package httpapi

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/admin"
	"github.com/tuxi/openprojects/objc-server/internal/catalog"
	"github.com/tuxi/openprojects/objc-server/internal/config"
	"github.com/tuxi/openprojects/objc-server/internal/identity"
	"github.com/tuxi/openprojects/objc-server/internal/library"
	"github.com/tuxi/openprojects/objc-server/internal/platform/httpx"
	"github.com/tuxi/openprojects/objc-server/internal/publishcheck"
)

// ObjectStore 是路由层对存储的最小依赖面：上传、下载、媒体内联各自一个方法。
type ObjectStore interface {
	admin.ObjectStore
	library.Presigner
	PresignMedia(ctx context.Context, key, mime string, ttl time.Duration) (string, error)
}

type Router struct {
	Pool  *pgxpool.Pool
	Cfg   config.Config
	Log   *slog.Logger
	Store ObjectStore // nil 表示未配置对象存储
}

const (
	cookieUser  = "objc_session"
	cookieAdmin = "objc_admin"
)

func (rt *Router) Handler() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		httpx.OK(w, r, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /readyz", rt.ready)

	mux.HandleFunc("GET /api/v1/projects", rt.listProjects)
	mux.HandleFunc("GET /api/v1/projects/{slug}", rt.getProject)
	mux.HandleFunc("GET /api/v1/categories", rt.listCategories)
	mux.HandleFunc("GET /api/v1/tags", rt.listTags)
	mux.HandleFunc("GET /api/v1/media/{id}", rt.publicMedia)

	mux.HandleFunc("POST /api/v1/auth/register", rt.register)
	mux.HandleFunc("POST /api/v1/auth/login", rt.login)
	mux.HandleFunc("POST /api/v1/auth/logout", rt.logout)
	mux.HandleFunc("GET /api/v1/me", rt.me)

	mux.HandleFunc("POST /api/v1/entitlements", rt.grant)
	mux.HandleFunc("GET /api/v1/library", rt.libraryList)
	mux.HandleFunc("POST /api/v1/downloads", rt.requestDownload)
	mux.HandleFunc("GET /api/v1/preview/{token}", rt.publicPreview)

	mux.HandleFunc("POST /admin/api/auth/login", rt.adminLogin)
	mux.HandleFunc("POST /admin/api/auth/logout", rt.adminLogout)
	mux.HandleFunc("GET /admin/api/me", rt.adminMe)
	mux.HandleFunc("GET /admin/api/projects", rt.adminListProjects)
	mux.HandleFunc("POST /admin/api/projects", rt.adminCreateProject)
	mux.HandleFunc("GET /admin/api/projects/{id}", rt.adminGetProject)
	mux.HandleFunc("POST /admin/api/projects/{id}/publish-check", rt.adminPublishCheck)
	mux.HandleFunc("POST /admin/api/projects/{id}/publish", rt.adminPublish)
	mux.HandleFunc("PATCH /admin/api/projects/{id}", rt.adminPatchProject)

	mux.HandleFunc("GET /admin/api/projects/{id}/releases", rt.adminReleases)
	mux.HandleFunc("POST /admin/api/projects/{id}/releases", rt.adminCreateRelease)
	mux.HandleFunc("PATCH /admin/api/releases/{id}", rt.adminUpdateRelease)
	mux.HandleFunc("POST /admin/api/releases/{id}/verifications", rt.adminAddVerification)
	mux.HandleFunc("POST /admin/api/releases/{id}/publish", rt.adminPublishRelease)

	mux.HandleFunc("GET /admin/api/projects/{id}/media", rt.adminMedia)
	mux.HandleFunc("GET /admin/api/projects/{id}/offers", rt.adminOffers)
	mux.HandleFunc("POST /admin/api/projects/{id}/offers", rt.adminCreateOffer)
	mux.HandleFunc("GET /admin/api/projects/{id}/artifacts", rt.adminArtifacts)
	mux.HandleFunc("DELETE /admin/api/artifacts/{id}", rt.adminDeleteArtifact)
	mux.HandleFunc("POST /admin/api/releases/{id}/artifacts/external", rt.adminCreateExternalArtifact)
	mux.HandleFunc("POST /admin/api/artifacts/{id}/locations", rt.adminAddArtifactLocation)
	mux.HandleFunc("PATCH /admin/api/artifact-locations/{id}", rt.adminUpdateArtifactLocation)
	mux.HandleFunc("DELETE /admin/api/artifact-locations/{id}", rt.adminDeleteArtifactLocation)
	mux.HandleFunc("PUT /admin/api/offers/{id}/artifacts", rt.adminSetOfferArtifacts)
	mux.HandleFunc("GET /admin/api/projects/{id}/preview", rt.adminPreview)

	mux.HandleFunc("GET /admin/api/taxonomy", rt.adminTaxonomy)
	mux.HandleFunc("GET /admin/api/licenses", rt.adminLicenses)

	mux.HandleFunc("POST /admin/api/uploads/presign", rt.adminPresignUpload)
	mux.HandleFunc("POST /admin/api/uploads/complete", rt.adminCompleteUpload)
	mux.HandleFunc("POST /admin/api/projects/{id}/block-downloads", rt.adminBlockDownloads)
	mux.HandleFunc("POST /admin/api/projects/{id}/sales-status", rt.adminSetSalesStatus)
	mux.HandleFunc("POST /admin/api/projects/{id}/delist", rt.adminDelist)
	mux.HandleFunc("POST /admin/api/projects/{id}/preview-token", rt.adminPreviewToken)
	mux.HandleFunc("PATCH /admin/api/media/{id}", rt.adminUpdateMedia)
	mux.HandleFunc("DELETE /admin/api/media/{id}", rt.adminDeleteMedia)
	mux.HandleFunc("PUT /admin/api/projects/{id}/media/order", rt.adminReorderMedia)
	mux.HandleFunc("PATCH /admin/api/offers/{id}", rt.adminUpdateOffer)

	return httpx.Chain(mux,
		httpx.WithRequestID,
		httpx.WithLocale(rt.Cfg.DefaultLocale),
		httpx.WithLogger(rt.Log),
		httpx.WithRecoverer(rt.Log),
	)
}

func (rt *Router) ready(w http.ResponseWriter, r *http.Request) {
	if err := rt.Pool.Ping(r.Context()); err != nil {
		httpx.Fail(w, r, http.StatusServiceUnavailable, "DB_UNAVAILABLE", "数据库不可用")
		return
	}
	httpx.OK(w, r, map[string]string{"status": "ready"})
}

// ---------- 认证工具 ----------

func (rt *Router) currentUser(r *http.Request) (*identity.User, bool) {
	c, err := r.Cookie(cookieUser)
	if err != nil {
		return nil, false
	}
	u, err := identity.UserBySession(r.Context(), rt.Pool, c.Value)
	if err != nil {
		return nil, false
	}
	return u, true
}

func (rt *Router) currentAdmin(r *http.Request) (*identity.Admin, bool) {
	c, err := r.Cookie(cookieAdmin)
	if err != nil {
		return nil, false
	}
	a, err := identity.AdminBySession(r.Context(), rt.Pool, c.Value)
	if err != nil {
		return nil, false
	}
	return a, true
}

func (rt *Router) setSession(w http.ResponseWriter, name, id string) {
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    id,
		Path:     "/",
		HttpOnly: true,
		Secure:   rt.Cfg.SecureCookies,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   30 * 24 * 3600,
	})
}

func (rt *Router) clearSession(w http.ResponseWriter, name string) {
	http.SetCookie(w, &http.Cookie{
		Name: name, Value: "", Path: "/", HttpOnly: true,
		Secure: rt.Cfg.SecureCookies, SameSite: http.SameSiteLaxMode, MaxAge: -1,
	})
}

// ---------- 认证 ----------

func (rt *Router) register(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email       string `json:"email"`
		Password    string `json:"password"`
		DisplayName string `json:"display_name"`
		Locale      string `json:"locale"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	if len(in.Password) < 8 || in.Email == "" || in.DisplayName == "" {
		httpx.Fail(w, r, http.StatusUnprocessableEntity, "VALIDATION_FAILED", "邮箱、密码（≥8位）、昵称为必填")
		return
	}
	if in.Locale == "" {
		in.Locale = rt.Cfg.DefaultLocale
	}
	u, err := identity.Register(r.Context(), rt.Pool, in.Email, in.Password, in.DisplayName, in.Locale)
	if err != nil {
		if errors.Is(err, identity.ErrEmailTaken) {
			httpx.Fail(w, r, http.StatusConflict, "EMAIL_TAKEN", "该邮箱已注册")
			return
		}
		rt.Log.Error("register", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "注册失败")
		return
	}
	sid, err := identity.CreateSession(r.Context(), rt.Pool, "user", u.ID)
	if err != nil {
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "创建会话失败")
		return
	}
	rt.setSession(w, cookieUser, sid)
	httpx.Created(w, r, u)
}

func (rt *Router) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	u, err := identity.Authenticate(r.Context(), rt.Pool, in.Email, in.Password)
	if err != nil {
		if errors.Is(err, identity.ErrInvalidCredentials) {
			httpx.Fail(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "邮箱或密码错误")
			return
		}
		rt.Log.Error("login", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "登录失败")
		return
	}
	sid, err := identity.CreateSession(r.Context(), rt.Pool, "user", u.ID)
	if err != nil {
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "创建会话失败")
		return
	}
	rt.setSession(w, cookieUser, sid)
	httpx.OK(w, r, u)
}

func (rt *Router) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(cookieUser); err == nil {
		identity.DeleteSession(r.Context(), rt.Pool, c.Value)
	}
	rt.clearSession(w, cookieUser)
	w.WriteHeader(http.StatusNoContent)
}

func (rt *Router) me(w http.ResponseWriter, r *http.Request) {
	u, ok := rt.currentUser(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录")
		return
	}
	httpx.OK(w, r, u)
}

// ---------- 公开读取 ----------

func (rt *Router) listProjects(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	size, _ := strconv.Atoi(q.Get("page_size"))
	upd, _ := strconv.Atoi(q.Get("updated"))
	f := catalog.Filters{
		Locale:       q.Get("locale"),
		Query:        q.Get("q"),
		Category:     q.Get("category"),
		Forms:        q["form"],
		TagSlugs:     mergeTags(q),
		Availability: q["availability"],
		Maintenance:  q["maintenance"],
		Maturity:     q["maturity"],
		BuildStatus:  q["build"],
		UpdatedDays:  upd,
		Sort:         q.Get("sort"),
		Page:         page,
		PageSize:     size,
	}
	if f.Locale == "" {
		f.Locale = httpx.MetaFor(r).Locale
	}
	items, total, err := catalog.List(r.Context(), rt.Pool, f)
	if err != nil {
		rt.Log.Error("list projects", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "读取失败")
		return
	}
	httpx.Write(w, r, http.StatusOK, items, func(m *httpx.Meta) {
		m.Page = maxInt(1, page)
		m.PageSize = maxInt(1, size)
		if size < 1 {
			m.PageSize = 24
			m.Page = 1
		}
		m.Total = &total
	})
}

func (rt *Router) getProject(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	locale := r.URL.Query().Get("locale")
	if locale == "" {
		locale = httpx.MetaFor(r).Locale
	}
	d, err := catalog.Get(r.Context(), rt.Pool, slug, locale, false)
	if err != nil {
		if errors.Is(err, catalog.ErrNotFound) {
			httpx.Fail(w, r, http.StatusNotFound, "PROJECT_NOT_FOUND", "项目不存在或不可见")
			return
		}
		rt.Log.Error("get project", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "读取失败")
		return
	}
	httpx.Write(w, r, http.StatusOK, d, func(m *httpx.Meta) { m.IsFallback = d.IsFallback })
}

func (rt *Router) listCategories(w http.ResponseWriter, r *http.Request) {
	locale := r.URL.Query().Get("locale")
	if locale == "" {
		locale = httpx.MetaFor(r).Locale
	}
	items, err := catalog.Categories(r.Context(), rt.Pool, locale)
	if err != nil {
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "读取失败")
		return
	}
	httpx.OK(w, r, items)
}

func (rt *Router) listTags(w http.ResponseWriter, r *http.Request) {
	locale := r.URL.Query().Get("locale")
	if locale == "" {
		locale = httpx.MetaFor(r).Locale
	}
	items, err := catalog.Tags(r.Context(), rt.Pool, locale, r.URL.Query().Get("kind"))
	if err != nil {
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "读取失败")
		return
	}
	httpx.OK(w, r, items)
}

// ---------- 领取与下载 ----------

func (rt *Router) grant(w http.ResponseWriter, r *http.Request) {
	u, ok := rt.currentUser(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录")
		return
	}
	var in struct {
		OfferID   string  `json:"offer_id"`
		ReleaseID *string `json:"release_id"`
	}
	if err := httpx.Decode(r, &in); err != nil || in.OfferID == "" {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "offer_id 必填")
		return
	}
	ent, created, err := library.Grant(r.Context(), rt.Pool, u.ID, in.OfferID, in.ReleaseID)
	switch {
	case errors.Is(err, library.ErrNotFound):
		httpx.Fail(w, r, http.StatusNotFound, "OFFER_NOT_FOUND", "获取方式不存在")
	case errors.Is(err, library.ErrOfferUnavailable):
		httpx.Fail(w, r, http.StatusGone, "OFFER_UNAVAILABLE", "该获取方式当前不可用")
	case errors.Is(err, library.ErrProjectClosed):
		httpx.Fail(w, r, http.StatusConflict, "PROJECT_NOT_OPEN", "项目当前不可获取")
	case err != nil:
		rt.Log.Error("grant", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "领取失败")
	case created:
		httpx.Created(w, r, ent)
	default:
		httpx.OK(w, r, ent)
	}
}

func (rt *Router) libraryList(w http.ResponseWriter, r *http.Request) {
	u, ok := rt.currentUser(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录")
		return
	}
	locale := r.URL.Query().Get("locale")
	if locale == "" {
		locale = httpx.MetaFor(r).Locale
	}
	items, err := library.List(r.Context(), rt.Pool, u.ID, locale)
	if err != nil {
		rt.Log.Error("library", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "读取失败")
		return
	}
	httpx.OK(w, r, items)
}

func (rt *Router) requestDownload(w http.ResponseWriter, r *http.Request) {
	u, ok := rt.currentUser(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录")
		return
	}
	var in struct {
		ArtifactID string  `json:"artifact_id"`
		LocationID *string `json:"location_id"`
	}
	if err := httpx.Decode(r, &in); err != nil || in.ArtifactID == "" {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "artifact_id 必填")
		return
	}
	// 鉴权总是先执行：存储没配好不能成为跳过权限判定的理由
	signed, err := library.Sign(r.Context(), rt.Pool, rt.Store, u.ID, in.ArtifactID, in.LocationID, rt.downloadTTL(r))
	if err != nil {
		if errors.Is(err, library.ErrNotAllowed) {
			httpx.Fail(w, r, http.StatusForbidden, "DOWNLOAD_NOT_ALLOWED", "无法下载该文件")
			return
		}
		if errors.Is(err, library.ErrNoChannel) {
			httpx.Fail(w, r, http.StatusNotFound, "NO_CHANNEL", "该文件当前没有可用的下载渠道")
			return
		}
		if errors.Is(err, library.ErrStorageUnavailable) {
			httpx.Fail(w, r, http.StatusServiceUnavailable, "STORAGE_UNAVAILABLE", "对象存储未配置，暂时无法下载")
			return
		}
		rt.Log.Error("download", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "签发下载地址失败")
		return
	}
	httpx.OK(w, r, signed)
}

// downloadTTL 固定 300s；settings.download.signed_url_ttl 的读取在 P1 接入。
func (rt *Router) downloadTTL(r *http.Request) time.Duration {
	return 300 * time.Second
}

// ---------- 管理端 ----------

func (rt *Router) adminLogin(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		TOTP     string `json:"totp"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	a, err := identity.AuthenticateAdmin(r.Context(), rt.Pool, in.Email, in.Password)
	if err != nil {
		httpx.Fail(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "邮箱或密码错误")
		return
	}
	sid, err := identity.CreateSession(r.Context(), rt.Pool, "admin", a.ID)
	if err != nil {
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "创建会话失败")
		return
	}
	rt.setSession(w, cookieAdmin, sid)
	httpx.OK(w, r, a)
}

func (rt *Router) adminLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(cookieAdmin); err == nil {
		if err := identity.DeleteAdminSession(r.Context(), rt.Pool, c.Value); err != nil {
			rt.Log.Error("delete admin session", "err", err)
			httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "会话撤销失败")
			return
		}
	}
	rt.clearSession(w, cookieAdmin)
	w.WriteHeader(http.StatusNoContent)
}

func (rt *Router) notImplemented(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.currentAdmin(r); !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	httpx.Fail(w, r, http.StatusNotImplemented, "NOT_IMPLEMENTED",
		"该接口已写入契约，实现排在下阶段（见 contracts/openapi.yaml）")
}

func (rt *Router) adminListProjects(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.currentAdmin(r); !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	items, err := admin.List(r.Context(), rt.Pool, r.URL.Query().Get("status"))
	if err != nil {
		rt.Log.Error("admin list projects", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "读取失败")
		return
	}
	httpx.OK(w, r, items)
}

func (rt *Router) adminCreateProject(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.currentAdmin(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	var in struct {
		Slug          string   `json:"slug"`
		DefaultLocale string   `json:"default_locale"`
		Title         string   `json:"title"`
		CategoryID    *string  `json:"primary_category_id"`
		Forms         []string `json:"forms"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	in.Slug = strings.TrimSpace(in.Slug)
	if in.Slug == "" || in.Title == "" {
		httpx.Fail(w, r, http.StatusUnprocessableEntity, "VALIDATION_FAILED", "slug 与 title 必填")
		return
	}
	if in.DefaultLocale == "" {
		in.DefaultLocale = rt.Cfg.DefaultLocale
	}
	p, err := admin.Create(r.Context(), rt.Pool, a.ID, httpx.RequestID(r), admin.CreateInput{
		Slug: in.Slug, DefaultLocale: in.DefaultLocale, Title: in.Title,
		CategoryID: in.CategoryID, Forms: in.Forms,
	})
	if err != nil {
		if errors.Is(err, admin.ErrSlugTaken) {
			httpx.Fail(w, r, http.StatusConflict, "SLUG_TAKEN", "slug 已被占用")
			return
		}
		rt.Log.Error("admin create project", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "创建失败")
		return
	}
	httpx.Created(w, r, p)
}

func (rt *Router) adminGetProject(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.currentAdmin(r); !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	p, err := admin.Detail(r.Context(), rt.Pool, r.PathValue("id"))
	if err != nil {
		httpx.Fail(w, r, http.StatusNotFound, "PROJECT_NOT_FOUND", "项目不存在")
		return
	}
	httpx.OK(w, r, p)
}

func (rt *Router) adminPublishCheck(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.currentAdmin(r); !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	res, err := publishcheck.Check(r.Context(), rt.Pool, r.PathValue("id"))
	if err != nil {
		httpx.Fail(w, r, http.StatusNotFound, "PROJECT_NOT_FOUND", "项目不存在")
		return
	}
	httpx.OK(w, r, res)
}

func (rt *Router) adminPublish(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.currentAdmin(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	p, check, err := admin.Publish(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r))
	if err != nil {
		if errors.Is(err, admin.ErrBlocked) {
			httpx.FailViolations(w, r, "PUBLISH_BLOCKED", "存在阻断项，无法发布", check.Violations)
			return
		}
		if errors.Is(err, admin.ErrState) {
			httpx.Fail(w, r, http.StatusConflict, "ALREADY_PUBLISHED", "项目已发布")
			return
		}
		rt.Log.Error("admin publish", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "发布失败")
		return
	}
	httpx.OK(w, r, p)
}

// mergeTags 把 platform/language/framework 三个维度的选中项合并成一个「全部命中」的标签集合。
func mergeTags(q url.Values) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, key := range []string{"platform", "language", "framework", "tag"} {
		for _, v := range q[key] {
			if v != "" && !seen[v] {
				seen[v] = true
				out = append(out, v)
			}
		}
	}
	return out
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
