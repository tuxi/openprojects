// Package config 解析环境变量。启动时校验失败优于运行中出错。
package config

import (
	"log"
	"os"
	"strconv"
)

type Storage struct {
	Endpoint string
	// PublicEndpoint 仅用于生成预签名 URL。OSS 场景下数据面走内网 endpoint，
	// 但预签名 URL 要被浏览器公网访问，host 必须是公网 endpoint；为空则回落 Endpoint。
	PublicEndpoint string
	AccessKey      string
	SecretKey      string
	Bucket         string
	Region         string
	UseSSL         bool
}

func (s Storage) Enabled() bool {
	return s.Endpoint != "" && s.AccessKey != "" && s.SecretKey != "" && s.Bucket != ""
}

type Config struct {
	Addr          string
	DatabaseURL   string
	SessionSecret string
	DefaultLocale string
	SecureCookies bool

	AdminEmail    string
	AdminPassword string
	AdminName     string

	Storage Storage
}

func Load() Config {
	c := Config{
		Addr:          env("OBJC_ADDR", ":8080"),
		DatabaseURL:   env("OBJC_DATABASE_URL", "postgres://objc:objc@localhost:5432/objc?sslmode=disable"),
		SessionSecret: env("OBJC_SESSION_SECRET", "dev-only-change-me"),
		DefaultLocale: env("OBJC_DEFAULT_LOCALE", "zh-Hans"),
		SecureCookies: envBool("OBJC_SECURE_COOKIES", false),
		AdminEmail:    env("OBJC_ADMIN_EMAIL", "admin@objc.local"),
		AdminPassword: env("OBJC_ADMIN_PASSWORD", "admin12345"),
		AdminName:     env("OBJC_ADMIN_NAME", "Platform Admin"),
		Storage: Storage{
			Endpoint:       env("OBJC_S3_ENDPOINT", ""),
			PublicEndpoint: env("OBJC_S3_PUBLIC_ENDPOINT", ""),
			AccessKey:      env("OBJC_S3_ACCESS_KEY", ""),
			SecretKey:      env("OBJC_S3_SECRET_KEY", ""),
			Bucket:         env("OBJC_S3_BUCKET", "objc"),
			Region:         env("OBJC_S3_REGION", "us-east-1"),
			UseSSL:         envBool("OBJC_S3_USE_SSL", false),
		},
	}
	if c.SessionSecret == "dev-only-change-me" && c.SecureCookies {
		log.Fatal("config: OBJC_SESSION_SECRET must be set when cookies are secure")
	}
	return c
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func envBool(key string, def bool) bool {
	v := os.Getenv(key)
	if v == "" {
		return def
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return def
	}
	return b
}
