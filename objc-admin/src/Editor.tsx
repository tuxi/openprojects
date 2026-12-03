import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Divider,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Steps,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import {
  ApiError,
  api,
  uploadFile,
  type AdminProject,
  type Artifact,
  type ArtifactLocation,
  type CheckResult,
  type License,
  type Media,
  type Offer,
  type Release,
  type TaxItem,
  type Translation,
} from "./api";

const STEPS = ["基本信息", "内容", "技术规格", "媒体", "获取方式", "版本与产物", "授权", "权属声明", "预览与发布"];

// 第三方分发服务商（与后端 artifact_locations.provider 枚举一致）
const PROVIDERS = [
  { value: "baidu", label: "百度网盘" },
  { value: "quark", label: "夸克网盘" },
  { value: "aliyun_drive", label: "阿里云盘" },
  { value: "google_drive", label: "Google Drive" },
  { value: "github", label: "GitHub" },
  { value: "gitlab", label: "GitLab" },
  { value: "gitee", label: "Gitee" },
  { value: "official", label: "官方网站" },
  { value: "other", label: "其他" },
];

const FORMS = [
  { value: "gui_app", label: "GUI 应用" },
  { value: "game", label: "游戏" },
  { value: "cli", label: "命令行" },
  { value: "server", label: "服务端" },
  { value: "library", label: "组件/框架" },
  { value: "template", label: "模板/示例" },
  { value: "historical", label: "历史项目" },
  { value: "unfinished", label: "未完成" },
];

const MATURITY = ["concept", "prototype", "in_progress", "usable", "complete"].map((v) => ({ value: v, label: v }));
const MAINT = ["unknown", "active", "low_activity", "unmaintained", "archived"].map((v) => ({ value: v, label: v }));
const DEVMODE = ["handwritten", "ai_assisted", "ai_generated", "mixed", "unknown"].map((v) => ({ value: v, label: v }));
const ORIGIN = ["self_authored", "work_for_hire", "licensed", "open_source_derivative", "third_party_resale"].map(
  (v) => ({ value: v, label: v }),
);
const PURPOSE = ["live", "historical", "concept", "technical", "artwork"].map((v) => ({ value: v, label: v }));

const err = (e: unknown) => (e instanceof ApiError ? e.message : "操作失败");

