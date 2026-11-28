import { useEffect, useState } from "react";
import {
  FileCode2,
  Network,
  PlugZap,
  RefreshCw,
  Save,
  Timer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Choice,
  DataState,
  Field,
  PageHeader,
  Panel,
} from "@/components/common";
import { api, useData } from "@/lib/api";

const modeOptions = [
  { value: "inherit", label: "继承服务环境" },
  { value: "custom", label: "自定义代理" },
  { value: "disabled", label: "禁用代理" },
];
const modeHints = {
  inherit: "使用服务进程的代理环境变量。",
  custom: "填写要使用的代理地址，可留空不需要的协议。",
  disabled: "新启动的进程将清除代理环境变量。",
};
const generalPaths = ["/config/general"];
const codexPaths = ["/config/codex"];
const mcpPaths = ["/mcp"];

export function GeneralPage({ report }) {
  const info = useData(generalPaths);
  return (
    <>
      {!info.data && <PageHeader title="通用配置" />}
      <DataState {...info}>
        {info.data && (
          <GeneralForm
            initial={info.data[0]}
            reload={info.reload}
            report={report}
          />
        )}
      </DataState>
    </>
  );
}

function GeneralForm({ initial, reload, report }) {
  const [file, setFile] = useState(initial);
  const [draft, setDraft] = useState(initial.settings);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    setFile(initial);
    setDraft(initial.settings);
  }, [initial]);
  const set = (key, value) =>
    setDraft((current) => ({ ...current, [key]: value }));

  async function save(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const current = await api("/config/general", "PUT", {
        revision: file.revision,
        settings: { ...draft, jobConcurrency: Number(draft.jobConcurrency) },
      });
      setFile(current);
      setDraft(current.settings);
      report("通用配置已保存");
    } catch (error) {
      report(error.message, "error");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="general-settings" onSubmit={save}>
      <PageHeader
        title="通用配置"
        actions={
          <>
            <Button
              variant="outline"
              type="button"
              disabled={pending}
              onClick={reload}
            >
              <RefreshCw />
              重新加载
            </Button>
            <Button type="submit" disabled={pending}>
              <Save />
              保存配置
            </Button>
          </>
        }
      />
      <div className="settings-layout">
        <Panel
          title={
            <span className="settings-heading">
              <span className="settings-icon">
                <Network aria-hidden="true" />
              </span>
              网络代理
            </span>
          }
        >
          <div className="panel-body settings-fields">
            <Field label="代理模式" hint={modeHints[draft.proxyMode]}>
              <Choice
                label="代理模式"
                options={modeOptions}
                value={draft.proxyMode}
                onValueChange={(value) => set("proxyMode", value)}
              />
            </Field>
            <div className="settings-proxy-fields">
              {[
                ["httpProxy", "HTTP 代理", "http://127.0.0.1:7890"],
                ["httpsProxy", "HTTPS 代理", "http://127.0.0.1:7890"],
                ["allProxy", "通用代理", "socks5://127.0.0.1:7890"],
                ["noProxy", "不经过代理", "localhost,127.0.0.1"],
              ].map(([key, label, placeholder]) => (
                <Field label={label} key={key}>
                  <Input
                    name={key}
                    autoComplete="off"
                    placeholder={
                      draft.proxyMode === "custom" ? placeholder : undefined
                    }
                    value={draft[key]}
                    disabled={draft.proxyMode !== "custom"}
                    onChange={(event) => set(key, event.target.value)}
                  />
                </Field>
              ))}
            </div>
          </div>
        </Panel>
        <Panel
          title={
            <span className="settings-heading">
              <span className="settings-icon">
                <Timer aria-hidden="true" />
              </span>
              定时任务
            </span>
          }
        >
          <div className="panel-body settings-fields">
            <Field label="默认时区" hint="用于新建任务。">
              <Input
                name="defaultTimezone"
                required
                value={draft.defaultTimezone}
                onChange={(event) => set("defaultTimezone", event.target.value)}
              />
            </Field>
            <Field label="最大并发" hint="同时运行的定时任务数（1–16）。">
              <Input
                name="jobConcurrency"
                type="number"
                min={1}
                max={16}
                required
                value={draft.jobConcurrency}
                onChange={(event) => set("jobConcurrency", event.target.value)}
              />
            </Field>
          </div>
        </Panel>
      </div>
    </form>
  );
}

export function ConfigEditor({
  file,
  path,
  format,
  title = format,
  content,
  onContent,
  onSave,
  onReload,
  notice,
}) {
  const [revision, setRevision] = useState(file.revision);
  const [pending, setPending] = useState(false);
  useEffect(() => setRevision(file.revision), [file]);

  async function save(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const next = await api(
        path,
        "PUT",
        format === "JSON"
          ? { servers: JSON.parse(content), revision }
          : { content, revision },
      );
      setRevision(next.revision);
      onSave(notice);
    } catch (error) {
      onSave(error.message, "error");
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <FileCode2 size={17} />
          {title}
        </span>
      }
      actions={<span className="format-label">{format}</span>}
    >
      <form className="panel-body form-stack" onSubmit={save}>
        <Textarea
          aria-label={`${title} 配置内容`}
          className="editor"
          spellCheck={false}
          value={content}
          onChange={(event) => onContent(event.target.value)}
        />
        <div className="editor-footer">
          {file.path && <code title={file.path}>{file.path}</code>}
          <div className="actions">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onReload}
            >
              <RefreshCw />
              重新加载
            </Button>
            <Button type="submit" disabled={pending}>
              <Save />
              保存配置
            </Button>
          </div>
        </div>
      </form>
    </Panel>
  );
}

function LoadedEditor({ file, ...props }) {
  const [content, setContent] = useState(
    file.content ?? JSON.stringify(file.servers, null, 2),
  );
  useEffect(
    () => setContent(file.content ?? JSON.stringify(file.servers, null, 2)),
    [file],
  );
  return (
    <ConfigEditor
      {...props}
      file={file}
      content={content}
      onContent={setContent}
    />
  );
}

export function CodexConfigPage({ report }) {
  const info = useData(codexPaths);
  return (
    <>
      <PageHeader title="Codex 配置" />
      <DataState {...info}>
        {info.data && (
          <LoadedEditor
            file={info.data[0]}
            path="/config/codex"
            format="TOML"
            title="config.toml"
            onSave={report}
            onReload={info.reload}
            notice="配置已保存，重新连接会话后生效"
          />
        )}
      </DataState>
    </>
  );
}

const mcpExample = JSON.stringify(
  {
    filesystem: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "/workspaces"],
      enabled: true,
    },
    remote: {
      url: "https://example.com/mcp",
      bearer_token_env_var: "MCP_TOKEN",
    },
  },
  null,
  2,
);

export function McpPage({ report }) {
  const info = useData(mcpPaths);
  return (
    <>
      <PageHeader title="MCP 服务" />
      <DataState {...info}>
        {info.data && (
          <div className="panel-stack">
            <LoadedEditor
              file={info.data[0]}
              path="/mcp"
              format="JSON"
              title="mcp_servers"
              onSave={report}
              onReload={info.reload}
              notice="MCP 配置已保存，重新连接会话后生效"
            />
            <details className="protocol">
              <summary>
                <PlugZap size={15} />
                配置示例
              </summary>
              <pre className="output">{mcpExample}</pre>
            </details>
          </div>
        )}
      </DataState>
    </>
  );
}
