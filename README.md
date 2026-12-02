# dsh-open-native

三件事都交回系统处理：

- **点交付卡片** → 用**系统默认程序**打开文件（`.xlsx` 就是 WPS），不再跳进 DSH 右侧的内置预览。
- **点正文里的文件引用**（那种带 📄 图标的蓝色 chip，比如「文件名: 某某.docx」）→ 同样用**系统默认程序**打开，不再在侧边栏里预览。
- **点正文里的链接** → 用**系统默认浏览器**打开，不再落进 DSH 的内置浏览器侧边栏。

## 为什么需要它

DSH 把这些动作都收进了自己的界面里，而且没有设置项能改：

- **交付卡片**（`present` 出来的文件那个卡片）把两件事刻意分开了：点卡片本体 = 在右侧
  Sidebar 内嵌预览；用系统默认程序打开 = 卡片上另一个独立的分体按钮「打开（默认）」。
  本插件把前者改成后者。
- **正文里的文件引用**：`@某文件` 会被渲染成一个可点的 chip，点了在侧边栏里预览。
  想用系统程序打开得先预览再另找入口，本插件让它一点就走系统。
- **正文里的链接**：DSH 有自己的浏览器侧边栏，点链接会往里开；想用系统浏览器得再点工具栏
  上那个「在外部打开」的小图标。本插件省掉这一步，点链接直接就出去。

> 注意：这个插件只负责「走哪条打开通道」。文件最终由哪个程序接管，仍然取决于
> Windows 对那个扩展名的默认程序关联。如果点开发现是微软 Office 而不是 WPS，
> 那是系统关联的问题（`FileExts\.xlsx\UserChoice` 的哈希失效），不是插件的问题。
>
> 链接同理：最终用哪个浏览器，取决于 Windows 对 `http/https` 的默认协议处理。

## 怎么做的

改动全在浏览器端，不碰 DSH 本体（不改 `app.asar`，升级不会丢）。

**交付卡片**

- DSH 的卡片里那个铺满整块的预览按钮，`title` 属性上挂的就是解析后的绝对路径
  （`resolveWorkspacePath(cwd, file.path)`）。
- 原生打开的通道是宿主的 `session.openWorkspacePath({ path })`。
- 本插件在 `document` 的**捕获阶段**监听 `click`：命中 `[data-presented-file]` 卡片、
  且不是点在卡片右下角的动作按钮上时 → `preventDefault()` 掉原来的预览 →
  改调 `session.openWorkspacePath`。

**正文里的文件引用（内联 chip）**

- 这类 chip 由 `@deepseek-ai/dsh-client-ui-reference` 的 `FileReference` 渲染，
  `title` 上挂的是**原始 token**：内联引用是 `@路径` 或 `@"带 空格的路径"`；
  而 deliverables 的 `producedFileMentions` 生成的提及，`title` 上是**裸绝对路径**。
- 两种形态都要认，所以插件**不认具体标签、也不认具体类名**，只看两件事：
  `title` 上像不像路径（`C:\` / `C:/` / `\\` / `/` 开头，允许一个 `@` 前缀和一层引号），
  以及这个元素能不能点（`button` / `a` / `[role="button"]`，或它的父元素是这几种）。
- 命中的路径统一剥掉 `@` 和成对引号，再调 `session.openWorkspacePath`。

**链接**

- 命中 `a[href]` 且 `href` 是 `http:` / `https:` / `mailto:` 时 →
  `preventDefault()` + `stopPropagation()` → `window.open(url, "_blank", "noopener,noreferrer")`。
- 这里用的是和 DSH 自己「在外部打开」按钮**完全同一套**做法
  （见 `@deepseek-ai/dsh-client-ui-sidebar-browser` 里的那个工具栏按钮），
  桌面端会经宿主的 `windowOpenHandler` 落到系统浏览器上。
- 站内锚点（`#foo`）、相对路径、应用内部路由一律不碰，交回 DSH 自己处理。

**三条路谁先谁后**