export function Editor({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const [p, setP] = useState<AdminProject | null>(null);
  const [cats, setCats] = useState<TaxItem[]>([]);
  const [tags, setTags] = useState<TaxItem[]>([]);
  const [lics, setLics] = useState<License[]>([]);
  const [releases, setReleases] = useState<Release[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [arts, setArts] = useState<Artifact[]>([]);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [proj, tax, ls, rs, ms, os, as] = await Promise.all([
        api.getProject(projectId),
        api.taxonomy(),
        api.licenses(),
        api.releases(projectId),
        api.media(projectId),
        api.offers(projectId),
        api.artifacts(projectId),
      ]);
      setP(proj);
      setCats(tax.categories);
      setTags(tax.tags);
      setLics(ls);
      setReleases(rs);
      setMedia(ms);
      setOffers(os);
      setArts(as);
      setLoadError(null);
      setDirty(false);
    } catch (e) {
      const msg = err(e);
      setLoadError(msg);
      message.error(msg);
    }
  }, [projectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const zh = useMemo(() => p?.translations?.find((t) => t.locale === (p.default_locale ?? "zh-Hans")), [p]);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockReason, setBlockReason] = useState("");
  const [licenseView, setLicenseView] = useState<License | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  if (!p) {
    return loadError ? (
      <Alert type="error" showIcon message="项目读取失败" description={loadError} />
    ) : (
      <Card loading />
    );
  }

  const openPreview = async () => {
    setBusy(true);
    try {
      const { path } = await api.previewToken(projectId);
      // Private HTTPS Admin proxies its Web preview on the same SSH tunnel.
      const fallbackBase = window.location.protocol === "https:" ? window.location.origin : "http://localhost:3000";
      const base = (import.meta.env.VITE_WEB_BASE as string | undefined) ?? fallbackBase;
      setPreviewUrl(`${base}/${p?.default_locale ?? "zh-Hans"}${path}`);
    } catch (e) {
      message.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  const runCheck = async () => {
    setBusy(true);
    try {
      setCheck(await api.publishCheck(projectId));
      setStep(8);
    } catch (e) {
      message.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  const doPublish = async () => {
    setBusy(true);
    try {
      await api.publish(projectId);
      message.success("已发布");
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.violations?.length) {
        setCheck({
          block_count: e.violations.filter((v) => v.severity === "block").length,
          warn_count: e.violations.filter((v) => v.severity === "warn").length,
          violations: e.violations,
          checked_at: new Date().toISOString(),
        });
        setStep(8);
      }
      message.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  const changeSalesStatus = async (salesStatus: string) => {
    setBusy(true);
    try {
      await api.setSalesStatus(projectId, { sales_status: salesStatus as "not_for_sale" | "on_sale" | "suspended" });
      message.success("销售状态已更新");
      await reload();
    } catch (e) {
      message.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  const doDelist = () => {
    Modal.confirm({
      title: "下架该项目？",
      content: "下架后不再出现在公开发现与详情页；已有权益仍可下载。重新上架需要再次通过发布校验。",
      okText: "下架",
      okButtonProps: { danger: true },
      cancelText: "取消",
      onOk: async () => {
        setBusy(true);
        try {
          await api.delist(projectId);
          message.success("已下架");
          await reload();
        } catch (e) {
          message.error(err(e));
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const submitBlock = async () => {
    const blocking = !p.download_blocked;
    if (blocking && blockReason.trim().length < 4) {
      message.warning("请填写至少 4 个字符的原因");
      return;
    }
    setBusy(true);
    try {
      await api.blockDownloads(projectId, { blocked: blocking, reason: blocking ? blockReason.trim() : "" });
      message.success(blocking ? "已禁止下载" : "已恢复下载");
      setBlockOpen(false);
      setBlockReason("");
      await reload();
    } catch (e) {
      message.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "176px minmax(0,1fr)", gap: 16 }}>
      <div>
        <Button size="small" onClick={onBack} style={{ marginBottom: 12 }}>
          ← 项目列表
        </Button>
        <Steps
          direction="vertical"
          size="small"
          current={step}
          onChange={setStep}
          items={STEPS.map((t, i) => ({
            title: t,
            status: i === step ? "process" : undefined,
          }))}
        />
      </div>

      <div>
        <EditorHeader
          p={p}
          media={media}
          releases={releases}
          offers={offers}
          check={check}
          busy={busy}
          dirty={dirty}
          onCheck={runCheck}
          onPublish={doPublish}
          onSalesStatus={changeSalesStatus}
          onDelist={doDelist}
          onBlock={() => {
            setBlockReason("");
            setBlockOpen(true);
          }}
          onJump={setStep}
          onPreview={openPreview}
        />

        {step === 0 ? <BasicStep p={p} cats={cats} tags={tags} onSaved={reload} onDirty={() => setDirty(true)} /> : null}
        {step === 1 ? <ContentStep p={p} zh={zh} onSaved={reload} onDirty={() => setDirty(true)} /> : null}
        {step === 2 ? (
          <Card size="small" title="技术规格（版本级）">
            <Alert
              type="info"
              showIcon
              message="技术规格属于版本，不属于项目"
              description="同一项目的 v1 可能只支持 macOS，v2 增加 iOS。请在「版本与产物」里为每个版本选择平台/语言/框架标签与 toolchain。"
            />
            <div style={{ marginTop: 12, fontSize: 12, color: "#5b564d" }}>
              当前版本：{releases.map((r) => r.version).join("、") || "无"}
            </div>
          </Card>
        ) : null}
        {step === 3 ? <MediaStep p={p} media={media} onChanged={reload} /> : null}
        {step === 4 ? <OfferStep p={p} offers={offers} arts={arts} lics={lics} onChanged={reload} /> : null}
        {step === 5 ? <ReleaseStep p={p} releases={releases} tags={tags} onChanged={reload} /> : null}
        {step === 6 ? (
          <Card size="small" title="授权条款">
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={lics}
              columns={[
                { title: "名称", dataIndex: "name" },
                { title: "code", dataIndex: "code" },
                { title: "版本", dataIndex: "version" },
                { title: "类型", dataIndex: "kind" },
                { title: "可转售", dataIndex: "resale_allowed", render: (v) => (v ? "是" : "否") },
                {
                  title: "条款",
                  render: (_, r) => (
                    <Button size="small" onClick={() => setLicenseView(r)}>
                      查看
                    </Button>
                  ),
                },
              ]}
            />
            <Alert
              style={{ marginTop: 12 }}
              type="warning"
              showIcon
              message="条款版本不可变（DB-16）"
              description="修改条款必须发布新版本；已售订单与权益仍指向购买时的版本。P0 不提供条款在线编辑。"
            />
          </Card>
        ) : null}
        {step === 7 ? <OwnershipStep p={p} onSaved={reload} onDirty={() => setDirty(true)} /> : null}
        {step === 8 ? (
          <PublishStep
            p={p}
            media={media}
            releases={releases}
            offers={offers}
            check={check}
            onCheck={runCheck}
            onPublish={doPublish}
            busy={busy}
          />
        ) : null}
      </div>

      <Modal
        open={!!previewUrl}
        onCancel={() => setPreviewUrl(null)}
        footer={null}
        width="92%"
        style={{ top: 16 }}
        title="预览（未发布草稿 · 链接 30 分钟有效 · 不进索引）"
      >
        {previewUrl ? (
          <iframe
            src={previewUrl}
            title="项目预览"
            style={{ width: "100%", height: "76vh", border: "1px solid #e6e3dc", background: "#f7f6f3" }}
          />
        ) : null}
      </Modal>

      <Modal
        open={blockOpen}
        title={p.download_blocked ? "恢复下载" : "禁止下载"}
        okText={p.download_blocked ? "恢复" : "禁止下载"}
        okButtonProps={{ danger: !p.download_blocked }}
        confirmLoading={busy}
        onOk={submitBlock}
        onCancel={() => setBlockOpen(false)}
      >
        {p.download_blocked ? (
          <p style={{ margin: 0 }}>恢复后，持有有效权益的用户可以继续获取签名下载链接。</p>
        ) : (
          <>
            <p style={{ marginTop: 0 }}>
              禁止下载会阻止所有用户（含已领取用户）获取下载链接，但不会修改项目公开状态。
            </p>
            <Input.TextArea
              rows={3}
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="原因，至少 4 个字符（写入审计日志）"
            />
          </>
        )}
      </Modal>

      <Modal
        open={!!licenseView}
        title={licenseView ? `${licenseView.name} v${licenseView.version}` : "授权条款"}
        footer={null}
        onCancel={() => setLicenseView(null)}
        width={640}
      >
        {licenseView ? (
          <div style={{ fontSize: 13, lineHeight: 1.7 }}>
            <p style={{ color: "#5b564d" }}>{licenseView.summary_md}</p>
            <p style={{ whiteSpace: "pre-wrap" }}>{licenseView.terms_md || "（暂无条款正文）"}</p>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>
              terms_hash: {licenseView.terms_hash}
            </Typography.Text>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function BasicStep({
  p,
  cats,
  tags,
  onSaved,
  onDirty,
}: {
  p: AdminProject;
  cats: TaxItem[];
  tags: TaxItem[];
  onSaved: () => void;
  onDirty: () => void;
}) {
  return (
    <Card
      size="small"
      title="基本信息"
      extra={
        <Tag>
          {p.status === "published"
            ? "保存为待发布修改，线上内容保持不变"
            : p.status === "delisted"
              ? "保存为待发布修改，重新上架时生效"
              : "保存后仍是草稿"}
        </Tag>
      }
    >
      <Form
        key={p.updated_at}
        layout="vertical"
        onValuesChange={onDirty}
        initialValues={{
          title: p.translations?.[0]?.title ?? p.title,
          tagline: p.translations?.[0]?.tagline ?? "",
          maturity: p.maturity ?? "prototype",
          maintenance_status: p.maintenance_status ?? "unknown",
          development_method: p.development_method ?? "unknown",
          source_origin: p.source_origin ?? "self_authored",
          forms: p.forms ?? [],
          tag_slugs: p.tag_slugs ?? [],
          primary_category_id: p.primary_category_id ?? undefined,
        }}
        onFinish={async (v) => {
          try {
            const locale = p.default_locale ?? "zh-Hans";
            await api.patchProject(p.id, {
              maturity: v.maturity,
              maintenance_status: v.maintenance_status,
              development_method: v.development_method,
              source_origin: v.source_origin,
              forms: v.forms,
              tag_slugs: v.tag_slugs,
              primary_category_id: v.primary_category_id ?? null,
              translations: [{ locale, title: v.title, tagline: v.tagline }],
            });
            message.success("已保存");
            onSaved();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        <Form.Item name="title" label="标题" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="tagline" label="一句话简介">
          <Input maxLength={80} showCount />
        </Form.Item>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
          <Form.Item name="maturity" label="完成度">
            <Select showSearch optionFilterProp="label" options={MATURITY} />
          </Form.Item>
          <Form.Item name="maintenance_status" label="维护状态">
            <Select showSearch optionFilterProp="label" options={MAINT} />
          </Form.Item>
          <Form.Item name="development_method" label="开发方式">
            <Select options={DEVMODE} />
          </Form.Item>
          <Form.Item name="source_origin" label="源码权属">
            <Select options={ORIGIN} />
          </Form.Item>
        </div>
        <Form.Item name="forms" label="项目形态（决定资料要求）">
          <Select mode="multiple" options={FORMS} />
        </Form.Item>
        <Form.Item name="tag_slugs" label="技术标签（平台 / 语言 / 框架 / 用途）">
          <Select
            mode="multiple"
            showSearch
            optionFilterProp="label"
            options={tags.map((t) => ({ value: t.slug, label: `${t.name} (${t.kind})` }))}
          />
        </Form.Item>
        <Form.Item name="primary_category_id" label="主分类（决定它出现在哪个入口）">
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="未设置"
            options={cats.map((c) => ({ value: c.id, label: c.name }))}
          />
        </Form.Item>
        <Divider />
        <Button type="primary" htmlType="submit">
          保存
        </Button>
      </Form>
    </Card>
  );
}

function ContentStep({
  p,
  zh,
  onSaved,
  onDirty,
}: {
  p: AdminProject;
  zh?: Translation;
  onSaved: () => void;
  onDirty: () => void;
}) {
  return (
    <Card size="small" title="内容（默认语言）" extra={<Tag>PS-130 要求四项必填</Tag>}>
      <Form
        key={p.updated_at}
        layout="vertical"
        onValuesChange={onDirty}
        initialValues={{
          description_md: zh?.description_md ?? "",
          requirements_md: zh?.requirements_md ?? "",
          what_works_md: zh?.what_works_md ?? "",
          not_implemented_md: zh?.not_implemented_md ?? "",
          known_issues_md: zh?.known_issues_md ?? "",
          completion_note_md: zh?.completion_note_md ?? "",
        }}
        onFinish={async (v) => {
          try {
            await api.patchProject(p.id, {
              translations: [{ locale: p.default_locale ?? "zh-Hans", title: zh?.title ?? p.title, ...v }],
            });
            message.success("已保存");
            onSaved();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        <Form.Item name="description_md" label="项目说明" rules={[{ required: true }]}>
          <Input.TextArea rows={5} placeholder="写清它是什么、解决什么问题、和同类有什么不同" />
        </Form.Item>
        <Form.Item name="what_works_md" label="已实现功能" rules={[{ required: true }]}>
          <Input.TextArea rows={3} placeholder="逐条列出真实可用的功能" />
        </Form.Item>
        <Form.Item name="not_implemented_md" label="未实现功能">
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item
          name="known_issues_md"
          label="已知问题"
          rules={[{ required: true, message: "确无问题请填「暂无已知问题」" }]}
        >
          <Input.TextArea rows={3} />
        </Form.Item>
        <Form.Item name="requirements_md" label="环境 / 依赖要求">
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item name="completion_note_md" label="完成度说明（未完成项目必填）">
          <Input.TextArea rows={2} />
        </Form.Item>
        <Button type="primary" htmlType="submit">
          保存
        </Button>
      </Form>
    </Card>
  );
}

function MediaStep({ p, media, onChanged }: { p: AdminProject; media: Media[]; onChanged: () => void }) {
  const [purpose, setPurpose] = useState("live");
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const onPick = async (file: File) => {
    setUploading(true);
    try {
      const kind = file.type.startsWith("video") ? "video" : file.type === "image/gif" ? "gif" : "image";
      await uploadFile(p.id, file, "media", {
        media_kind: kind,
        media_purpose: purpose,
        caption: file.name,
      });
      message.success("已上传");
      onChanged();
    } catch (e) {
      message.error(err(e));
    } finally {
      setUploading(false);
    }
  };

  const save = async (id: string, body: Record<string, unknown>) => {
    setBusyId(id);
    try {
      await api.updateMedia(id, body);
      onChanged();
    } catch (e) {
      message.error(err(e));
    } finally {
      setBusyId(null);
    }
  };

  const move = async (index: number, delta: number) => {
    const next = [...media];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    try {
      await api.reorderMedia(p.id, next.map((m) => m.id));
      onChanged();
    } catch (e) {
      message.error(err(e));
    }
  };

  const remove = async (id: string) => {
    setBusyId(id);
    try {
      await api.deleteMedia(id);
      onChanged();
    } catch (e) {
      message.error(err(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card
      size="small"
      title="媒体资料"
      extra={
        <Space>
          <Select value={purpose} onChange={setPurpose} options={PURPOSE} style={{ width: 140 }} />
          <label style={{ display: "inline-block" }}>
            <input
              type="file"
              accept="image/*,video/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onPick(f);
                e.target.value = "";
              }}
            />
            <Button
              type="primary"
              loading={uploading}
              onClick={(e) => (e.currentTarget.previousElementSibling as HTMLInputElement)?.click()}
            >
              上传
            </Button>
          </label>
        </Space>
      }
    >
      <Alert
        type="info"
        showIcon
        message="用途决定它在详情页出现在哪，排序决定它排第几"
        description="live=真实运行截图（首屏白底角标）；historical=历史资料；concept=概念示意（深色角标）；technical=架构图/终端输出；artwork=封面。第一张 live 会作为发现页封面。"
        style={{ marginBottom: 12 }}
      />
      {media.length === 0 ? (
        <Empty description="还没有媒体" />
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))", gap: 10 }}>
          {media.map((m, i) => (
            <div key={m.id} style={{ border: "1px solid #e6e3dc", background: "#fff", opacity: busyId === m.id ? 0.6 : 1 }}>
              {m.url ? (
                <img src={m.url} alt={m.caption ?? ""} style={{ width: "100%", height: 104, objectFit: "cover", display: "block" }} />
              ) : (
                <div style={{ height: 104, display: "grid", placeItems: "center", color: "#8b8579", fontSize: 11 }}>
                  {m.kind}
                </div>
              )}
              <div style={{ padding: 6, display: "flex", flexDirection: "column", gap: 6 }}>
                <Select
                  size="small"
                  value={m.purpose}
                  options={PURPOSE}
                  onChange={(v) => void save(m.id, { purpose: v })}
                />
                <Input
                  size="small"
                  defaultValue={m.caption ?? ""}
                  placeholder="图注（说明这是真实截图还是示意）"
                  onBlur={(e) => {
                    if (e.target.value !== (m.caption ?? "")) void save(m.id, { caption: e.target.value });
                  }}
                />
                <Space size={4}>
                  <Button size="small" disabled={i === 0} onClick={() => void move(i, -1)}>
                    ←
                  </Button>
                  <Button size="small" disabled={i === media.length - 1} onClick={() => void move(i, 1)}>
                    →
                  </Button>
                  <Button size="small" danger onClick={() => void remove(m.id)}>
                    删除
                  </Button>
                  {i === 0 ? <Tag>首图</Tag> : null}
                </Space>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function OfferStep({
  p,
  offers,
  arts,
  lics,
  onChanged,
}: {
  p: AdminProject;
  offers: Offer[];
  arts: Artifact[];
  lics: License[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const [manifestFor, setManifestFor] = useState<Offer | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [editFor, setEditFor] = useState<Offer | null>(null);
  const [editForm] = Form.useForm();

  return (
    <Card
      size="small"
      title="获取方式（Offer）"
      extra={
        <Button type="primary" onClick={() => setOpen(true)}>
          新建 Offer
        </Button>
      }
    >
      <Alert
        type="warning"
        showIcon
        message="源码/编译产物必须有授权条款，且必须登记交付清单"
        description="没有交付清单，系统无法判断「免费版给哪些文件、付费版给哪些文件」，鉴权时只能拒绝。"
        style={{ marginBottom: 12 }}
      />
      <Table
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={offers}
        locale={{ emptyText: "还没有 Offer（当前等于仅展示）" }}
        columns={[
          { title: "code", dataIndex: "code" },
          { title: "交付", dataIndex: "delivery_type" },
          { title: "获取", dataIndex: "access_policy" },
          { title: "范围", dataIndex: "grant_scope" },
          { title: "授权", dataIndex: "license_name", render: (v) => v ?? "—" },
          {
            title: "价格",
            dataIndex: "prices",
            render: (v: Offer["prices"]) => (v.length ? v.map((x) => `${x.currency} ${x.amount_minor / 100}`).join(",") : "免费"),
          },
          {
            title: "交付清单",
            dataIndex: "artifact_ids",
            render: (ids: string[], row: Offer) => (
              <Button
                size="small"
                onClick={() => {
                  setManifestFor(row);
                  setPicked(ids);
                }}
              >
                {ids.length} 个文件
              </Button>
            ),
          },
          {
            title: "",
            key: "ops",
            render: (_: unknown, row: Offer) => (
              <Button
                size="small"
                onClick={() => {
                  setEditFor(row);
                  editForm.setFieldsValue({
                    access_policy: row.access_policy,
                    grant_scope: row.grant_scope,
                    license_id: row.license_id ?? undefined,
                    external_url: row.external_url ?? undefined,
                  });
                }}
              >
                编辑
              </Button>
            ),
          },
        ]}
      />

      <Modal
        open={!!editFor}
        title={`编辑 Offer · ${editFor?.code ?? ""}`}
        okText="保存"
        onCancel={() => setEditFor(null)}
        onOk={async () => {
          const v = await editForm.validateFields();
          try {
            await api.updateOffer(editFor!.id, {
              access_policy: v.access_policy,
              grant_scope: v.grant_scope,
              license_id: v.license_id ?? "",
              external_url: v.external_url ?? null,
            });
            message.success("已保存");
            setEditFor(null);
            onChanged();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        <Alert
          type="info"
          showIcon
          message="已签发的权益不受影响"
          description="改获取方式只影响后续领取；已发出的权益有独立快照（entitlement_artifacts）。"
          style={{ marginBottom: 12 }}
        />
        <Form form={editForm} layout="vertical">
          <Form.Item name="access_policy" label="获取方式">
            <Select
              options={[
                { value: "login", label: "登录后可获取" },
                { value: "purchase", label: "付费购买" },
                { value: "public", label: "公开（无需登录）" },
              ]}
            />
          </Form.Item>
          <Form.Item name="grant_scope" label="授权范围">
            <Select
              options={[
                { value: "single_release", label: "仅当前版本" },
                { value: "all_releases", label: "含当前全部版本" },
                { value: "include_future", label: "含后续更新" },
              ]}
            />
          </Form.Item>
          <Form.Item name="license_id" label="授权条款">
            <Select allowClear options={lics.map((l) => ({ value: l.license_id, label: `${l.name} ${l.version}` }))} />
          </Form.Item>
          <Form.Item name="external_url" label="外链（仅 public 使用）">
            <Input placeholder="https://..." />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={open}
        title="新建 Offer"
        okText="创建"
        onCancel={() => setOpen(false)}
        onOk={async () => {
          const v = await form.validateFields();
          try {
            await api.createOffer(p.id, {
              code: v.code,
              delivery_type: v.delivery_type,
              access_policy: v.access_policy,
              grant_scope: v.grant_scope,
              license_id: v.license_id,
              external_url: v.external_url,
              prices:
                v.access_policy === "purchase"
                  ? [{ currency: "CNY", amount_minor: Math.round((v.price ?? 0) * 100) }]
                  : [],
            });
            setOpen(false);
            form.resetFields();
            onChanged();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ delivery_type: "source", access_policy: "login", grant_scope: "include_future" }}
        >
          <Form.Item name="code" label="code（项目内唯一）" rules={[{ required: true }]}>
            <Input placeholder="free / full / assets" />
          </Form.Item>
          <Form.Item name="delivery_type" label="交付类型">
            <Select
              options={[
                { value: "source", label: "源码" },
                { value: "binary", label: "编译产物" },
                { value: "demo", label: "试玩/演示链接" },
                { value: "repository", label: "开源仓库链接" },
                { value: "license", label: "仅商业授权" },
              ]}
            />
          </Form.Item>
          <Form.Item name="access_policy" label="获取条件">
            <Select
              options={[
                { value: "login", label: "登录领取（免费）" },
                { value: "purchase", label: "付费（P1 生效）" },
                { value: "public", label: "公开（不产生权益）" },
              ]}
            />
          </Form.Item>
          <Form.Item name="grant_scope" label="授权范围">
            <Select
              options={[
                { value: "include_future", label: "含后续更新" },
                { value: "all_releases", label: "仅当前全部版本" },
                { value: "single_release", label: "仅单个版本" },
              ]}
            />
          </Form.Item>
          <Form.Item name="license_id" label="授权条款" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={lics.map((l) => ({ value: l.license_id, label: `${l.name} v${l.version}` }))}
            />
          </Form.Item>
          <Form.Item name="external_url" label="外链（demo/repository 必填）">
            <Input placeholder="https://" />
          </Form.Item>
          <Form.Item name="price" label="价格（元，仅付费）">
            <InputNumber min={0} style={{ width: "100%" }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={manifestFor !== null}
        title={`交付清单 · ${manifestFor?.code ?? ""}`}
        okText="保存"
        onCancel={() => setManifestFor(null)}
        onOk={async () => {
          if (!manifestFor) return;
          try {
            await api.setManifest(manifestFor.id, picked);
            setManifestFor(null);
            onChanged();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        {arts.length === 0 ? (
          <Empty description="还没有产物，请先在「版本与产物」上传" />
        ) : (
          <Checkbox.Group
            value={picked}
            onChange={(v) => setPicked(v as string[])}
            style={{ display: "flex", flexDirection: "column", gap: 8 }}
          >
            {arts.map((a) => (
              <Checkbox key={a.id} value={a.id}>
                <code>v{a.release_version}</code> · {a.kind} · {a.filename} ·{" "}
                {a.bytes ? `${(a.bytes / 1024).toFixed(0)}KB` : "大小未知"}
              </Checkbox>
            ))}
          </Checkbox.Group>
        )}
      </Modal>
    </Card>
  );
}

function ReleaseStep({ p, releases, tags, onChanged }: { p: AdminProject; releases: Release[]; tags: TaxItem[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const [uploading, setUploading] = useState<string | null>(null);
  const [artifactKind, setArtifactKind] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Release | null>(null);
  const [editForm] = Form.useForm();
  // 第三方分发：登记外部产物 / 新增或编辑渠道
  const [extFor, setExtFor] = useState<Release | null>(null);
  const [locFor, setLocFor] = useState<{ artifact: Artifact; location?: ArtifactLocation } | null>(null);
  const [extForm] = Form.useForm();
  const [locForm] = Form.useForm();

  // 登记外部产物与编辑渠道共用的字段组
  const locationFormItems = (
    <>
      <Form.Item name="provider" label="分发服务商" rules={[{ required: true }]}>
        <Select options={PROVIDERS} />
      </Form.Item>
      <Form.Item
        name="url"
        label="分享链接"
        rules={[{ required: true, type: "url", message: "必须是 http(s) 链接" }]}
      >
        <Input placeholder="https://..." />
      </Form.Item>
      <Form.Item name="access_code" label="提取码（可选）">
        <Input placeholder="仅鉴权用户可见，不进公开页面" />
      </Form.Item>
      <Space size="middle" wrap>
        <Form.Item name="size_bytes" label="大小（字节）">
          <InputNumber min={1} style={{ width: 150 }} placeholder="可留空" />
        </Form.Item>
        <Form.Item name="status" label="状态">
          <Select
            style={{ width: 120 }}
            options={[
              { value: "active", label: "可用" },
              { value: "unavailable", label: "失效" },
              { value: "unknown", label: "未检查" },
            ]}
          />
        </Form.Item>
        <Form.Item name="is_preferred" label="首选渠道" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Space>
      <Form.Item
        name="sha256"
        label="SHA256（核实后才填）"
        rules={[{ len: 64, message: "必须是 64 位小写十六进制" }]}
      >
        <Input placeholder="留空表示未核实，不能冒充已验证" />
      </Form.Item>
      <Space size="middle" wrap>
        <Form.Item name="expires_at" label="链接有效期">
          <Input style={{ width: 230 }} placeholder="2026-12-31T23:59:59Z（可留空）" />
        </Form.Item>
        <Form.Item name="last_checked_at" label="最后检查时间">
          <Input style={{ width: 230 }} placeholder="2026-12-02T10:00:00Z（可留空）" />
        </Form.Item>
      </Space>
      <Form.Item name="note" label="下载说明（可选）">
        <Input.TextArea rows={2} placeholder="分卷、解压密码、版本对应关系等" />
      </Form.Item>
    </>
  );

  return (
    <Card
      size="small"
      title="版本与产物"
      extra={
        <Button type="primary" onClick={() => setOpen(true)}>
          新建版本
        </Button>
      }
    >
      {releases.length === 0 ? <Empty description="还没有版本" /> : null}
      {releases.map((r) => (
        <Card
          key={r.id}
          size="small"
          style={{ marginBottom: 10 }}
          title={
            <Space>
              <code>v{r.version}</code>
              <Tag>{r.status}</Tag>
              {r.sealed ? <Tag color="red">已 seal</Tag> : null}
              <span style={{ fontSize: 12, color: "#8b8579" }}>{r.artifact_count} 个文件</span>
            </Space>
          }
          extra={
            <Space>
              {!r.sealed ? (
                <>
                  <Select
                    size="small"
                    value={artifactKind[r.id] ?? "source"}
                    style={{ width: 92 }}
                    onChange={(v) => setArtifactKind((prev) => ({ ...prev, [r.id]: v }))}
                    options={[
                      { value: "source", label: "源码" },
                      { value: "binary", label: "产物" },
                      { value: "resource", label: "资源" },
                      { value: "docs", label: "文档" },
                    ]}
                  />
                  <label>
                    <input
                      type="file"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        setUploading(r.id);
                        uploadFile(p.id, f, "artifact", {
                          release_id: r.id,
                          kind: artifactKind[r.id] ?? "source",
                        })
                          .then(() => {
                            message.success("已上传");
                            onChanged();
                          })
                          .catch((e2) => message.error(err(e2)))
                          .finally(() => setUploading(null));
                        e.target.value = "";
                      }}
                    />
                    <Button size="small" loading={uploading === r.id} onClick={(e) => (e.currentTarget.previousElementSibling as HTMLInputElement)?.click()}>
                      上传产物
                    </Button>
                  </label>
                  {!r.sealed ? (
                    <Button
                      size="small"
                      onClick={() => {
                        setExtFor(r);
                        extForm.setFieldsValue({ kind: "resource", provider: "baidu", status: "active" });
                      }}
                    >
                      登记外部链接
                    </Button>
                  ) : null}
                  <Button size="small" onClick={() => setEditing(r)}>
                    编辑
                  </Button>
                  <Button
                    size="small"
                    type="primary"
                    disabled={r.artifact_count === 0}
                    onClick={async () => {
                      try {
                        await api.publishRelease(r.id);
                        message.success("版本已发布（产物已 seal）");
                        onChanged();
                      } catch (e2) {
                        message.error(err(e2));
                      }
                    }}
                  >
                    发布版本
                  </Button>
                </>
              ) : (
                <Tag color="default">不可修改</Tag>
              )}
            </Space>
          }
        >
          <Descriptions size="small" column={3}>
            <Descriptions.Item label="工具链">
              {Object.entries(r.toolchain ?? {}).map(([k, v]) => `${k} ${v}`).join(" · ") || "—"}
            </Descriptions.Item>
            <Descriptions.Item label="申报">{r.build_status} / {r.runtime_status}</Descriptions.Item>
            <Descriptions.Item label="标签">
              {r.tag_slugs.length ? r.tag_slugs.join(", ") : "—"}
            </Descriptions.Item>
            <Descriptions.Item label="再分发">
              <Tag
                color={
                  r.redistribution_status === "allowed"
                    ? "green"
                    : r.redistribution_status === "restricted"
                      ? "orange"
                      : r.redistribution_status === "prohibited"
                        ? "red"
                        : "default"
                }
              >
                {r.redistribution_status}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="上游基线">
              {[r.upstream_version, r.upstream_spdx].filter(Boolean).join(" · ") || "—"}
            </Descriptions.Item>
          </Descriptions>
          <div style={{ fontSize: 12, color: "#5b564d" }}>{r.notes_md || "无版本说明"}</div>
          {r.artifacts.length > 0 ? (
            <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12 }}>
              {r.artifacts.map((a) => (
                <li key={a.id} style={{ marginBottom: 8 }}>
                  <code>{a.filename}</code> · {a.kind} ·{" "}
                  {a.bytes ? `${(a.bytes / 1024).toFixed(0)}KB` : "大小未知"} · sha{" "}
                  {a.sha256 ? `${a.sha256.slice(0, 8)}…` : "未核实"}
                  {a.storage_key ? (
                    <Tag color="blue" style={{ marginLeft: 6 }}>平台托管</Tag>
                  ) : (
                    <Tag style={{ marginLeft: 6 }}>第三方分发</Tag>
                  )}
                  {!r.sealed ? (
                    <>
                      <Button
                        size="small"
                        style={{ marginLeft: 8 }}
                        onClick={() => {
                          setLocFor({ artifact: a });
                          locForm.setFieldsValue({ provider: "baidu", status: "active" });
                        }}
                      >
                        + 渠道
                      </Button>
                      <Button
                        size="small"
                        danger
                        style={{ marginLeft: 8 }}
                        onClick={() =>
                          Modal.confirm({
                            title: `删除 ${a.filename}？`,
                            content: "会同时清理对象存储版本并写审计；已被权益、下载记录或验证引用的产物会被拒绝。",
                            okText: "删除",
                            okButtonProps: { danger: true },
                            onOk: async () => {
                              try {
                                await api.deleteArtifact(a.id);
                                message.success("产物已删除");
                                onChanged();
                              } catch (e) {
                                message.error(err(e));
                              }
                            },
                          })
                        }
                      >
                        删除
                      </Button>
                    </>
                  ) : null}
                  {a.locations && a.locations.length > 0 ? (
                    <div style={{ marginLeft: 18, marginTop: 4 }}>
                      {a.locations.map((l) => (
                        <div
                          key={l.id}
                          style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, marginTop: 2 }}
                        >
                          <Tag color={l.status === "active" ? "green" : l.status === "unavailable" ? "red" : "default"}>
                            {l.provider}
                          </Tag>
                          <span style={{ color: "#8b8579" }}>{l.status}</span>
                          {l.is_preferred ? <Tag color="gold">首选</Tag> : null}
                          {l.access_code ? <span>提取码 {l.access_code}</span> : null}
                          <a href={l.url} target="_blank" rel="noopener noreferrer">链接</a>
                          {!r.sealed ? (
                            <>
                              <Button
                                size="small"
                                type="link"
                                onClick={() => {
                                  setLocFor({ artifact: a, location: l });
                                  locForm.setFieldsValue({
                                    provider: l.provider,
                                    url: l.url,
                                    access_code: l.access_code ?? undefined,
                                    size_bytes: l.size_bytes ?? undefined,
                                    sha256: l.sha256 ?? undefined,
                                    expires_at: l.expires_at ?? undefined,
                                    is_preferred: l.is_preferred,
                                    status: l.status,
                                    last_checked_at: l.last_checked_at ?? undefined,
                                    note: l.note ?? undefined,
                                  });
                                }}
                              >
                                编辑
                              </Button>
                              <Button
                                size="small"
                                type="link"
                                danger
                                onClick={() =>
                                  Modal.confirm({
                                    title: "删除该分发渠道？",
                                    content: "纯外部产物必须保留至少一个渠道；平台托管产物不受影响。",
                                    okText: "删除",
                                    okButtonProps: { danger: true },
                                    onOk: async () => {
                                      try {
                                        await api.deleteArtifactLocation(l.id);
                                        message.success("渠道已删除");
                                        onChanged();
                                      } catch (e) {
                                        message.error(err(e));
                                      }
                                    },
                                  })
                                }
                              >
                                删除
                              </Button>
                            </>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ))}

      <Modal
        open={!!extFor}
        title="登记外部下载链接"
        okText="登记"
        onCancel={() => setExtFor(null)}
        onOk={async () => {
          if (!extFor) return;
          const v = await extForm.validateFields();
          try {
            await api.createExternalArtifact(extFor.id, {
              kind: v.kind,
              filename: v.filename,
              location: {
                provider: v.provider,
                url: v.url,
                access_code: v.access_code || undefined,
                size_bytes: v.size_bytes || undefined,
                sha256: v.sha256 || undefined,
                expires_at: v.expires_at || undefined,
                is_preferred: !!v.is_preferred,
                status: v.status || "active",
                last_checked_at: v.last_checked_at || undefined,
                note: v.note || undefined,
              },
            });
            setExtFor(null);
            extForm.resetFields();
            message.success("已登记外部链接");
            onChanged();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="大文件不必上传平台"
          description="几十 GB 的工程可只登记第三方网盘或外部链接。大小/SHA256 未知可留空，但未核实不得登记为已验证。"
        />
        <Form form={extForm} layout="vertical">
          <Form.Item name="kind" label="产物类型" rules={[{ required: true }]}>
            <Select
              options={[
                { value: "source", label: "源码" },
                { value: "binary", label: "编译产物" },
                { value: "resource", label: "资源包" },
                { value: "docs", label: "文档" },
              ]}
            />
          </Form.Item>
          <Form.Item name="filename" label="文件名" rules={[{ required: true }]}>
            <Input placeholder="如 game-assets.zip" />
          </Form.Item>
          {locationFormItems}
        </Form>
      </Modal>

      <Modal
        open={!!locFor}
        title={locFor?.location ? "编辑分发渠道" : "新增分发渠道"}
        okText="保存"
        onCancel={() => setLocFor(null)}
        onOk={async () => {
          if (!locFor) return;
          const v = await locForm.validateFields();
          const body = {
            provider: v.provider,
            url: v.url,
            access_code: v.access_code || undefined,
            size_bytes: v.size_bytes || undefined,
            sha256: v.sha256 || undefined,
            expires_at: v.expires_at || undefined,
            is_preferred: !!v.is_preferred,
            status: v.status || "active",
            last_checked_at: v.last_checked_at || undefined,
            note: v.note || undefined,
          };
          try {
            if (locFor.location) {
              await api.updateArtifactLocation(locFor.location.id, body);
            } else {
              await api.addArtifactLocation(locFor.artifact.id, body);
            }
            setLocFor(null);
            locForm.resetFields();
            message.success("已保存");
            onChanged();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        <Form form={locForm} layout="vertical">
          {locationFormItems}
        </Form>
      </Modal>

      <Modal
        open={open}
        title="新建版本"
        okText="创建"
        onCancel={() => setOpen(false)}
        onOk={async () => {
          const v = await form.validateFields();
          try {
            await api.createRelease(p.id, {
              version: v.version,
              channel: v.channel,
              toolchain: {
                xcode: v.xcode || "",
                swift: v.swift || "",
                other: v.other || "",
              },
              build_status: v.build_status,
              runtime_status: v.runtime_status,
              tag_slugs: v.tag_slugs,
              notes_md: v.notes_md,
              upstream_version: v.upstream_version || "",
              upstream_commit_sha: v.upstream_commit_sha || "",
              upstream_spdx: v.upstream_spdx || "",
              redistribution_status: v.redistribution_status,
              redistribution_basis: v.redistribution_basis || "",
              third_party_note: v.third_party_note || "",
              modification_note: v.modification_note || "",
            });
            setOpen(false);
            form.resetFields();
            onChanged();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ channel: "stable", build_status: "unknown", runtime_status: "unknown" }}
        >
          <Form.Item name="version" label="版本号" rules={[{ required: true }]}>
            <Input placeholder="1.0.0" />
          </Form.Item>
          <Space wrap>
            <Form.Item name="channel" label="通道">
              <Select options={[{ value: "stable" }, { value: "beta" }]} style={{ width: 110 }} />
            </Form.Item>
            <Form.Item name="build_status" label="申报构建">
              <Select
                style={{ width: 130 }}
                options={["unknown", "passing", "failing", "partial"].map((v) => ({ value: v, label: v }))}
              />
            </Form.Item>
            <Form.Item name="runtime_status" label="申报运行">
              <Select
                style={{ width: 130 }}
                options={["unknown", "running", "not_running", "partial"].map((v) => ({ value: v, label: v }))}
              />
            </Form.Item>
          </Space>
          <Space wrap>
            <Form.Item name="xcode" label="Xcode">
              <Input style={{ width: 110 }} placeholder="26.1" />
            </Form.Item>
            <Form.Item name="swift" label="Swift">
              <Input style={{ width: 110 }} placeholder="6.2" />
            </Form.Item>
            <Form.Item name="other" label="其他环境">
              <Input style={{ width: 160 }} placeholder="macOS 15.5" />
            </Form.Item>
          </Space>
          <Form.Item name="tag_slugs" label="技术标签（至少 1 平台 + 1 语言）">
            <Select
              mode="multiple"
              showSearch
              optionFilterProp="label"
              options={tags.map((t) => ({ value: t.slug, label: `${t.name} (${t.kind})` }))}
            />
          </Form.Item>
          <Form.Item name="notes_md" label="版本说明">
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item name="upstream_version" label="上游版本（第三方整理项目填，原创留空）">
            <Input placeholder="如 upstream v2.3.1 或 commit 日期" />
          </Form.Item>
          <Form.Item name="upstream_commit_sha" label="上游 commit SHA">
            <Input placeholder="40 位 commit hash，可核对基线" />
          </Form.Item>
          <Form.Item name="upstream_spdx" label="本版本上游许可证 SPDX">
            <Input placeholder="MIT / GPL-3.0-or-later；未知留空" />
          </Form.Item>
          <Form.Item name="redistribution_status" label="再分发状态（prohibited/unknown 的版本不能挂源码 Offer）">
            <Select
              options={[
                { value: "allowed", label: "allowed · 允许再分发" },
                { value: "restricted", label: "restricted · 有条件（须填授权依据）" },
                { value: "prohibited", label: "prohibited · 禁止再分发" },
                { value: "unknown", label: "unknown · 未确认" },
              ]}
            />
          </Form.Item>
          <Form.Item name="redistribution_basis" label="授权依据（restricted 必填）">
            <Input placeholder="上游许可证条款 / 原作者书面授权" />
          </Form.Item>
          <Form.Item name="modification_note" label="平台修复与迁移说明">
            <Input.TextArea rows={2} placeholder="如：64 位指针宽度修复、废弃 API 替换清单。" />
          </Form.Item>
          <Form.Item name="third_party_note" label="第三方素材 / SDK 限制说明">
            <Input.TextArea rows={2} placeholder="源码许可证不覆盖的素材、音乐、字体在此逐项说明。" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={!!editing}
        title={`编辑版本 · ${editing?.version ?? ""}`}
        okText="保存"
        onCancel={() => setEditing(null)}
        onOk={async () => {
          if (!editing) return;
          const v = await editForm.validateFields();
          try {
            await api.updateRelease(editing.id, {
              version: v.version,
              channel: v.channel,
              toolchain: {
                xcode: v.xcode || "",
                swift: v.swift || "",
                other: v.other || "",
              },
              build_status: v.build_status,
              runtime_status: v.runtime_status,
              tag_slugs: v.tag_slugs ?? [],
              notes_md: v.notes_md ?? "",
              upstream_version: v.upstream_version || "",
              upstream_commit_sha: v.upstream_commit_sha || "",
              upstream_spdx: v.upstream_spdx || "",
              redistribution_status: v.redistribution_status,
              redistribution_basis: v.redistribution_basis || "",
              third_party_note: v.third_party_note || "",
              modification_note: v.modification_note || "",
            });
            message.success("版本已更新");
            setEditing(null);
            onChanged();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        {editing ? (
          <Form
            key={editing.id}
            form={editForm}
            layout="vertical"
            initialValues={{
              version: editing.version,
              channel: editing.channel,
              build_status: editing.build_status,
              runtime_status: editing.runtime_status,
              xcode: editing.toolchain?.xcode ?? "",
              swift: editing.toolchain?.swift ?? "",
              other: editing.toolchain?.other ?? "",
              tag_slugs: editing.tag_slugs,
              notes_md: editing.notes_md,
              upstream_version: editing.upstream_version ?? "",
              upstream_commit_sha: editing.upstream_commit_sha ?? "",
              upstream_spdx: editing.upstream_spdx ?? "",
              redistribution_status: editing.redistribution_status ?? "unknown",
              redistribution_basis: editing.redistribution_basis ?? "",
              third_party_note: editing.third_party_note ?? "",
              modification_note: editing.modification_note ?? "",
            }}
          >
            <Form.Item name="version" label="版本号" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Space wrap>
              <Form.Item name="channel" label="通道">
                <Select options={[{ value: "stable" }, { value: "beta" }]} style={{ width: 110 }} />
              </Form.Item>
              <Form.Item name="build_status" label="申报构建">
                <Select
                  style={{ width: 130 }}
                  options={["unknown", "passing", "failing", "partial"].map((v) => ({ value: v, label: v }))}
                />
              </Form.Item>
              <Form.Item name="runtime_status" label="申报运行">
                <Select
                  style={{ width: 130 }}
                  options={["unknown", "running", "not_running", "partial"].map((v) => ({ value: v, label: v }))}
                />
              </Form.Item>
            </Space>
            <Space wrap>
              <Form.Item name="xcode" label="Xcode">
                <Input style={{ width: 110 }} />
              </Form.Item>
              <Form.Item name="swift" label="Swift">
                <Input style={{ width: 110 }} />
              </Form.Item>
              <Form.Item name="other" label="其他环境">
                <Input style={{ width: 160 }} />
              </Form.Item>
            </Space>
            <Form.Item name="tag_slugs" label="技术标签">
              <Select
                mode="multiple"
                options={tags.map((t) => ({ value: t.slug, label: `${t.name} (${t.kind})` }))}
              />
            </Form.Item>
            <Form.Item name="notes_md" label="版本说明">
              <Input.TextArea rows={3} />
            </Form.Item>
            <Form.Item name="upstream_version" label="上游版本（第三方整理项目填，原创留空）">
              <Input placeholder="如 upstream v2.3.1 或 commit 日期" />
            </Form.Item>
            <Form.Item name="upstream_commit_sha" label="上游 commit SHA">
              <Input placeholder="40 位 commit hash，可核对基线" />
            </Form.Item>
            <Form.Item name="upstream_spdx" label="本版本上游许可证 SPDX">
              <Input placeholder="MIT / GPL-3.0-or-later；未知留空" />
            </Form.Item>
            <Form.Item name="redistribution_status" label="再分发状态（prohibited/unknown 的版本不能挂源码 Offer）">
              <Select
                options={[
                  { value: "allowed", label: "allowed · 允许再分发" },
                  { value: "restricted", label: "restricted · 有条件（须填授权依据）" },
                  { value: "prohibited", label: "prohibited · 禁止再分发" },
                  { value: "unknown", label: "unknown · 未确认" },
                ]}
              />
            </Form.Item>
            <Form.Item name="redistribution_basis" label="授权依据（restricted 必填）">
              <Input placeholder="上游许可证条款 / 原作者书面授权" />
            </Form.Item>
            <Form.Item name="modification_note" label="平台修复与迁移说明">
              <Input.TextArea rows={2} placeholder="如：64 位指针宽度修复、废弃 API 替换清单。" />
            </Form.Item>
            <Form.Item name="third_party_note" label="第三方素材 / SDK 限制说明">
              <Input.TextArea rows={2} placeholder="源码许可证不覆盖的素材、音乐、字体在此逐项说明。" />
            </Form.Item>
          </Form>
        ) : null}
      </Modal>
    </Card>
  );
}

function OwnershipStep({ p, onSaved, onDirty }: { p: AdminProject; onSaved: () => void; onDirty: () => void }) {
  const defaultTr = p.translations?.find((t) => t.locale === p.default_locale);
  return (
    <Card size="small" title="权属与依赖声明">
      <Form
        key={p.updated_at}
        layout="vertical"
        onValuesChange={onDirty}
        initialValues={{
          source_origin_note: p.source_origin_note ?? "",
          license_note: p.license_note ?? "",
          original_author: p.original_author ?? "",
          upstream_repo_url: p.upstream_repo_url ?? "",
          upstream_spdx: p.upstream_spdx ?? "",
          curation_note: defaultTr?.curation_note ?? "",
        }}
        onFinish={async (v) => {
          try {
            await api.patchProject(p.id, {
              source_origin_note: v.source_origin_note,
              license_note: v.license_note,
              original_author: v.original_author,
              upstream_repo_url: v.upstream_repo_url,
              upstream_spdx: v.upstream_spdx,
              translations: [
                {
                  locale: p.default_locale,
                  title: defaultTr?.title ?? p.title,
                  curation_note: v.curation_note,
                },
              ],
            });
            message.success("已保存");
            onSaved();
          } catch (e) {
            message.error(err(e));
          }
        }}
      >
        <Alert
          type="warning"
          showIcon
          message="委托开发 / 已获授权 / 开源衍生 / 代理销售 必须填写来源"
          description="开源衍生需写上游仓库与 SPDX 许可证；GPL/AGPL 需提示传染性。平台身份是整理者/修复者，不得把平台填成原始作者。"
          style={{ marginBottom: 12 }}
        />
        <Form.Item name="source_origin_note" label="权属来源说明">
          <Input.TextArea rows={3} placeholder="如：基于 github.com/x/y（MIT）二次开发" />
        </Form.Item>
        <Form.Item name="original_author" label="原始作者（第三方整理项目必填）">
          <Input placeholder="上游项目的作者或团队名" />
        </Form.Item>
        <Form.Item name="upstream_repo_url" label="上游仓库地址（开源衍生必填）">
          <Input placeholder="https://github.com/owner/repo" />
        </Form.Item>
        <Form.Item name="upstream_spdx" label="原始许可证 SPDX（未知请留空并在说明中如实标注）">
          <Input placeholder="MIT / GPL-3.0-or-later / Apache-2.0" />
        </Form.Item>
        <Form.Item name="curation_note" label="平台整理说明（整理者身份与贡献）">
          <Input.TextArea rows={3} placeholder="如：由 objc.com 完成 64 位移植与构建修复；原作者信息见上。" />
        </Form.Item>
        <Form.Item name="license_note" label="第三方依赖 / 商业素材说明">
          <Input.TextArea rows={3} />
        </Form.Item>
        <Button type="primary" htmlType="submit">
          保存
        </Button>
      </Form>
    </Card>
  );
}

function PublishStep({
  p,
  media,
  releases,
  offers,
  check,
  onCheck,
  onPublish,
  busy,
}: {
  p: AdminProject;
  media: Media[];
  releases: Release[];
  offers: Offer[];
  check: CheckResult | null;
  onCheck: () => void;
  onPublish: () => void;
  busy: boolean;
}) {
  const live = media.filter((m) => m.purpose === "live");
  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <Card size="small" title="预览（发布后 Web 端渲染此内容）">
        <Typography.Title level={5} style={{ marginTop: 0 }}>
          {p.title}
        </Typography.Title>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
          <Tag>{p.maturity}</Tag>
          <Tag>{p.maintenance_status}</Tag>
          <Tag>{p.source_origin}</Tag>
          {p.forms?.map((f) => <Tag key={f}>{f}</Tag>)}
        </div>
        {live.length > 0 ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {live.slice(0, 3).map((m) =>
              m.url ? <img key={m.id} src={m.url} style={{ width: 160, height: 100, objectFit: "cover" }} /> : null,
            )}
          </div>
        ) : (
          <Alert type="warning" showIcon message="没有 live 截图，Web 首屏会显示空状态" />
        )}
        <Divider style={{ margin: "12px 0" }} />
        <Descriptions size="small" column={2}>
          <Descriptions.Item label="版本">
            {releases.filter((r) => r.status === "published").map((r) => r.version).join(", ") || "无已发布版本"}
          </Descriptions.Item>
          <Descriptions.Item label="获取方式">
            {offers.map((o) => `${o.code}(${o.access_policy})`).join(" / ") || "仅展示"}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card
        size="small"
        title="发布检查"
        extra={
          <Space>
            <Button onClick={onCheck} loading={busy}>
              检查
            </Button>
            <Button type="primary" onClick={onPublish} loading={busy}>
              发布
            </Button>
          </Space>
        }
      >
        {check ? (
          <>
            <Space style={{ marginBottom: 8 }}>
              <Tag color="red">阻断 {check.block_count}</Tag>
              <Tag color="orange">警告 {check.warn_count}</Tag>
            </Space>
            <Table
              size="small"
              pagination={false}
              rowKey={(r) => `${r.code}-${r.field ?? ""}`}
              dataSource={check.violations}
              locale={{ emptyText: "全部通过" }}
              columns={[
                { title: "规则", dataIndex: "code", width: 90 },
                {
                  title: "级别",
                  dataIndex: "severity",
                  width: 70,
                  render: (v) => <Tag color={v === "block" ? "red" : "orange"}>{v}</Tag>,
                },
                { title: "说明", dataIndex: "message" },
                { title: "建议", dataIndex: "hint" },
              ]}
            />
          </>
        ) : (
          <Typography.Text type="secondary">点击「检查」运行全部 PS 规则（服务端权威）</Typography.Text>
        )}
      </Card>
    </Space>
  );
}

function EditorHeader({
  p,
  media,
  releases,
  offers,
  check,
  busy,
  dirty,
  onCheck,
  onPublish,
  onSalesStatus,
  onDelist,
  onBlock,
  onJump,
  onPreview,
}: {
  p: AdminProject;
  media: Media[];
  releases: Release[];
  offers: Offer[];
  check: CheckResult | null;
  busy: boolean;
  dirty: boolean;
  onCheck: () => void;
  onPublish: () => void;
  onSalesStatus: (status: string) => void;
  onDelist: () => void;
  onBlock: () => void;
  onJump: (n: number) => void;
  onPreview: () => void;
}) {
  const zh = p.translations?.find((t) => t.locale === (p.default_locale ?? "zh-Hans"));
  const sourceOffers = offers.filter((o) => o.delivery_type === "source" || o.delivery_type === "binary");

  const items = [
    {
      label: "基本信息",
      step: 0,
      done: !!p.title && (p.forms?.length ?? 0) > 0 && (p.tag_slugs?.length ?? 0) >= 2,
    },
    {
      label: "内容",
      step: 1,
      done: !!(zh?.description_md && zh?.what_works_md && zh?.known_issues_md),
    },
    { label: "媒体", step: 3, done: media.length > 0 },
    { label: "版本", step: 5, done: releases.some((r) => r.status === "published") },
    { label: "获取方式", step: 4, done: offers.length > 0 },
    {
      label: "交付清单",
      step: 4,
      done: sourceOffers.length > 0 && sourceOffers.every((o) => o.artifact_ids.length > 0),
    },
    {
      label: "权属",
      step: 7,
      done: p.source_origin === "self_authored" ? true : !!p.source_origin_note,
    },
  ];
  const doneCount = items.filter((i) => i.done).length;

  return (
    <div
      style={{
        border: "1px solid #e6e3dc",
        background: "#fff",
        padding: "10px 12px",
        marginBottom: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <Typography.Text strong style={{ fontSize: 15 }}>
          {p.title}
        </Typography.Text>
        <Tag
          color={p.status === "published" ? "green" : p.status === "delisted" ? "orange" : undefined}
          style={{ marginInlineEnd: 0 }}
        >
          {p.status}
        </Tag>
        <code style={{ fontSize: 11, color: "#8b8579" }}>{p.slug}</code>
        {p.has_draft ? <Tag color="blue">有未发布修改</Tag> : null}
        {dirty ? <Tag color="gold">未保存</Tag> : null}
        <Select
          size="small"
          value={p.sales_status}
          style={{ width: 108 }}
          onChange={onSalesStatus}
          options={[
            { value: "not_for_sale", label: "未开售" },
            { value: "on_sale", label: "销售中" },
            { value: "suspended", label: "已停售" },
          ]}
        />
        <span style={{ marginLeft: "auto", fontSize: 11, color: "#8b8579" }}>
          完成 {doneCount}/{items.length}
        </span>
        <Button size="small" onClick={onPreview} loading={busy}>
          预览
        </Button>
        <Button size="small" onClick={onCheck} loading={busy}>
          检查
        </Button>
        {p.status !== "published" || p.has_draft ? (
          <Button size="small" type="primary" onClick={onPublish} loading={busy}>
            {p.status === "delisted" ? "重新上架" : p.has_draft ? "发布修改" : "发布"}
          </Button>
        ) : (
          <Button size="small" danger onClick={onDelist} loading={busy}>
            下架
          </Button>
        )}
        <Button size="small" danger={!p.download_blocked} onClick={onBlock} loading={busy}>
          {p.download_blocked ? "恢复下载" : "禁止下载"}
        </Button>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
        {items.map((i) => (
          <button
            key={i.label}
            onClick={() => onJump(i.step)}
            style={{
              cursor: "pointer",
              fontSize: 11,
              lineHeight: "18px",
              padding: "0 6px",
              border: `1px solid ${i.done ? "#c0dd97" : "#dcd8cf"}`,
              background: i.done ? "#eaf3de" : "#f7f6f3",
              color: i.done ? "#3b6d11" : "#5b564d",
            }}
          >
            {i.done ? "✓" : "○"} {i.label}
          </button>
        ))}
        {check ? (
          <span style={{ marginLeft: "auto", fontSize: 11 }}>
            <Tag color={check.block_count ? "red" : "green"}>{check.block_count} 阻断</Tag>
            <Tag color={check.warn_count ? "orange" : "default"}>{check.warn_count} 警告</Tag>
          </span>
        ) : null}
      </div>

    </div>
  );
}
