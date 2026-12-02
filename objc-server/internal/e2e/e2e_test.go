package e2e

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/admin"
	"github.com/tuxi/openprojects/objc-server/internal/catalog"
	"github.com/tuxi/openprojects/objc-server/internal/config"
	"github.com/tuxi/openprojects/objc-server/internal/httpapi"
	"github.com/tuxi/openprojects/objc-server/internal/library"
	"github.com/tuxi/openprojects/objc-server/internal/migration"
	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
	"github.com/tuxi/openprojects/objc-server/internal/publishcheck"
	"github.com/tuxi/openprojects/objc-server/internal/storage"
	"github.com/tuxi/openprojects/objc-server/migrations"
)

// 这些测试要求真实 PostgreSQL（以及可选的 MinIO）。没有环境变量则整包跳过，
// 避免在 CI 缺资源时产生「假绿」。
//
//	TEST_DATABASE_URL=postgres://objc:objc@localhost:55432/objc?sslmode=disable \
//	TEST_S3_ENDPOINT=localhost:9000 TEST_S3_KEY=minioadmin TEST_S3_SECRET=minioadmin \
//	go test ./internal/e2e/ -v

var (
	pool     *pgxpool.Pool
	store    *storage.Client
	stdLic   = "00000000-0000-0000-0000-000000000101" // 种子：个人授权
	ossLic   = "00000000-0000-0000-0000-000000000102" // 种子：MIT
	testOnce sync.Once
)

func TestMain(m *testing.M) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		fmt.Println("FAIL: TEST_DATABASE_URL is required; run `make test-e2e`")
		os.Exit(1)
	}
	ep := os.Getenv("TEST_S3_ENDPOINT")
	if ep == "" {
		fmt.Println("FAIL: TEST_S3_ENDPOINT is required; e2e must run against real MinIO")
		os.Exit(1)
	}
	accessKey := os.Getenv("TEST_S3_KEY")
	secretKey := os.Getenv("TEST_S3_SECRET")
	if accessKey == "" || secretKey == "" {
		fmt.Println("FAIL: TEST_S3_KEY / TEST_S3_SECRET are required")
		os.Exit(1)
	}

	ctx := context.Background()
	p, err := db.Connect(ctx, dsn)
	if err != nil {
		fmt.Println("connect:", err)
		os.Exit(1)
	}
	pool = p

	// 安全闸门必须早于迁移与任何测试：连接到开发库/生产库时直接拒绝。
	if err := verifyTestDatabase(ctx, pool); err != nil {
		fmt.Println("FAIL:", err)
		pool.Close()
		os.Exit(1)
	}

	if err := migration.Run(ctx, pool, migrations.Files); err != nil {
		fmt.Println("migrate:", err)
		pool.Close()
		os.Exit(1)
	}

	c, err := storage.New(ctx, config.Storage{
		Endpoint:  ep,
		AccessKey: accessKey,
		SecretKey: secretKey,
		Bucket:    envOr("TEST_S3_BUCKET", "objc-test"),
		Region:    "us-east-1",
	})
	if err != nil {
		fmt.Println("storage:", err)
		pool.Close()
		os.Exit(1)
	}
	if err := c.EnableVersioning(ctx); err != nil {
		fmt.Println("enable versioning:", err)
		pool.Close()
		os.Exit(1)
	}
	store = c

	code := m.Run()
	pool.Close()
	os.Exit(code)
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

// verifyTestDatabase 是破坏性测试的最后一道闸门：
// 数据库名必须以 _test 结尾，且不能是 postgres/template*。
func verifyTestDatabase(ctx context.Context, p *pgxpool.Pool) error {
	var name string
	if err := p.QueryRow(ctx, `SELECT current_database()`).Scan(&name); err != nil {
		return fmt.Errorf("read current_database: %w", err)
	}
	switch name {
	case "postgres", "template0", "template1":
		return fmt.Errorf("refusing destructive e2e on system database %q", name)
	}
	if !strings.HasSuffix(name, "_test") {
		return fmt.Errorf("refusing destructive e2e on database %q: name must end with _test", name)
	}
	return nil
}

// ---------- fixtures ----------

func reset(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	// TestMain 已检查一次；TRUNCATE 前再检查，防止连接被替换或复用错误 DSN。
	if err := verifyTestDatabase(ctx, pool); err != nil {
		t.Fatalf("unsafe test database: %v", err)
	}
	_, err := pool.Exec(ctx, `
		TRUNCATE upload_sessions, download_requests, entitlement_artifacts, entitlements,
		         offer_artifacts, offer_prices, offers, verifications, release_tags,
		         release_translations, artifacts, releases, media_captions, media,
		         project_tags, project_forms, project_translations, preview_tokens, projects,
		         audit_logs, moderation_cases, sessions, users, admin_users CASCADE`)
	if err != nil {
		t.Fatalf("truncate: %v", err)
	}
}

func mustExec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("exec %q: %v", sql, err)
	}
}

func mustQueryID(t *testing.T, sql string, args ...any) string {
	t.Helper()
	var id string
	if err := pool.QueryRow(context.Background(), sql, args...).Scan(&id); err != nil {
		t.Fatalf("query %q: %v", sql, err)
	}
	return id
}

func seedAdmin(t *testing.T) string {
	return mustQueryID(t, `
		INSERT INTO admin_users (email, password_hash, display_name, role)
		VALUES ('t@objc.local','x','tester','super') RETURNING id`)
}

func seedUser(t *testing.T, email string) string {
	return mustQueryID(t, `
		INSERT INTO users (email, password_hash, display_name)
		VALUES ($1,'x','u') RETURNING id`, email)
}

func seedProject(t *testing.T, slug string, forms ...string) string {
	id := mustQueryID(t, `
		INSERT INTO projects (slug, default_locale, status, published_at)
		VALUES ($1,'zh-Hans','published', now()) RETURNING id`, slug)
	for _, f := range forms {
		mustExec(t, `INSERT INTO project_forms (project_id, form) VALUES ($1,$2)`, id, f)
	}
	return id
}

func seedRelease(t *testing.T, projectID, version string, published bool, tags ...string) string {
	id := mustQueryID(t, `
		INSERT INTO releases (project_id, version, toolchain, build_status, runtime_status,
		                      status, released_at)
		VALUES ($1,$2,'{"xcode":"26.1"}'::jsonb,'passing','running',$3,
		        CASE WHEN $3='published' THEN now() END)
		RETURNING id`, projectID, version, map[bool]string{true: "published", false: "draft"}[published])
	for _, slug := range tags {
		mustExec(t, `INSERT INTO release_tags (release_id, tag_id)
		             SELECT $1, id FROM tags WHERE slug=$2`, id, slug)
	}
	return id
}

func sealRelease(t *testing.T, releaseID string) {
	mustExec(t, `UPDATE releases SET sealed=true, sealed_at=now() WHERE id=$1`, releaseID)
}

func seedDraftProject(t *testing.T, slug string, forms ...string) string {
	id := mustQueryID(t, `
		INSERT INTO projects (slug, default_locale, status) VALUES ($1,'zh-Hans','draft') RETURNING id`, slug)
	mustExec(t, `INSERT INTO project_translations (project_id, locale, title) VALUES ($1,'zh-Hans','草稿项目')`, id)
	for _, f := range forms {
		mustExec(t, `INSERT INTO project_forms (project_id, form) VALUES ($1,$2)`, id, f)
	}
	return id
}

