import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  ChevronDown,
  Folder,
  History,
  LoaderCircle,
  MessageSquare,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Square,
  SquareTerminal,
  Terminal,
} from "lucide-react";
import ModelMarkdown from "@/components/model-markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { Choice, workspaceChoices } from "@/components/common";
import { api } from "@/lib/api";
import { cn, formatDate } from "@/lib/utils";

const approvalMethods = [
  "item/commandExecution/requestApproval",
  "item/fileChange/requestApproval",
];
const modelDefault = "deck:inherit";

function responseTemplate({ method, params = {} }) {
  switch (method) {
    case "item/tool/requestUserInput":
      return {
        answers: Object.fromEntries(
          (params.questions || []).map(({ id }) => [id, { answers: [""] }]),
        ),
      };
    case "item/permissions/requestApproval":
      return { permissions: {}, scope: "turn" };
    case "mcpServer/elicitation/request":
      return { action: "decline", content: null };
    case "execCommandApproval":
    case "applyPatchApproval":
      return { decision: "denied" };
    default:
      return {};
  }
}

function Approval({ request, respond }) {
  const [response, setResponse] = useState(() =>
    JSON.stringify(responseTemplate(request), null, 2),
  );
  return (
    <div className="approval">
      <strong>等待确认</strong>
      <code>{request.method}</code>
      <pre>{JSON.stringify(request.params, null, 2)}</pre>
      {approvalMethods.includes(request.method) ? (
        <div className="actions">
          <Button
            size="sm"
            onClick={() => respond(() => ({ decision: "accept" }))}
          >
            允许本次
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => respond(() => ({ decision: "decline" }))}
          >
            拒绝
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => respond(() => ({ decision: "cancel" }))}
          >
            取消
          </Button>
        </div>
      ) : (
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            respond(() => JSON.parse(response));
          }}
        >
          <Textarea
            aria-label="审批响应 JSON"
            className="font-mono"
            spellCheck={false}
            value={response}
            onChange={(event) => setResponse(event.target.value)}
          />
          <Button size="sm" className="self-start" type="submit">
            发送响应
          </Button>
        </form>
      )}
    </div>
  );
}

const ChatMessage = memo(function ChatMessage({ message }) {
  if (message.role === "tool") {
    return (
      <details className="tool-message">
        <summary>
          <Terminal size={14} />
          {message.title}
        </summary>
        <pre>{message.text}</pre>
      </details>
    );
  }
  return (
    <article className={`message message-${message.role}`}>
      {message.role === "assistant" && (
        <span className="message-avatar">
          <Terminal size={15} />
        </span>
      )}
      <div className="message-content">
        {message.role === "assistant" ? (
          <>
            {message.title && <p className="text-sm text-muted-foreground">{message.title}</p>}
            <ModelMarkdown>{message.text}</ModelMarkdown>
          </>
        ) : (
          <div className="message-text">{message.text}</div>
        )}
      </div>
    </article>
  );
});

