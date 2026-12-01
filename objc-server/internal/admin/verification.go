package admin

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// VerificationInput 只允许追加作者声明类记录（L0/L1）；平台验证（L2/L3）不由后台写入。
type VerificationInput struct {
	Kind        string         `json:"kind"`
	Result      string         `json:"result"`
	Environment map[string]any `json:"environment"`
	Evidence    map[string]any `json:"evidence"`
	Scope       map[string]any `json:"scope"`
	ArtifactID  *string        `json:"artifact_id"`
}

var ErrBadVerification = errors.New("bad verification input")

var allowedKinds = map[string]bool{
	"static_scan": true, "security_scan": true, "dependency_scan": true, "build": true, "run": true,
}
var allowedResults = map[string]bool{"pass": true, "fail": true, "unknown": true, "skipped": true}

// AddVerification 追加一条记录。表本身只增不改（DB-02），所以这里没有「修改验证」入口。
func AddVerification(ctx context.Context, pool *pgxpool.Pool, adminID, releaseID string, in VerificationInput) (string, error) {
	if !allowedKinds[in.Kind] || !allowedResults[in.Result] {
		return "", ErrBadVerification
	}
	env, _ := json.Marshal(in.Environment)
	scope, _ := json.Marshal(in.Scope)
	evidence, _ := json.Marshal(in.Evidence)

	var artifactSHA *string
	if in.ArtifactID != nil {
		var sha string
		if err := pool.QueryRow(ctx,
			`SELECT sha256 FROM artifacts WHERE id = $1 AND release_id = $2`,
			*in.ArtifactID, releaseID).Scan(&sha); err != nil {
			return "", ErrBadVerification
		}
		artifactSHA = &sha
	}

	var id string
	now := time.Now()
	err := pool.QueryRow(ctx, `
		INSERT INTO verifications
		  (release_id, artifact_id, artifact_sha256, kind, result,
		   environment, scope, evidence, performer_type, performer_id, started_at, finished_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'author',$9,$10,$10)
		RETURNING id`,
		releaseID, in.ArtifactID, artifactSHA, in.Kind, in.Result,
		env, scope, evidence, adminID, now).Scan(&id)
	return id, err
}
