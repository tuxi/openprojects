// Package publishcheck 是 PS 规则的唯一实现。Admin 只展示结果，不复制规则。
package publishcheck

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Violation struct {
	Code     string `json:"code"`
	Severity string `json:"severity"`
	Field    string `json:"field,omitempty"`
	Message  string `json:"message"`
	Hint     string `json:"hint,omitempty"`
}

func (v Violation) isBlock() bool { return v.Severity == "block" }

type Result struct {
	BlockCount int         `json:"block_count"`
	WarnCount  int         `json:"warn_count"`
	Violations []Violation `json:"violations"`
}

func (r Result) Blocked() bool { return r.BlockCount > 0 }

// Querier 让校验器既能跑在连接池上，也能跑在发布事务里。
type Querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

type checker struct {
	ctx       context.Context
	q         Querier
	projectID string
	out       []Violation
}

func (c *checker) add(code, severity, field, message, hint string) {
	c.out = append(c.out, Violation{Code: code, Severity: severity, Field: field, Message: message, Hint: hint})
}

// Check 只读取数据，不写库、不改状态。
func Check(ctx context.Context, pool *pgxpool.Pool, projectID string) (Result, error) {
	return CheckTx(ctx, pool, projectID)
}

// CheckTx 在调用方事务内校验，用于「先应用草稿、再校验，失败回滚」的发布流程。
func CheckTx(ctx context.Context, q Querier, projectID string) (Result, error) {
	c := &checker{ctx: ctx, q: q, projectID: projectID}

	var (
		defaultLocale  string
		maturity       string
		sourceOrigin   string
		sourceNote     *string
		upstreamURL    *string
		upstreamSPDX   *string
		title          *string
		description    *string
		whatWorks      *string
		knownIssues    *string
		completionNote *string
	)
	err := q.QueryRow(ctx, `
		SELECT p.default_locale, p.maturity, p.source_origin, p.source_origin_note,
		       p.upstream_repo_url, p.upstream_spdx,
		       t.title, t.description_md, t.what_works_md, t.known_issues_md, t.completion_note_md
		FROM projects p
		LEFT JOIN project_translations t ON t.project_id = p.id AND t.locale = p.default_locale
		WHERE p.id = $1`, projectID,
	).Scan(&defaultLocale, &maturity, &sourceOrigin, &sourceNote, &upstreamURL, &upstreamSPDX,
		&title, &description, &whatWorks, &knownIssues, &completionNote)
	if err != nil {
		if err == pgx.ErrNoRows {
			return Result{}, fmt.Errorf("project not found")
		}
		return Result{}, err
	}

	// PS-130 真实性四要素
	if empty(title) {
		c.add("PS-130", "block", "translations["+defaultLocale+"].title", "缺少标题", "填写默认语言标题")
	}
	if empty(description) {
		c.add("PS-130", "block", "translations["+defaultLocale+"].description_md", "缺少项目描述", "描述必须与产物一致")
	}
	if empty(whatWorks) {
		c.add("PS-130", "block", "translations["+defaultLocale+"].what_works_md", "缺少「已实现功能」", "列出实际可用的功能")
	}
	if empty(knownIssues) {
		c.add("PS-130", "block", "translations["+defaultLocale+"].known_issues_md", "缺少「已知问题」", "确无问题请填「暂无已知问题」")
	}

	// PS-110 未完成项目必须有完成度说明
	if maturity == "concept" || maturity == "prototype" || maturity == "in_progress" {
		if empty(completionNote) {
			c.add("PS-110", "block", "translations["+defaultLocale+"].completion_note_md",
				"未完成项目必须说明完成度", "写清「已做什么、还缺什么」")
		}
	}

	// PS-114 权属敏感类型必须说明来源
	if sourceOrigin == "licensed" || sourceOrigin == "third_party_resale" || sourceOrigin == "open_source_derivative" {
		if empty(sourceNote) {
			c.add("PS-114", "block", "source_origin_note", "该权属类型必须填写来源说明",
				"填写授权方或上游仓库与 SPDX 许可证")
		}
	}

	// PS-117 开源衍生必须提供可核对的上游来源；许可证未知允许如实留空，
	// 但此时再分发状态必须保持 prohibited/unknown，由 PS-406 拦截源码分发。
	if sourceOrigin == "open_source_derivative" {
		if empty(upstreamURL) {
			c.add("PS-117", "block", "upstream_repo_url",
				"开源衍生项目必须提供上游仓库地址",
				"填写可核对的上游仓库 URL，让用户能对比原始项目与平台整理内容")
		}
		if empty(upstreamSPDX) && !empty(upstreamURL) {
			c.add("PS-117", "warn", "upstream_spdx",
				"上游许可证（SPDX）未填写",
				"许可证未知请如实留空并说明，源码再分发会被 PS-406 拦截")
		}
	}

	// PS-503 媒体资料按形态条件必填（P0 简化实现）
	forms, err := c.forms()
	if err != nil {
		return Result{}, err
	}
	counts, err := c.mediaCounts()
	if err != nil {
		return Result{}, err
	}
	c.checkMedia(forms, counts, maturity)

	// 版本相关
	publishedReleases, err := c.releaseCount()
	if err != nil {
		return Result{}, err
	}
	deliverableOffers, err := c.deliverableOffers()
	if err != nil {
		return Result{}, err
	}
	if len(deliverableOffers) > 0 && publishedReleases == 0 {
		c.add("PS-201", "block", "releases", "存在可分发 Offer 但没有已发布版本",
			"创建版本并上传产物")
	}

	// PS-213 版本技术规格
	tagIssues, err := c.releaseTagIssues()
	if err != nil {
		return Result{}, err
	}
	c.out = append(c.out, tagIssues...)

	// PS-402 可分发 Offer 必须有授权条款（免费也不例外）
	for _, o := range deliverableOffers {
		if o.licenseID == nil {
			c.add("PS-402", "block", "offers["+o.code+"].license",
				"Offer「"+o.code+"」没有授权条款",
				"选择一份授权（免费项目可用 MIT 或平台标准免费授权）")
		}
	}

	// PS-406 再分发授权红线：平台验证通过不等于取得分发授权。
	// 仅约束第三方权属项目（原创/委托项目的源码权属明确，不受此规则限制）。
	// 禁止再分发或状态未知的版本，其产物不得挂到 source/binary 可分发 Offer 上；
	// restricted 必须写明授权依据。repository 外链（不经过平台分发）不受限。
	thirdPartyOrigin := sourceOrigin == "open_source_derivative" ||
		sourceOrigin == "licensed" || sourceOrigin == "third_party_resale"
	if thirdPartyOrigin && len(deliverableOffers) > 0 {
		bad, err := c.releasesWithoutRedistribution()
		if err != nil {
			return Result{}, err
		}
		if len(bad) > 0 {
			c.add("PS-406", "block", "redistribution",
				"存在可分发 Offer，但以下版本没有再分发授权："+strings.Join(bad, "、"),
				"为相关版本确认再分发状态（allowed/restricted + 授权依据），或改为 repository 外链 Offer")
		}
		restrictedMissingBasis, err := c.restrictedMissingBasis()
		if err != nil {
			return Result{}, err
		}
		if len(restrictedMissingBasis) > 0 {
			c.add("PS-406", "block", "redistribution_basis",
				"再分发状态为 restricted 的版本缺少授权依据："+strings.Join(restrictedMissingBasis, "、"),
				"填写授权依据（上游许可证条款/书面授权），没有依据请改为 prohibited")
		}
	}

	// PS-214 交付清单
	for _, o := range deliverableOffers {
		if o.artifactCount == 0 {
			c.add("PS-214", "block", "offers["+o.code+"].artifacts",
				"Offer「"+o.code+"」没有交付清单",
				"在交付清单里选择该 Offer 应包含的文件")
		}
	}

	// PS-216 未登记产物
	unmapped, err := c.unmappedArtifacts()
	if err != nil {
		return Result{}, err
	}
	if unmapped > 0 {
		c.add("PS-216", "warn", "artifacts", fmt.Sprintf("有 %d 个产物未登记到任何 Offer，不会对外分发", unmapped),
			"逐条确认是否为内部分发物")
	}

	// PS-407 可分发产物必须有可用渠道：平台托管，或状态 active 且未过期的外部链接。
	// 防止「产物存在但无处可下」的空壳交付。
	noChannel, err := c.artifactsWithoutChannel()
	if err != nil {
		return Result{}, err
	}
	if len(noChannel) > 0 {
		c.add("PS-407", "block", "artifacts",
			"以下产物既无平台托管对象，也没有可用分发渠道："+strings.Join(noChannel, "、"),
			"上传到平台对象存储，或登记第三方网盘/外部链接（状态 active 且未过期）")
	}

	// PS-408 未核实哈希的外部产物不得冒充已验证 Artifact。
	fakeVerified, err := c.unverifiedArtifactsWithPass()
	if err != nil {
		return Result{}, err
	}
	if len(fakeVerified) > 0 {
		c.add("PS-408", "block", "verifications",
			"以下产物未核实 SHA256，却存在通过的验证记录："+strings.Join(fakeVerified, "、"),
			"对外部文件实测并填写 SHA256 后再登记验证，或移除该验证记录")
	}

	// PS-409 付费 Offer 建议优先私有 OSS：第三方网盘链接签发后无法可靠撤销。
	paidExternal, err := c.paidOffersWithExternalLocations()
	if err != nil {
		return Result{}, err
	}
	if len(paidExternal) > 0 {
		c.add("PS-409", "warn", "artifacts",
			"以下产物属于付费 Offer，但只挂了第三方分发渠道："+strings.Join(paidExternal, "、"),
			"付费内容优先上传平台私有 OSS；第三方链接仅作免费项目的分发手段")
	}

	res := Result{Violations: c.out}
	for _, v := range c.out {
		if v.isBlock() {
			res.BlockCount++
		} else if v.Severity == "warn" {
			res.WarnCount++
		}
	}
	if res.Violations == nil {
		res.Violations = []Violation{}
	}
	return res, nil
}