function ThreadList({ chat, state, run, start, open, onToggle, listRef }) {
  const locked = state.busy || state.pending;
  return (
    <aside
      id="chat-thread-sidebar"
      ref={listRef}
      tabIndex={-1}
      aria-labelledby="chat-thread-heading"
      className={cn("thread-sidebar", open && "threads-open")}
    >
      <div className="thread-heading">
        <h2 id="chat-thread-heading">会话列表</h2>
        <Button size="sm" variant="outline" disabled={locked} onClick={start}>
          <Plus />
          新会话
        </Button>
      </div>
      <div className="thread-content">
        <div className="thread-controls">
          <div className="segmented" aria-label="会话列表">
            <button
              type="button"
              aria-pressed={!state.showArchived}
              disabled={state.pending || state.connection !== "ready"}
              onClick={() => run(() => chat.refreshThreads(false))}
            >
              最近
            </button>
            <button
              type="button"
              aria-pressed={state.showArchived}
              disabled={state.pending || state.connection !== "ready"}
              onClick={() => run(() => chat.refreshThreads(true))}
            >
              已归档
            </button>
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="刷新会话列表"
            title="刷新会话列表"
            disabled={
              state.connection !== "ready" ||
              state.pending ||
              state.loadingThreads
            }
            onClick={() => run(() => chat.refreshThreads())}
          >
            <RefreshCw />
          </Button>
        </div>
        <div className="thread-list" aria-busy={state.loadingThreads}>
          {state.threads.length === 0 && (
            <p className="thread-empty">
              {state.loadingThreads
                ? "加载中…"
                : state.connection !== "ready"
                  ? "连接后查看会话"
                  : state.showArchived
                    ? "暂无已归档会话"
                    : "暂无会话"}
            </p>
          )}
          {state.threads.map((thread) => {
            const name = thread.name || thread.preview || thread.id;
            return (
              <div
                className={cn(
                  "thread-row",
                  thread.id === state.threadId && "thread-active",
                )}
                key={thread.id}
              >
                {state.showArchived ? (
                  <span className="thread-title" title={name}>
                    <Archive size={14} />
                    <span>{name}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="thread-title"
                    disabled={locked}
                    title={name}
                    onClick={() =>
                      run(async () => {
                        await chat.resume(thread.id);
                        onToggle(false);
                      })
                    }
                  >
                    <MessageSquare size={14} />
                    <span>{name}</span>
                  </button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      disabled={locked}
                      aria-label={`会话操作：${name}`}
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() =>
                        run(() => chat.archive(thread.id, !state.showArchived))
                      }
                    >
                      {state.showArchived ? (
                        <>
                          <ArchiveRestore />
                          恢复会话
                        </>
                      ) : (
                        <>
                          <Archive />
                          归档会话
                        </>
                      )}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

function NativeProtocol({ chat, events, ready }) {
  const [request, setRequest] = useState(
    JSON.stringify({ method: "model/list", params: {} }, null, 2),
  );
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!ready || pending) return;
    setPending(true);
    setResult(null);
    try {
      const { method, params } = JSON.parse(request);
      const response = await chat.rpc(method, params);
      setResult({ text: JSON.stringify(response ?? null, null, 2) });
    } catch (error) {
      setResult({ text: error.message, error: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="rpc-panel">
      <summary className="rpc-summary">
        <span className="rpc-icon">
          <SquareTerminal size={17} aria-hidden="true" />
        </span>
        <span>原生协议</span>
        <ChevronDown className="rpc-chevron" size={17} aria-hidden="true" />
      </summary>
      <div className="rpc-body">
        <form className="rpc-grid" onSubmit={submit}>
          <div className="rpc-pane">
            <div className="rpc-pane-header">
              <label htmlFor="native-rpc-request">请求</label>
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={!ready || pending}
              >
                {pending && <LoaderCircle className="animate-spin" />}
                发送请求
              </Button>
            </div>
            <Textarea
              id="native-rpc-request"
              className="rpc-code"
              aria-label="JSON-RPC 请求"
              spellCheck={false}
              value={request}
              onChange={(event) => setRequest(event.target.value)}
            />
          </div>
          <div className="rpc-pane">
            <div className="rpc-pane-header">
              <h2>响应</h2>
            </div>
            <pre
              aria-live="polite"
              className={cn(
                "rpc-code rpc-response",
                !result && "rpc-placeholder",
                result?.error && "rpc-error",
              )}
            >
              {result?.text ?? (pending ? "等待响应…" : "暂无响应")}
            </pre>
          </div>
        </form>
        <details className="rpc-events">
          <summary>
            <span>最近事件</span>
            <span className="rpc-event-count">{events.length}</span>
            <ChevronDown className="rpc-chevron" size={15} aria-hidden="true" />
          </summary>
          <pre className={cn("rpc-code", !events.length && "rpc-placeholder")}>
            {events.length
              ? events.map((event) => JSON.stringify(event)).join("\n")
              : "暂无事件"}
          </pre>
        </details>
      </div>
    </details>
  );
}

export function ChatPage({ chat, state, workspaces, run }) {
  const [draft, setDraft] = useState("");
  const [threadsOpen, setThreadsOpen] = useState(false);
  const prompt = useRef(null);
  const scroller = useRef(null);
  const threadList = useRef(null);
  const historyToggle = useRef(null);
  const lastThread = useRef();
  const follow = useRef(true);
  const ready = state.connection === "ready";
  const connecting = state.connection === "connecting";
  const empty =
    !state.messages.length && !state.jobMessages.length && !state.approvals.length && !state.busy && !state.readOnly;
  const activeThread = state.threads.find(({ id }) => id === state.threadId);
  const threadTitle =
    activeThread?.name ||
    activeThread?.preview ||
    (state.threadId ? "当前会话" : "新会话");
  const modelOptions = [
    { value: modelDefault, label: "沿用会话设置" },
    ...(state.models || []),
  ];

  useEffect(() => {
    if (state.workspaceId && chat.getSnapshot().connection === "idle")
      run(() => chat.connect());
  }, [chat, run, state.workspaceId]);

  useEffect(() => {
    const { threadId, workspaceId } = state;
    if (!ready || !threadId) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ workspaceId, threadId });
    run(async () => {
      try {
        const messages = await api(`/jobs/messages?${query}`, "GET", undefined, controller.signal);
        if (!controller.signal.aborted) chat.addJobMessages(threadId, messages);
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      }
    });
    return () => controller.abort();
  }, [chat, ready, run, state.threadId, state.workspaceId]);

  useLayoutEffect(() => {
    const key = `${state.workspaceId}:${state.threadId}`;
    if (key !== lastThread.current || follow.current)
      scroller.current.scrollTop = scroller.current.scrollHeight;
    lastThread.current = key;
  }, [
    state.messages,
    state.jobMessages,
    state.approvals,
    state.busy,
    state.workspaceId,
    state.threadId,
  ]);

  useLayoutEffect(() => {
    if (threadsOpen) threadList.current?.focus({ preventScroll: true });
  }, [threadsOpen]);

  function start() {
    run(async () => {
      await chat.newThread();
      setThreadsOpen(false);
      prompt.current?.focus();
    });
  }

  function submit(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !ready || state.busy || state.pending || state.readOnly) return;
    setDraft("");
    follow.current = true;
    run(async () => {
      try {
        await chat.send(text);
      } catch (error) {
        setDraft((value) => value || text);
        throw error;
      }
    });
  }

  return (
    <div className="chat-page">
      <div className="chat-toolbar">
        <div className="workspace-select">
          <Folder size={16} aria-hidden="true" />
          <Choice
            label="选择工作目录"
            placeholder="选择工作目录"
            value={state.workspaceId}
            options={workspaceChoices(workspaces)}
            disabled={workspaces.length === 0}
            onValueChange={(id) => {
              if (
                id !== state.workspaceId &&
                ((!state.busy && !state.pending) ||
                  window.confirm("切换目录会断开当前连接，确定继续？"))
              ) {
                chat.setWorkspace(
                  workspaces.find((workspace) => workspace.id === id),
                );
              }
            }}
          />
        </div>
        <Badge
          variant="outline"
          className={cn("status-badge", ready && "status-positive")}
        >
          <i aria-hidden="true" />
          {ready ? "已连接" : connecting ? "连接中" : "未连接"}
        </Badge>
        <Button
          variant={ready ? "outline" : "default"}
          disabled={connecting || !state.workspaceId}
          onClick={() =>
            run(() => {
              if (
                (!state.busy && !state.pending) ||
                window.confirm("重新连接会中断当前操作，确定继续？")
              )
                chat.connect();
            })
          }
        >
          {ready && <RefreshCw />}
          {ready ? "重新连接" : "连接 Codex"}
        </Button>
      </div>
      <div
        className="chat-layout"
        onKeyDown={(event) => {
          if (
            threadsOpen &&
            event.key === "Escape" &&
            !event.defaultPrevented
          ) {
            setThreadsOpen(false);
            historyToggle.current?.focus();
          }
        }}
      >
        <ThreadList
          chat={chat}
          state={state}
          run={run}
          start={start}
          open={threadsOpen}
          onToggle={setThreadsOpen}
          listRef={threadList}
        />
        <section
          className={cn("conversation", empty && "conversation-empty")}
          aria-label="聊天内容"
        >
          <div className="conversation-bar">
            <h2 title={threadTitle}>{threadTitle}</h2>
            <Button
              className="mobile-thread-toggle"
              ref={historyToggle}
              aria-controls="chat-thread-sidebar"
              aria-expanded={threadsOpen}
              variant="outline"
              size="sm"
              onClick={() => setThreadsOpen((open) => !open)}
            >
              <History />
              历史
            </Button>
          </div>
          <div
            className="messages"
            ref={scroller}
            aria-live="polite"
            onScroll={(event) => {
              const element = event.currentTarget;
              follow.current =
                element.scrollHeight -
                  element.scrollTop -
                  element.clientHeight <
                80;
            }}
          >
            <div className="transcript">
              {state.readOnly && !state.messages.length && (
                <p className="working">暂无已保存的消息</p>
              )}
              {state.messages.map((message) => (
                <ChatMessage key={message.key} message={message} />
              ))}
              {state.jobMessages.map((message) => (
                <ChatMessage
                  key={message.id}
                  message={{
                    role: "assistant",
                    title: `定时任务 · ${message.name} · ${formatDate(message.finishedAt)}`,
                    text: message.text || "任务已完成，无文本输出。",
                  }}
                />
              ))}
              {state.approvals.map((request) => (
                <Approval
                  key={JSON.stringify(request.id)}
                  request={request}
                  respond={(result) =>
                    run(() => chat.respond(request.id, result()))
                  }
                />
              ))}
              {state.busy && (
                <div className="working" role="status">
                  <LoaderCircle size={16} className="animate-spin" />
                  Codex 正在处理
                </div>
              )}
              {empty && (
                <div className="chat-welcome">
                  <span className="chat-welcome-icon" aria-hidden="true">
                    <MessageSquare size={22} />
                  </span>
                  <p>
                    {ready ? (
                      "发送一条消息开始会话"
                    ) : connecting ? (
                      "正在连接 Codex…"
                    ) : workspaces.length ? (
                      "连接 Codex 后开始会话"
                    ) : (
                      <a href="#workspaces">先添加工作目录</a>
                    )}
                  </p>
                </div>
              )}
            </div>
          </div>
          <form className="composer" onSubmit={submit}>
            {state.readOnly && (
              <div className="composer-actions">
                <p className="text-sm text-muted-foreground" role="status">
                  其他客户端正在占用此会话。当前显示已保存的历史。
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  disabled={!ready || state.pending}
                  onClick={() => run(() => chat.resume(state.threadId))}
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn(state.pending && "animate-spin")}
                  />
                  {state.pending ? "刷新中…" : "刷新会话"}
                </Button>
              </div>
            )}
            <Textarea
              ref={prompt}
              aria-label="消息"
              disabled={state.readOnly}
              placeholder="输入消息…"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }}
            />
            <div className="composer-actions">
              <Choice
                label="选择模型"
                value={state.model || modelDefault}
                options={modelOptions}
                disabled={!state.models?.length || state.busy || state.readOnly}
                onValueChange={(value) =>
                  chat.setModel(value === modelDefault ? "" : value)
                }
              />
              <div className="actions">
                {state.busy && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!state.turnId}
                    onClick={() => run(chat.interrupt)}
                  >
                    <Square />
                    停止
                  </Button>
                )}
                <Button
                  type="submit"
                  title="发送 · Ctrl / ⌘ + Enter"
                  disabled={
                    !ready || state.busy || state.pending || state.readOnly || !draft.trim()
                  }
                >
                  <ArrowUp />
                  发送
                </Button>
              </div>
            </div>
          </form>
        </section>
      </div>
      <NativeProtocol chat={chat} events={state.events} ready={ready} />
    </div>
  );
}
