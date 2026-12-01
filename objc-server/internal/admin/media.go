package admin

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MediaInput 只允许改展示相关字段；storage_key / bytes / sha256 是产物事实，不允许通过编辑改。
type MediaInput struct {
	Purpose   *string `json:"purpose"`
	Caption   *string `json:"caption"`
	Sort      *int    `json:"sort"`
	IsPrimary *bool   `json:"is_primary"`
}

var ErrMediaNotFound = errors.New("media not found")

func UpdateMedia(ctx context.Context, pool *pgxpool.Pool, mediaID, locale string, in MediaInput) error {
	tag, err := pool.Exec(ctx, `
		UPDATE media SET
		  purpose    = COALESCE($2, purpose),
		  sort       = COALESCE($3, sort),
		  is_primary = COALESCE($4, is_primary)
		WHERE id = $1`, mediaID, in.Purpose, in.Sort, in.IsPrimary)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrMediaNotFound
	}

	if in.Caption != nil {
		_, err = pool.Exec(ctx, `
			INSERT INTO media_captions (media_id, locale, caption) VALUES ($1, $2, $3)
			ON CONFLICT (media_id, locale) DO UPDATE SET caption = EXCLUDED.caption`,
			mediaID, locale, *in.Caption)
	}
	return err
}

func DeleteMedia(ctx context.Context, pool *pgxpool.Pool, mediaID string) error {
	tag, err := pool.Exec(ctx, `DELETE FROM media WHERE id = $1`, mediaID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrMediaNotFound
	}
	return nil
}

// SetMediaOrder 按传入顺序重排：只接受属于该项目的 id，避免越权重排别人的媒体。
func SetMediaOrder(ctx context.Context, pool *pgxpool.Pool, projectID string, ids []string) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	for i, id := range ids {
		tag, err := tx.Exec(ctx, `
			UPDATE media SET sort = $3 WHERE id = $1 AND project_id = $2`, id, projectID, i)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrMediaNotFound
		}
	}
	return tx.Commit(ctx)
}

// OfferUpdate 只改既有 Offer 的字段；新建仍走 OfferInput。交付清单走单独接口。
type OfferUpdate struct {
	DeliveryType *string `json:"delivery_type"`
	AccessPolicy *string `json:"access_policy"`
	GrantScope   *string `json:"grant_scope"`
	LicenseID    *string `json:"license_id"`
	ExternalURL  *string `json:"external_url"`
	IsActive     *bool   `json:"is_active"`
}

var ErrOfferNotFound = errors.New("offer not found")

func UpdateOffer(ctx context.Context, pool *pgxpool.Pool, offerID string, in OfferUpdate) error {
	var licID any
	if in.LicenseID != nil {
		if *in.LicenseID == "" {
			licID = nil
		} else {
			licID = *in.LicenseID
		}
	}
	tag, err := pool.Exec(ctx, `
		UPDATE offers SET
		  delivery_type = COALESCE($2::text, delivery_type),
		  access_policy = COALESCE($3::text, access_policy),
		  grant_scope   = COALESCE($4::text, grant_scope),
		  license_id    = CASE WHEN $5::boolean THEN $6::uuid ELSE license_id END,
		  external_url  = COALESCE($7::text, external_url),
		  is_active     = COALESCE($8::boolean, is_active)
		WHERE id = $1`, offerID,
		in.DeliveryType, in.AccessPolicy, in.GrantScope,
		in.LicenseID != nil, licID, in.ExternalURL, in.IsActive)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrOfferNotFound
	}
	return nil
}

func GetOfferProject(ctx context.Context, pool *pgxpool.Pool, offerID string) (string, error) {
	var projectID string
	err := pool.QueryRow(ctx, `SELECT project_id::text FROM offers WHERE id = $1`, offerID).Scan(&projectID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrOfferNotFound
	}
	return projectID, err
}
