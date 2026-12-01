import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { request } from "node:http";
import { join, resolve } from "node:path";
import { terminate } from "./runtime.js";

export class Bridge {
  constructor(options) {
    Object.assign(this, options);
    this.logs = [];
    this.child = null;
    this.lastError = null;
    this.socketPath = null;
  }
  status() {
    return {
      running: Boolean(this.child),
      pid: this.child?.pid,
      lastError: this.lastError,
      logs: this.logs,
    };
  }
  async localRequest(path, payload, signal) {
    if (!this.child || !this.socketPath) throw new Error("请先启动 IM 桥接");
    const body = payload && JSON.stringify(payload);
    const timeout = AbortSignal.timeout(10_000);
    return new Promise((resolve, reject) => {
      const req = request({
        socketPath: this.socketPath,
        path,
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : undefined,
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      }, async (response) => {
        try {
          if (response.statusCode !== 200) {
            response.resume();
            throw new Error(`IM 桥接请求失败（HTTP ${response.statusCode}）`);
          }
          let text = "";
          response.setEncoding("utf8");
          for await (const chunk of response) {
            text += chunk;
            if (text.length > 1_048_576) throw new Error("IM 桥接响应过大");
          }
          resolve(JSON.parse(text));
        } catch (error) {
          reject(error);
        }
      });
      req.on("error", (error) => reject(new Error(
        error.name === "AbortError" ? "IM 桥接请求已中断或超时" : "无法连接 IM 桥接，请确认桥接服务正在运行",
      )));
      req.end(body);
    });
  }
  async sessions() {
    if (!this.child) return [];
    const sessions = await this.localRequest("/sessions");
    return (sessions || []).map(({ project, platform, session_key }) => ({
      project, platform, sessionKey: session_key,
    }));
  }
  async sendResult({ project, sessionKey }, message, signal) {
    await this.localRequest("/send", { project, session_key: sessionKey, message }, signal);
  }
  async start() {
    if (this.child) return this.status();
    let file = await this.resources.readConfig("cc-connect");
    const { parse, stringify } = await import("smol-toml");
    const config = parse(file.content);
    await this.resources.validateBridge(config);
    if (config.projects.some((project) => project.agent.options.mode !== "yolo")) {
      for (const project of config.projects) project.agent.options.mode = "yolo";
      file = await this.resources.saveConfig("cc-connect", {
        content: stringify(config), revision: file.revision,
      });
    }
    const env = {
      ...(this.getEnv?.() || process.env),
      HOME: this.home,
      CODEX_HOME: this.codexHome,
      CODEX_CLI_PATH: this.codexCommand,
    };
    const configuredDir = (config.data_dir || "").replace(
      /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g,
      (placeholder, key) => Object.hasOwn(env, key) ? env[key] : placeholder,
    );
    const bridgeDir = configuredDir.replace(/^~(?=\/|$)/, () => this.home) ||
      join(this.home, ".cc-connect");
    this.socketPath = resolve(this.dataDir, bridgeDir, "run", "api.sock");
    const child = spawn(this.command, ["--config", file.path], {
      cwd: this.dataDir,
      env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    this.lastError = null;
    // Assemble lines before best-effort masking, so split pipe chunks cannot expose a token.
    const log = (data) => {
      const message = data
        .toString()
        .replace(/\bBearer\s+[^\s"',}]+/gi, "Bearer [redacted]")
        .replace(
          /((?:token|secret|api[_-]?key|authorization)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,}]+)/gi,
          "$1[redacted]",
        );
      this.logs.push({
        time: new Date().toISOString(),
        message: message.slice(-4000),
      });
      this.logs = this.logs.slice(-100);
    };
    createInterface({ input: child.stdout }).on("line", log);
    createInterface({ input: child.stderr }).on("line", log);
    child.on("error", (e) => {
      this.lastError = e.message;
      if (this.child === child) this.child = null;
    });
    child.on("exit", (code, signal) => {
      if (this.child === child) {
        this.child = null;
        this.lastError = `cc-connect exited (${signal || code})`;
      }
    });
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    return this.status();
  }
  stop() {
    const child = this.child;
    this.child = null;
    terminate(child);
    return this.status();
  }
}
