// Package identity 负责用户/管理员账号与会话。
package identity

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/tuxi/openprojects/objc-server/internal/db/catalogdb"
)

var (
	ErrInvalidCredentials = errors.New("invalid credentials")
	ErrEmailTaken         = errors.New("email taken")
	ErrUnauthorized       = errors.New("unauthorized")
)

type User struct {
	ID            string    `json:"id"`
	Email         string    `json:"email"`
	DisplayName   string    `json:"display_name"`
	Locale        string    `json:"locale"`
	EmailVerified bool      `json:"email_verified"`
	CreatedAt     time.Time `json:"created_at"`
}

type Admin struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	DisplayName string `json:"display_name"`
	Role        string `json:"role"`
}

const sessionTTL = 30 * 24 * time.Hour

func HashPassword(pw string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(pw), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func Register(ctx context.Context, pool *pgxpool.Pool, email, password, name, locale string) (*User, error) {
	hash, err := HashPassword(password)
	if err != nil {
		return nil, err
	}
	var u User
	err = pool.QueryRow(ctx, `
		INSERT INTO users (email, password_hash, display_name, locale)
		VALUES ($1, $2, $3, $4)
		RETURNING id, email, display_name, locale, email_verified_at IS NOT NULL, created_at`,
		email, hash, name, locale,
	).Scan(&u.ID, &u.Email, &u.DisplayName, &u.Locale, &u.EmailVerified, &u.CreatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return nil, ErrEmailTaken
		}
		return nil, fmt.Errorf("insert user: %w", err)
	}
	return &u, nil
}

func Authenticate(ctx context.Context, pool *pgxpool.Pool, email, password string) (*User, error) {
	var u User
	var hash string
	err := pool.QueryRow(ctx, `
		SELECT id, email, password_hash, display_name, locale, email_verified_at IS NOT NULL, created_at
		FROM users WHERE email = $1 AND status = 'active' AND deleted_at IS NULL`, email,
	).Scan(&u.ID, &u.Email, &hash, &u.DisplayName, &u.Locale, &u.EmailVerified, &u.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidCredentials
		}
		return nil, err
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) != nil {
		return nil, ErrInvalidCredentials
	}
	_, _ = pool.Exec(ctx, `UPDATE users SET last_login_at = now() WHERE id = $1`, u.ID)
	return &u, nil
}

func AuthenticateAdmin(ctx context.Context, pool *pgxpool.Pool, email, password string) (*Admin, error) {
	var a Admin
	var hash string
	err := pool.QueryRow(ctx, `
		SELECT id, email, password_hash, display_name, role
		FROM admin_users WHERE email = $1 AND status = 'active'`, email,
	).Scan(&a.ID, &a.Email, &hash, &a.DisplayName, &a.Role)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidCredentials
		}
		return nil, err
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) != nil {
		return nil, ErrInvalidCredentials
	}
	return &a, nil
}

func CreateSession(ctx context.Context, pool *pgxpool.Pool, actorType, actorID string) (string, error) {
	var id string
	err := pool.QueryRow(ctx, `
		INSERT INTO sessions (actor_type, actor_id, expires_at)
		VALUES ($1, $2, $3) RETURNING id`, actorType, actorID, time.Now().Add(sessionTTL),
	).Scan(&id)
	if err != nil {
		return "", fmt.Errorf("create session: %w", err)
	}
	return id, nil
}

func DeleteSession(ctx context.Context, pool *pgxpool.Pool, sessionID string) {
	if sessionID != "" {
		_, _ = pool.Exec(ctx, `DELETE FROM sessions WHERE id = $1`, sessionID)
	}
}

func DeleteAdminSession(ctx context.Context, pool *pgxpool.Pool, sessionID string) error {
	var id pgtype.UUID
	if err := id.Scan(sessionID); err != nil || !id.Valid {
		return nil
	}
	if err := catalogdb.New(pool).DeleteAdminSession(ctx, id); err != nil {
		return fmt.Errorf("delete admin session: %w", err)
	}
	return nil
}

func UserBySession(ctx context.Context, pool *pgxpool.Pool, sessionID string) (*User, error) {
	if sessionID == "" {
		return nil, ErrUnauthorized
	}
	var u User
	err := pool.QueryRow(ctx, `
		SELECT u.id, u.email, u.display_name, u.locale, u.email_verified_at IS NOT NULL, u.created_at
		FROM sessions s JOIN users u ON u.id = s.actor_id
		WHERE s.id = $1 AND s.actor_type = 'user' AND s.expires_at > now()
		  AND u.status = 'active' AND u.deleted_at IS NULL`, sessionID,
	).Scan(&u.ID, &u.Email, &u.DisplayName, &u.Locale, &u.EmailVerified, &u.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUnauthorized
		}
		return nil, err
	}
	return &u, nil
}

func AdminBySession(ctx context.Context, pool *pgxpool.Pool, sessionID string) (*Admin, error) {
	if sessionID == "" {
		return nil, ErrUnauthorized
	}
	var a Admin
	err := pool.QueryRow(ctx, `
		SELECT a.id, a.email, a.display_name, a.role
		FROM sessions s JOIN admin_users a ON a.id = s.actor_id
		WHERE s.id = $1 AND s.actor_type = 'admin' AND s.expires_at > now()
		  AND a.status = 'active'`, sessionID,
	).Scan(&a.ID, &a.Email, &a.DisplayName, &a.Role)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUnauthorized
		}
		return nil, err
	}
	return &a, nil
}

// EnsureAdmin 在库为空时用环境变量引导一个 super 账号，避免迁移里硬编码密码哈希。
func EnsureAdmin(ctx context.Context, pool *pgxpool.Pool, email, password, name string) error {
	// 按配置邮箱判断，而不是「是否存在任何管理员」：
	// 否则一个残留的测试账号会让配置里的引导账号永远建不出来。
	var exists bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM admin_users WHERE email=$1)`, email).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	hash, err := HashPassword(password)
	if err != nil {
		return err
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO admin_users (email, password_hash, display_name, role)
		VALUES ($1, $2, $3, 'super')`, email, hash, name)
	return err
}

func isUniqueViolation(err error) bool {
	type sqlStater interface{ SQLState() string }
	var se sqlStater
	if errors.As(err, &se) {
		return se.SQLState() == "23505"
	}
	return false
}