func seedArtifact(t *testing.T, releaseID, kind, filename string) string {
	sum := sha256.Sum256([]byte(releaseID + filename))
	sha := hex.EncodeToString(sum[:])
	id := mustQueryID(t, `
		INSERT INTO artifacts (release_id, kind, filename, bytes, sha256, storage_key, storage_version_id)
		VALUES ($1,$2,$3,10,$4,$5,'v1') RETURNING id`,
		releaseID, kind, filename, sha, "artifacts/"+sha[:2]+"/"+sha[2:4]+"/"+sha)
	mustExec(t, `UPDATE releases SET
	        artifact_count=(SELECT count(*) FROM artifacts WHERE release_id=$1),
	        bytes_total=(SELECT COALESCE(sum(bytes),0) FROM artifacts WHERE release_id=$1)
	     WHERE id=$1`, releaseID)
	return id
}

func seedOffer(t *testing.T, projectID, code, delivery, access, scope string, license *string) string {
	return mustQueryID(t, `
		INSERT INTO offers (project_id, code, delivery_type, access_policy, grant_scope, license_id)
		VALUES ($1,$2,$3,$4,$5,$6::uuid) RETURNING id`,
		projectID, code, delivery, access, scope, license)
}

func mapArtifacts(t *testing.T, offerID string, ids ...string) {
	for _, a := range ids {
		mustExec(t, `INSERT INTO offer_artifacts (offer_id, artifact_id) VALUES ($1,$2)`, offerID, a)
	}
}

func activeCount(t *testing.T, userID, offerID string) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(),
		`SELECT count(*) FROM entitlements WHERE user_id=$1 AND offer_id=$2 AND status='active'`,
		userID, offerID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func snapshotCount(t *testing.T, entID string) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(),
		`SELECT count(*) FROM entitlement_artifacts WHERE entitlement_id=$1`, entID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// ---------- 1. 免费 Offer 不能下付费 Offer 的产物 ----------

func TestFreeCannotDownloadPaidArtifact(t *testing.T) {
	reset(t)
	p := seedProject(t, "dual")
	r := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	free := seedArtifact(t, r, "source", "free.zip")
	paid := seedArtifact(t, r, "source", "full.zip")

	freeOffer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	paidOffer := seedOffer(t, p, "full", "source", "purchase", "include_future", &stdLic)
	mapArtifacts(t, freeOffer, free)
	mapArtifacts(t, paidOffer, paid)

	u := seedUser(t, "a@objc.local")
	ctx := context.Background()
	ent, created, err := library.Grant(ctx, pool, u, freeOffer, nil)
	if err != nil || !created {
		t.Fatalf("grant: %v created=%v", err, created)
	}
	if got := snapshotCount(t, ent.ID); got != 1 {
		t.Fatalf("snapshot should be 1, got %d", got)
	}
	if err := library.CheckAccess(ctx, pool, u, free); err != nil {
		t.Fatalf("free artifact should be allowed: %v", err)
	}
	if err := library.CheckAccess(ctx, pool, u, paid); !errors.Is(err, library.ErrNotAllowed) {
		t.Fatalf("paid artifact must be denied, got %v", err)
	}
}

// ---------- 2. 同一 Offer 不同版本可分别领取 ----------

func TestSameOfferDifferentReleases(t *testing.T) {
	reset(t)
	p := seedProject(t, "versions")
	r1 := seedRelease(t, p, "1.0.0", true, "macos", "swift")
	r2 := seedRelease(t, p, "2.0.0", true, "macos", "swift")
	a1 := seedArtifact(t, r1, "source", "v1.zip")
	a2 := seedArtifact(t, r2, "source", "v2.zip")
	offer := seedOffer(t, p, "single", "source", "login", "single_release", &stdLic)
	mapArtifacts(t, offer, a1, a2)

	u := seedUser(t, "b@objc.local")
	ctx := context.Background()
	e1, c1, err := library.Grant(ctx, pool, u, offer, &r1)
	if err != nil || !c1 {
		t.Fatalf("grant v1: %v", err)
	}
	e2, c2, err := library.Grant(ctx, pool, u, offer, &r2)
	if err != nil || !c2 {
		t.Fatalf("grant v2 should create a second entitlement: %v created=%v", err, c2)
	}
	if e1.ID == e2.ID {
		t.Fatal("different releases must produce different entitlements")
	}
	if snapshotCount(t, e1.ID) != 1 || snapshotCount(t, e2.ID) != 1 {
		t.Fatal("each entitlement must snapshot only its own release")
	}
	if err := library.CheckAccess(ctx, pool, u, a1); err != nil {
		t.Fatalf("v1 artifact should be allowed: %v", err)
	}
	if err := library.CheckAccess(ctx, pool, u, a2); err != nil {
		t.Fatalf("v2 artifact should be allowed: %v", err)
	}
}

// ---------- 3. 重复领取幂等 ----------

func TestGrantIdempotent(t *testing.T) {
	reset(t)
	p := seedProject(t, "idem")
	r := seedRelease(t, p, "1.0.0", true, "web", "typescript")
	a := seedArtifact(t, r, "source", "s.zip")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	mapArtifacts(t, offer, a)
	u := seedUser(t, "c@objc.local")
	ctx := context.Background()

	_, c1, err := library.Grant(ctx, pool, u, offer, nil)
	if err != nil || !c1 {
		t.Fatalf("first grant: %v", err)
	}
	_, c2, err := library.Grant(ctx, pool, u, offer, nil)
	if err != nil {
		t.Fatalf("second grant: %v", err)
	}
	if c2 {
		t.Fatal("second grant must be idempotent (created=false)")
	}
	if n := activeCount(t, u, offer); n != 1 {
		t.Fatalf("active entitlements = %d, want 1", n)
	}
}

// ---------- 4. 撤销后重新授予 ----------

