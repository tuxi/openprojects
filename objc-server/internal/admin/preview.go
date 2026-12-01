package admin

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrPreviewTokenInvalid = errors.New("preview token invalid or expired")

// CreatePreviewToken 发一个短时只读凭证。草稿预览靠它，不靠「把项目临时改成 published」。
func CreatePreviewToken(ctx context.Context, pool *pgxpool.Pool, projectID, adminID string, ttl time.Duration) (string, time.Time, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", time.Time{}, err
	}
	token := base64.RawURLEncoding.EncodeToString(buf)
	expires := time.Now().Add(ttl)

	if _, err := pool.Exec(ctx, `
		INSERT INTO preview_tokens (token, project_id, admin_id, expires_at)
		VALUES ($1, $2, $3, $4)`, token, projectID, adminID, expires); err != nil {
		return "", time.Time{}, err
	}
	// 顺手清理过期令牌，避免无限堆积
	_, _ = pool.Exec(ctx, `DELETE FROM preview_tokens WHERE expires_at < now() - interval '1 day'`)
	return token, expires, nil
}

func ResolvePreviewToken(ctx context.Context, pool *pgxpool.Pool, token string) (string, error) {
	var projectID string
	err := pool.QueryRow(ctx, `
		SELECT project_id::text FROM preview_tokens
		WHERE token = $1 AND expires_at > now()`, token).Scan(&projectID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrPreviewTokenInvalid
		}
		return "", err
	}
	return projectID, nil
}
