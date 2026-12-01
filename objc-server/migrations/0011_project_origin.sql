-- 第三方项目整理的结构化来源信息（开源项目收录 / 历史工程翻新 / 技术评测）。
-- 身份必须可区分：original_author / upstream_* 记录「东西从哪来」，
-- 平台作为整理者/修复者/验证者的贡献走 curation_note 与 modification_note，
-- 不得把整理者写成原始作者（PS-114 / PS-117 / PS-406）。

-- Project 层：来源的「默认事实」，各版本可在 Release 层覆盖
ALTER TABLE projects
  ADD COLUMN original_author   text,
  ADD COLUMN upstream_repo_url text,
  ADD COLUMN upstream_spdx     text;

-- 整理说明是面向读者的多语言内容，进翻译表
ALTER TABLE project_translations
  ADD COLUMN curation_note text;

-- Release 层：每个版本可以基于不同上游基线，且有独立修改说明与再分发状态
ALTER TABLE releases
  ADD COLUMN upstream_version      text,
  ADD COLUMN upstream_commit_sha   text,
  ADD COLUMN upstream_spdx         text,
  ADD COLUMN redistribution_status text NOT NULL DEFAULT 'unknown'
       CHECK (redistribution_status IN ('allowed','restricted','prohibited','unknown')),
  ADD COLUMN redistribution_basis  text,
  ADD COLUMN third_party_note      text;

-- 版本修复与迁移说明是面向读者的多语言内容，进翻译表
ALTER TABLE release_translations
  ADD COLUMN modification_note text;

-- 草稿覆盖层镜像列：已发布项目的权属编辑走草稿，发布时原子应用
ALTER TABLE project_drafts
  ADD COLUMN original_author   text,
  ADD COLUMN upstream_repo_url text,
  ADD COLUMN upstream_spdx     text;

ALTER TABLE project_draft_translations
  ADD COLUMN curation_note text;
