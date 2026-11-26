# Smart Sidebar Mod（侧栏折叠智能露出 & 状态关键词配色）

面向 `chuanban-antigravity-theme-patch` 的零侵入侧栏增强模块。全部代码放在独立目录 `mods/smart-sidebar/`，通过 `user/custom.js` 与 `user/custom.css` 注入运行，**不修改任何上游 `core/` 或 `install.mjs` 文件**。

## 功能

1. **运行中 & 刚结束（10 分钟内）会话防折叠**：折叠项目管理中的文件夹时，正在运行或结束未超过 10 分钟的会话会继续在文件夹下方露出，倒计时满后自动收起。
2. **任务状态关键词防折叠 + 侧栏着色**：标题包含任务状态关键词（默认支持 `todo` / `to-do`、`toread` / `to-read`、`toreview` / `to-review`、`suspended` / `suspend` / `on-hold` / `paused`、`wip` / `doing`、`blocked` / `waiting`，大小写不敏感、整词匹配）的会话：
   - 折叠项目文件夹时自动保持露出；
   - 在侧栏（展开态与折叠露出态）显示与当前皮肤主题协调的左侧 2.5px 状态色条与柔和底色（适配浅色与深色模式）。
3. **置顶去重 & 原生交互保留**：已在「置顶对话」中的会话在下方项目折叠时自动去重；展开态原生行保留系统原有悬停信息卡片，折叠态露出行支持单击/双击直接无刷新切入会话。

## 安装与卸载

```bash
# 安装 / 更新到 ~/.gemini/antigravity/theme-patch/user/（2.5 秒自动热生效）
node mods/smart-sidebar/apply.mjs

# 卸载（仅移除 smart-sidebar 区块，保留其它 user/ 插件如 Quota Bar）
node mods/smart-sidebar/apply.mjs --remove
```

## 自定义配置（`~/.gemini/antigravity/theme-patch/user/config.json`）

可在 `user/config.json` 顶层新增 `smartSidebar` 字段调整行为（不写则使用默认值）：

```json
{
  "smartSidebar": {
    "enabled": true,
    "recentFinishMinutes": 10,
    "dedupePinned": true,
    "keywords": [
      {
        "key": "urgent",
        "patterns": ["urgent", "p0"],
        "lightColor": "#B84A3E",
        "darkColor": "#DE7469"
      }
    ]
  }
}
```

## 同步上游主题更新

由于未改动任何上游文件，后续上游发布新版本时直接同步并安装即可：

```bash
git fetch upstream && git merge upstream/main && git push origin main
node install.mjs install && node install.mjs verify
```

如果本地改动了 `mods/smart-sidebar/`，再补跑一次 `node mods/smart-sidebar/apply.mjs` 即可。
