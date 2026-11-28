import { useState } from "react";
import {
  ArrowRight,
  Folder,
  FolderPlus,
  Play,
  Plus,
  Network,
  Timer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DataState,
  Empty,
  Field,
  FormDialog,
  PageHeader,
  Panel,
} from "@/components/common";
import { api, useData } from "@/lib/api";
import { RunRow } from "@/pages/jobs";

const overviewPaths = ["/status", "/jobs", "/runs"];

function WorkspaceRow({ workspace, openChat, remove, disabled }) {
  return (
    <div className="data-row">
      <span className="row-icon">
        <Folder />
      </span>
      <div className="row-detail">
        <h3>{workspace.name}</h3>
        <code title={workspace.path}>{workspace.path}</code>
      </div>
      <div className="actions">
        <Button variant="ghost" size="sm" onClick={() => openChat(workspace)}>
          打开
          <ArrowRight />
        </Button>
        {remove && (
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            disabled={disabled}
            onClick={remove}
          >
            移除
          </Button>
        )}
      </div>
    </div>
  );
}

export function WorkspacePage({
  status,
  workspaces,
  chatState,
  onAdd,
  onRemove,
  openChat,
}) {
  const [dialog, setDialog] = useState(null);
  return (
    <>
      <PageHeader
        title="工作目录"
        actions={
          <Button onClick={() => setDialog({ add: true })}>
            <FolderPlus />
            添加目录
          </Button>
        }
      >
        <code className="page-path">{status.workspaceRoot}</code>
      </PageHeader>
      <Panel title="已登记目录">
        {workspaces.length === 0 && <Empty icon={Folder}>暂无工作目录</Empty>}
        {workspaces.map((workspace) => (
          <WorkspaceRow
            key={workspace.id}
            workspace={workspace}
            openChat={openChat}
            disabled={
              chatState.workspaceId === workspace.id &&
              (chatState.busy || chatState.pending)
            }
            remove={() => setDialog({ workspace })}
          />
        ))}
      </Panel>
      {dialog?.add && (
        <FormDialog
          title="添加工作目录"
          submitLabel="添加目录"
          onClose={() => setDialog(null)}
          onSubmit={async (data) => {
            const workspace = await api("/workspaces", "POST", {
              name: data.get("name"),
              path: data.get("path"),
              create: data.has("create"),
            });
            onAdd(workspace);
          }}
        >
          <Field label="名称">
            <Input name="name" required maxLength={80} />
          </Field>
          <Field label="路径" hint="相对于工作区根目录，或根目录内的绝对路径。">
            <Input name="path" required placeholder="my-project" />
          </Field>
          <label className="checkbox-line">
            <input name="create" type="checkbox" />
            目录不存在时创建
          </label>
        </FormDialog>
      )}
      {dialog?.workspace && (
        <FormDialog
          title="移除工作目录"
          submitLabel="移除"
          destructive
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            const workspace = dialog.workspace;
            await api(`/workspaces/${workspace.id}`, "DELETE");
            onRemove(workspace);
          }}
        >
          <p>移除「{dialog.workspace.name}」的登记，项目文件会保留。</p>
        </FormDialog>
      )}
    </>
  );
}

export function OverviewPage({ workspaces, openChat, startChat }) {
  const info = useData(overviewPaths);
  const [status, jobs, runs] = info.data || [];
  return (
    <>
      <PageHeader
        title="概览"
        actions={
          <Button onClick={startChat}>
            <Plus />
            新会话
          </Button>
        }
      />
      <DataState {...info}>
        {info.data && (
          <>
            <section className="metrics" aria-label="工作台状态">
              {[
                {
                  label: "工作目录",
                  value: workspaces.length,
                  icon: Folder,
                  href: "#workspaces",
                },
                {
                  label: "Codex 连接",
                  value: status.connections,
                  icon: Network,
                  href: "#chat",
                },
                {
                  label: "定时任务",
                  value: jobs.length,
                  icon: Timer,
                  href: "#jobs",
                },
                {
                  label: "IM 桥接",
                  value: status.bridge.running ? "运行中" : "未启动",
                  icon: Play,
                  href: "#im",
                },
              ].map(({ label, value, icon: Icon, href }) => (
                <Card key={label} className="metric">
                  <a href={href}>
                    <span className="metric-label">{label}</span>
                    <span className="metric-icon">
                      <Icon />
                    </span>
                    <strong>{value}</strong>
                  </a>
                </Card>
              ))}
            </section>
            <div className="overview-grid">
              <Panel
                title="工作目录"
                actions={
                  <Button asChild variant="ghost" size="sm">
                    <a href="#workspaces">
                      查看全部
                      <ArrowRight />
                    </a>
                  </Button>
                }
              >
                {workspaces.slice(0, 5).map((workspace) => (
                  <WorkspaceRow
                    key={workspace.id}
                    workspace={workspace}
                    openChat={openChat}
                  />
                ))}
                {workspaces.length === 0 && (
                  <Empty icon={Folder}>
                    <a href="#workspaces">添加工作目录</a>
                  </Empty>
                )}
              </Panel>
              <Panel
                title="最近执行"
                actions={
                  <Button asChild variant="ghost" size="sm">
                    <a href="#jobs">
                      查看全部
                      <ArrowRight />
                    </a>
                  </Button>
                }
              >
                {runs.slice(0, 4).map((run) => (
                  <RunRow key={run.id} run={run} compact />
                ))}
                {runs.length === 0 && <Empty icon={Timer}>暂无执行记录</Empty>}
              </Panel>
            </div>
          </>
        )}
      </DataState>
    </>
  );
}