func TestRevokeThenRegrant(t *testing.T) {
	reset(t)
	p := seedProject(t, "revoke")
	r := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	a := seedArtifact(t, r, "source", "s.zip")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	mapArtifacts(t, offer, a)
	u := seedUser(t, "d@objc.local")
	ctx := context.Background()

	first, _, err := library.Grant(ctx, pool, u, offer, nil)
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, `UPDATE entitlements SET status='revoked', revoked_at=now(), revoke_reason='test' WHERE id=$1`, first.ID)
	if err := library.CheckAccess(ctx, pool, u, a); !errors.Is(err, library.ErrNotAllowed) {
		t.Fatalf("revoked entitlement must not grant access, got %v", err)
	}

	second, created, err := library.Grant(ctx, pool, u, offer, nil)
	if err != nil || !created {
		t.Fatalf("re-grant after revoke: %v created=%v", err, created)
	}
	if second.ID == first.ID {
		t.Fatal("re-grant must insert a new row")
	}
	if n := activeCount(t, u, offer); n != 1 {
		t.Fatalf("active = %d, want 1", n)
	}
	var total int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM entitlements WHERE user_id=$1 AND offer_id=$2`, u, offer).Scan(&total); err != nil {
		t.Fatal(err)
	}
	if total != 2 {
		t.Fatalf("history must keep 2 rows, got %d", total)
	}
}

// ---------- 5. include_future 扇出 + 并发领取 ----------

func TestFanoutAndConcurrentGrant(t *testing.T) {
	reset(t)
	adminID := seedAdmin(t)
	p := seedProject(t, "fanout")
	r1 := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	a1 := seedArtifact(t, r1, "source", "v1.zip")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	mapArtifacts(t, offer, a1)

	u := seedUser(t, "e@objc.local")
	ctx := context.Background()
	ent, _, err := library.Grant(ctx, pool, u, offer, nil)
	if err != nil {
		t.Fatal(err)
	}
	if got := snapshotCount(t, ent.ID); got != 1 {
		t.Fatalf("initial snapshot = %d, want 1", got)
	}

	// 新版本 + 新产物 → 发布后应扇出到既有权益
	r2 := seedRelease(t, p, "1.1.0", false, "ios", "swift")
	a2 := seedArtifact(t, r2, "source", "v1.1.zip")
	mapArtifacts(t, offer, a2)
	if err := admin.PublishRelease(ctx, pool, adminID, r2, "req"); err != nil {
		t.Fatalf("publish release: %v", err)
	}
	if got := snapshotCount(t, ent.ID); got != 2 {
		t.Fatalf("after fanout snapshot = %d, want 2", got)
	}

	// 并发领取：同一用户同一 Offer 只允许一条 active
	u2 := seedUser(t, "f@objc.local")
	var wg sync.WaitGroup
	var createdCount int32
	var mu sync.Mutex
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, created, err := library.Grant(context.Background(), pool, u2, offer, nil)
			if err == nil && created {
				mu.Lock()
				createdCount++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if createdCount != 1 {
		t.Fatalf("concurrent grant created %d entitlements, want exactly 1", createdCount)
	}
	if n := activeCount(t, u2, offer); n != 1 {
		t.Fatalf("active = %d, want 1", n)
	}
}

// ---------- 6. 历史权益不受清单修改影响 ----------

func TestManifestChangeDoesNotAffectHistory(t *testing.T) {
	reset(t)
	p := seedProject(t, "manifest")
	r := seedRelease(t, p, "1.0.0", true, "macos", "swift")
	a := seedArtifact(t, r, "source", "old.zip")
	b := seedArtifact(t, r, "source", "new.zip")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	mapArtifacts(t, offer, a)

	u := seedUser(t, "g@objc.local")
	ctx := context.Background()
	ent, _, err := library.Grant(ctx, pool, u, offer, nil)
	if err != nil {
		t.Fatal(err)
	}

	// 作者事后把清单换成 b（a 不再交付）
	mustExec(t, `DELETE FROM offer_artifacts WHERE offer_id=$1`, offer)
	mapArtifacts(t, offer, b)

	if err := library.CheckAccess(ctx, pool, u, a); err != nil {
		t.Fatalf("historical entitlement must keep artifact a: %v", err)
	}
	if err := library.CheckAccess(ctx, pool, u, b); !errors.Is(err, library.ErrNotAllowed) {
		t.Fatalf("new artifact b must not be granted retroactively, got %v", err)
	}
	if got := snapshotCount(t, ent.ID); got != 1 {
		t.Fatalf("snapshot changed to %d", got)
	}
}

// ---------- 7. 已发布产物无法替换 ----------

func TestSealedArtifactImmutable(t *testing.T) {
	reset(t)
	p := seedProject(t, "sealed")
	r := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	a := seedArtifact(t, r, "source", "a.zip")
	sealRelease(t, r)

	_, err := pool.Exec(context.Background(),
		`UPDATE artifacts SET filename='hacked.zip' WHERE id=$1`, a)
	if err == nil {
		t.Fatal("update on sealed artifact must fail")
	}
	_, err = pool.Exec(context.Background(),
		`INSERT INTO artifacts (release_id,kind,filename,bytes,sha256,storage_key)
		 VALUES ($1,'source','evil.zip',1,repeat('e',64),'k')`, r)
	if err == nil {
		t.Fatal("insert into sealed release must fail")
	}
}

// ---------- 8. 暂存文件被替换 → 发布失败 ----------

func TestStagingTamperedFailsUpload(t *testing.T) {
	if store == nil {
		t.Fatal("MinIO not configured: e2e must not silently skip storage coverage")
	}
	reset(t)
	adminID := seedAdmin(t)
	p := seedProject(t, "upload")
	r := seedRelease(t, p, "1.0.0", false, "ios", "swift")

	good := []byte("real content")
	declared := sha256.Sum256(good)
	ctx := context.Background()

	pre, err := admin.Presign(ctx, pool, store, adminID, admin.PresignInput{
		Purpose: "artifact", ProjectID: p, Filename: "src.zip",
		Size: int64(len(good)), Sha256: hex.EncodeToString(declared[:]),
	})
	if err != nil {
		t.Fatal(err)
	}

	// 上传了不同内容（模拟暂存对象被替换）
	tampered := []byte("tampered content!")
	req, _ := http.NewRequest(http.MethodPut, pre.UploadURL, bytes.NewReader(tampered))
	req.ContentLength = int64(len(tampered))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()

	_, err = admin.Complete(ctx, pool, store, adminID, admin.CompleteInput{
		UploadID: pre.UploadID, ReleaseID: &r, ArtifactKind: "source",
	})
	if !errors.Is(err, admin.ErrHashMismatch) {
		t.Fatalf("expected hash mismatch, got %v", err)
	}
	var n int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM artifacts WHERE release_id=$1`, r).Scan(&n)
	if n != 0 {
		t.Fatalf("tampered upload must not create artifacts, got %d", n)
	}
}

// ---------- 9. 下架 vs 禁止下载 ----------

func TestDelistedVsDownloadDisabled(t *testing.T) {
	reset(t)
	p := seedProject(t, "lifecycle")
	r := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	a := seedArtifact(t, r, "source", "s.zip")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	mapArtifacts(t, offer, a)
	u := seedUser(t, "h@objc.local")
	ctx := context.Background()
	if _, _, err := library.Grant(ctx, pool, u, offer, nil); err != nil {
		t.Fatal(err)
	}

	// 项目下架：已有权益仍可下载
	mustExec(t, `UPDATE projects SET status='delisted' WHERE id=$1`, p)
	if err := library.CheckAccess(ctx, pool, u, a); err != nil {
		t.Fatalf("delisted project should still allow existing entitlements: %v", err)
	}

	// 版本禁止下载：一律拒绝
	mustExec(t, `UPDATE releases SET download_status='disabled' WHERE id=$1`, r)
	if err := library.CheckAccess(ctx, pool, u, a); !errors.Is(err, library.ErrNotAllowed) {
		t.Fatalf("disabled release must deny, got %v", err)
	}
	mustExec(t, `UPDATE releases SET download_status='enabled' WHERE id=$1`, r)

	// 项目级紧急封禁：连已购也拒绝
	mustExec(t, `UPDATE projects SET download_blocked=true, download_blocked_reason='malware' WHERE id=$1`, p)
	if err := library.CheckAccess(ctx, pool, u, a); !errors.Is(err, library.ErrNotAllowed) {
		t.Fatalf("blocked project must deny even entitled users, got %v", err)
	}
}

// ---------- 10. 未授权用户拿不到签名 ----------

