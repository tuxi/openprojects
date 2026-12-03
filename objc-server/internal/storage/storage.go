// Package storage 封装 S3 兼容对象存储。下载固定对象版本（versionId）。
package storage

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"github.com/tuxi/openprojects/objc-server/internal/config"
)

var ErrNotConfigured = errors.New("object storage not configured")

type Client struct {
	mc      *minio.Client // 数据面：Put/Get/Copy/Stat/Delete（OSS 场景可用内网 endpoint）
	presign *minio.Client // 签名面：仅生成预签名 URL，host 需为公网 endpoint
	bucket  string
}

func New(ctx context.Context, cfg config.Storage) (*Client, error) {
	if !cfg.Enabled() {
		return nil, ErrNotConfigured
	}
	opts := &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, ""),
		Secure: cfg.UseSSL,
		Region: cfg.Region,
	}
	mc, err := minio.New(cfg.Endpoint, opts)
	if err != nil {
		return nil, fmt.Errorf("minio client: %w", err)
	}
	// OSS 场景：数据面走内网 endpoint 免流量，但预签名 URL 必须指向公网 host，
	// 否则浏览器无法访问。两者 host 不同即用独立 client 计算签名。
	presign := mc
	if cfg.PublicEndpoint != "" && cfg.PublicEndpoint != cfg.Endpoint {
		p, err := minio.New(cfg.PublicEndpoint, opts)
		if err != nil {
			return nil, fmt.Errorf("minio presign client: %w", err)
		}
		presign = p
	}
	c := &Client{mc: mc, presign: presign, bucket: cfg.Bucket}
	if err := c.ensureBucket(ctx); err != nil {
		return nil, err
	}
	return c, nil
}

func (c *Client) ensureBucket(ctx context.Context) error {
	ok, err := c.mc.BucketExists(ctx, c.bucket)
	if err != nil {
		// S3/OSS 语义：403 表示 bucket 存在但当前凭据无权列举或查看（最小权限即可），
		// 不应视为致命错误；只有 404 NoSuchBucket 才是真的不存在。
		var er minio.ErrorResponse
		if errors.As(err, &er) && (er.StatusCode == http.StatusForbidden || er.Code == "AccessDenied") {
			return nil
		}
		return fmt.Errorf("bucket exists: %w", err)
	}
	if ok {
		return nil
	}
	return c.mc.MakeBucket(ctx, c.bucket, minio.MakeBucketOptions{})
}

// EnableVersioning 是下载固定 versionId 的前提。已开启时重复调用无副作用。
func (c *Client) EnableVersioning(ctx context.Context) error {
	// Preconfigured production buckets only require the runtime to read
	// versioning status. Local development buckets can still initialize it.
	config, err := c.mc.GetBucketVersioning(ctx, c.bucket)
	if err == nil && config.Status == "Enabled" {
		return nil
	}
	return c.mc.EnableVersioning(ctx, c.bucket)
}

// HashObject 服务端重算哈希：绝不相信客户端声明的 sha256。
func (c *Client) HashObject(ctx context.Context, key string) (string, int64, error) {
	obj, err := c.mc.GetObject(ctx, c.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return "", 0, err
	}
	defer obj.Close()
	h := sha256.New()
	n, err := io.Copy(h, obj)
	if err != nil {
		return "", n, err
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}

func (c *Client) Delete(ctx context.Context, key string) error {
	return c.mc.RemoveObject(ctx, c.bucket, key, minio.RemoveObjectOptions{})
}

// DeleteVersion 只删除指定对象版本；版本化桶里 RemoveObject 默认只删最新版本，
// 产物清理必须精确到 versionId，避免误删同 key 的其他历史版本。
func (c *Client) DeleteVersion(ctx context.Context, key, versionID string) error {
	if versionID == "" {
		return fmt.Errorf("missing version id")
	}
	return c.mc.RemoveObject(ctx, c.bucket, key, minio.RemoveObjectOptions{VersionID: versionID})
}

// PresignMedia 用于后台/前台内联展示图片。不覆盖 Content-Type：OSS 禁止
// response-content-type，且对象自身的 Content-Type 在上传时已按真实类型写入。
func (c *Client) PresignMedia(ctx context.Context, key, mime string, ttl time.Duration) (string, error) {
	_ = mime
	u, err := c.presign.PresignedGetObject(ctx, c.bucket, key, ttl, nil)
	if err != nil {
		return "", fmt.Errorf("presign media: %w", err)
	}
	return u.String(), nil
}

// PresignGet 固定版本 + 强制附件下载，避免源码包被浏览器当页面执行。
// 注意：不能设置 response-content-type——OSS 返回 "Can not override response header
// on content-type"，且对象 Content-Type 已是 application/octet-stream。
func (c *Client) PresignGet(ctx context.Context, key, versionID, filename string, ttl time.Duration) (string, error) {
	if versionID == "" {
		return "", fmt.Errorf("missing version id")
	}
	params := url.Values{}
	params.Set("versionId", versionID)
	params.Set("response-content-disposition",
		fmt.Sprintf("attachment; filename*=UTF-8''%s", url.PathEscape(filename)))
	u, err := c.presign.PresignedGetObject(ctx, c.bucket, key, ttl, params)
	if err != nil {
		return "", fmt.Errorf("presign get: %w", err)
	}
	return u.String(), nil
}

func (c *Client) PresignPut(ctx context.Context, key string, ttl time.Duration) (string, error) {
	u, err := c.presign.PresignedPutObject(ctx, c.bucket, key, ttl)
	if err != nil {
		return "", fmt.Errorf("presign put: %w", err)
	}
	return u.String(), nil
}

// Copy 把暂存对象复制到内容地址，并要求源对象 ETag 与校验时一致。
func (c *Client) Copy(ctx context.Context, srcKey, srcETag, dstKey string) (string, error) {
	opts := minio.CopyDestOptions{Bucket: c.bucket, Object: dstKey}
	src := minio.CopySrcOptions{Bucket: c.bucket, Object: srcKey}
	if srcETag != "" {
		src.MatchETag = srcETag
	}
	info, err := c.mc.CopyObject(ctx, opts, src)
	if err != nil {
		return "", fmt.Errorf("copy object: %w", err)
	}
	return info.VersionID, nil
}

func (c *Client) Stat(ctx context.Context, key string) (int64, string, string, error) {
	info, err := c.mc.StatObject(ctx, c.bucket, key, minio.StatObjectOptions{})
	if err != nil {
		return 0, "", "", err
	}
	return info.Size, info.ETag, info.VersionID, nil
}
