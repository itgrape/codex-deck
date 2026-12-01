import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "smol-toml";
import { addImChannel, imChannels, createImConfig } from "../frontend/lib/im-config.js";
test("all supported IM templates use native Codex and the official channel option keys", () => {
  const workspace = { name: 'Project "团队"', path: "/workspaces/project" };
  for (const channel of imChannels) {
    const config = parse(
      createImConfig({
        workspace,
        codexHome: "/data/codex",
        stateDir: "/data/cc-connect/state",
        platform: channel.id,
      }),
    );
    const project = config.projects[0];
    assert.equal(project.name, workspace.name);
    assert.equal(project.agent.type, "codex");
    assert.equal(project.agent.options.backend, "app_server");
    assert.equal(project.agent.options.mode, "yolo");
    assert.equal(project.agent.options.work_dir, workspace.path);
    assert.equal(project.platforms[0].type, channel.id);
    assert.deepEqual(
      { ...project.platforms[0].options },
      { ...channel.options, allow_from: "YOUR_USER_ID" },
    );
  }
  for (const id of ["qq", "qqbot", "weixin", "wecom", "feishu"])
    assert.ok(imChannels.some((c) => c.id === id));
});

test("adding a channel preserves credentials, comments, and other projects in the draft", () => {
  const options = {
    workspace: { name: "Project", path: "/workspaces/project" },
    codexHome: "/data/codex",
    stateDir: "/data/cc-connect/state",
  };
  const initial = createImConfig({ ...options, platform: "feishu" })
    .replace('allow_from = "YOUR_USER_ID"', 'allow_from = "ou_existing" # private bot');
  const secondWorkspace = { name: "Other", path: "/workspaces/other" };
  const draft = addImChannel(initial, {
    ...options,
    workspace: secondWorkspace,
    platform: "discord",
  });
  assert.ok(draft.startsWith(initial));

  const updated = addImChannel(draft, { ...options, platform: "qqbot" });
  const original = parse(draft);
  const result = parse(updated);
  assert.equal(result.data_dir, original.data_dir);
  assert.deepEqual(result.projects[1], original.projects[1]);
  assert.deepEqual(result.projects[0].platforms[0], original.projects[0].platforms[0]);
  assert.equal(result.projects[0].platforms[1].type, "qqbot");
  assert.ok(updated.includes('# private bot'));
});

test("adding a channel handles inline configuration and rejects malformed drafts", () => {
  const options = {
    workspace: { name: "Project", path: "/workspaces/project" },
    codexHome: "/data/codex",
    stateDir: "/data/cc-connect/state",
    platform: "qqbot",
  };
  const draft = `projects = [{ name = "Existing", agent = { type = "codex", options = { work_dir = "/workspaces/project" } }, platforms = [{ type = "feishu" }] }]`;
  const [{ name, platforms }] = parse(addImChannel(draft, options)).projects;
  assert.equal(name, "Existing");
  assert.deepEqual(platforms.map(({ type }) => type), ["feishu", "qqbot"]);
  assert.throws(() => addImChannel("[[projects]", options), /请先修正/);
});