链接 → 卡片 → 内联 chip。先判链接是为了「卡片万一被整体包成 `<a>`」时不把后面的路挡死
（取不到外链就不 `return`，继续往下走）；卡片排在内联 chip 前面，是因为卡片里的动作按钮
语义更细（打开 / 在文件夹中显示），得用卡片那套精确规则先处理掉。

## 保留原来的行为

**按住 Shift（或 Ctrl / Alt / Cmd）** 点击，仍然走 DSH 原本的处理：

- 点卡片 / 点内联文件引用 → DSH 内置的侧边栏预览
- 点链接 → DSH 的内置浏览器侧边栏

## 安装

这是一个标准的 DSH 插件包（`dsh.bundle.patch` + `dsh.client`）：

```sh
dsh plugin --profile desktop add dsh-open-native
# 或者用本地打包好的文件：
dsh plugin --profile desktop add file:/绝对路径/dsh-open-native-1.3.0.tgz
```

装完在 DSH 可视化页面的「插件」面板里就能看到它（标题「原生打开」，带图标），
可随时启用/停用。

## 包装内容

| 文件 | 作用 |
|---|---|
| `lib/index.js` | 宿主半区：不注册任何服务，只为让 bundle 能被加载 |
| `lib/client.js` | 客户端半区：捕获阶段的点击拦截，真正干活的部分 |
| `cordis.patch.yml` | bundle 补丁，把本插件挂进 profile |
| `icon.svg` | 插件面板里的图标（`package.json` 的 `icon` 字段） |
| `locale/en.json`、`locale/zh.json`、`locale/zh-CN.json` | 面板里显示的名称与描述 |

`package.json` 里的 `dsh.engines.dsh` 声明了适用的 DSH 版本（`>=0.2.0-rc.2`），
是给插件市场做兼容判断用的元数据。

## 排错

按 F12 打开开发者工具，看 Console 里有没有 `[dsh-open-native]` 开头的警告：

- `宿主没有受理原生打开` → 宿主拒绝了这次调用（路径不在会话工作区内，或宿主没装
  原生打开能力）。
- `调用 window.open 失败` → 浏览器拦了这次弹窗。
- 什么都没打出来 → 说明点击没被识别成卡片 / 内联文件 / 链接，多半是 DSH 改了 DOM 结构
  （见下）。

## 它可能在什么时候坏

插件靠这几个 DOM 特征认目标，DSH 大版本更新后可能要跟着调：

- 卡片容器：`[data-presented-file]`
- 预览按钮：`button` 的 class 里含 `cardPreview`
- 内联文件 chip：`[title]` 上像路径 + 元素可点击（**不依赖标签、不依赖类名**）
- 链接：`a[href]`（另加 `http/https/mailto` 前缀白名单）

都在 `lib/client.js` 顶部的常量里。改完记得重新打包并向 profile 重装一次。

预览按钮那条有退路：类名对不上时，插件会退回「卡片里第一个 `title` 是绝对路径的按钮」，
所以 DSH 单纯重命名 CSS module 不会让它整个失效——**真正会一击致命的是卡片容器标记**。

内联 chip 那条最稳：它认的是 `title` 的内容而不是类名，DSH 怎么改样式都不影响；
可能变的只有「路径挂在哪个属性上」——如果哪天不再挂 `title`，这里要跟着换。

链接那条也相对稳：`a[href]` 是 HTML 标准。真正可能变的是「DSH 打开外链的方式」
——如果哪天它不再走 `window.open`，这里要跟着换。

另外路径必须真的像路径（`C:\`、`C:/`、`\\`、`/` 开头）才会被打开，避免把 `title`
上的普通文案当成路径去调宿主。

## 版本

- **1.3.0** — 新增：正文里的内联文件引用（`@路径` chip）也用系统默认程序打开；
  路径识别兼容 `@路径` / `@"带 空格路径"` / 裸绝对路径三种写法。
- **1.2.0** — 新增：点正文链接用系统默认浏览器打开。
- **1.1.1** — 修好 `package.json` 里的仓库地址与作者（换到公开的个人账号）。
- **1.1.0** — 预览按钮识别加了退路；路径改为从「这一下真正点到的按钮」上取，
  卡片里出现多个文件时不会认错。
- **1.0.0** — 首个版本。
