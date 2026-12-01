-- 0003_offer_license_required.sql
-- 任何可分发 Offer（source / binary）都必须有授权条款，免费也不例外：
-- 没有授权条款的源码下载，买家拿到的是「一堆文件」，法律上无法界定他可以用到什么程度。
-- 用 NOT VALID 是为了兼容已有数据；新写入立即生效，历史数据在补齐后再 VALIDATE。
ALTER TABLE offers
  ADD CONSTRAINT offer_deliverable_needs_license
  CHECK (NOT (delivery_type IN ('source','binary')) OR license_id IS NOT NULL)
  NOT VALID;
