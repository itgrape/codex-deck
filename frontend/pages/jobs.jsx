import { lazy, Suspense, useRef, useState } from "react";
import {
  Clock,
  Ellipsis,
  Play,
  Plus,
  RefreshCw,
  Timer,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { api, useData } from "@/lib/api";
import { formatDate } from "@/lib/utils";

const ModelMarkdown = lazy(() => import("@/components/model-markdown"));
const paths = ["/jobs", "/runs", "/config/general"];
const statuses = {
  running: ["执行中", "status-blue"],
  completed: ["已完成", "status-positive"],
  failed: ["失败", "status-negative"],
  interrupted: ["已中断", "status-warning"],
  cancelled: ["已取消", "status-warning"],
};

export function RunRow({ run, compact }) {
  const [expanded, setExpanded] = useState(false);
  const [label, tone] = statuses[run.status] || [run.status, ""];
  return (
    <div className="data-row run-row">
      <span className="row-icon">
        <Clock />
      </span>
      <div className="row-detail">
        <h3>{run.name}</h3>
        <p>
          {formatDate(run.startedAt)}
          {!compact && run.finishedAt && ` · ${formatDate(run.finishedAt)}`}
        </p>
        {(!compact || run.error || run.output) && (
          <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
            <summary>查看结果</summary>
            {expanded && (
              <div className="run-output">
                {run.error && (
                  <p className="form-error" role="alert">
                    {run.error}
                  </p>
                )}
                {run.output ? (
                  <Suspense fallback={<p>加载中…</p>}>
                    <ModelMarkdown>{run.output}</ModelMarkdown>
                  </Suspense>
                ) : (
                  !run.error && <p>暂无输出</p>
                )}
                {run.threadId && <code>Thread: {run.threadId}</code>}
              </div>
            )}
          </details>
        )}
      </div>
      <Badge variant="outline" className={tone}>
        {label}
      </Badge>
    </div>
  );
}

function readEnvironment(data) {
  const values = data.getAll("envValue");
  const env = new Map();
  data.getAll("envKey").forEach((entry, index) => {
    const name = entry.trim();
    const value = values[index] || "";
    if (!name && !value) return;
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name))
      throw new Error(
        "环境变量名须以字母或下划线开头，且只包含字母、数字和下划线",
      );
    if (env.has(name)) throw new Error(`环境变量名重复：${name}`);
    env.set(name, value);
  });
  return Object.fromEntries(env);
}

