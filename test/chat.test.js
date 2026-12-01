import assert from "node:assert/strict";
import test from "node:test";
import { createChat } from "../frontend/lib/chat.js";

test("an owned thread opens read-only and can resume after the writer releases it", async (t) => {
  const thread = {
    id: "im-thread",
    turns: [{
      id: "im-turn",
      status: "completed",
      items: [{ id: "im-message", type: "agentMessage", text: "从飞书发送" }],
    }],
  };
  const requests = [];
  let writerActive = true;
  let connection;
  class Socket {
    constructor() {
      connection = this;
    }
    close() {}
    deliver(message) {
      this.onmessage({ data: JSON.stringify(message) });
    }
    send(data) {
      const { id, method, params } = JSON.parse(data);
      requests.push({ method, params });
      const result = {
        "thread/list": { data: [thread] },
        "model/list": { data: [] },
        "thread/resume": { thread },
        "thread/read": { thread },
        "turn/start": { turn: { id: "web-turn" } },
      }[method];
      let error;
      if (method === "thread/resume") {
        if (params.threadId !== thread.id) error = { message: "thread not found" };
        else if (writerActive) error = { message: `thread ${thread.id} already has an active writer` };
      }
      this.deliver(error ? { id, error } : { id, result });
    }
  }

  const location = globalThis.location;
  const WebSocket = globalThis.WebSocket;
  t.after(() => {
    if (location === undefined) delete globalThis.location;
    else globalThis.location = location;
    globalThis.WebSocket = WebSocket;
  });
  globalThis.location = { protocol: "http:", host: "localhost" };
  globalThis.WebSocket = Socket;
  const chat = createChat(() => {});
  chat.setWorkspace({ id: "workspace", path: "/test/workspace" });
  chat.connect();
  connection.deliver({ method: "deck/ready" });
  await chat.resume(thread.id);
  assert.equal(chat.getSnapshot().threadId, thread.id);
  assert.equal(chat.getSnapshot().readOnly, true);
  assert.equal(chat.getSnapshot().messages[0].text, "从飞书发送");
  assert.deepEqual(requests.at(-1), {
    method: "thread/read",
    params: { threadId: thread.id, includeTurns: true },
  });
  await chat.send("blocked while read-only");
  assert.equal(requests.some(({ method }) => method === "turn/start"), false);
  await chat.resume(thread.id);
  assert.equal(chat.getSnapshot().readOnly, true);

  writerActive = false;
  await chat.resume(thread.id);
  assert.equal(chat.getSnapshot().readOnly, false);
  await chat.send("continue in browser");
  assert.equal(requests.at(-1).params.threadId, thread.id);

  connection.deliver({ method: "turn/completed", params: { threadId: thread.id } });
  await assert.rejects(chat.resume("missing"), /thread not found/);
  assert.equal(requests.at(-1).method, "thread/resume");
  assert.equal(chat.getSnapshot().pending, false);
});
