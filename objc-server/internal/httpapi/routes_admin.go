package httpapi

import (
	"errors"
	"net/http"
	"time"

	"github.com/tuxi/openprojects/objc-server/internal/admin"
	"github.com/tuxi/openprojects/objc-server/internal/catalog"
	"github.com/tuxi/openprojects/objc-server/internal/identity"
	"github.com/tuxi/openprojects/objc-server/internal/library"
	"github.com/tuxi/openprojects/objc-server/internal/platform/httpx"
)

// adminLocale 取 ?locale=，缺省用配置的默认语言。
func (rt *Router) adminLocale(r *http.Request) string {
	if v := r.URL.Query().Get("locale"); v != "" {
		return v
	}
	return rt.Cfg.DefaultLocale
}

func (rt *Router) requireAdmin(w http.ResponseWriter, r *http.Request) (*identity.Admin, bool) {
	a, ok := rt.currentAdmin(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
	}
	return a, ok
}

func (rt *Router) failAdmin(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, admin.ErrNotFound):
		httpx.Fail(w, r, http.StatusNotFound, "NOT_FOUND", "对象不存在")
	case errors.Is(err, admin.ErrInvalidInput):
		httpx.Fail(w, r, http.StatusUnprocessableEntity, "VALIDATION_FAILED", "参数不合法或缺少必要信息")
	case errors.Is(err, admin.ErrState):
		httpx.Fail(w, r, http.StatusConflict, "STATE_NOT_ALLOWED", "当前状态不允许该操作")
	case errors.Is(err, admin.ErrHashMismatch):
		httpx.Fail(w, r, http.StatusBadRequest, "HASH_MISMATCH", "文件校验失败，暂存内容与声明不一致，请重新上传")
	case errors.Is(err, admin.ErrUploadUsed):
		httpx.Fail(w, r, http.StatusConflict, "UPLOAD_USED", "该上传会话已完成")
	case errors.Is(err, admin.ErrUploadNotFound):
		httpx.Fail(w, r, http.StatusNotFound, "UPLOAD_NOT_FOUND", "上传会话不存在")
	case errors.Is(err, admin.ErrTooLarge):
		httpx.Fail(w, r, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", "文件超出上限")
	case errors.Is(err, admin.ErrLocationInvalid):
		httpx.Fail(w, r, http.StatusUnprocessableEntity, "LOCATION_INVALID", "分发渠道参数不合法（服务商/链接/哈希/状态）")
	case errors.Is(err, admin.ErrLastLocation):
		httpx.Fail(w, r, http.StatusConflict, "LAST_LOCATION", "该产物无平台托管，必须至少保留一个分发渠道")
	default:
		rt.Log.Error("admin api", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "操作失败")
	}
}

func (rt *Router) adminTaxonomy(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.requireAdmin(w, r); !ok {
		return
	}
	locale := r.URL.Query().Get("locale")
	if locale == "" {
		locale = rt.Cfg.DefaultLocale
	}
	v, err := admin.Taxonomy(r.Context(), rt.Pool, locale)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, v)
}

func (rt *Router) adminLicenses(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.requireAdmin(w, r); !ok {
		return
	}
	locale := r.URL.Query().Get("locale")
	if locale == "" {
		locale = rt.Cfg.DefaultLocale
	}
	v, err := admin.Licenses(r.Context(), rt.Pool, locale)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, v)
}

func (rt *Router) adminPatchProject(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in admin.ProjectPatch
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	id := r.PathValue("id")
	if err := admin.Update(r.Context(), rt.Pool, a.ID, id, httpx.RequestID(r), in); err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	d, err := admin.Detail(r.Context(), rt.Pool, id)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, d)
}

func (rt *Router) adminReleases(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.requireAdmin(w, r); !ok {
		return
	}
	v, err := admin.Releases(r.Context(), rt.Pool, r.PathValue("id"))
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, v)
}

func (rt *Router) adminCreateRelease(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in admin.ReleaseInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	id, err := admin.CreateRelease(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r), in)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.Created(w, r, map[string]string{"id": id})
}

func (rt *Router) adminUpdateRelease(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in admin.ReleaseInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	if err := admin.UpdateRelease(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r), in); err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]string{"status": "updated"})
}

func (rt *Router) adminPublishRelease(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	if err := admin.PublishRelease(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r)); err != nil {
		if errors.Is(err, admin.ErrInvalidInput) {
			httpx.Fail(w, r, http.StatusUnprocessableEntity, "NO_ARTIFACTS", "版本还没有产物，不能发布")
			return
		}
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]string{"status": "published"})
}

