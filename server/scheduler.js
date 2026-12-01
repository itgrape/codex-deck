import { Cron } from "croner";
import { randomUUID } from "node:crypto";
import { CodexRuntime, listSkills } from "./runtime.js";
import { workspacePath, HttpError } from "./resources.js";

export function validateCron(input) {
  // Keep the public contract at five fields; allow explicit IANA timezone names.
  if (input.cron.trim().split(/\s+/).length !== 5)
    throw new HttpError(400, "Cron 使用 5 个字段：分 时 日 月 周");
  try {
    new Intl.DateTimeFormat("en", { timeZone: input.timezone });
    const job = new Cron(input.cron, {
      timezone: input.timezone,
      paused: true,
    });
    const next = job.nextRun();
    job.stop();
    if (!next) throw new Error("没有下一次执行时间");
    return next.toISOString();
  } catch (e) {
    throw new HttpError(400, `定时规则无效: ${e.message}`);
  }
}

export class Scheduler {
  constructor(options) {
    Object.assign(this, options);
    this.timers = new Map();
    this.active = new Map();
    this.stopping = false;
  }
  async init() {
    await this.store.mutate((data) => {
      for (const run of data.runs) {
        if (run.status === "running") {
          run.status = "interrupted";
          run.error = "服务重启中断了执行";
          run.finishedAt = new Date().toISOString();
        }
        if (run.delivery?.status === "pending") {
          run.delivery.status = "failed";
          run.delivery.error = "服务重启，无法确认结果是否已送达";
        }
      }
    });
    for (const job of this.store.read().jobs) this.schedule(job.id, job);
  }
  schedule(id, job = this.store.read().jobs.find((entry) => entry.id === id)) {
    this.timers.get(id)?.stop();
    this.timers.delete(id);
    if (this.stopping || !job?.enabled || job.triggeredAt) return;

    const runAt = job.scheduleType === "once" ? job.runAt : undefined;
    if (runAt && Date.parse(runAt) <= Date.now()) return;
    const timer = new Cron(
      runAt ? new Date(runAt) : job.cron,
      { timezone: job.timezone },
      () => {
        if (this.timers.get(id) !== timer) return;
        if (runAt) this.timers.delete(id);
        this.run(id, runAt).catch((e) =>
          console.error(`Scheduled job ${id}: ${e.message}`),
        );
      },
    );
    this.timers.set(id, timer);
  }
  jobs() {
    return this.store.read().jobs.map((job) => {
      const nextRun = this.timers.get(job.id)?.nextRun()?.toISOString() || null;
      const expired = job.scheduleType === "once" && !job.triggeredAt &&
        !nextRun && Date.parse(job.runAt) <= Date.now();
      return { ...job, running: this.active.has(job.id), nextRun, expired };
    });
  }
  messages(workspaceId, threadId) {
    return this.store.read().runs
      .filter((run) =>
        run.workspaceId === workspaceId &&
        run.delivery?.type === "thread" &&
        run.delivery.status === "sent" &&
        run.delivery.threadId === threadId,
      )
      .reverse()
      .map((run) => this.jobMessage(run));
  }
  jobMessage(run) {
    return {
      id: run.id,
      name: run.name,
      text: run.result ?? run.output,
      finishedAt: run.finishedAt,
    };
  }
  async run(id, scheduledAt) {
    if (this.stopping) throw new HttpError(503, "服务正在关闭");
    if (this.active.has(id))
      throw new HttpError(409, "该任务已在执行，跳过重叠执行");
    if (this.active.size >= this.concurrency)
      throw new HttpError(429, "定时任务并发已达上限");
    const control = { runtime: null, cancel: null, cancelled: false, delivery: new AbortController() };
    this.active.set(id, control);
    let started;
    try {
      started = await this.store.mutate((data) => {
        const job = data.jobs.find((j) => j.id === id);
        if (
          scheduledAt &&
          (!job?.enabled || job.runAt !== scheduledAt || job.triggeredAt)
        )
          return;
        if (!job) throw new HttpError(404, "任务不存在");
        const workspace = data.workspaces.find((w) => w.id === job.workspaceId);
        if (!workspace) throw new HttpError(400, "工作区不存在");
        const run = {
          id: randomUUID(),
          jobId: id,
          name: job.name,
          workspaceId: workspace.id,
          status: "running",
          startedAt: new Date().toISOString(),
          output: "",
        };
        if (scheduledAt) {
          job.enabled = false;
          job.triggeredAt = run.startedAt;
        }
        data.runs.unshift(run);
        data.runs = data.runs.slice(0, 200);
        return { job, workspace, run };
      });
    } catch (e) {
      this.active.delete(id);
      throw e;
    }
    if (!started) {
      this.active.delete(id);
      return;
    }
    const { job, workspace, run } = started;
    // Return immediately to HTTP callers. All background failures are recorded below.
    control.promise = this.execute(job, workspace, run, control).finally(() =>
      this.active.delete(id),
    );
    return run;
  }
  async cancel(id) {
    const control = this.active.get(id);
    if (!control) throw new HttpError(409, "任务当前没有执行");
    control.cancelled = true;
    control.cancel?.();
    control.delivery.abort();
    control.runtime?.stop();
    await control.promise;
  }
  async execute(job, workspace, run, control) {
    let timer;
    let finalMessage;
    let sawAgentItem = false;
    try {
      const cwd = await workspacePath(this.workspaceRoot, workspace.path);
      if (this.stopping) throw new Error("服务正在关闭");
      if (control.cancelled) throw new Error("执行已取消");
      const env = { ...(this.runtimeOptions.env || process.env), ...job.env };
      for (const key of [
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "NO_PROXY",
      ]) {
        const lower = key.toLowerCase();
        if (
          Object.hasOwn(job.env || {}, key) &&
          !Object.hasOwn(job.env || {}, lower)
        )
          env[lower] = job.env[key];
        if (
          Object.hasOwn(job.env || {}, lower) &&
          !Object.hasOwn(job.env || {}, key)
        )
          env[key] = job.env[lower];
      }
      const runtime = new CodexRuntime({ ...this.runtimeOptions, env, cwd });
      control.runtime = runtime;
      const finished = new Promise((resolve, reject) => {
        control.cancel = () => reject(new Error("执行已取消"));
        runtime.on("closed", reject);
        runtime.on("message", (message) => {
          const p = message.params || {};
          if (message.method === "item/agentMessage/delta")
            run.output = (run.output + (p.delta || "")).slice(-100_000);
          if (message.method === "item/completed" && p.item?.type === "agentMessage") {
            sawAgentItem = true;
            if (p.item.phase !== "commentary")
              finalMessage = p.item.text?.slice(-100_000);
          }
          if (message.method === "thread/started") run.threadId = p.thread?.id;
          if (message.method === "turn/completed") {
            if (p.turn?.status === "completed") resolve();
            else
              reject(
                new Error(
                  p.turn?.error?.message ||
                    `Turn ${p.turn?.status || "failed"}`,
                ),
              );
          }
          // Unattended runs never approve a server request or wait indefinitely for input.
          if (message.method && message.id !== undefined) {
            runtime.send({
              id: message.id,
              error: {
                code: -32000,
                message: "Unattended job cannot answer interactive requests",
              },
            });
            reject(new Error(`任务需要交互: ${message.method}`));
          }
        });
        timer = setTimeout(
          () => reject(new Error(`执行超过 ${job.timeoutMinutes} 分钟`)),
          job.timeoutMinutes * 60_000,
        );
      });
      // Attach a handler before the initialization awaits can reject.
      finished.catch(() => {});
      const execution = (async () => {
        await runtime.initialize();
        const input = [{ type: "text", text: job.prompt }];
        if (job.skills?.length) {
          const available = new Map(
            (await listSkills(runtime, cwd)).map((skill) => [skill.path, skill]),
          );
          const picked = job.skills.map((path) => {
            const skill = available.get(path);
            if (!skill) throw new Error(`所选 Skill 已删除或禁用：${path}`);
            return { type: "skill", name: skill.name, path: skill.path };
          });
          input[0].text = `${picked.map(({ name }) => `$${name}`).join(" ")}\n\n${job.prompt}`;
          input.push(...picked);
        }
        const { thread } = await runtime.request("thread/start", {
          cwd,
          sandbox: "danger-full-access",
          approvalPolicy: "never",
        });
        run.threadId = thread.id;
        await runtime.request("turn/start", {
          threadId: thread.id,
          input,
        });
        await finished;
      })();
      // Cancellation and timeout also interrupt initialization / an unresponsive RPC.
      await Promise.race([execution, finished]);
      run.status = "completed";
      if (job.destination) {
        if (sawAgentItem && (finalMessage ?? "") !== run.output)
          run.result = finalMessage ?? "";
        run.delivery = { ...job.destination, status: "pending" };
        if (job.destination.type === "thread") {
          try {
            const { thread } = await runtime.request(
              "thread/read", { threadId: job.destination.threadId }, 10_000,
            );
            if (!thread?.cwd || await workspacePath(this.workspaceRoot, thread.cwd) !== cwd)
              throw new Error("目标会话不属于任务的工作目录");
            run.delivery.status = "sent";
          } catch (error) {
            run.delivery.status = "failed";
            run.delivery.error = error.message;
          }
        }
      }
    } catch (e) {
      run.status = this.stopping
        ? "interrupted"
        : control.cancelled
          ? "cancelled"
          : "failed";
      run.error = e.message;
    } finally {
      clearTimeout(timer);
      control.runtime?.stop();
      run.finishedAt = new Date().toISOString();
      try {
        await this.saveRun(run);
        if (run.delivery?.type === "thread" && run.delivery.status === "sent")
          this.onJobMessage?.(run.workspaceId, run.delivery.threadId, this.jobMessage(run));
        if (run.delivery?.type === "im") await this.deliverIm(run, control.delivery.signal);
      } catch (error) {
        console.error("Failed to persist job run:", error.message);
      }
    }
  }
  async saveRun(run) {
    await this.store.mutate((data) => {
      const record = data.runs.find((entry) => entry.id === run.id);
      if (record) Object.assign(record, structuredClone(run));
    });
  }
  async deliverIm(run, signal) {
    try {
      const result = run.result ?? run.output;
      await this.bridge.sendResult(
        run.delivery,
        `定时任务：${run.name}\n\n${result || "任务已完成，无文本输出。"}`,
        signal,
      );
      run.delivery.status = "sent";
    } catch (error) {
      run.delivery.status = "failed";
      run.delivery.error = error.message;
    }
    await this.saveRun(run);
  }
  async stop() {
    this.stopping = true;
    for (const t of this.timers.values()) t.stop();
    for (const c of this.active.values()) {
      c.cancel?.();
      c.delivery.abort();
      c.runtime?.stop();
    }
    await Promise.allSettled([...this.active.values()].map((c) => c.promise));
  }
}