func TestUnauthorizedCannotSign(t *testing.T) {
	reset(t)
	p := seedProject(t, "authz")
	r := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	a := seedArtifact(t, r, "source", "s.zip")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	mapArtifacts(t, offer, a)

	owner := seedUser(t, "owner@objc.local")
	stranger := seedUser(t, "stranger@objc.local")
	ctx := context.Background()
	if _, _, err := library.Grant(ctx, pool, owner, offer, nil); err != nil {
		t.Fatal(err)
	}
	if err := library.CheckAccess(ctx, pool, stranger, a); !errors.Is(err, library.ErrNotAllowed) {
		t.Fatalf("stranger must be denied, got %v", err)
	}
	// 即使存储未配置，鉴权结论也必须先于 503 返回
	if _, err := library.Sign(ctx, pool, nil, stranger, a, nil, time.Minute); !errors.Is(err, library.ErrNotAllowed) {
		t.Fatalf("sign must authorize before storage check, got %v", err)
	}
	if _, err := library.Sign(ctx, pool, nil, owner, a, nil, time.Minute); !errors.Is(err, library.ErrStorageUnavailable) {
		t.Fatalf("entitled user without storage should get storage unavailable, got %v", err)
	}
}

// ---------- 11. 发布校验失败与成功发布 ----------

func TestPublishBlockedThenSucceeds(t *testing.T) {
	reset(t)
	adminID := seedAdmin(t)
	ctx := context.Background()
	p := seedDraftProject(t, "publish-me", "cli")

	_, check, err := admin.Publish(ctx, pool, adminID, p, "req")
	if !errors.Is(err, admin.ErrBlocked) {
		t.Fatalf("empty project must be blocked, got %v", err)
	}
	if check.BlockCount == 0 {
		t.Fatal("expected block violations")
	}
	var status string
	_ = pool.QueryRow(ctx, `SELECT status FROM projects WHERE id=$1`, p).Scan(&status)
	if status == "published" {
		t.Fatal("blocked publish must not change status")
	}

	// 补齐：内容、资料、版本、产物、Offer、清单
	mustExec(t, `UPDATE projects SET maturity='usable', maintenance_status='active',
	             development_method='handwritten', source_origin='self_authored' WHERE id=$1`, p)
	mustExec(t, `UPDATE project_translations SET
	             description_md='a cli tool', what_works_md='works', known_issues_md='none'
	             WHERE project_id=$1`, p)
	mustExec(t, `INSERT INTO media (project_id,kind,purpose,storage_key,mime,bytes,sha256)
	             VALUES ($1,'image','technical','media/x','image/png',10,repeat('f',64))`, p)

	r := seedRelease(t, p, "1.0.0", false, "linux", "go")
	a := seedArtifact(t, r, "source", "cli.tar.gz")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	mapArtifacts(t, offer, a)

	if err := admin.PublishRelease(ctx, pool, adminID, r, "req"); err != nil {
		t.Fatalf("publish release: %v", err)
	}

	_, check2, err := admin.Publish(ctx, pool, adminID, p, "req")
	if errors.Is(err, admin.ErrBlocked) {
		t.Fatalf("should pass after filling, still blocked: %+v", check2.Violations)
	}
	if err != nil {
		t.Fatalf("publish: %v", err)
	}
	_ = pool.QueryRow(ctx, `SELECT status FROM projects WHERE id=$1`, p).Scan(&status)
	if status != "published" {
		t.Fatalf("status = %s, want published", status)
	}
	var sealed bool
	_ = pool.QueryRow(ctx, `SELECT sealed FROM releases WHERE id=$1`, r).Scan(&sealed)
	if !sealed {
		t.Fatal("published release must be sealed")
	}
}

// ---------- 11b. 已发布项目编辑走草稿：公开内容不变，发布后原子更新 ----------

func TestPublishedEditIsDraftUntilPublish(t *testing.T) {
	reset(t)
	adminID := seedAdmin(t)
	ctx := context.Background()
	p := seedDraftProject(t, "draft-overlay", "cli")
	mustExec(t, `UPDATE projects SET maturity='usable', maintenance_status='active',
	             development_method='handwritten', source_origin='self_authored' WHERE id=$1`, p)
	mustExec(t, `UPDATE project_translations SET
	             description_md='a cli tool', what_works_md='works', known_issues_md='none'
	             WHERE project_id=$1`, p)
	mustExec(t, `INSERT INTO media (project_id,kind,purpose,storage_key,mime,bytes,sha256)
	             VALUES ($1,'image','technical','media/x','image/png',10,repeat('f',64))`, p)
	r := seedRelease(t, p, "1.0.0", false, "linux", "go")
	a := seedArtifact(t, r, "source", "cli.tar.gz")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	mapArtifacts(t, offer, a)
	if err := admin.PublishRelease(ctx, pool, adminID, r, "req"); err != nil {
		t.Fatalf("publish release: %v", err)
	}
	if _, _, err := admin.Publish(ctx, pool, adminID, p, "req"); err != nil {
		t.Fatalf("initial publish: %v", err)
	}

	newTitle := "线上新标题"
	if err := admin.Update(ctx, pool, adminID, p, "req", admin.ProjectPatch{
		Translations: []admin.TranslationPatch{{Locale: "zh-Hans", Title: newTitle}},
	}); err != nil {
		t.Fatalf("draft update: %v", err)
	}

	public, err := catalog.Get(ctx, pool, "draft-overlay", "zh-Hans", false)
	if err != nil {
		t.Fatal(err)
	}
	if public.Title == newTitle {
		t.Fatal("published content must not change before publish")
	}
	adminView, err := admin.Detail(ctx, pool, p)
	if err != nil {
		t.Fatal(err)
	}
	if adminView.Title != newTitle || !adminView.HasDraft {
		t.Fatalf("admin must see draft: title=%q has_draft=%v", adminView.Title, adminView.HasDraft)
	}
	preview, err := catalog.PreviewByID(ctx, pool, p, "zh-Hans")
	if err != nil {
		t.Fatal(err)
	}
	if preview.Title != newTitle {
		t.Fatalf("preview title = %q, want %q", preview.Title, newTitle)
	}
	if publicAfterPreview, _ := catalog.Get(ctx, pool, "draft-overlay", "zh-Hans", false); publicAfterPreview.Title == newTitle {
		t.Fatal("preview must not leak draft into public content")
	}

	if _, _, err := admin.Publish(ctx, pool, adminID, p, "req"); err != nil {
		t.Fatalf("publish draft: %v", err)
	}
	public, err = catalog.Get(ctx, pool, "draft-overlay", "zh-Hans", false)
	if err != nil {
		t.Fatal(err)
	}
	if public.Title != newTitle {
		t.Fatalf("published title = %q, want %q", public.Title, newTitle)
	}
}

// ---------- 11c. 草稿产物删除：引用检查、封存保护、计数回收 ----------