func (rt *Router) adminMedia(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.requireAdmin(w, r); !ok {
		return
	}
	items, err := admin.Media(r.Context(), rt.Pool, r.PathValue("id"))
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	if rt.Store != nil {
		for i := range items {
			if u, err := rt.Store.PresignMedia(r.Context(), items[i].StorageKey, items[i].Mime, 30*time.Minute); err == nil {
				items[i].URL = u
			}
		}
	}
	httpx.OK(w, r, items)
}

func (rt *Router) adminOffers(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.requireAdmin(w, r); !ok {
		return
	}
	locale := r.URL.Query().Get("locale")
	if locale == "" {
		locale = rt.Cfg.DefaultLocale
	}
	v, err := admin.Offers(r.Context(), rt.Pool, r.PathValue("id"), locale)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, v)
}

func (rt *Router) adminArtifacts(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.requireAdmin(w, r); !ok {
		return
	}
	v, err := admin.Artifacts(r.Context(), rt.Pool, r.PathValue("id"))
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, v)
}

func (rt *Router) adminCreateOffer(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in admin.OfferInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	id, err := admin.CreateOffer(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r), in)
	if err != nil {
		if errors.Is(err, admin.ErrState) {
			httpx.Fail(w, r, http.StatusConflict, "OFFER_CODE_TAKEN", "该 Offer code 已存在")
			return
		}
		rt.failAdmin(w, r, err)
		return
	}
	httpx.Created(w, r, map[string]string{"id": id})
}

func (rt *Router) adminSetOfferArtifacts(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in struct {
		ArtifactIDs []string `json:"artifact_ids"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	if err := admin.SetOfferArtifacts(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r), in.ArtifactIDs); err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, in.ArtifactIDs)
}

func (rt *Router) adminPresignUpload(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	if rt.Store == nil {
		httpx.Fail(w, r, http.StatusServiceUnavailable, "STORAGE_UNAVAILABLE", "对象存储未配置")
		return
	}
	var in admin.PresignInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	v, err := admin.Presign(r.Context(), rt.Pool, rt.Store, a.ID, in)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, v)
}

func (rt *Router) adminCompleteUpload(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	if rt.Store == nil {
		httpx.Fail(w, r, http.StatusServiceUnavailable, "STORAGE_UNAVAILABLE", "对象存储未配置")
		return
	}
	var in admin.CompleteInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	v, err := admin.Complete(r.Context(), rt.Pool, rt.Store, a.ID, in)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.Created(w, r, v)
}

func (rt *Router) adminSetSalesStatus(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in struct {
		SalesStatus string `json:"sales_status"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	if err := admin.SetSalesStatus(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r), in.SalesStatus); err != nil {
		if errors.Is(err, admin.ErrInvalidInput) {
			httpx.Fail(w, r, http.StatusUnprocessableEntity, "INVALID_SALES_STATUS", "销售状态非法")
			return
		}
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]any{"sales_status": in.SalesStatus})
}

func (rt *Router) adminDelist(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	if err := admin.Delist(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r)); err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]any{"status": "delisted"})
}

