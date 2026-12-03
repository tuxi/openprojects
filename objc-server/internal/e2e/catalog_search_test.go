package e2e

import (
	"context"
	"slices"
	"testing"

	"github.com/tuxi/openprojects/objc-server/internal/catalog"
)

// These search examples come from the staging catalog. The added ranking and
// visibility records exist only in the isolated test database.
func TestOutcomeSearch(t *testing.T) {
	reset(t)

	pixel := seedProject(t, "pixel-dash", "game")
	jsonLens := seedProject(t, "json-lens", "gui_app")
	legacy := seedProject(t, "legacy-notes", "historical")
	cli := seedProject(t, "hello-cli", "cli")
	titleMatch := seedProject(t, "title-match", "game")
	bodyMatch := seedProject(t, "body-match", "game")
	hidden := seedDraftProject(t, "hidden-search", "game")
	removed := seedProject(t, "removed-search", "game")

	setText := func(id, locale, title, tagline, description, works string) {
		t.Helper()
		mustExec(t, `INSERT INTO project_translations (project_id, locale, title, tagline, description_md, what_works_md)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (project_id, locale) DO UPDATE SET title=EXCLUDED.title, tagline=EXCLUDED.tagline,
			description_md=EXCLUDED.description_md, what_works_md=EXCLUDED.what_works_md`, id, locale, title, tagline, description, works)
	}
	setText(pixel, "zh-Hans", "Pixel Dash", "横版跑酷小游戏，12 关，支持键盘与手柄", "分段练习与关卡计时", "本地最高分记录")
	setText(pixel, "en", "Pixel Dash", "Side-scrolling platformer with controller support", "Stage time trials", "Local high scores")
	setText(jsonLens, "zh-Hans", "JSON Lens", "macOS 上的 JSON 结构浏览与 Schema 导出工具", "", "字段出现频率统计")
	setText(jsonLens, "en", "JSON Lens", "Browse JSON and export schemas", "", "Field frequency statistics")
	setText(legacy, "zh-Hans", "Legacy Notes", "2013 年的 iOS 备忘录应用", "", "")
	setText(cli, "zh-Hans", "Hello CLI", "一个 Go 命令行工具", "", "")
	setText(titleMatch, "zh-Hans", "Pixel Dash 工程资料", "", "", "")
	setText(bodyMatch, "zh-Hans", "玩法札记", "", "对照 Pixel Dash 的工程资料", "")
	setText(hidden, "zh-Hans", "隐藏导航原型", "", "横版跑酷与草稿实验词", "")
	setText(removed, "zh-Hans", "已移除的跑酷项目", "横版跑酷与删除实验词", "", "")
	mustExec(t, `UPDATE projects SET deleted_at=now() WHERE id=$1`, removed)
	mustExec(t, `UPDATE projects SET is_featured=true WHERE id=$1`, bodyMatch)
	mustExec(t, `UPDATE projects SET primary_category_id=(SELECT id FROM categories WHERE slug='games') WHERE id=$1`, pixel)
	seedRelease(t, pixel, "0.9.3", true, "swift", "ios")
	// The project facet is materialized separately in the real editor flow.
	mustExec(t, `INSERT INTO project_tags (project_id, tag_id, source)
		SELECT $1, id, 'declared' FROM tags WHERE slug='ios'`, pixel)
	seedRelease(t, cli, "next", false, "swift")
	mustExec(t, `INSERT INTO tags (slug, kind) VALUES ('catalog-test-controller', 'topic') ON CONFLICT DO NOTHING`)
	mustExec(t, `INSERT INTO tag_translations (tag_id, locale, name)
		SELECT id, 'zh-Hans', '操作体验' FROM tags WHERE slug='catalog-test-controller' ON CONFLICT DO NOTHING`)
	mustExec(t, `INSERT INTO tag_aliases (tag_id, alias, locale)
		SELECT id, 'pad-friendly', 'en' FROM tags WHERE slug='catalog-test-controller' ON CONFLICT DO NOTHING`)
	mustExec(t, `INSERT INTO project_tags (project_id, tag_id, source)
		SELECT $1, id, 'declared' FROM tags WHERE slug='catalog-test-controller'`, pixel)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM project_tags WHERE project_id=$1
			AND tag_id=(SELECT id FROM tags WHERE slug='catalog-test-controller')`, pixel)
		_, _ = pool.Exec(context.Background(), `DELETE FROM tags WHERE slug='catalog-test-controller'`)
	})

	cases := []struct {
		name   string
		filter catalog.Filters
		want   []string
		total  int
	}{
		{"exact before partial and body, even with featured", catalog.Filters{Query: "Pixel Dash", Sort: "featured"}, []string{"pixel-dash", "title-match", "body-match"}, 3},
		{"case-insensitive substring", catalog.Filters{Query: "pIXeL dA"}, []string{"title-match", "pixel-dash", "body-match"}, 3},
		{"zh outcome", catalog.Filters{Query: "横版跑酷"}, []string{"pixel-dash"}, 1},
		{"zh controls", catalog.Filters{Query: "支持键盘与手柄"}, []string{"pixel-dash"}, 1},
		{"zh synopsis", catalog.Filters{Query: "Schema 导出"}, []string{"json-lens"}, 1},
		{"zh description", catalog.Filters{Query: "关卡计时"}, []string{"pixel-dash"}, 1},
		{"zh feature", catalog.Filters{Query: "字段出现频率统计"}, []string{"json-lens"}, 1},
		{"en combined tokens", catalog.Filters{Locale: "en", Query: "side-scrolling\t high scores"}, []string{"pixel-dash"}, 1},
		{"en locale fallback", catalog.Filters{Locale: "en", Query: "备忘录应用"}, []string{"legacy-notes"}, 1},
		{"zh tool use", catalog.Filters{Query: "命令行工具"}, []string{"hello-cli"}, 1},
		{"category vocabulary", catalog.Filters{Query: "游戏", Category: "games"}, []string{"pixel-dash"}, 1},
		{"translated topic", catalog.Filters{Query: "操作体验"}, []string{"pixel-dash"}, 1},
		{"localized tag alias", catalog.Filters{Locale: "en", Query: "pad-friendly"}, []string{"pixel-dash"}, 1},
		{"draft technology excluded", catalog.Filters{Query: "Swift"}, []string{"pixel-dash"}, 1},
		{"published version technology and filters", catalog.Filters{Query: "Swift", Forms: []string{"game"}, TagSlugs: []string{"ios"}, BuildStatus: []string{"passing"}}, []string{"pixel-dash"}, 1},
		{"publish constraint", catalog.Filters{Query: "草稿实验词"}, nil, 0},
		{"delete constraint", catalog.Filters{Query: "删除实验词"}, nil, 0},
		{"no keyword match", catalog.Filters{Query: "敌人自动改变行走路线"}, nil, 0},
		{"percent is literal", catalog.Filters{Query: "%"}, nil, 0},
		{"stage two page matches total", catalog.Filters{Query: "Pixel Dash", Page: 2, PageSize: 1}, []string{"title-match"}, 3},
		{"empty page retains total", catalog.Filters{Query: "Pixel Dash", Page: 5, PageSize: 1}, nil, 3},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := tc.filter
			if f.Locale == "" {
				f.Locale = "zh-Hans"
			}
			items, total, err := catalog.List(context.Background(), pool, f)
			if err != nil {
				t.Fatal(err)
			}
			var slugs []string
			for _, item := range items {
				slugs = append(slugs, item.Slug)
			}
			if total != tc.total || !slices.Equal(slugs, tc.want) {
				t.Fatalf("query %q got %v (total %d), want %v (total %d)", f.Query, slugs, total, tc.want, tc.total)
			}
			t.Logf("%s %q → %v (%d)", f.Locale, f.Query, slugs, total)
		})
	}
}