func TestDeleteDraftArtifact(t *testing.T) {
	reset(t)
	adminID := seedAdmin(t)
	ctx := context.Background()
	p := seedDraftProject(t, "delete-artifact", "cli")
	r := seedRelease(t, p, "1.0.0", false)
	a := seedArtifact(t, r, "source", "src.tar.gz")

	if err := admin.DeleteArtifact(ctx, pool, fakeObjectStore{}, adminID, a, "req"); err != nil {
		t.Fatalf("delete draft artifact: %v", err)
	}
	var count int
	_ = pool.QueryRow(ctx, `SELECT artifact_count FROM releases WHERE id=$1`, r).Scan(&count)
	if count != 0 {
		t.Fatalf("artifact_count = %d, want 0", count)
	}

	a2 := seedArtifact(t, r, "source", "sealed.tar.gz")
	sealRelease(t, r)
	if err := admin.DeleteArtifact(ctx, pool, fakeObjectStore{}, adminID, a2, "req"); !errors.Is(err, admin.ErrState) {
		t.Fatalf("sealed release must reject delete, got %v", err)
	}

	r2 := seedRelease(t, p, "1.1.0", false)
	a3 := seedArtifact(t, r2, "source", "in-use.tar.gz")
	if _, err := pool.Exec(ctx, `
		INSERT INTO verifications (release_id, artifact_id, artifact_sha256, kind, result, performer_type)
		VALUES ($1,$2,$3,'build','pass','author')`, r2, a3, strings.Repeat("a", 64)); err != nil {
		t.Fatal(err)
	}
	if err := admin.DeleteArtifact(ctx, pool, fakeObjectStore{}, adminID, a3, "req"); !errors.Is(err, admin.ErrArtifactInUse) {
		t.Fatalf("referenced artifact must reject delete, got %v", err)
	}
}

// ---------- 12. 草稿预览：公开不可见、token 可读、媒体按项目隔离 ----------

type fakeObjectStore struct{}

func (fakeObjectStore) PresignPut(context.Context, string, time.Duration) (string, error) {
	return "https://staging.invalid/put", nil
}
func (fakeObjectStore) Stat(context.Context, string) (int64, string, string, error) {
	return 1, "etag", "v1", nil
}
func (fakeObjectStore) HashObject(context.Context, string) (string, int64, error) {
	return strings.Repeat("a", 64), 1, nil
}
func (fakeObjectStore) Copy(context.Context, string, string, string) (string, error) {
	return "v1", nil
}
func (fakeObjectStore) Delete(context.Context, string) error { return nil }
func (fakeObjectStore) DeleteVersion(context.Context, string, string) error { return nil }
func (fakeObjectStore) PresignGet(context.Context, string, string, string, time.Duration) (string, error) {
	return "https://objects.invalid/get", nil
}
func (fakeObjectStore) PresignMedia(context.Context, string, string, time.Duration) (string, error) {
	return "https://objects.invalid/media", nil
}

func testRouter() http.Handler {
	return (&httpapi.Router{
		Pool:  pool,
		Cfg:   config.Config{DefaultLocale: "zh-Hans"},
		Log:   slog.New(slog.NewTextHandler(io.Discard, nil)),
		Store: fakeObjectStore{},
	}).Handler()
}

func decodeJSON(t *testing.T, rec *httptest.ResponseRecorder, v any) {
	t.Helper()
	if err := json.Unmarshal(rec.Body.Bytes(), v); err != nil {
		t.Fatalf("decode response: %v body=%s", err, rec.Body.String())
	}
}

func TestDraftPreviewTokenAndMediaAccess(t *testing.T) {
	reset(t)
	adminID := seedAdmin(t)
	ctx := context.Background()
	p := seedDraftProject(t, "preview-draft", "gui_app")
	mid := mustQueryID(t, `
		INSERT INTO media (project_id,kind,purpose,storage_key,mime,bytes,sha256)
		VALUES ($1,'image','concept','media/draft.png','image/png',10,repeat('a',64))
		RETURNING id`, p)

	if _, err := catalog.Get(ctx, pool, "preview-draft", "zh-Hans", false); !errors.Is(err, catalog.ErrNotFound) {
		t.Fatalf("draft must be invisible publicly, got %v", err)
	}
	detail, err := catalog.Get(ctx, pool, "preview-draft", "zh-Hans", true)
	if err != nil || len(detail.Media) != 1 || detail.Media[0].ID != mid {
		t.Fatalf("draft preview must render same detail source: %v media=%d", err, len(detail.Media))
	}

	token, expires, err := admin.CreatePreviewToken(ctx, pool, p, adminID, 30*time.Minute)
	if err != nil || token == "" || expires.Before(time.Now()) {
		t.Fatalf("create preview token: %v", err)
	}
	if pid, err := admin.ResolvePreviewToken(ctx, pool, token); err != nil || pid != p {
		t.Fatalf("resolve preview token: %v pid=%s", err, pid)
	}

	h := testRouter()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/projects/preview-draft", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("public detail status = %d, want 404", rec.Code)
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/preview/"+token+"?locale=zh-Hans", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("preview status = %d body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Data catalog.ProjectDetail `json:"data"`
	}
	decodeJSON(t, rec, &body)
	if body.Data.Slug != "preview-draft" || body.Data.Title != "草稿项目" {
		t.Fatalf("preview payload mismatch: %+v", body.Data.ProjectSummary)
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/media/"+mid, nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("draft media without token status = %d, want 404", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/media/"+mid+"?pv="+token, nil))
	if rec.Code != http.StatusFound || !strings.Contains(rec.Header().Get("Location"), "objects.invalid") {
		t.Fatalf("draft media with token: status=%d location=%q", rec.Code, rec.Header().Get("Location"))
	}

	other := seedDraftProject(t, "other-draft")
	otherToken, _, err := admin.CreatePreviewToken(ctx, pool, other, adminID, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/media/"+mid+"?pv="+otherToken, nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("token for another project must not unlock media: %d", rec.Code)
	}

	mustExec(t, `UPDATE preview_tokens SET expires_at = now() - interval '1 second' WHERE token = $1`, token)
	if _, err := admin.ResolvePreviewToken(ctx, pool, token); !errors.Is(err, admin.ErrPreviewTokenInvalid) {
		t.Fatalf("expired token must be rejected, got %v", err)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/preview/"+token, nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expired preview status = %d, want 404", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/media/"+mid+"?pv="+token, nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expired token must not unlock media: %d", rec.Code)
	}
}

// ---------- 13. 多形态并存、派生展示型、多形态筛选与产物 SHA256 ----------

func seedExternalOffer(t *testing.T, projectID, code, delivery, url string) string {
	t.Helper()
	return mustQueryID(t, `
		INSERT INTO offers (project_id,code,delivery_type,access_policy,grant_scope,external_url)
		VALUES ($1,$2,$3,'public','include_future',$4) RETURNING id`,
		projectID, code, delivery, url)
}

func listSlugs(t *testing.T, f catalog.Filters) []string {
	t.Helper()
	items, _, err := catalog.List(context.Background(), pool, f)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	out := make([]string, 0, len(items))
	for _, item := range items {
		out = append(out, item.Slug)
	}
	return out
}

func hasSlug(slugs []string, want string) bool {
	for _, s := range slugs {
		if s == want {
			return true
		}
	}
	return false
}

