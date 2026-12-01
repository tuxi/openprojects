package admin

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
)

var validSalesStatus = map[string]bool{
	"not_for_sale": true,
	"on_sale":      true,
	"suspended":    true,
}

// SetSalesStatus 只改销售开关，不隐含下架或禁止下载（PS-430 四开关独立）。
func SetSalesStatus(ctx context.Context, pool *pgxpool.Pool, adminID, projectID, requestID, status string) error {
	if !validSalesStatus[status] {
		return ErrInvalidInput
	}
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE projects SET sales_status=$2, updated_at=now() WHERE id=$1`, projectID, status)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return writeAudit(ctx, tx, adminID, "project.sales_status", "project", projectID, nil,
			map[string]any{"sales_status": status}, requestID)
	})
}

// Delist 只改公开状态；已有权益仍可下载（与禁止下载、停售分离）。
func Delist(ctx context.Context, pool *pgxpool.Pool, adminID, projectID, requestID string) error {
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx,
			`SELECT status FROM projects WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
			projectID).Scan(&status); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if status != "published" && status != "delisted" {
			return ErrState
		}
		if _, err := tx.Exec(ctx,
			`UPDATE projects SET status='delisted', updated_at=now() WHERE id=$1`, projectID); err != nil {
			return err
		}
		return writeAudit(ctx, tx, adminID, "project.delist", "project", projectID, nil,
			map[string]any{"status": "delisted"}, requestID)
	})
}
