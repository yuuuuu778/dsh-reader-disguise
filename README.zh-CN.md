<div align="center">

# dsh-reader-disguise · 阅读伪装

**在 DeepSeek Harness 的对话区里读小说 —— 看起来就像一段很长的正常回答。**

[![license](https://img.shields.io/github/license/yuuuuu778/dsh-reader-disguise)](./LICENSE)
[![dsh](https://img.shields.io/badge/DeepSeek%20Harness-%E2%89%A50.2.0-4d6bfe)](https://github.com/deepseek-ai/deepseek-harness)
[![node](https://img.shields.io/badge/node-%E2%89%A520-brightgreen)](https://nodejs.org)
[![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)]()

[English](./README.md) · 简体中文

<img src="./docs/reading.png" alt="在对话区里阅读" width="860">

</div>

阅读区不是浮窗、不是侧栏、不是底栏那几行字，而是**精确覆盖在聊天记录上**：字体、字号、行距、行宽、文字颜色全部从聊天区实时量取，背景直接透出外壳（动态壁纸主题也能跟）。一按 `Esc`，整块消失，下面的真实对话一秒回到原样。

---

## ✨ 特性

| | |
|---|---|
| 🎭 **伪装成一屏回答** | 排版从 `[data-conversation-content]` 实时量取，不是"接近"而是同一套；正文不首行缩进（DeepSeek 本来就不缩进） |
| 📐 **几何贴合** | 覆盖对话滚动区，随列宽拖动、窗口缩放、侧栏开合一起变，**永不遮挡输入框** |
| ⌨️ **一键收放** | `Esc` / `Ctrl+Alt+R` / 顶栏小书按钮 / 阅读区右上角，四条路径任选 |
| 🪟 **透明背景** | 背景不涂色，直接把底下的外壳透出来 —— 静态主题、动态壁纸都能自动跟随 |
| 📚 **书架 + 目录** | 扫描你指定的文件夹，epub 按 NCX/nav 切章；封面、版权页、原书目录页也会认出来命名 |
| 🔁 **全局续读** | 换会话、换标签页，打开同一本书还是上次那段 |
| 🙈 **切会话自动收起** | 点别的会话、新建会话，阅读区静默消失，不留痕迹也不弹提示 |
| 🚫 **零痕迹** | 没有滚动条、没有页码、没有边框、没有焦点框、不能选中文字 |
| 🔒 **纯本地** | 书不上传、不联网；进度和设置存在浏览器本地 |

---

## 📦 安装

需要 **DeepSeek Harness ≥ 0.2.0**、**Node ≥ 20**。

### 方式一：插件市场（推荐）

1. 打开 DSH → **插件 → 发现 → 管理索引源…**
2. 添加索引地址：

```
https://cdn.jsdelivr.net/gh/yuuuuu778/dsh-reader-disguise@main/publish/index.json
```

3. 回到「发现」搜「阅读伪装」→ 安装 → **重启 DSH**

### 方式二：从 GitHub 直接装

```bash
dsh plugin --profile web add "github:yuuuuu778/dsh-reader-disguise"
```

### 方式三：npm

```bash
dsh plugin --profile web add dsh-reader-disguise
```

> 装完**必须重启一次 DSH**：宿主半区在进程启动时挂载路由，只刷新浏览器不够。

---

## 🚀 30 秒上手

1. **点顶栏那颗小书按钮**（在底栏 / 侧栏开关的左边）——第一次会弹出书架
2. 书架里没有书？打开设置里的「书库目录」，填上放书的文件夹（比如 `D:\Books`），保存
3. 点书名 → 开始阅读。打开后大概是这样：

```
第一章 中国社会分层概述

一、什么是社会分层

我们知道，社会分层现象是普遍存在的，我们还没有发现哪一个社会是完全没有层化现象的……
```

4. 翻页：鼠标滚轮，或 `↑` `↓` / `PageUp` `PageDown` / 空格
5. 有人过来：**`Esc`** —— 立刻变回正常对话

---

## ⌨️ 快捷键

| 键 | 作用 |
| --- | --- |
| `Esc` | **随时收起**（不用组合键，输入法组字中、焦点在输入框里都有效） |
| `→` / `←` | **下一页 / 上一页**（整屏，留 14% 重叠不跳行） |
| `↓` / `↑` | 页内往下 / 往上滚几行（和滚轮一格的手感一致） |
| `PageDown` / `PageUp` / `空格` | 下一页 / 上一页 |
| `Home` / `End` | 跳到本章开头 / 结尾 |
| `Ctrl + Alt + R` | 显示 / 隐藏阅读区 |
| `Ctrl + Alt + T` | 目录 |
| `Ctrl + Alt + B` | 书架 |
| `Ctrl + Alt + S` | 设置 |
| `Ctrl + Alt + → / ←` | 下一页 / 上一页（带修饰键版，正在输入框里打字时也能用） |

滚到章末继续往下 = 自动进下一章，滚到章首继续往上 = 回到上一章（和滚轮同一套规则）。

全部可在设置里重录；键位改乱了有「恢复默认快捷键」。

---

## ⚙️ 设置项

| 项 | 默认 | 说明 |
| --- | --- | --- |
| 跟随聊天区 | 开 | 字体、字号、行距、文字颜色全部抄聊天区 |
| 字号 / 行距 / 字距 | 16px / 1.75 / 0 | 关掉"跟随"后才生效 |
| **行宽来源** | 跟随输入框 | 跟随输入框 / 跟随消息列 / 自定义宽度 |
| 固定宽度 | 780px | 仅"自定义宽度"档生效，360–1200 |
| **背景来源** | 透出外壳 | 透出外壳（支持动态主题）/ 自定义背景色 |
| 背景颜色 | — | 仅"自定义"档生效 |
| **书库目录** | 见下 | 放 txt / epub 的文件夹 |
| 快捷键 | 见上表 | 点一下再按新组合，必须带 Ctrl 或 Alt |

**书库目录的默认值**：
- 有这个目录就用它：`D:\满汉全席\Books`（早期版本遗留）
- 否则用 `~/Documents/书架`
- 已经设置过的话，以 `$DSH_HOME/storages/reader-disguise/config.json` 里的为准

---

## 🎭 它是怎么伪装的

这不是"做一个能藏的阅读器"，而是**让界面本身变成书**。三个关键点：

**1. 排版不模仿，直接量。**
每帧从 `[data-conversation-content]` 读 `getComputedStyle`：`font-family`、`font-size`、`line-height`、`color`，一个像素都不猜。行宽按 DSH 自己的规则跟输入框对齐，所以断行位置和真实回答完全一致。

**2. 背景不涂色，直接透。**
打开阅读时，把底层的消息节点临时 `visibility: hidden`（保留布局，不影响滚动），阅读区背景设为透明 —— 于是背景就是外壳本身。**动态壁纸在动，它就在动**；不需要"取一个颜色"再模仿，不会错位。收起时用 `try/finally` + 400ms 自愈轮询保证一定还原。

**3. 破绽逐条封掉。**
没有滚动条、没有页码（进度只有 28% 透明度）、没有焦点框（`outline: none` 治好了翻页后"整页发蓝"）、不能选中文字（`user-select: none`）、切会话自动收起、鼠标不划过就看不到任何按钮。

---

## ❓ FAQ

<img src="./docs/settings.png" alt="设置面板" width="720">

**Q：为什么只支持 txt / epub？**
PDF 的文字层抽取是另一套活（版面分析、多栏、图表），做进去会让体积和复杂度翻倍。已经排在 Roadmap 里。

**Q：书放在哪？会被上传吗？**
放在你自己指定的文件夹里，插件只读不搬。**不上传、不联网、不打日志** —— 宿主侧只把文件原样发给本机浏览器。

**Q：为什么重启后才生效？**
宿主半区（Node 侧）负责注册路由和注入脚本，这些在进程启动时挂载；浏览器侧改完只要刷新页面。

**Q：换电脑进度还在吗？**
不在。进度和设置存在浏览器 `localStorage`，书本身不入库（每次现读现解析）。

**Q：会不会把我的对话藏没了？**
不会。「透出背景」只把消息节点设为 `visibility: hidden` 且保留布局，收起时还原；另外每 400ms 检查一次"阅读区关了但底层还藏着"就自动放开，卸载页面（`beforeunload`）时也会还原。

**Q：为什么顶栏多了一个图标？**
那是开关。目前不能隐藏（已列入 Roadmap）。

---

## 🔒 隐私

- 书库扫描：只读你指定目录下的 `.txt` / `.epub`
- 网络：**没有任何外部请求**，`fetch` 只打本机 `/reader-disguise/api/*`
- 存储：`localStorage`（设置 / 进度）+ `$DSH_HOME/storages/reader-disguise/config.json`（书库路径）
- 遥测：无

---

## 🗺️ Roadmap

- [ ] PDF（文字层抽取）
- [ ] 中英双语对照
- [ ] 目录内搜索
- [ ] 段落级书签与批注
- [ ] 可隐藏顶栏小书按钮
- [ ] 多语言 UI

---

## 🛠️ 开发

```bash
git clone https://github.com/yuuuuu778/dsh-reader-disguise.git
cd dsh-reader-disguise
dsh plugin --profile web add "link:$(pwd)"
```

结构：

```
index.js              宿主半区：/reader-disguise/* 路由、书库扫描、书库目录读写、index 注入
client.js             浏览器半区（可选）：把设置面板挂进 DSH 设置页
web/parser.js         解析层：zip/OPF/NCX、txt 解码、切章、段落
web/ui.js             界面层：阅读区、小书按钮、书架、目录、设置、进度
cordis.patch.yml      bundle 装载声明
```

宿主侧**没有构建步骤**：`index.js` 每次请求读盘原文发给浏览器，`?v=<mtime>` 做缓存戳，全程 `no-store`。改 `web/*.js` 刷新页面即生效；改 `index.js` 要重启 DSH。

---

## 🤝 Contributing

欢迎 issue 和 PR。提交前请确认：

- `node --check` 通过所有 `.js`
- 不引入构建步骤、不引入运行时依赖（这个插件的卖点之一就是"两个原生 JS 文件"）
- 新增的可配置项要有默认值，且默认值 = 当前行为

## 📄 License

[MIT](./LICENSE)