func (c *checker) forms() ([]string, error) {
	rows, err := c.q.Query(c.ctx, `SELECT form FROM project_forms WHERE project_id = $1`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var f string
		if err := rows.Scan(&f); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (c *checker) mediaCounts() (map[string]int, error) {
	rows, err := c.q.Query(c.ctx, `
		SELECT purpose, count(*) FROM media WHERE project_id = $1 GROUP BY purpose`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var p string
		var n int
		if err := rows.Scan(&p, &n); err != nil {
			return nil, err
		}
		out[p] = n
	}
	return out, rows.Err()
}

func (c *checker) checkMedia(forms []string, counts map[string]int, maturity string) {
	if len(forms) == 0 {
		c.add("PS-503", "block", "forms", "未选择项目形态", "形态决定需要哪些展示资料")
		return
	}
	// 概念/原型阶段：允许以概念示意代替真实运行资料，但必须明示（不能伪造截图）
	if (maturity == "concept" || maturity == "prototype") && counts["concept"] >= 1 {
		c.add("PS-503", "warn", "media",
			"当前仅提供概念示意，没有真实运行截图", "完成度提升到「可用」前需补真实截图")
		return
	}
	has := func(f string) bool {
		for _, v := range forms {
			if v == f {
				return true
			}
		}
		return false
	}
	if has("gui_app") && counts["live"] < 2 {
		c.add("PS-503", "block", "media", "图形界面项目至少需要 2 张真实运行截图", "上传 purpose=live 的截图")
	}
	if has("game") && counts["live"] < 3 {
		c.add("PS-503", "block", "media", "游戏项目至少需要 3 张真实运行截图", "上传 purpose=live 的截图或试玩链接")
	}
	if has("cli") && counts["live"] == 0 && counts["technical"] == 0 {
		c.add("PS-503", "block", "media", "CLI 项目需要终端运行示例", "上传终端输出截图或 purpose=technical 材料")
	}
	if has("server") && counts["technical"] == 0 {
		c.add("PS-503", "block", "media", "服务端项目需要架构图或技术说明", "上传 purpose=technical 的架构图")
	}
	if has("historical") && counts["historical"] == 0 && counts["live"] == 0 {
		c.add("PS-503", "block", "media", "历史项目需要历史截图或旧环境资料", "上传 purpose=historical 的材料")
	}
	if has("unfinished") && counts["live"] == 0 && counts["concept"] == 0 {
		c.add("PS-503", "block", "media", "未完成项目需要展示当前实现效果", "上传当前效果截图（概念图需标注）")
	}
}

func (c *checker) releaseCount() (int, error) {
	var n int
	err := c.q.QueryRow(c.ctx,
		`SELECT count(*) FROM releases WHERE project_id = $1 AND status = 'published'`, c.projectID).Scan(&n)
	return n, err
}

type offerRow struct {
	code          string
	deliveryType  string
	accessPolicy  string
	licenseID     *string
	artifactCount int
}

func (c *checker) deliverableOffers() ([]offerRow, error) {
	rows, err := c.q.Query(c.ctx, `
		SELECT o.code, o.delivery_type, o.access_policy, o.license_id::text,
		       (SELECT count(*) FROM offer_artifacts oa WHERE oa.offer_id = o.id)
		FROM offers o
		WHERE o.project_id = $1 AND o.is_active AND o.delivery_type IN ('source','binary')`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []offerRow
	for rows.Next() {
		var o offerRow
		if err := rows.Scan(&o.code, &o.deliveryType, &o.accessPolicy, &o.licenseID, &o.artifactCount); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

func (c *checker) releaseTagIssues() ([]Violation, error) {
	rows, err := c.q.Query(c.ctx, `
		SELECT r.id::text, r.version,
		       count(*) FILTER (WHERE t.kind = 'platform'),
		       count(*) FILTER (WHERE t.kind = 'language')
		FROM releases r
		LEFT JOIN release_tags rt ON rt.release_id = r.id
		LEFT JOIN tags t ON t.id = rt.tag_id
		WHERE r.project_id = $1
		GROUP BY r.id, r.version`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Violation
	for rows.Next() {
		var id, version string
		var platforms, languages int
		if err := rows.Scan(&id, &version, &platforms, &languages); err != nil {
			return nil, err
		}
		if platforms == 0 || languages == 0 {
			out = append(out, Violation{
				Code: "PS-213", Severity: "block",
				Field:   "releases[" + version + "].tags",
				Message: "版本 " + version + " 缺少平台或语言标签",
				Hint:    "技术规格以版本为准，至少各选 1 个",
			})
		}
	}
	return out, rows.Err()
}

func (c *checker) unmappedArtifacts() (int, error) {
	var n int
	err := c.q.QueryRow(c.ctx, `
		SELECT count(*)
		FROM artifacts a
		JOIN releases r ON r.id = a.release_id
		WHERE r.project_id = $1
		  AND NOT EXISTS (SELECT 1 FROM offer_artifacts oa WHERE oa.artifact_id = a.id)`, c.projectID).Scan(&n)
	return n, err
}

// artifactsWithoutChannel 返回挂到可分发 Offer、但既无平台对象也无可用外部渠道的产物。
func (c *checker) artifactsWithoutChannel() ([]string, error) {
	rows, err := c.q.Query(c.ctx, `
		SELECT DISTINCT a.filename
		FROM artifacts a
		JOIN releases r ON r.id = a.release_id
		JOIN offer_artifacts oa ON oa.artifact_id = a.id
		JOIN offers o ON o.id = oa.offer_id
		WHERE r.project_id = $1
		  AND o.is_active AND o.delivery_type IN ('source','binary')
		  AND (a.storage_key IS NULL OR a.storage_key = '')
		  AND NOT EXISTS (
		    SELECT 1 FROM artifact_locations al
		    WHERE al.artifact_id = a.id AND al.status = 'active'
		      AND (al.expires_at IS NULL OR al.expires_at > now())
		  )
		ORDER BY a.filename`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanVersions(rows)
}

// unverifiedArtifactsWithPass 返回 SHA256 未核实、却有 pass 验证记录的产物。
func (c *checker) unverifiedArtifactsWithPass() ([]string, error) {
	rows, err := c.q.Query(c.ctx, `
		SELECT DISTINCT a.filename
		FROM artifacts a
		JOIN releases r ON r.id = a.release_id
		JOIN verifications v ON v.artifact_id = a.id AND v.result = 'pass'
		WHERE r.project_id = $1 AND (a.sha256 IS NULL OR a.sha256 = '')
		ORDER BY a.filename`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanVersions(rows)
}

// paidOffersWithExternalLocations 返回付费 Offer 下未用平台托管、只挂第三方渠道的产物。
func (c *checker) paidOffersWithExternalLocations() ([]string, error) {
	rows, err := c.q.Query(c.ctx, `
		SELECT DISTINCT a.filename
		FROM artifacts a
		JOIN offer_artifacts oa ON oa.artifact_id = a.id
		JOIN offers o ON o.id = oa.offer_id
		JOIN artifact_locations al ON al.artifact_id = a.id
		WHERE o.project_id = $1
		  AND o.is_active AND o.access_policy = 'purchase'
		  AND o.delivery_type IN ('source','binary')
		  AND (a.storage_key IS NULL OR a.storage_key = '')
		ORDER BY a.filename`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanVersions(rows)
}

// releasesWithoutRedistribution 返回禁止再分发或状态未知、且有产物挂到可分发 Offer 的版本号。
func (c *checker) releasesWithoutRedistribution() ([]string, error) {
	rows, err := c.q.Query(c.ctx, `
		SELECT DISTINCT r.version
		FROM releases r
		JOIN artifacts a ON a.release_id = r.id
		JOIN offer_artifacts oa ON oa.artifact_id = a.id
		JOIN offers o ON o.id = oa.offer_id
		WHERE r.project_id = $1
		  AND o.is_active AND o.delivery_type IN ('source','binary')
		  AND r.redistribution_status IN ('prohibited','unknown')`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanVersions(rows)
}

// restrictedMissingBasis 返回 restricted 但没写授权依据的版本号。
func (c *checker) restrictedMissingBasis() ([]string, error) {
	rows, err := c.q.Query(c.ctx, `
		SELECT version FROM releases
		WHERE project_id = $1 AND redistribution_status = 'restricted'
		  AND (redistribution_basis IS NULL OR redistribution_basis = '')`, c.projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanVersions(rows)
}

func scanVersions(rows pgx.Rows) ([]string, error) {
	var out []string
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func empty(s *string) bool { return s == nil || *s == "" }