func TestMultiFormAvailabilityAndDerivedShowcase(t *testing.T) {
	reset(t)
	ctx := context.Background()
	p := seedProject(t, "multi-form", "gui_app", "library")
	r := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	a := seedArtifact(t, r, "source", "multi.zip")
	free := seedOffer(t, p, "free", "source", "login", "include_future", &stdLic)
	paid := seedOffer(t, p, "full", "source", "purchase", "include_future", &stdLic)
	mapArtifacts(t, free, a)
	mapArtifacts(t, paid, a)
	seedExternalOffer(t, p, "demo", "demo", "https://demo.example/app")
	seedExternalOffer(t, p, "repo", "repository", "https://github.com/example/repo")

	showcase := seedProject(t, "showcase-only", "gui_app")
	seedExternalOffer(t, showcase, "demo", "demo", "https://demo.example/showcase")

	checks := []struct {
		name  string
		f     catalog.Filters
		want  string
		extra string
	}{
		{"free", catalog.Filters{Availability: []string{"free"}}, "multi-form", "showcase-only"},
		{"paid", catalog.Filters{Availability: []string{"paid"}}, "multi-form", "showcase-only"},
		{"demo", catalog.Filters{Availability: []string{"demo"}}, "multi-form", "multi-form"},
		{"open_source", catalog.Filters{Availability: []string{"open_source"}}, "multi-form", "showcase-only"},
		{"forms_any", catalog.Filters{Forms: []string{"gui_app", "library"}}, "multi-form", ""},
	}
	for _, c := range checks {
		slugs := listSlugs(t, c.f)
		if !hasSlug(slugs, c.want) {
			t.Fatalf("%s filter should include %s, got %v", c.name, c.want, slugs)
		}
		if hasSlug(slugs, c.extra) && c.extra != c.want {
			t.Fatalf("%s filter must exclude %s, got %v", c.name, c.extra, slugs)
		}
	}
	if slugs := listSlugs(t, catalog.Filters{Forms: []string{"historical"}}); len(slugs) != 0 {
		t.Fatalf("unmatched form must return 0, got %v", slugs)
	}

	d, err := catalog.Get(ctx, pool, "multi-form", "zh-Hans", false)
	if err != nil {
		t.Fatal(err)
	}
	if !d.HasFreeSource || !d.HasPaidSource || !d.HasDemo || !d.HasRepoLink {
		t.Fatalf("derived flags mismatch: %+v", d.ProjectSummary)
	}
	if len(d.Offers) != 4 {
		t.Fatalf("offers = %d, want 4", len(d.Offers))
	}
	if len(d.Releases) != 1 || len(d.Releases[0].Artifacts) != 1 {
		t.Fatalf("release/artifact detail missing: %+v", d.Releases)
	}
	var wantSHA string
	if err := pool.QueryRow(ctx, `SELECT sha256 FROM artifacts WHERE id=$1`, a).Scan(&wantSHA); err != nil {
		t.Fatal(err)
	}
	if got := d.Releases[0].Artifacts[0].Sha256; got == nil || *got != wantSHA {
		t.Fatalf("artifact sha256 = %v, want %s", got, wantSHA)
	}

	sd, err := catalog.Get(ctx, pool, "showcase-only", "zh-Hans", false)
	if err != nil {
		t.Fatal(err)
	}
	if sd.HasFreeSource || sd.HasPaidSource || sd.HasRepoLink || !sd.HasDemo {
		t.Fatalf("showcase must be derived from offers, got %+v", sd.ProjectSummary)
	}
}

// ---------- 14. 验证等级：作者自证只能 L1，平台侧才能 L2/L3 ----------

func seedVerification(t *testing.T, releaseID, kind, result, performer string) {
	t.Helper()
	mustExec(t, `
		INSERT INTO verifications (release_id,kind,result,environment,performer_type)
		VALUES ($1,$2,$3,'{"os":"macos","xcode":"27.2"}'::jsonb,$4)`,
		releaseID, kind, result, performer)
}

func verificationLevel(t *testing.T, slug string) string {
	t.Helper()
	d, err := catalog.Get(context.Background(), pool, slug, "zh-Hans", false)
	if err != nil || d.LatestRelease == nil {
		t.Fatalf("load %s: %v", slug, err)
	}
	return d.LatestRelease.DisplayLevel
}

func TestVerificationLevelPerformerRules(t *testing.T) {
	reset(t)
	p := seedProject(t, "verify-levels")
	r := seedRelease(t, p, "1.0.0", true, "macos", "swift")

	if got := verificationLevel(t, "verify-levels"); got != "L0" {
		t.Fatalf("no verification = %s, want L0", got)
	}
	seedVerification(t, r, "build", "pass", "author")
	if got := verificationLevel(t, "verify-levels"); got != "L1" {
		t.Fatalf("author build pass = %s, want L1", got)
	}
	seedVerification(t, r, "build", "pass", "platform")
	if got := verificationLevel(t, "verify-levels"); got != "L2" {
		t.Fatalf("platform build pass = %s, want L2", got)
	}
	seedVerification(t, r, "run", "pass", "system")
	if got := verificationLevel(t, "verify-levels"); got != "L3" {
		t.Fatalf("system run pass = %s, want L3", got)
	}
}

// ---------- 15. 语言回退必须显式，系统词表仍需翻译 ----------

func TestLocaleFallbackExplicit(t *testing.T) {
	reset(t)
	ctx := context.Background()
	p := seedProject(t, "fallback", "library")
	mustExec(t, `INSERT INTO project_translations (project_id,locale,title) VALUES ($1,'zh-Hans','中文标题')`, p)
	mustExec(t, `INSERT INTO project_tags (project_id,tag_id) SELECT $1,id FROM tags WHERE slug='swift'`, p)

	d, err := catalog.Get(ctx, pool, "fallback", "en", false)
	if err != nil {
		t.Fatal(err)
	}
	if !d.IsFallback || d.Title != "中文标题" {
		t.Fatalf("fallback must be explicit: fallback=%v title=%q", d.IsFallback, d.Title)
	}
	if len(d.Tags) != 1 || d.Tags[0].Name != "Swift" {
		t.Fatalf("system vocabulary must be translated: %+v", d.Tags)
	}

	mustExec(t, `INSERT INTO project_translations (project_id,locale,title) VALUES ($1,'en','English title')`, p)
	d, err = catalog.Get(ctx, pool, "fallback", "en", false)
	if err != nil {
		t.Fatal(err)
	}
	if d.IsFallback || d.Title != "English title" {
		t.Fatalf("hit translation must not report fallback: fallback=%v title=%q", d.IsFallback, d.Title)
	}
}

// ---------- 16. 销售状态与下架是独立开关 ----------

