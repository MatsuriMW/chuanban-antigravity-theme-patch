# Smart Sidebar Mod（侧栏折叠智能露出 & 状态关键词配色）

面向 `chuanban-antigravity-theme-patch` 的零侵入侧栏增强模块。全部代码放在独立目录 `mods/smart-sidebar/`，通过 `user/custom.js` 与 `user/custom.css` 注入运行，**不修改任何上游 `core/` 或 `install.mjs` 文件**。

## 功能

1. **运行中 & 刚结束（默认 10 分钟内，可自定义）会话防折叠**：折叠项目管理中的文件夹时，正在运行或刚结束在设定时长内的会话会继续在文件夹下方露出，倒计时满后自动收起；设为 `0` 分钟时仅保留运行中会话。
2. **任务状态关键词防折叠 + 侧栏着色（可自定义，大小写不敏感、无连字符）**：
   - 默认关键词：`todo`、`toread`、`toreview`、`suspended`、`wip`、`doing`、`blocked`、`waiting`（纯单词大小写不敏感整词匹配，不含 `to-do` 等连字符形式）。
   - 匹配到的会话在折叠项目文件夹时自动保持露出，并在侧栏（展开态与折叠露出态）显示与当前皮肤主题协调的左侧 2.5px 状态色条与柔和底色（自动适配浅色与深色模式）。
3. **置顶去重 & 原生交互保留**：已在「置顶对话」中的会话在下方项目折叠时自动去重；展开态原生行保留系统原有悬停信息卡片，折叠态露出行支持单击/双击直接无刷新切入会话。

## 安装与卸载

```bash
# 安装 / 更新到 ~/.gemini/antigravity/theme-patch/user/（2.5 秒自动热生效）
node mods/smart-sidebar/apply.mjs

# 卸载（仅移除 smart-sidebar 区块，保留其它 user/ 插件如 Quota Bar）
node mods/smart-sidebar/apply.mjs --remove
```

## 自定义方式（二选一，即时生效）

### 方式一：直接在 Antigravity「系统设置 → 外观界面」修改（即时生效）
打开**系统设置 → 外观界面**卡片底部，可直接编辑：
- **刚完成防折叠时长**（单位：分钟，`0`–`1440`）
- **任务状态关键词**（逗号或空格分隔，回车或失焦即生效；点右侧「重置」恢复配置默认值）

### 方式二：修改 `~/.gemini/antigravity/theme-patch/user/config.json`
`apply.mjs` 首次执行时会在 `user/config.json` 自动补入默认 `smartSidebar` 段（已有则保留）。`keywords` 为权威列表（替换默认值，而非追加）：

```json
{
  "smartSidebar": {
    "enabled": true,
    "recentFinishMinutes": 10,
    "dedupePinned": true,
    "keywords": [
      "todo",
      "toread",
      "toreview",
      "suspended",
      "wip",
      "doing",
      "blocked",
      "waiting"
    ]
  }
}
```

如需为某个自定义关键词指定专属亮/暗色，也可在 `keywords` 中写对象：

```json
{
  "key": "urgent",
  "patterns": ["urgent", "p0"],
  "lightColor": "#B84A3E",
  "darkColor": "#DE7469"
}
```

> 注：普通字符串关键词会自动分配内置主题色板；修改 `user/config.json` 保存后约 2.5 秒生效，且优先级高于此前在外观面板中的临时调整。

## 同步上游主题更新

由于未改动任何上游文件，后续上游发布新版本时直接同步并安装即可：

```bash
git fetch upstream && git merge upstream/main && git push origin main
node install.mjs install && node install.mjs verify
```

如果本地改动了 `mods/smart-sidebar/`，再补跑一次 `node mods/smart-sidebar/apply.mjs` 即可。
