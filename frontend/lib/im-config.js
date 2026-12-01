import { parse, stringify } from "smol-toml";

const tomlOptions = { integersAsBigInt: "asNeeded" };

export const imChannels = [
  {
    id: "feishu",
    name: "飞书 Bot",
    icon: "飞",
    description: "飞书应用机器人，使用长连接接收消息。",
    options: {
      app_id: "YOUR_FEISHU_APP_ID",
      app_secret: "${FEISHU_APP_SECRET}",
    },
  },
  {
    id: "qqbot",
    name: "QQ 官方 Bot",
    icon: "QQ",
    description: "QQ 开放平台机器人，使用 AppID 和 AppSecret。",
    options: {
      app_id: "YOUR_QQ_APP_ID",
      app_secret: "${QQ_BOT_APP_SECRET}",
    },
  },
  {
    id: "qq",
    name: "QQ · OneBot",
    icon: "Q",
    description: "连接 NapCat / OneBot 正向 WebSocket。",
    options: {
      ws_url: "${QQ_WS_URL}",
      token: "${QQ_ACCESS_TOKEN}",
      http_url: "${QQ_HTTP_URL}",
    },
  },
  {
    id: "weixin",
    name: "微信个人 Bot",
    icon: "微",
    description:
      "使用 ilink Bot Token，可先通过 cc-connect weixin setup 绑定。",
    options: {
      token: "${WEIXIN_BOT_TOKEN}",
      base_url: "https://ilinkai.weixin.qq.com",
      account_id: "default",
    },
  },
  {
    id: "wecom",
    name: "企业微信 Bot",
    icon: "企",
    description: "企业微信智能机器人，使用 WebSocket 长连接。",
    options: {
      mode: "websocket",
      bot_id: "YOUR_WECOM_BOT_ID",
      bot_secret: "${WECOM_BOT_SECRET}",
    },
  },
  {
    id: "telegram",
    name: "Telegram",
    icon: "T",
    description: "通过 Bot Token 连接 Telegram 消息。",
    options: { token: "${TELEGRAM_BOT_TOKEN}" },
  },
  {
    id: "discord",
    name: "Discord",
    icon: "D",
    description: "连接 Discord Bot 与服务器频道。",
    options: { token: "${DISCORD_BOT_TOKEN}" },
  },
];
export function createImConfig({ workspace, codexHome, stateDir, platform }) {
  const channel = imChannels.find((item) => item.id === platform);
  if (!channel) throw new Error("不支持的消息平台");
  const literal = (value) => JSON.stringify(value);
  const fields = { ...channel.options, allow_from: "YOUR_USER_ID" };
  return `language = "zh"\ndata_dir = ${literal(stateDir)}\n\n[[projects]]\nname = ${literal(workspace.name)}\n\n[projects.agent]\ntype = "codex"\n\n[projects.agent.options]\nwork_dir = ${literal(workspace.path)}\ncodex_home = ${literal(codexHome)}\nbackend = "app_server"\napp_server_url = "stdio://"\nmode = "yolo"\n\n[[projects.platforms]]\ntype = ${literal(platform)}\n\n[projects.platforms.options]\n${Object.entries(
    fields,
  )
    .map(([key, value]) => `${key} = ${literal(value)}`)
    .join("\n")}\n`;
}

export function addImChannel(draft, options) {
  const template = createImConfig(options);
  if (!draft.trim()) return template;

  let config;
  try {
    config = parse(draft, tomlOptions);
  } catch (error) {
    throw new Error(`请先修正编辑器中的 TOML：${error.message}`);
  }
  if (config.projects !== undefined && !Array.isArray(config.projects))
    throw new Error("请先将 projects 配置为 [[projects]] 数组");

  const { projects: [newProject] } = parse(template, tomlOptions);
  if (Object.keys(config).length === 0) return `${draft.trimEnd()}\n\n${template}`;
  config.projects ??= [];
  const project = config.projects.find(
    (item) => item?.agent?.options?.work_dir === options.workspace.path,
  );
  const positions = [draft.length];
  let section;
  if (project) {
    if (project.platforms !== undefined && !Array.isArray(project.platforms))
      throw new Error("请先将 platforms 配置为 [[projects.platforms]] 数组");
    project.platforms ??= [];
    project.platforms.push(...newProject.platforms);
    section = stringify({ projects: { platforms: newProject.platforms } });
    const projectHeaders = /^[ \t]*\[\[[ \t]*(?:projects|"projects"|'projects')[ \t]*\]\]/gm;
    for (const header of draft.matchAll(projectHeaders))
      positions.push(header.index);
  } else {
    const names = new Set(config.projects.map((item) => item?.name));
    const baseName = newProject.name;
    for (let suffix = 2; names.has(newProject.name); suffix++) {
      newProject.name = `${baseName} (${suffix})`;
    }
    config.projects.push(newProject);
    section = stringify({ projects: [newProject] });
  }

  const expected = stringify(config);
  // Check the parsed result because a header-like line may be inside a value.
  for (const position of positions) {
    const before = draft.slice(0, position);
    const after = draft.slice(position);
    const gap = before.endsWith("\n") ? "\n" : "\n\n";
    const candidate = `${before}${gap}${section}${after ? `\n${after}` : ""}`;
    try {
      if (stringify(parse(candidate, tomlOptions)) === expected) return candidate;
    } catch {
      // Inline arrays may require reserializing the document.
    }
  }
  return expected;
}