function JobForm({ job, timezone, workspaces, onClose, onSave }) {
  const ids = useRef(0);
  const [rows, setRows] = useState(() => {
    const entries = Object.entries(job?.env || {});
    return (entries.length ? entries : [["", ""]]).map(([key, value], id) => ({
      id,
      key,
      value,
    }));
  });
  ids.current = Math.max(ids.current, ...rows.map(({ id }) => id + 1));
  return (
    <FormDialog
      title={job ? "编辑任务" : "创建任务"}
      wide
      onClose={onClose}
      onSubmit={async (form) => {
        await api(job ? `/jobs/${job.id}` : "/jobs", job ? "PUT" : "POST", {
          name: form.get("name"),
          workspaceId: form.get("workspaceId"),
          cron: form.get("cron"),
          timezone: form.get("timezone"),
          prompt: form.get("prompt"),
          timeoutMinutes: Number(form.get("timeoutMinutes")),
          enabled: form.has("enabled"),
          env: readEnvironment(form),
        });
        onSave();
      }}
    >
      <Field label="任务名称">
        <Input name="name" required defaultValue={job?.name} />
      </Field>
      <Field label="工作目录">
        <Choice
          label="工作目录"
          name="workspaceId"
          options={workspaceChoices(workspaces)}
          defaultValue={job?.workspaceId || workspaces[0]?.id}
          required
        />
      </Field>
      <div className="form-grid">
        <Field label="Cron（五字段）">
          <Input name="cron" required defaultValue={job?.cron || "0 9 * * *"} />
        </Field>
        <Field label="时区">
          <Input
            name="timezone"
            required
            defaultValue={job?.timezone || timezone}
          />
        </Field>
      </div>
      <Field label="任务内容">
        <Textarea name="prompt" required rows={4} defaultValue={job?.prompt} />
      </Field>
      <Field label="超时（分钟）">
        <Input
          name="timeoutMinutes"
          type="number"
          min={1}
          max={120}
          required
          defaultValue={job?.timeoutMinutes ?? 15}
        />
      </Field>
      <div className="form-section">
        <div className="form-section-heading">
          <h3>任务环境变量</h3>
          <Button
            size="sm"
            type="button"
            variant="outline"
            onClick={() => {
              const id = ids.current++;
              setRows((current) => [...current, { id, key: "", value: "" }]);
            }}
          >
            <Plus />
            添加
          </Button>
        </div>
        {rows.map(({ id, key, value }) => (
          <div className="environment-row" key={id}>
            <Field label="变量名">
              <Input
                name="envKey"
                spellCheck={false}
                autoComplete="off"
                defaultValue={key}
                maxLength={128}
              />
            </Field>
            <Field label="变量值">
              <Textarea
                name="envValue"
                spellCheck={false}
                autoComplete="off"
                defaultValue={value}
                rows={1}
              />
            </Field>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="移除环境变量"
              onClick={() =>
                setRows((current) => current.filter((row) => row.id !== id))
              }
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
      <label className="checkbox-line">
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={job?.enabled !== false}
        />
        启用计划
      </label>
    </FormDialog>
  );
}

export function JobsPage({ workspaces, report, run }) {
  const info = useData(paths);
  const [dialog, setDialog] = useState(null);
  const [updating, setUpdating] = useState(null);
  const [jobs = [], runs = [], general] = info.data || [];
  function change(job, path, method, value, message) {
    if (updating) return;
    run(async () => {
      setUpdating(job.id);
      try {
        await api(path, method, value);
        info.reload();
        report(message);
      } finally {
        setUpdating(null);
      }
    });
  }

  return (
    <>
      <PageHeader
        title="定时任务"
        actions={
          <>
            <Button variant="outline" onClick={info.reload}>
              <RefreshCw />
              刷新
            </Button>
            <Button
              disabled={!info.data || !workspaces.length}
              onClick={() => setDialog({ mode: "edit" })}
            >
              <Plus />
              创建任务
            </Button>
          </>
        }
      />
      <DataState {...info}>
        <div className="panel-stack">
          <Panel title="任务计划">
            {jobs.length === 0 && (
              <Empty icon={Timer}>
                {workspaces.length ? (
                  "暂无任务计划"
                ) : (
                  <a href="#workspaces">先添加工作目录</a>
                )}
              </Empty>
            )}
            {jobs.map((job) => (
              <div className="data-row" key={job.id}>
                <span className="row-icon">
                  <Timer />
                </span>
                <div className="row-detail">
                  <h3>{job.name}</h3>
                  <p>
                    {job.cron} · {job.timezone}
                  </p>
                </div>
                <div className="actions">
                  <Badge
                    variant="outline"
                    className={
                      job.running
                        ? "status-blue"
                        : job.enabled
                          ? "status-positive"
                          : ""
                    }
                  >
                    {job.running ? "执行中" : job.enabled ? "已启用" : "已暂停"}
                  </Badge>
                  {job.running ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={Boolean(updating)}
                      onClick={() =>
                        change(
                          job,
                          `/jobs/${job.id}/cancel`,
                          "POST",
                          undefined,
                          "任务已取消",
                        )
                      }
                    >
                      停止
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={Boolean(updating)}
                      onClick={() =>
                        change(
                          job,
                          `/jobs/${job.id}/run`,
                          "POST",
                          undefined,
                          "任务已开始执行",
                        )
                      }
                    >
                      <Play />
                      运行
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`任务操作：${job.name}`}
                        disabled={Boolean(updating)}
                      >
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => setDialog({ mode: "edit", job })}
                      >
                        编辑
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() =>
                          change(
                            job,
                            `/jobs/${job.id}`,
                            "PUT",
                            { ...job, enabled: !job.enabled },
                            job.enabled ? "计划已暂停" : "计划已启用",
                          )
                        }
                      >
                        {job.enabled ? "暂停计划" : "启用计划"}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => setDialog({ mode: "delete", job })}
                      >
                        删除
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </Panel>
          <Panel title="执行记录">
            {runs.length === 0 && <Empty icon={Clock}>暂无执行记录</Empty>}
            {runs.map((item) => (
              <RunRow key={item.id} run={item} />
            ))}
          </Panel>
        </div>
      </DataState>
      {dialog?.mode === "edit" && (
        <JobForm
          job={dialog.job}
          workspaces={workspaces}
          timezone={general?.settings.defaultTimezone || "Asia/Shanghai"}
          onClose={() => setDialog(null)}
          onSave={() => {
            info.reload();
            report("任务已保存");
          }}
        />
      )}
      {dialog?.mode === "delete" && (
        <FormDialog
          title="删除定时任务"
          submitLabel="删除"
          destructive
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await api(`/jobs/${dialog.job.id}`, "DELETE");
            info.reload();
            report("任务计划已删除");
          }}
        >
          <p>删除「{dialog.job.name}」的计划，保留执行记录。</p>
        </FormDialog>
      )}
    </>
  );
}
