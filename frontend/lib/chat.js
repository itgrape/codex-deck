const initial = {
  connection: "idle",
  workspaceId: "",
  threads: [],
  showArchived: false,
  loadingThreads: false,
  models: null,
  model: "",
  threadId: "",
  readOnly: false,
  turnId: "",
  messages: [],
  jobMessages: [],
  approvals: [],
  events: [],
  busy: false,
  pending: false,
};

let messageSequence = 0;
const localMessageId = () => `local-${++messageSequence}`;

function fromItem(item, turnId) {
  const key = item.id || localMessageId();
  if (item.type === "userMessage") {
    return {
      key,
      turnId,
      role: "user",
      text: (item.content || []).map(({ text }) => text || "").join("\n"),
    };
  }
  if (item.type === "agentMessage")
    return { key, turnId, role: "assistant", text: item.text || "" };
  return {
    key,
    turnId,
    role: "tool",
    title: item.type,
    text: JSON.stringify(item, null, 2),
  };
}

export function createChat(report) {
  let state = initial;
  let socket;
  let workspace;
  let sequence = 0;
  let listSequence = 0;
  let turnVersion = 0;
  const listeners = new Set();
  const requests = new Map();

  function update(patch) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  function resetConversation() {
    update({
      threadId: "",
      readOnly: false,
      turnId: "",
      messages: [],
      jobMessages: [],
      approvals: [],
      busy: false,
    });
  }

  function disconnect(clearSelection = false) {
    const previous = socket;
    socket = undefined;
    previous?.close();
    for (const { reject, timer } of requests.values()) {
      clearTimeout(timer);
      reject(new Error("连接已关闭"));
    }
    requests.clear();
    if (clearSelection) workspace = undefined;
    update({ ...initial, workspaceId: workspace?.id || "" });
  }

  function setWorkspace(next) {
    if (next?.id !== workspace?.id) {
      workspace = next;
      disconnect();
    } else workspace = next;
  }

  function rpc(method, params = {}) {
    if (state.connection !== "ready" || !socket)
      return Promise.reject(new Error("请先连接 Codex"));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        requests.delete(id);
        reject(new Error(`请求超时：${method}`));
      }, 60_000);
      requests.set(id, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        requests.delete(id);
        reject(error);
      }
    });
  }

  async function refreshThreads(archived = state.showArchived) {
    if (!workspace || state.connection !== "ready") return;
    const connection = socket;
    const request = ++listSequence;
    update({
      loadingThreads: true,
      showArchived: archived,
      threads: archived === state.showArchived ? state.threads : [],
    });
    try {
      const result = await rpc("thread/list", {
        cwd: workspace.path,
        sortKey: "updated_at",
        limit: 50,
        archived,
      });
      if (socket === connection && listSequence === request)
        update({ threads: result.data || [] });
    } catch (error) {
      if (socket === connection && listSequence === request) throw error;
    } finally {
      if (socket === connection && listSequence === request)
        update({ loadingThreads: false });
    }
  }

  async function loadModels(connection) {
    const models = new Map();
    let cursor;
    do {
      const result = await rpc("model/list", { cursor });
      if (socket !== connection) return;
      for (const { model, displayName, hidden } of result.data || []) {
        if (model && !hidden) models.set(model, displayName || model);
      }
      cursor = result.nextCursor;
    } while (cursor);
    update({ models: [...models].map(([value, label]) => ({ value, label })) });
  }

  function updateItem(item, append = false) {
    const previous = state.messages.find((message) => message.key === item.key);
    if (!previous) {
      update({ messages: [...state.messages, item] });
    } else if (append || previous.text !== item.text) {
      const text = append ? previous.text + item.text : item.text;
      update({
        messages: state.messages.map((message) =>
          message.key === item.key ? { ...message, text } : message,
        ),
      });
    }
  }

  function addJobMessages(threadId, messages) {
    if (threadId !== state.threadId) return;
    const byId = new Map([...state.jobMessages, ...messages].map((item) => [item.id, item]));
    update({
      jobMessages: [...byId.values()].sort((a, b) => a.finishedAt.localeCompare(b.finishedAt)),
    });
  }

  function receive(event, connection) {
    if (connection !== socket) return;
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    const { id, method, params: p = {} } = message;
    if (method === "deck/jobMessage") {
      addJobMessages(p.threadId, [p.message]);
      return;
    }
    if (!method) {
      const request = requests.get(id);
      if (request) {
        clearTimeout(request.timer);
        requests.delete(id);
        if (message.error) request.reject(new Error(message.error.message));
        else request.resolve(message.result);
      }
      return;
    }
    if (method !== "item/agentMessage/delta" && method !== "deck/ready") {
      update({ events: [...state.events.slice(-149), message] });
    }
    if (method === "deck/ready") {
      update({ connection: "ready" });
      loadModels(connection).catch((error) => {
        if (connection === socket) {
          update({ models: [] });
          report(`模型列表加载失败：${error.message}`, "error");
        }
      });
      refreshThreads().catch((error) => report(error.message, "error"));
    } else if (method === "deck/error") {
      report(p.message, "error");
    } else if (id !== undefined) {
      update({
        approvals: [
          ...state.approvals.filter((approval) => approval.id !== id),
          message,
        ],
      });
    } else if (method === "serverRequest/resolved") {
      update({
        approvals: state.approvals.filter(
          (approval) => approval.id !== p.requestId,
        ),
      });
    } else if (method === "thread/archived" || method === "thread/unarchived") {
      if (method === "thread/archived" && p.threadId === state.threadId)
        resetConversation();
      refreshThreads().catch((error) => report(error.message, "error"));
    } else if (p.threadId && (p.threadId !== state.threadId || state.readOnly)) {
      return;
    } else if (method === "item/agentMessage/delta") {
      updateItem(
        {
          key: p.itemId,
          turnId: p.turnId,
          role: "assistant",
          text: p.delta || "",
        },
        true,
      );
    } else if (
      method === "item/completed" &&
      p.item?.type &&
      p.item.type !== "userMessage"
    ) {
      updateItem(fromItem(p.item, p.turnId));
    } else if (method === "turn/started") {
      turnVersion++;
      update({ turnId: p.turn?.id || "", busy: true });
    } else if (method === "turn/completed") {
      turnVersion++;
      update({ turnId: "", busy: false, approvals: [] });
      if (p.turn?.error)
        updateItem({
          key: localMessageId(),
          role: "system",
          text: p.turn.error.message,
        });
      refreshThreads().catch((error) => report(error.message, "error"));
    } else if (method === "error") {
      updateItem({
        key: localMessageId(),
        role: "system",
        text: p.error?.message || JSON.stringify(p),
      });
    }
  }

  function connect() {
    if (!workspace) throw new Error("请先添加或选择工作目录");
    disconnect();
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    const connection = new WebSocket(
      `${scheme}//${location.host}/rpc?workspace=${encodeURIComponent(workspace.id)}`,
    );
    socket = connection;
    update({ connection: "connecting" });
    connection.onmessage = (event) => receive(event, connection);
    connection.onerror = () => {
      if (socket === connection)
        report("无法连接 Codex，请检查原生 CLI", "error");
    };
    connection.onclose = () => {
      if (socket !== connection) return;
      const { messages, threadId, readOnly } = state;
      disconnect();
      update({ messages, threadId, readOnly });
      report("连接已关闭，请重新连接", "error");
    };
  }

  async function newThread() {
    if (state.pending || state.busy) return;
    resetConversation();
    if (state.showArchived) await refreshThreads(false);
  }

  async function resume(id) {
    if (state.pending || state.busy) return;
    const connection = socket;
    const retrying = state.readOnly && state.threadId === id;
    update({ pending: true });
    try {
      let thread;
      let readOnly = false;
      try {
        ({ thread } = await rpc("thread/resume", {
          threadId: id,
          sandbox: "danger-full-access",
        }));
      } catch (error) {
        if (socket !== connection) return;
        if (!/already has an active writer\b/i.test(error.message)) throw error;
        ({ thread } = await rpc("thread/read", {
          threadId: id,
          includeTurns: true,
        }));
        readOnly = true;
      }
      if (socket !== connection) return;
      const turns = thread.turns || [];
      const running = !readOnly && turns.find((turn) => turn.status === "inProgress");
      update({
        threadId: thread.id,
        readOnly,
        turnId: running?.id || "",
        messages: turns.flatMap((turn) =>
          (turn.items || []).map((item) => fromItem(item, turn.id)),
        ),
        jobMessages: thread.id === state.threadId ? state.jobMessages : [],
        approvals: [],
        busy: Boolean(running),
      });
      if (readOnly && retrying) report("会话仍由其他客户端占用，已刷新历史");
    } finally {
      if (socket === connection) update({ pending: false });
    }
  }

  async function archive(id, archived) {
    if (state.pending || state.busy) return;
    const connection = socket;
    update({ pending: true });
    try {
      await rpc(archived ? "thread/archive" : "thread/unarchive", {
        threadId: id,
      });
      if (socket !== connection) return;
      if (archived && state.threadId === id) resetConversation();
      update({ threads: state.threads.filter((thread) => thread.id !== id) });
      report(archived ? "会话已归档" : "会话已恢复");
      await refreshThreads();
    } finally {
      if (socket === connection) update({ pending: false });
    }
  }

  async function send(text) {
    const connection = socket;
    if (state.pending || state.busy || state.readOnly || !text.trim()) return;
    if (state.connection !== "ready") throw new Error("请先连接 Codex");
    const key = localMessageId();
    const model = state.model || undefined;
    update({ busy: true });
    try {
      if (!state.threadId) {
        const { thread } = await rpc("thread/start", {
          sandbox: "danger-full-access",
        });
        if (socket !== connection) return;
        update({ threadId: thread.id });
      }
      updateItem({ key, role: "user", text });
      const version = turnVersion;
      const { turn } = await rpc("turn/start", {
        threadId: state.threadId,
        model,
        input: [{ type: "text", text }],
      });
      if (socket === connection && version === turnVersion)
        update({ turnId: turn.id });
    } catch (error) {
      if (socket !== connection) return;
      update({
        busy: false,
        messages: state.messages.filter((message) => message.key !== key),
      });
      throw error;
    }
  }

  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    connect,
    disconnect,
    setWorkspace,
    addJobMessages,
    setModel: (model) => update({ model }),
    newThread,
    refreshThreads,
    resume,
    archive,
    send,
    rpc,
    interrupt: () =>
      rpc("turn/interrupt", { threadId: state.threadId, turnId: state.turnId }),
    respond(id, result) {
      if (state.connection !== "ready") throw new Error("连接已关闭");
      socket.send(JSON.stringify({ id, result }));
      update({
        approvals: state.approvals.filter((approval) => approval.id !== id),
      });
    },
  };
}
