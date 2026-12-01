-- 0006_tag_translations_en.sql
-- 系统词表必须双语：标签在英文页面仍显示中文，是国际化缺失而不是「内容回退」。
INSERT INTO tag_translations (tag_id, locale, name)
SELECT t.id, 'en',
  CASE t.slug
    WHEN 'ios' THEN 'iOS' WHEN 'macos' THEN 'macOS' WHEN 'web' THEN 'Web'
    WHEN 'windows' THEN 'Windows' WHEN 'linux' THEN 'Linux'
    WHEN 'swift' THEN 'Swift' WHEN 'objective-c' THEN 'Objective-C'
    WHEN 'typescript' THEN 'TypeScript' WHEN 'go' THEN 'Go' WHEN 'python' THEN 'Python' WHEN 'cpp' THEN 'C++'
    WHEN 'swiftui' THEN 'SwiftUI' WHEN 'uikit' THEN 'UIKit' WHEN 'react' THEN 'React'
    WHEN 'nextjs' THEN 'Next.js' WHEN 'unity' THEN 'Unity'
    WHEN 'game' THEN 'Game' WHEN 'tool' THEN 'Tool' WHEN 'library' THEN 'Library'
    WHEN 'template' THEN 'Template' WHEN 'sample' THEN 'Sample'
    WHEN 'xcode26' THEN 'Xcode 26' WHEN 'xcode27' THEN 'Xcode 27'
    ELSE t.slug END
FROM tags t
ON CONFLICT (tag_id, locale) DO NOTHING;
