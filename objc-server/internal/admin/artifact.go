package admin

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
)

var ErrArtifactInUse = errors.New("artifact in use")
var ErrArtifactStoreUnavailable = errors.New("artifact store unavailable")

// DeleteArtifact 只允许删除未封存版本、未被权益/下载/验证引用的产物。
// 对象删除在事务内完成：对象清理失败则回滚，避免留下「元数据已删、文件还在」的假成功。
func DeleteArtifact(ctx context.Context, pool *pgxpool.Pool, store ObjectStore, adminID, artifactID, requestID string) error {
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var (
			key       *string
			versionID *string
			releaseID string
			sealed    bool
			filename  string
			sha256    *string
		)
		err := tx.QueryRow(ctx, `
			SELECT a.storage_key, a.storage_version_id, a.release_id, r.sealed, a.filename, a.sha256
			FROM artifacts a JOIN releases r ON r.id = a.release_id
			WHERE a.id = $1
			FOR UPDATE OF a, r`, artifactID,
		).Scan(&key, &versionID, &releaseID, &sealed, &filename, &sha256)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if sealed {
			return ErrState
		}

		var inUse bool
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS(SELECT 1 FROM entitlement_artifacts WHERE artifact_id=$1)
			    OR EXISTS(SELECT 1 FROM download_requests WHERE artifact_id=$1)
			    OR EXISTS(SELECT 1 FROM verifications WHERE artifact_id=$1)`, artifactID).Scan(&inUse); err != nil {
			return err
		}
		if inUse {
			return ErrArtifactInUse
		}

		var shared bool
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS(
			  SELECT 1 FROM artifacts
			  WHERE storage_key IS NOT DISTINCT FROM $1
			    AND COALESCE(storage_version_id,'')=COALESCE($2,'')
			    AND id<>$3)`, key, versionID, artifactID).Scan(&shared); err != nil {
			return err
		}
		// 纯第三方产物没有平台对象，跳过对象删除（也不需要存储可用）
		if !shared && key != nil && *key != "" {
			if store == nil {
				return ErrArtifactStoreUnavailable
			}
			if versionID != nil && *versionID != "" {
				if err := store.DeleteVersion(ctx, *key, *versionID); err != nil {
					return fmt.Errorf("delete object version: %w", err)
				}
			} else if err := store.Delete(ctx, *key); err != nil {
				return fmt.Errorf("delete object: %w", err)
			}
		}

		if _, err := tx.Exec(ctx, `DELETE FROM offer_artifacts WHERE artifact_id=$1`, artifactID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM artifacts WHERE id=$1`, artifactID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE releases SET
			  artifact_count=(SELECT count(*) FROM artifacts WHERE release_id=$1),
			  bytes_total=(SELECT COALESCE(sum(bytes),0) FROM artifacts WHERE release_id=$1)
			WHERE id=$1`, releaseID); err != nil {
			return err
		}
		return writeAudit(ctx, tx, adminID, "artifact.delete", "artifact", artifactID, nil,
			map[string]any{"filename": filename, "sha256": sha256, "release_id": releaseID}, requestID)
	})
}