func TestSalesStatusAndDelistAreIndependent(t *testing.T) {
	reset(t)
	adminID := seedAdmin(t)
	ctx := context.Background()
	p := seedProject(t, "lifecycle-admin")
	if err := admin.SetSalesStatus(ctx, pool, adminID, p, "req", "suspended"); err != nil {
		t.Fatalf("set sales status: %v", err)
	}
	var status, sales string
	if err := pool.QueryRow(ctx, `SELECT status, sales_status FROM projects WHERE id=$1`, p).Scan(&status, &sales); err != nil {
		t.Fatal(err)
	}
	if status != "published" || sales != "suspended" {
		t.Fatalf("stop sale must not delist: status=%s sales=%s", status, sales)
	}

	if err := admin.Delist(ctx, pool, adminID, p, "req"); err != nil {
		t.Fatalf("delist: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT status, sales_status FROM projects WHERE id=$1`, p).Scan(&status, &sales); err != nil {
		t.Fatal(err)
	}
	if status != "delisted" || sales != "suspended" {
		t.Fatalf("delist must not change sales: status=%s sales=%s", status, sales)
	}

	draft := seedDraftProject(t, "draft-lifecycle")
	if err := admin.Delist(ctx, pool, adminID, draft, "req"); !errors.Is(err, admin.ErrState) {
		t.Fatalf("delisting a draft must be rejected, got %v", err)
	}
}

// ---------- 17. Admin 能读到授权摘要与条款正文 ----------

func TestAdminLicenseTermsVisible(t *testing.T) {
	reset(t)
	lics, err := admin.Licenses(context.Background(), pool, "zh-Hans")
	if err != nil {
		t.Fatalf("licenses: %v", err)
	}
	if len(lics) == 0 {
		t.Fatal("seed licenses missing")
	}
	if lics[0].TermsHash == "" || lics[0].SummaryMD == "" || lics[0].TermsMD == "" {
		t.Fatalf("license terms must be visible: %+v", lics[0])
	}
}

// ---------- 18. 付费/试玩/外链不能走免费领取接口 ----------

func TestNonFreeOffersCannotBeGranted(t *testing.T) {
	reset(t)
	ctx := context.Background()
	p := seedProject(t, "not-free")
	r := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	a := seedArtifact(t, r, "source", "paid.zip")
	paid := seedOffer(t, p, "full", "source", "purchase", "include_future", &stdLic)
	mapArtifacts(t, paid, a)
	demo := seedExternalOffer(t, p, "demo", "demo", "https://demo.example/app")
	repo := seedExternalOffer(t, p, "repo", "repository", "https://github.com/example/repo")
	u := seedUser(t, "not-free@objc.local")

	for _, offerID := range []string{paid, demo, repo} {
		if _, created, err := library.Grant(ctx, pool, u, offerID, nil); !errors.Is(err, library.ErrOfferUnavailable) || created {
			t.Fatalf("offer %s must not be granted via free path: err=%v created=%v", offerID, err, created)
		}
	}
	if n := activeCount(t, u, paid); n != 0 {
		t.Fatalf("no entitlement should be created, got %d", n)
	}
}

// ---------- PS-117 / PS-406：第三方整理的结构化来源与再分发授权红线 ----------

func hasViolation(t *testing.T, res publishcheck.Result, code string) bool {
	t.Helper()
	for _, v := range res.Violations {
		if v.Code == code && v.Severity == "block" {
			return true
		}
	}
	return false
}

func TestCuratedOriginAndRedistributionRules(t *testing.T) {
	reset(t)
	adminID := seedAdmin(t)
	ctx := context.Background()
	p := seedDraftProject(t, "curated-oss", "cli")

	// 开源衍生：先补真实性要素，但缺结构化上游来源
	mustExec(t, `UPDATE projects SET maturity='usable', maintenance_status='active',
	             development_method='handwritten', source_origin='open_source_derivative',
	             source_origin_note='curated from upstream' WHERE id=$1`, p)
	mustExec(t, `UPDATE project_translations SET
	             description_md='a curated cli', what_works_md='works', known_issues_md='none'
	             WHERE project_id=$1`, p)
	mustExec(t, `INSERT INTO media (project_id,kind,purpose,storage_key,mime,bytes,sha256)
	             VALUES ($1,'image','technical','media/x','image/png',10,repeat('f',64))`, p)

	res, err := publishcheck.Check(ctx, pool, p)
	if err != nil {
		t.Fatalf("check: %v", err)
	}
	if !hasViolation(t, res, "PS-117") {
		t.Fatalf("open_source_derivative without upstream_repo_url must violate PS-117: %+v", res.Violations)
	}

	// 补齐结构化来源：PS-117 解除（SPDX 已知，无警告）
	mustExec(t, `UPDATE projects SET
	             original_author='Original Author',
	             upstream_repo_url='https://github.com/example/curated-cli',
	             upstream_spdx='MIT' WHERE id=$1`, p)

	r := seedRelease(t, p, "1.0.0", false, "macos", "swift")
	mustExec(t, `UPDATE releases SET upstream_version='v2.3.1', upstream_commit_sha=repeat('a',40),
	             redistribution_status='unknown' WHERE id=$1`, r)
	mustExec(t, `INSERT INTO release_translations (release_id, locale, notes_md, modification_note)
	             VALUES ($1,'zh-Hans','整理版。','64 位指针宽度修复。')`, r)
	a := seedArtifact(t, r, "source", "curated.tar.gz")
	offer := seedOffer(t, p, "free", "source", "login", "include_future", &ossLic)
	mapArtifacts(t, offer, a)

	res, err = publishcheck.Check(ctx, pool, p)
	if err != nil {
		t.Fatalf("check: %v", err)
	}
	// redistribution_status=unknown 的版本不得挂 source Offer（PS-406）
	if !hasViolation(t, res, "PS-406") {
		t.Fatalf("unknown redistribution with source offer must violate PS-406: %+v", res.Violations)
	}

	// prohibited 同样阻断；restricted 缺授权依据阻断
	mustExec(t, `UPDATE releases SET redistribution_status='prohibited' WHERE id=$1`, r)
	if res, err = publishcheck.Check(ctx, pool, p); err != nil || !hasViolation(t, res, "PS-406") {
		t.Fatalf("prohibited must block, err=%v violations=%+v", err, res.Violations)
	}
	mustExec(t, `UPDATE releases SET redistribution_status='restricted' WHERE id=$1`, r)
	if res, err = publishcheck.Check(ctx, pool, p); err != nil || !hasViolation(t, res, "PS-406") {
		t.Fatalf("restricted without basis must block, err=%v violations=%+v", err, res.Violations)
	}
	mustExec(t, `UPDATE releases SET redistribution_status='restricted',
	             redistribution_basis='MIT license of upstream' WHERE id=$1`, r)

	// 全部合规后：版本先发布（seal），项目发布成功
	if err := admin.PublishRelease(ctx, pool, adminID, r, "req"); err != nil {
		t.Fatalf("publish release: %v", err)
	}
	if _, check, err := admin.Publish(ctx, pool, adminID, p, "req"); err != nil {
		t.Fatalf("publish should pass with redistribution allowed: err=%v violations=%+v", err, check.Violations)
	}

	// repository 外链 Offer 不受再分发状态限制：停用源码 Offer 后，PS-406 不得出现
	mustExec(t, `UPDATE releases SET redistribution_status='prohibited' WHERE id=$1`, r)
	mustExec(t, `UPDATE offers SET is_active=false WHERE project_id=$1 AND code='free'`, p)
	seedExternalOffer(t, p, "upstream", "repository", "https://github.com/example/curated-cli")
	if res, err = publishcheck.Check(ctx, pool, p); err != nil {
		t.Fatalf("check: %v", err)
	}
	for _, v := range res.Violations {
		if v.Code == "PS-406" {
			t.Fatalf("repository offer must not be affected by redistribution status: %+v", res.Violations)
		}
	}
}

// 草稿覆盖层必须携带结构化来源字段：已发布项目编辑 original_author 等，
// 发布（应用草稿）后公开表更新，且不丢失既有值。
func TestDraftOverlayCarriesOriginFields(t *testing.T) {
	reset(t)
	adminID := seedAdmin(t)
	ctx := context.Background()
	p := seedProject(t, "origin-overlay", "cli")
	mustExec(t, `UPDATE projects SET source_origin='open_source_derivative',
	             maturity='usable', maintenance_status='active',
	             source_origin_note='curated from upstream' WHERE id=$1`, p)
	mustExec(t, `INSERT INTO project_translations (project_id, locale, title,
	             description_md, what_works_md, known_issues_md)
	             VALUES ($1,'zh-Hans','Origin Overlay','desc','works','none')`, p)
	mustExec(t, `INSERT INTO media (project_id,kind,purpose,storage_key,mime,bytes,sha256)
	             VALUES ($1,'image','technical','media/x','image/png',10,repeat('f',64))`, p)

	err := admin.Update(ctx, pool, adminID, p, "req", admin.ProjectPatch{
		OriginalAuthor:  sptr("Orig Auth"),
		UpstreamRepoURL: sptr("https://github.com/example/origin-overlay"),
		UpstreamSPDX:    sptr("BSD-2-Clause"),
		Translations: []admin.TranslationPatch{
			{Locale: "zh-Hans", Title: "Origin Overlay", CurationNote: sptr("由平台完成整理")},
		},
	})
	if err != nil {
		t.Fatalf("patch: %v", err)
	}

	// 草稿存在时公开表保持旧值
	var pubAuthor *string
	_ = pool.QueryRow(ctx, `SELECT original_author FROM projects WHERE id=$1`, p).Scan(&pubAuthor)
	if pubAuthor != nil {
		t.Fatal("published row must not change before draft publish")
	}

	if _, check, err := admin.Publish(ctx, pool, adminID, p, "req"); err != nil {
		t.Fatalf("publish draft: err=%v violations=%+v", err, check.Violations)
	}
	var author, url, spdx string
	if err := pool.QueryRow(ctx,
		`SELECT original_author, upstream_repo_url, upstream_spdx FROM projects WHERE id=$1`, p,
	).Scan(&author, &url, &spdx); err != nil {
		t.Fatalf("read origin: %v", err)
	}
	if author != "Orig Auth" || url != "https://github.com/example/origin-overlay" || spdx != "BSD-2-Clause" {
		t.Fatalf("origin fields not applied: %q %q %q", author, url, spdx)
	}
	var curation *string
	if err := pool.QueryRow(ctx,
		`SELECT curation_note FROM project_translations WHERE project_id=$1 AND locale='zh-Hans'`, p,
	).Scan(&curation); err != nil || curation == nil || *curation != "由平台完成整理" {
		t.Fatalf("curation_note not applied: err=%v v=%v", err, curation)
	}
}

func sptr(v string) *string { return &v }

func iptr(v int64) *int64 { return &v }

// ---------- 17. 第三方分发渠道 ----------
// 覆盖：外部分发登记、鉴权后才返回链接与提取码、首选/指定渠道、失效回落、PS-407/408。
func TestExternalDistributionChannels(t *testing.T) {
	reset(t)
	ctx := context.Background()
	adminID := seedAdmin(t)
	owner := seedUser(t, "ext-owner@example.com")
	stranger := seedUser(t, "ext-stranger@example.com")

	p := seedProject(t, "ext-dist", "game")
	rel := seedRelease(t, p, "1.0.0", true, "ios", "swift")
	// delivery_type 用 source 才会进入可分发 Offer 的校验范围
	offer := seedOffer(t, p, "assets", "source", "login", "include_future", &stdLic)

	// 1) 登记外部产物 + 首选渠道（百度网盘，带提取码），完全不经过平台对象存储
	artifactID, preferredLoc, err := admin.CreateExternalArtifact(ctx, pool, adminID, admin.ExternalArtifactInput{
		ReleaseID: rel,
		Kind:      "resource",
		Filename:  "game-assets.zip",
		Location: admin.LocationInput{
			Provider:    "baidu",
			URL:         "https://pan.baidu.com/s/abc123",
			AccessCode:  sptr("x7k9"),
			SizeBytes:   iptr(3 << 30),
			IsPreferred: true,
		},
	})
	if err != nil {
		t.Fatalf("create external artifact: %v", err)
	}
	mapArtifacts(t, offer, artifactID)

	// 2) 备用渠道（GitHub Releases）
	altID, err := admin.AddLocation(ctx, pool, adminID, artifactID, admin.LocationInput{
		Provider: "github",
		URL:      "https://github.com/example/game/releases/download/v1/game-assets.zip",
	})
	if err != nil {
		t.Fatalf("add location: %v", err)
	}

	// 3) 未领取：任何渠道都签不出来
	if _, err := library.Sign(ctx, pool, nil, stranger, artifactID, nil, time.Minute); !errors.Is(err, library.ErrNotAllowed) {
		t.Fatalf("stranger must be denied, got %v", err)
	}

	// 4) 领取后默认首选渠道；提取码只在鉴权通过后随响应返回
	if _, _, err := library.Grant(ctx, pool, owner, offer, nil); err != nil {
		t.Fatalf("grant: %v", err)
	}
	signed, err := library.Sign(ctx, pool, nil, owner, artifactID, nil, time.Minute)
	if err != nil {
		t.Fatalf("sign preferred: %v", err)
	}
	if signed.Kind != "external" || signed.Provider != "baidu" {
		t.Fatalf("want preferred baidu external, got %+v", signed)
	}
	if signed.AccessCode == nil || *signed.AccessCode != "x7k9" {
		t.Fatalf("access code must be returned after auth, got %v", signed.AccessCode)
	}

	// 5) 指定备用渠道：能取到 github，且没有提取码
	alt, err := library.Sign(ctx, pool, nil, owner, artifactID, &altID, time.Minute)
	if err != nil {
		t.Fatalf("sign alternate: %v", err)
	}
	if alt.Provider != "github" || alt.AccessCode != nil {
		t.Fatalf("want github without access code, got %+v", alt)
	}

	// 6) 首选渠道失效后回落到可用渠道
	if err := admin.UpdateLocation(ctx, pool, adminID, preferredLoc, admin.LocationInput{
		Provider:   "baidu",
		URL:        "https://pan.baidu.com/s/abc123",
		AccessCode: sptr("x7k9"),
		Status:     "unavailable",
	}); err != nil {
		t.Fatalf("update location: %v", err)
	}
	fallback, err := library.Sign(ctx, pool, nil, owner, artifactID, nil, time.Minute)
	if err != nil {
		t.Fatalf("sign fallback: %v", err)
	}
	if fallback.Provider != "github" {
		t.Fatalf("want github fallback, got %+v", fallback)
	}

	// 7) PS-407：产物既无平台对象也无可用渠道，发布校验必须阻断
	orphan := mustQueryID(t, `
		INSERT INTO artifacts (release_id, kind, filename, bytes, sha256, storage_key)
		VALUES ($1,'resource','orphan.bin',NULL,NULL,NULL) RETURNING id`, rel)
	mapArtifacts(t, offer, orphan)
	check, err := publishcheck.Check(ctx, pool, p)
	if err != nil {
		t.Fatal(err)
	}
	if !hasViolation(t, check, "PS-407") {
		t.Fatalf("want PS-407 for channel-less artifact, got %+v", check.Violations)
	}

	// 8) PS-408：未核实 SHA256 的外部产物不得挂 pass 的验证记录
	mustExec(t, `
		INSERT INTO verifications (release_id, artifact_id, kind, result, performer_type)
		VALUES ($1,$2,'static_scan','pass','admin')`, rel, orphan)
	check2, err := publishcheck.Check(ctx, pool, p)
	if err != nil {
		t.Fatal(err)
	}
	if !hasViolation(t, check2, "PS-408") {
		t.Fatalf("want PS-408 for unverified artifact with pass verification, got %+v", check2.Violations)
	}
}