func (rt *Router) adminBlockDownloads(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in struct {
		Blocked bool   `json:"blocked"`
		Reason  string `json:"reason"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	if err := admin.BlockDownloads(r.Context(), rt.Pool, a.ID, r.PathValue("id"), httpx.RequestID(r), in.Blocked, in.Reason); err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]any{"blocked": in.Blocked})
}

// adminPreview 返回编辑器预览所需的聚合数据（不是完整页面，页面在 Web 端）。
func (rt *Router) adminPreview(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.requireAdmin(w, r); !ok {
		return
	}
	id := r.PathValue("id")
	locale := r.URL.Query().Get("locale")
	if locale == "" {
		locale = rt.Cfg.DefaultLocale
	}
	d, err := admin.Detail(r.Context(), rt.Pool, id)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	releases, err := admin.Releases(r.Context(), rt.Pool, id)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	media, err := admin.Media(r.Context(), rt.Pool, id)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	offers, err := admin.Offers(r.Context(), rt.Pool, id, locale)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	if rt.Store != nil {
		for i := range media {
			if u, err := rt.Store.PresignMedia(r.Context(), media[i].StorageKey, media[i].Mime, 30*time.Minute); err == nil {
				media[i].URL = u
			}
		}
	}
	httpx.OK(w, r, map[string]any{
		"project":  d,
		"releases": releases,
		"media":    media,
		"offers":   offers,
	})
}

// publicMedia 对已发布项目的媒体做短时签名并 302 跳转，前端可直接 <img src>。
func (rt *Router) publicMedia(w http.ResponseWriter, r *http.Request) {
	if rt.Store == nil {
		httpx.Fail(w, r, http.StatusServiceUnavailable, "STORAGE_UNAVAILABLE", "对象存储未配置")
		return
	}
	var key, mime, status, projectID string
	err := rt.Pool.QueryRow(r.Context(), `
		SELECT m.storage_key, m.mime, p.status, p.id::text
		FROM media m JOIN projects p ON p.id = m.project_id
		WHERE m.id = $1`, r.PathValue("id")).Scan(&key, &mime, &status, &projectID)
	if err != nil {
		httpx.Fail(w, r, http.StatusNotFound, "MEDIA_NOT_FOUND", "媒体不存在")
		return
	}
	if status != "published" && status != "delisted" && status != "archived" {
		// 草稿媒体只对持有该项目预览令牌的请求开放，其他一律 404（不暴露存在性）
		pv := r.URL.Query().Get("pv")
		ok := false
		if pv != "" {
			if pid, err := admin.ResolvePreviewToken(r.Context(), rt.Pool, pv); err == nil && pid == projectID {
				ok = true
			}
		}
		if !ok {
			httpx.Fail(w, r, http.StatusNotFound, "MEDIA_NOT_FOUND", "媒体不存在")
			return
		}
	}
	url, err := rt.Store.PresignMedia(r.Context(), key, mime, 10*time.Minute)
	if err != nil {
		rt.Log.Error("presign media", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "读取失败")
		return
	}
	http.Redirect(w, r, url, http.StatusFound)
}

var _ = library.ErrStorageUnavailable

// adminMe 让前端刷新后能恢复登录态，而不是强制重新登录。
func (rt *Router) adminMe(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.currentAdmin(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "未登录")
		return
	}
	httpx.OK(w, r, a)
}

// adminPreviewToken 发短时预览凭证：草稿不出库、不改状态，靠 token 换只读访问。
func (rt *Router) adminPreviewToken(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.currentAdmin(r)
	if !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	token, expires, err := admin.CreatePreviewToken(r.Context(), rt.Pool, r.PathValue("id"), a.ID, 30*time.Minute)
	if err != nil {
		rt.Log.Error("create preview token", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "生成预览失败")
		return
	}
	httpx.OK(w, r, map[string]any{
		"token":      token,
		"expires_at": expires,
		"path":       "/preview/" + token,
	})
}

// publicPreview 用 token 换取草稿详情，只读；token 过期即 404。
func (rt *Router) publicPreview(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	projectID, err := admin.ResolvePreviewToken(r.Context(), rt.Pool, token)
	if err != nil {
		if errors.Is(err, admin.ErrPreviewTokenInvalid) {
			httpx.Fail(w, r, http.StatusNotFound, "PREVIEW_EXPIRED", "预览链接已失效，请回到编辑器重新生成")
			return
		}
		rt.Log.Error("resolve preview token", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "读取失败")
		return
	}
	locale := rt.adminLocale(r)
	d, err := catalog.PreviewByID(r.Context(), rt.Pool, projectID, locale)
	if err != nil {
		httpx.Fail(w, r, http.StatusNotFound, "PROJECT_NOT_FOUND", "项目不存在")
		return
	}
	httpx.Write(w, r, http.StatusOK, d, func(m *httpx.Meta) { m.IsFallback = d.IsFallback })
}

func (rt *Router) adminDeleteArtifact(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	// 纯第三方产物没有平台对象，store 为空时也能删除；平台对象删除由 admin.DeleteArtifact 内部判定
	err := admin.DeleteArtifact(r.Context(), rt.Pool, rt.Store, a.ID, r.PathValue("id"), httpx.RequestID(r))
	switch {
	case err == nil:
		httpx.OK(w, r, map[string]any{"ok": true})
	case errors.Is(err, admin.ErrNotFound):
		httpx.Fail(w, r, http.StatusNotFound, "ARTIFACT_NOT_FOUND", "产物不存在")
	case errors.Is(err, admin.ErrState):
		httpx.Fail(w, r, http.StatusConflict, "RELEASE_SEALED", "已封存版本不可删除产物")
	case errors.Is(err, admin.ErrArtifactInUse):
		httpx.Fail(w, r, http.StatusConflict, "ARTIFACT_IN_USE", "产物已被权益、下载记录或验证引用，不能删除")
	default:
		rt.Log.Error("delete artifact", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "删除失败")
	}
}

// adminCreateExternalArtifact 登记外部产物（不经过平台对象存储）。
func (rt *Router) adminCreateExternalArtifact(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in admin.ExternalArtifactInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	in.ReleaseID = r.PathValue("id")
	artifactID, locationID, err := admin.CreateExternalArtifact(r.Context(), rt.Pool, a.ID, in)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]any{"artifact_id": artifactID, "location_id": locationID})
}

// adminAddArtifactLocation 给已有产物增加分发渠道（备用镜像）。
func (rt *Router) adminAddArtifactLocation(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in admin.LocationInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	id, err := admin.AddLocation(r.Context(), rt.Pool, a.ID, r.PathValue("id"), in)
	if err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]any{"location_id": id})
}

// adminUpdateArtifactLocation 更新失效链接/提取码/状态，不产生新 Release。
func (rt *Router) adminUpdateArtifactLocation(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in admin.LocationInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "请求格式错误")
		return
	}
	if err := admin.UpdateLocation(r.Context(), rt.Pool, a.ID, r.PathValue("id"), in); err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]any{"ok": true})
}

func (rt *Router) adminDeleteArtifactLocation(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	if err := admin.DeleteLocation(r.Context(), rt.Pool, a.ID, r.PathValue("id")); err != nil {
		rt.failAdmin(w, r, err)
		return
	}
	httpx.OK(w, r, map[string]any{"ok": true})
}

func (rt *Router) adminUpdateMedia(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.currentAdmin(r); !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	var in admin.MediaInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "参数格式错误")
		return
	}
	if err := admin.UpdateMedia(r.Context(), rt.Pool, r.PathValue("id"), rt.adminLocale(r), in); err != nil {
		if errors.Is(err, admin.ErrMediaNotFound) {
			httpx.Fail(w, r, http.StatusNotFound, "MEDIA_NOT_FOUND", "媒体不存在")
			return
		}
		rt.Log.Error("update media", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "保存失败")
		return
	}
	httpx.OK(w, r, map[string]any{"ok": true})
}

func (rt *Router) adminDeleteMedia(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.currentAdmin(r); !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	if err := admin.DeleteMedia(r.Context(), rt.Pool, r.PathValue("id")); err != nil {
		if errors.Is(err, admin.ErrMediaNotFound) {
			httpx.Fail(w, r, http.StatusNotFound, "MEDIA_NOT_FOUND", "媒体不存在")
			return
		}
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "删除失败")
		return
	}
	httpx.OK(w, r, map[string]any{"ok": true})
}

func (rt *Router) adminReorderMedia(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.currentAdmin(r); !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	var in struct {
		IDs []string `json:"ids"`
	}
	if err := httpx.Decode(r, &in); err != nil || len(in.IDs) == 0 {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "ids 必填")
		return
	}
	if err := admin.SetMediaOrder(r.Context(), rt.Pool, r.PathValue("id"), in.IDs); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "REORDER_FAILED", "排序失败：媒体不属于该项目")
		return
	}
	httpx.OK(w, r, map[string]any{"ok": true})
}

func (rt *Router) adminUpdateOffer(w http.ResponseWriter, r *http.Request) {
	if _, ok := rt.currentAdmin(r); !ok {
		httpx.Fail(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "请先登录管理端")
		return
	}
	var in admin.OfferUpdate
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "参数格式错误")
		return
	}
	if err := admin.UpdateOffer(r.Context(), rt.Pool, r.PathValue("id"), in); err != nil {
		if errors.Is(err, admin.ErrOfferNotFound) {
			httpx.Fail(w, r, http.StatusNotFound, "OFFER_NOT_FOUND", "Offer 不存在")
			return
		}
		rt.Log.Error("update offer", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "保存失败")
		return
	}
	httpx.OK(w, r, map[string]any{"ok": true})
}

// adminAddVerification 追加作者声明记录（构建/运行/扫描）。验证表只增不改，见 DB-02。
func (rt *Router) adminAddVerification(w http.ResponseWriter, r *http.Request) {
	a, ok := rt.requireAdmin(w, r)
	if !ok {
		return
	}
	var in admin.VerificationInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, http.StatusBadRequest, "BAD_BODY", "参数格式错误")
		return
	}
	id, err := admin.AddVerification(r.Context(), rt.Pool, a.ID, r.PathValue("id"), in)
	if err != nil {
		if errors.Is(err, admin.ErrBadVerification) {
			httpx.Fail(w, r, http.StatusBadRequest, "BAD_VERIFICATION", "kind/result 非法，或产物不属于该版本")
			return
		}
		rt.Log.Error("add verification", "err", err)
		httpx.Fail(w, r, http.StatusInternalServerError, "INTERNAL", "写入失败")
		return
	}
	httpx.OK(w, r, map[string]any{"id": id})
}
