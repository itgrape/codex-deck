import { useState } from "react";
import { FileText, Plus, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  DataState,
  Empty,
  Field,
  FormDialog,
  PageHeader,
  Panel,
} from "@/components/common";
import { api, useData } from "@/lib/api";

const paths = ["/skills"];
const skillNamePattern = "[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,63}";
const template =
  "---\nname: example\ndescription: Describe when this skill should be used.\n---\n\n# Skill\n";

export function SkillsPage({ status, report }) {
  const data = useData(paths);
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const skills = data.data?.[0] || [];
  return (
    <>
      <PageHeader
        title="Skills"
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setDialog({ mode: "upload" })}
            >
              <Upload />
              上传 ZIP
            </Button>
            <Button onClick={() => setDialog({ mode: "edit" })}>
              <Plus />
              新建技能
            </Button>
          </>
        }
      >
        <code className="page-path">{status.skillsDir}</code>
      </PageHeader>
      <DataState {...data}>
        <Panel title="全局技能">
          {skills.length === 0 && <Empty icon={Sparkles}>暂无技能</Empty>}
          {skills.map((skill) => (
            <div className="data-row" key={skill.name}>
              <span className="row-icon">
                <FileText />
              </span>
              <div className="row-detail">
                <h3>{skill.name}</h3>
                {skill.content.match(/^description:\s*(.*)/m)?.[1] && (
                  <p>{skill.content.match(/^description:\s*(.*)/m)[1]}</p>
                )}
              </div>
              <div className="actions">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDialog({ mode: "edit", skill })}
                >
                  编辑
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={() => setDialog({ mode: "delete", skill })}
                >
                  移除
                </Button>
              </div>
            </div>
          ))}
        </Panel>
      </DataState>
      {dialog?.mode === "edit" && (
        <FormDialog
          title={dialog.skill ? "编辑技能" : "新建技能"}
          onClose={close}
          wide
          onSubmit={async (form) => {
            await api(
              `/skills/${encodeURIComponent(form.get("name"))}`,
              "PUT",
              {
                content: form.get("content"),
                revision: dialog.skill?.revision || null,
              },
            );
            data.reload();
            report("技能已保存");
          }}
        >
          <Field label="技能目录名">
            <Input
              name="name"
              required
              pattern={skillNamePattern}
              defaultValue={dialog.skill?.name}
              readOnly={Boolean(dialog.skill)}
              placeholder="code-review"
            />
          </Field>
          <Field label="SKILL.md" hint="文件头须包含 name 和 description。">
            <Textarea
              name="content"
              required
              spellCheck={false}
              className="editor"
              defaultValue={dialog.skill?.content ?? template}
            />
          </Field>
        </FormDialog>
      )}
      {dialog?.mode === "upload" && (
        <FormDialog
          title="上传技能包"
          onClose={close}
          submitLabel="上传"
          onSubmit={async (form) => {
            const file = form.get("archive");
            if (!file?.size || file.size > 16 * 1024 * 1024)
              throw new Error("请选择不超过 16 MiB 的 ZIP 文件");
            const query = new URLSearchParams();
            if (form.get("name").trim())
              query.set("name", form.get("name").trim());
            if (form.has("replace")) query.set("replace", "true");
            const result = await api(`/skills/import?${query}`, "POST", file);
            data.reload();
            report(`已安装 ${result.name}`);
          }}
        >
          <Field label="ZIP 文件" hint="压缩包上限 16 MiB。">
            <Input
              type="file"
              name="archive"
              accept=".zip,application/zip"
              required
            />
          </Field>
          <Field label="技能名（可选）">
            <Input
              name="name"
              pattern={skillNamePattern}
              placeholder="默认读取包内名称"
            />
          </Field>
          <label className="checkbox-line">
            <input type="checkbox" name="replace" />
            替换同名技能包并保留备份
          </label>
        </FormDialog>
      )}
      {dialog?.mode === "delete" && (
        <FormDialog
          title="移除技能"
          onClose={close}
          submitLabel="移除"
          destructive
          onSubmit={async () => {
            await api(
              `/skills/${encodeURIComponent(dialog.skill.name)}`,
              "DELETE",
            );
            data.reload();
            report("技能已移除");
          }}
        >
          <p>移除「{dialog.skill.name}」的 SKILL.md，保留包内其他文件。</p>
        </FormDialog>
      )}
    </>
  );
}
