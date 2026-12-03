import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Layout,
  Menu,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import { ApiError, api, type AdminProjectSummary, type AdminUser } from "./api";
import { Editor } from "./Editor";
import { authCopy } from "./auth-copy";

const { Header, Sider, Content } = Layout;

// 备案号为法定标识，中英文一致；链接工信部备案系统
const ICP_LICENSE = "京ICP备19030687号-2";
const ICP_URL = "https://beian.miit.gov.cn/";

function IcpFooter() {
  return (
    <footer
      style={{
        padding: "10px 20px",
        borderTop: "1px solid #e6e3dc",
        fontSize: 11,
        color: "#8b8579",
        textAlign: "center",
      }}
    >
      <a href={ICP_URL} target="_blank" rel="noopener noreferrer" style={{ color: "inherit" }}>
        {ICP_LICENSE}
      </a>
    </footer>
  );
}

type Session = AdminUser;

const FORM_OPTIONS = [
  { value: "gui_app", label: "GUI 应用" },
  { value: "game", label: "游戏" },
  { value: "cli", label: "命令行" },
  { value: "server", label: "服务端" },
  { value: "library", label: "组件/框架" },
  { value: "template", label: "模板/示例" },
  { value: "historical", label: "历史项目" },
  { value: "unfinished", label: "未完成" },
];

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [booting, setBooting] = useState(true);
  const [projectId, setProjectId] = useState<string | null>(null);

  // 刷新后先恢复会话：cookie 还有效就不该把人踢回登录页
  useEffect(() => {
    api
      .me()
      .then(setSession)
      .catch(() => setSession(null))
      .finally(() => setBooting(false));
  }, []);

  async function logOut() {
    setLoggingOut(true);
    try {
      await api.logout();
      setProjectId(null);
      setSession(null);
    } catch {
      message.error(authCopy.logoutFailed);
    } finally {
      setLoggingOut(false);
    }
  }

  if (booting) return <div style={{ padding: 40, color: "#8b8579" }}>...</div>;
  if (!session) return <Login onLogin={setSession} />;

  return (
    <Layout style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <Header
        style={{
          background: "#fff",
          borderBottom: "1px solid #e6e3dc",
          display: "flex",
          alignItems: "center",
          gap: 16,
        }}
      >
        <Typography.Text strong style={{ letterSpacing: -0.2 }}>
          objc<span style={{ color: "#8b8579" }}>.com</span> Admin
        </Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {session.display_name} · {session.role}
        </Typography.Text>
        <Button onClick={logOut} loading={loggingOut} style={{ marginInlineStart: "auto" }}>
          {authCopy.logout}
        </Button>
      </Header>
      <Layout>
        <Sider width={180} theme="light" style={{ borderRight: "1px solid #e6e3dc" }}>
          <Menu
            mode="inline"
            selectedKeys={["projects"]}
            items={[
              { key: "projects", label: "项目管理" },
              { key: "taxonomy", label: "分类与标签（P1）", disabled: true },
              { key: "audit", label: "审计日志（P1）", disabled: true },
            ]}
          />
        </Sider>
        <Content style={{ padding: 20 }}>
          {projectId ? (
            <Editor projectId={projectId} onBack={() => setProjectId(null)} />
          ) : (
            <ProjectList onOpen={setProjectId} />
          )}
        </Content>
      </Layout>
      <IcpFooter />
    </Layout>
  );
}

function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: "#f7f6f3" }}>
      <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
      <Card style={{ width: 360 }} title="objc Admin">
        <Form
          layout="vertical"
          initialValues={{ email: "admin@objc.local" }}
          onFinish={async (v) => {
            setLoading(true);
            setErr(null);
            try {
              onLogin(await api.login(v.email, v.password));
            } catch (e) {
              setErr(e instanceof ApiError ? e.message : "登录失败");
            } finally {
              setLoading(false);
            }
          }}
        >
          <Form.Item name="email" label="邮箱" rules={[{ required: true }]}>
            <Input autoComplete="username" />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true }]}>
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          {err ? <Alert type="error" message={err} style={{ marginBottom: 12 }} /> : null}
          <Button type="primary" htmlType="submit" block loading={loading}>
            登录
          </Button>
        </Form>
        <Typography.Paragraph type="secondary" style={{ fontSize: 11, marginTop: 12, marginBottom: 0 }}>
          默认账号仅用于本地开发；生产环境必须通过环境变量设置强密码并停用默认值。
        </Typography.Paragraph>
      </Card>
      </div>
      <IcpFooter />
    </div>
  );
}

function ProjectList({ onOpen }: { onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<AdminProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      setRows(await api.listProjects());
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "读取失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Space style={{ justifyContent: "space-between", width: "100%" }}>
        <Typography.Title level={5} style={{ margin: 0 }}>
          项目
        </Typography.Title>
        <Button type="primary" onClick={() => setOpen(true)}>
          新建项目
        </Button>
      </Space>

      <Table
        rowKey="id"
        size="small"
        loading={loading}
        dataSource={rows}
        onRow={(r) => ({ onClick: () => onOpen(r.id), style: { cursor: "pointer" } })}
        columns={[
          { title: "标题", dataIndex: "title" },
          { title: "slug", dataIndex: "slug", render: (v) => <code>{v}</code> },
          {
            title: "状态",
            dataIndex: "status",
            render: (v) => <Tag color={v === "published" ? "green" : undefined}>{v}</Tag>,
          },
          { title: "完成度", dataIndex: "maturity" },
          { title: "维护", dataIndex: "maintenance_status" },
          {
            title: "更新时间",
            dataIndex: "updated_at",
            render: (v) => String(v).slice(0, 16).replace("T", " "),
          },
        ]}
        locale={{ emptyText: <Empty description="还没有项目" /> }}
      />

      <Modal
        open={open}
        title="新建项目"
        okText="创建"
        onCancel={() => setOpen(false)}
        onOk={async () => {
          const v = await form.validateFields();
          try {
            const p = await api.createProject({
              slug: v.slug,
              title: v.title,
              default_locale: "zh-Hans",
              forms: v.forms ?? [],
            });
            setOpen(false);
            form.resetFields();
            await load();
            onOpen(p.id);
          } catch (e) {
            message.error(e instanceof ApiError ? e.message : "创建失败");
          }
        }}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="title" label="标题" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item
            name="slug"
            label="slug（发布后不可变更）"
            rules={[
              { required: true, pattern: /^[a-z0-9][a-z0-9-]{1,62}$/, message: "小写字母、数字、连字符" },
            ]}
          >
            <Input placeholder="fantasy-rpg" />
          </Form.Item>
          <Form.Item name="forms" label="项目形态（决定资料要求）">
            <Select mode="multiple" options={FORM_OPTIONS} />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
