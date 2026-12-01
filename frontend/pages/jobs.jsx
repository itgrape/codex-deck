import { lazy, Suspense, useMemo, useRef, useState } from "react";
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
  PageActions,
  Panel,
  workspaceChoices,
} from "@/components/common";
import { api, useData } from "@/lib/api";
import { imChannels } from "@/lib/im-config";
import { formatDate } from "@/lib/utils";

const ModelMarkdown = lazy(() => import("@/components/model-markdown"));
const paths = ["/jobs", "/runs", "/config/general"];
const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const statuses = {
  running: ["执行中", "status-blue"],
  completed: ["已完成", "status-positive"],
  failed: ["失败", "status-negative"],
  interrupted: ["已中断", "status-warning"],
  cancelled: ["已取消", "status-warning"],
};
const deliveryStatuses = { sent: "结果已发送", pending: "结果发送中" };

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
        {run.delivery && (
          <p className={run.delivery.error ? "form-error" : undefined}>
            {deliveryStatuses[run.delivery.status] || `结果发送失败：${run.delivery.error}`}
          </p>
        )}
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

function localDateTime(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

const destinationKey = (target) => target ? JSON.stringify(target) : "history";

function destinationLabel(target) {
  if (target?.type === "thread") return `Deck 会话 · ${target.threadId}`;
  if (target?.type === "im") return `IM · ${target.project} · ${target.sessionKey}`;
  return "仅保存到执行记录";
}

function JobForm({ job, timezone, workspaces, onClose, onSave }) {
  const ids = useRef(0);
  const [scheduleType, setScheduleType] = useState(job?.scheduleType || "cron");
  const [workspaceId, setWorkspaceId] = useState(
    job?.workspaceId || workspaces[0]?.id,
  );
  const [skills, setSkills] = useState(job?.skills || []);
  const [destination, setDestination] = useState(job?.destination || null);
  const optionPaths = useMemo(
    () => [`/jobs/options?${new URLSearchParams({ workspaceId })}`],
    [workspaceId],
  );
  const options = useData(optionPaths);
  const catalog = options.data?.[0]?.workspaceId === workspaceId
    ? options.data[0]
    : null;
  const skillOptions = [...(catalog?.skills || [])];
  for (const path of skills) {
    if (!skillOptions.some((skill) => skill.path === path))
      skillOptions.push({
        path, name: path.split(/[\\/]/).at(-2) || path, unavailable: true,
      });
  }
  const targets = [
    { value: "history", label: destinationLabel(null), destination: null },
    ...(catalog?.threads || []).map(({ id, name, preview }) => {
      const target = { type: "thread", threadId: id };
      return {
        value: destinationKey(target),
        label: `Deck 会话 · ${name || preview?.slice(0, 80) || id}`,
        destination: target,
      };
    }),
    ...(catalog?.sessions || []).map(({ project, platform, sessionKey }) => {
      const target = { type: "im", project, sessionKey };
      const label = imChannels.find(({ id }) => id === platform)?.name || platform;
      return {
        value: destinationKey(target),
        label: `${label} · ${project} · ${sessionKey}`,
        destination: target,
      };
    }),
  ];
  const selectedTarget = destinationKey(destination);
  if (!targets.some(({ value }) => value === selectedTarget))
    targets.push({
      value: selectedTarget,
      label: `${destinationLabel(destination)}（已保存）`,
      destination,
    });
  const initialTime = job?.runAt ? localDateTime(new Date(job.runAt)) : "";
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
        let schedule = {
          cron: form.get("cron"),
          timezone: form.get("timezone"),
        };
        if (scheduleType === "once") {
          const time = form.get("runAt");
          const date = new Date(time);
          if (!Number.isFinite(date.getTime()) || localDateTime(date) !== time)
            throw new Error("请选择当前时区内有效的执行时间");
          schedule = {
            runAt: time === initialTime ? job.runAt : date.toISOString(),
          };
        }
        await api(job ? `/jobs/${job.id}` : "/jobs", job ? "PUT" : "POST", {
          name: form.get("name"),
          workspaceId,
          scheduleType,
          ...schedule,
          prompt: form.get("prompt"),
          timeoutMinutes: Number(form.get("timeoutMinutes")),
          enabled: form.has("enabled"),
          env: readEnvironment(form),
          skills,
          destination,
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
          options={workspaceChoices(workspaces)}
          value={workspaceId}
          onValueChange={(id) => {
            setWorkspaceId(id);
            setSkills([]);
            if (destination?.type === "thread") setDestination(null);
          }}
          required
        />
      </Field>
      <Field label="计划类型">
        <Choice
          label="计划类型"
          value={scheduleType}
          onValueChange={setScheduleType}
          options={[
            { value: "cron", label: "循环任务" },
            { value: "once", label: "一次性任务" },
          ]}
        />
      </Field>
      {scheduleType === "once" ? (
        <Field label="执行时间" hint={`使用浏览器时区（${browserTimezone}）`}>
          <Input
            name="runAt"
            type="datetime-local"
            required
            defaultValue={initialTime}
          />
        </Field>
      ) : (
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
      )}
      <Field label="任务内容">
        <Textarea name="prompt" required rows={4} defaultValue={job?.prompt} />
      </Field>
      <fieldset className="form-section">
        <legend>Skills（可多选）</legend>
        {skillOptions.map(({ path, name, description, unavailable }) => (
          <label className="checkbox-line" key={path} title={description || path}>
            <input
              type="checkbox"
              checked={skills.includes(path)}
              disabled={!skills.includes(path) && skills.length >= 32}
              onChange={(event) => {
                const checked = event.target.checked;
                setSkills((current) => checked
                  ? [...current, path]
                  : current.filter((value) => value !== path),
                );
              }}
            />
            {name}{unavailable && catalog && "（当前不可用）"}
          </label>
        ))}
        {catalog?.skillsError || !skillOptions.length ? (
          <p className="text-sm text-muted-foreground">
            {catalog?.skillsError || (catalog ? "该工作目录没有可选 Skills" : options.error || "正在读取 Skills…")}
          </p>
        ) : null}
      </fieldset>
      <div className="form-section">
        <div className="form-section-heading">
          <h3>结果渠道</h3>
          <Button type="button" size="sm" variant="outline" onClick={options.reload}>
            <RefreshCw /> 刷新渠道
          </Button>
        </div>
        <Choice
          label="结果渠道"
          value={selectedTarget}
          options={targets}
          onValueChange={(value) =>
            setDestination(targets.find((target) => target.value === value).destination)
          }
        />
        <p className="text-sm text-muted-foreground">
          {catalog?.sessionsError || (catalog?.bridgeRunning
            ? "IM 会话未出现时，先在目标群或私聊中给 Bot 发一条消息，再刷新渠道。"
            : "启动 IM 桥接后，可选择 Bot 所在的群或私聊。")}
        </p>
        {catalog?.threadsError && <p className="form-error">{catalog.threadsError}</p>}
      </div>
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
          defaultChecked={job?.enabled !== false && !job?.expired}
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
      <PageActions>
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
      </PageActions>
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
            {jobs.map((job) => {
              const once = job.scheduleType === "once";
              const canToggle = !job.expired && !job.triggeredAt;
              let status = job.enabled ? "已启用" : "已暂停";
              if (job.running) status = "执行中";
              else if (job.triggeredAt) status = "已触发";
              else if (job.expired) status = job.enabled ? "已错过" : "已过期";
              return (
                <div className="data-row" key={job.id}>
                  <span className="row-icon">
                    <Timer />
                  </span>
                  <div className="row-detail">
                    <h3>{job.name}</h3>
                    <p>
                      {once
                        ? `一次性 · ${formatDate(job.runAt)} · ${browserTimezone}`
                        : `${job.cron} · ${job.timezone}`}
                    </p>
                    {job.destination && <p>{destinationLabel(job.destination)}</p>}
                  </div>
                  <div className="actions">
                    <Badge
                      variant="outline"
                      className={
                        job.running
                          ? "status-blue"
                          : job.enabled && canToggle
                            ? "status-positive"
                            : ""
                      }
                    >
                      {status}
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
                        {canToggle && (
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
                        )}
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
              );
            })}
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
