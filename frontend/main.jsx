import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { setNonce } from "get-nonce";
import {
  CheckCircle2,
  CircleAlert,
  Code2,
  Folder,
  LayoutGrid,
  LoaderCircle,
  LogOut,
  Menu,
  MessageSquare,
  MessagesSquare,
  Plug,
  Settings,
  Sparkles,
  Terminal,
  Timer,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/common";
import { api } from "@/lib/api";
import { createChat } from "@/lib/chat";
import { styleNonce } from "@/lib/utils";
import { ImPage } from "@/pages/im";
import { JobsPage } from "@/pages/jobs";
import { CodexConfigPage, GeneralPage, McpPage } from "@/pages/settings";
import { SkillsPage } from "@/pages/skills";
import { OverviewPage, WorkspacePage } from "@/pages/workspaces";
import "./style.css";

const ChatPage = lazy(() =>
  import("@/pages/chat").then((module) => ({ default: module.ChatPage })),
);
const nonce = styleNonce();
if (nonce) setNonce(nonce);

const navigation = [
  [
    "工作台",
    [
      ["overview", "概览", LayoutGrid],
      ["chat", "会话", MessageSquare],
      ["workspaces", "工作目录", Folder],
      ["jobs", "定时任务", Timer],
    ],
  ],
  [
    "管理",
    [
      ["skills", "Skills", Sparkles],
      ["mcp", "MCP 服务", Plug],
      ["im", "IM 通信", MessagesSquare],
      ["codex-config", "Codex 配置", Code2],
      ["config", "通用配置", Settings],
    ],
  ],
];
const routes = new Map(
  navigation.flatMap(([, items]) => items.map(([key, label]) => [key, label])),
);
const pageFromHash = () => {
  const page = window.location.hash.slice(1);
  return routes.has(page) ? page : "overview";
};

function Brand() {
  return (
    <span className="brand">
      <span className="brand-symbol">
        <Terminal size={20} strokeWidth={2} />
      </span>
      <span>Codex Deck</span>
    </span>
  );
}

function Navigation({ page, onNavigate }) {
  return (
    <nav className="navigation" aria-label="主导航">
      {navigation.map(([title, items]) => (
        <div key={title} className="nav-group">
          <p className="nav-label">{title}</p>
          {items.map(([key, label, Icon]) => (
            <a
              key={key}
              href={`#${key}`}
              onClick={onNavigate}
              aria-current={page === key ? "page" : undefined}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}

function Login({ authenticate }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setError("");
    setPending(true);
    try {
      await authenticate(form.get("token"));
    } catch (error) {
      setError(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <Brand />
        <h1>登录工作台</h1>
        <form className="form-stack" onSubmit={submit}>
          <Field label="访问令牌" hint="初始令牌可在服务启动日志中查看。">
            <Input
              name="token"
              type="password"
              autoComplete="current-password"
              required
              maxLength={1024}
            />
          </Field>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {pending && <LoaderCircle className="animate-spin" />}登录
          </Button>
        </form>
      </section>
    </main>
  );
}

function AccountMenu({ onLogout, mobile = false }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          className="account-trigger"
          variant="outline"
          size="icon"
          aria-label="账户"
        >
          <UserRound />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={mobile ? "end" : "start"}
        side={mobile ? "bottom" : "top"}
        sideOffset={8}
      >
        <DropdownMenuItem onSelect={onLogout}>
          <LogOut />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Shell({ page, onLogout, children }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const title = routes.get(page);
  return (
    <div className="app-shell">
      <aside className="main-sidebar">
        <a
          className="sidebar-brand"
          href="#overview"
          aria-label="Codex Deck 概览"
        >
          <Brand />
        </a>
        <Navigation page={page} />
        <div className="sidebar-footer">
          <AccountMenu onLogout={onLogout} />
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-location">
            <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="nav-menu-trigger"
                  aria-label="打开导航"
                >
                  <Menu />
                </Button>
              </DialogTrigger>
              <DialogContent
                className="mobile-nav"
                aria-describedby={undefined}
              >
                <DialogTitle className="sr-only">主导航</DialogTitle>
                <a href="#overview" onClick={() => setMobileOpen(false)}>
                  <Brand />
                </a>
                <Navigation
                  page={page}
                  onNavigate={() => setMobileOpen(false)}
                />
              </DialogContent>
            </Dialog>
            <a href="#overview" aria-label="Codex Deck 概览">
              <Brand />
            </a>
          </div>
          <AccountMenu onLogout={onLogout} mobile />
        </header>
        <main
          id="content"
          aria-labelledby="page-title"
          className={`page-content ${page === "chat" ? "page-chat" : ""}`}
        >
          <h1 id="page-title" className="sr-only">{title}</h1>
          <div className="page-transition" key={page}>
            <Suspense
              fallback={
                <div className="data-state" role="status">
                  <LoaderCircle size={18} className="animate-spin" />
                  加载中
                </div>
              }
            >
              {children}
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}

function App() {
  const [page, setPage] = useState(pageFromHash);
  const [initializing, setInitializing] = useState(true);
  const [status, setStatus] = useState(null);
  const [workspaces, setWorkspaces] = useState([]);
  const [notification, setNotification] = useState(null);
  const timer = useRef(null);
  const report = useCallback((message, tone = "success") => {
    if (!message) return;
    clearTimeout(timer.current);
    setNotification({ message, tone });
    timer.current = setTimeout(() => setNotification(null), 5000);
  }, []);
  const [chat] = useState(() => createChat(report));
  const chatState = useSyncExternalStore(chat.subscribe, chat.getSnapshot);
  const run = useCallback(
    async (action) => {
      try {
        return await action();
      } catch (error) {
        report(error.message, "error");
      }
    },
    [report],
  );

  const loadSession = useCallback(
    async (signal) => {
      const [serverStatus, directories] = await Promise.all([
        api("/status", "GET", undefined, signal),
        api("/workspaces", "GET", undefined, signal),
      ]);
      if (signal?.aborted) return;
      setStatus(serverStatus);
      setWorkspaces(directories);
      chat.setWorkspace(directories[0]);
    },
    [chat],
  );

  useEffect(() => {
    const controller = new AbortController();
    const onNavigate = () => setPage(pageFromHash());
    function unauthorized() {
      setStatus(null);
      setWorkspaces([]);
      chat.disconnect(true);
    }
    window.addEventListener("hashchange", onNavigate);
    window.addEventListener("deck:unauthorized", unauthorized);
    loadSession(controller.signal)
      .catch((error) => {
        if (!controller.signal.aborted && error.message !== "请先登录")
          report(error.message, "error");
      })
      .finally(() => {
        if (!controller.signal.aborted) setInitializing(false);
      });
    return () => {
      controller.abort();
      window.removeEventListener("hashchange", onNavigate);
      window.removeEventListener("deck:unauthorized", unauthorized);
      chat.disconnect(true);
      clearTimeout(timer.current);
    };
  }, [chat, loadSession, report]);

  function openChat(workspace) {
    if (
      workspace &&
      workspace.id !== chatState.workspaceId &&
      (chatState.busy || chatState.pending) &&
      !window.confirm("切换目录会断开当前连接，确定继续？")
    )
      return;
    if (workspace) chat.setWorkspace(workspace);
    location.hash = "chat";
  }

  function addWorkspace(workspace) {
    setWorkspaces((current) => [...current, workspace]);
    if (!chat.getSnapshot().workspaceId) chat.setWorkspace(workspace);
    report("工作目录已添加");
  }

  function removeWorkspace(workspace) {
    const remaining = workspaces.filter(({ id }) => id !== workspace.id);
    setWorkspaces(remaining);
    if (chat.getSnapshot().workspaceId === workspace.id)
      chat.setWorkspace(remaining[0]);
    report("工作目录已移除");
  }

  let content;
  if (initializing) {
    content = (
      <main className="login-page">
        <LoaderCircle
          className="animate-spin text-primary"
          role="status"
          aria-label="正在加载"
        />
      </main>
    );
  } else if (!status) {
    content = (
      <Login
        authenticate={async (token) => {
          await api("/session", "POST", { token });
          await loadSession();
        }}
      />
    );
  } else {
    const common = { status, workspaces, report, run };
    const views = {
      overview: (
        <OverviewPage
          workspaces={workspaces}
          openChat={openChat}
          startChat={() =>
            run(async () => {
              if (chatState.busy || chatState.pending)
                throw new Error("请先等待当前操作完成");
              await chat.newThread();
              openChat();
            })
          }
        />
      ),
      chat: (
        <ChatPage
          chat={chat}
          state={chatState}
          workspaces={workspaces}
          run={run}
        />
      ),
      workspaces: (
        <WorkspacePage
          {...common}
          chatState={chatState}
          openChat={openChat}
          onAdd={addWorkspace}
          onRemove={removeWorkspace}
        />
      ),
      skills: <SkillsPage {...common} />,
      mcp: <McpPage {...common} />,
      im: <ImPage {...common} />,
      jobs: <JobsPage {...common} />,
      "codex-config": <CodexConfigPage {...common} />,
      config: <GeneralPage {...common} />,
    };
    content = (
      <Shell
        page={page}
        onLogout={() =>
          run(async () => {
            await api("/session", "DELETE");
            setStatus(null);
            setWorkspaces([]);
            chat.disconnect(true);
          })
        }
      >
        {views[page]}
      </Shell>
    );
  }

  return (
    <>
      {content}
      {notification && (
        <div
          className={`notification notification-${notification.tone}`}
          role={notification.tone === "error" ? "alert" : "status"}
        >
          {notification.tone === "error" ? (
            <CircleAlert size={18} />
          ) : (
            <CheckCircle2 size={18} />
          )}
          <span>{notification.message}</span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="关闭通知"
            onClick={() => setNotification(null)}
          >
            <X />
          </Button>
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
