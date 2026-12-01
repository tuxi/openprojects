// Package migrations 只负责把 SQL 文件编进二进制，逻辑在 internal/migration。
package migrations

import "embed"

//go:embed *.sql
var Files embed.FS
