import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  MessagesSquare,
  Play,
  RefreshCw,
  Square,
  Terminal,
  WandSparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Choice,
  DataState,
  Empty,
  Field,
  FormDialog,
  PageHeader,
  Panel,
  workspaceChoices,
} from "@/components/common";
import { ConfigEditor } from "@/pages/settings";
import { api, useData } from "@/lib/api";
import { createImConfig, imChannels } from "@/lib/im-config";
import { formatDate } from "@/lib/utils";

const paths = ["/bridge", "/config/cc-connect"];
const channelOptions = imChannels.map((channel) => ({
  value: channel.id,
  label: channel.name,
}));

function BridgeSettings({
  file,
  bridge,
  workspaces,
  status,
  reload,
  report,
  run,
}) {
  const [draft, setDraft] = useState(file.content);
  const [template, setTemplate] = useState("");
  const [runningAction, setRunningAction] = useState(false);
  const [logState, setLogState] = useState(null);
  const logs = (logState?.base === bridge ? logState.value : bridge).logs || [];
  useEffect(() => setDraft(file.content), [file]);

  function change(action) {
    if (runningAction) return;
    run(async () => {
      setRunningAction(true);
      try {
        await api(`/bridge/${action}`, "POST");
        reload();
        report(action === "start" ? "桥接已启动" : "桥接已停止");
      } finally {
        setRunningAction(false);
      }
    });
  }

  return (
    <>
      <div className="panel-stack">
        <Panel
          title="桥接进程"
          actions={
            <div className="actions">
              <Badge
                variant="outline"
                className={bridge.running ? "status-positive" : ""}
              >
                {bridge.running ? "运行中" : "未启动"}
              </Badge>
              {!bridge.running && bridge.enabled && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={runningAction}
                  onClick={() => change("stop")}
                >
                  关闭自启动
                </Button>
              )}
              {bridge.running ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={runningAction}
                  onClick={() => change("stop")}
                >
                  <Square />
                  停止
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={runningAction}
                  onClick={() => change("start")}
                >
                  <Play />
                  启动
                </Button>
              )}
            </div>
          }
        >
          {bridge.lastError && (
            <div className="panel-body form-error" role="alert">
              {bridge.lastError}
            </div>
          )}
        </Panel>
        <Panel
          title="渠道模板"
          actions={
            <Button asChild size="sm" variant="ghost">
              <a
                href="https://github.com/chenhg5/cc-connect"
                target="_blank"
                rel="noreferrer"
              >
                文档
                <ArrowUpRight />
              </a>
            </Button>
          }
        >
          <div className="channel-list">
            {imChannels.map((channel) => (
              <Button
                key={channel.id}
                variant="outline"
                disabled={!workspaces.length}
                onClick={() => setTemplate(channel.id)}
              >
                <MessagesSquare />
                {channel.name}
              </Button>
            ))}
            <Button
              variant="ghost"
              disabled={!workspaces.length}
              onClick={() => setTemplate("feishu")}
            >
              <WandSparkles />
              生成配置
            </Button>
          </div>
          {!workspaces.length && (
            <p className="panel-note">
              <a href="#workspaces">先添加工作目录</a>
            </p>
          )}
        </Panel>
        <ConfigEditor
          file={file}
          path="/config/cc-connect"
          title="config.toml"
          format="TOML"
          content={draft}
          onContent={setDraft}
          onReload={reload}
          onSave={report}
          notice="配置已保存，重启桥接后生效"
        />
        <Panel
          title="进程日志"
          actions={
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                run(async () => {
                  const next = await api("/bridge");
                  setLogState({ base: bridge, value: next });
                })
              }
            >
              <RefreshCw />
              刷新
            </Button>
          }
        >
          {logs.length ? (
            <pre className="output log-output">
              {logs
                .map((log) => `${formatDate(log.time)}  ${log.message}`)
                .join("\n")}
            </pre>
          ) : (
            <Empty icon={Terminal}>暂无日志</Empty>
          )}
        </Panel>
      </div>
      {template && (
        <FormDialog
          title="生成渠道配置"
          submitLabel="生成配置"
          onClose={() => setTemplate("")}
          onSubmit={(form) => {
            const workspace = workspaces.find(
              ({ id }) => id === form.get("workspaceId"),
            );
            if (!workspace) throw new Error("请选择工作目录");
            setDraft(
              createImConfig({
                workspace,
                codexHome: status.codexHome,
                stateDir: file.path.replace(/\/config\.toml$/, "/state"),
                platform: form.get("platform"),
              }),
            );
          }}
        >
          <Field label="工作目录">
            <Choice
              label="工作目录"
              name="workspaceId"
              options={workspaceChoices(workspaces)}
              defaultValue={workspaces[0]?.id}
              required
            />
          </Field>
          <Field label="平台">
            <Choice
              label="消息平台"
              name="platform"
              options={channelOptions}
              defaultValue={template}
              required
            />
          </Field>
          <p className="text-sm text-muted-foreground">
            模板会替换编辑器草稿。填写平台凭据和用户白名单后保存。
          </p>
        </FormDialog>
      )}
    </>
  );
}

export function ImPage(props) {
  const info = useData(paths);
  return (
    <>
      <PageHeader title="IM 通信" />
      <DataState {...info}>
        {info.data && (
          <BridgeSettings
            {...props}
            bridge={info.data[0]}
            file={info.data[1]}
            reload={info.reload}
          />
        )}
      </DataState>
    </>
  );
}
