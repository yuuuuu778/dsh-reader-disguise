<div align="center">

# dsh-reader-disguise

**Read novels inside the DeepSeek Harness conversation column — it looks like one very long assistant answer.**

[![npm version](https://img.shields.io/badge/npm-coming%20soon-lightgrey)](https://www.npmjs.com/package/dsh-reader-disguise)
[![license](https://img.shields.io/github/license/yuuuuu778/dsh-reader-disguise)](./LICENSE)
[![dsh](https://img.shields.io/badge/DeepSeek%20Harness-%E2%89%A50.2.0-4d6bfe)](https://github.com/deepseek-ai/deepseek-harness)
[![node](https://img.shields.io/badge/node-%E2%89%A520-brightgreen)](https://nodejs.org)
[![platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)]()

[English](./README.md) · [简体中文](./README.zh-CN.md)

<img src="./docs/reading.png" alt="Reading inside the conversation column" width="860">

</div>

The reading pane is not a floating window, not a sidebar, not a few lines in the bottom panel. It **covers the chat transcript exactly**: font family, size, line height, measure and text colour are measured live from the conversation area, and the background is left transparent so the shell itself shows through — including animated wallpaper themes. Press `Esc` and the whole thing vanishes; the real conversation is back in the same frame.

English · [简体中文](./README.zh-CN.md)

---

## ✨ Features

| | |
|---|---|
| 🎭 **Looks like an answer** | Typography is measured from `[data-conversation-content]` every frame — not "close to", the same values. No first-line indent, because DeepSeek never indents. |
| 📐 **Geometry follows the chat** | Sits on the conversation scroll area, follows column resize, window resize and sidebar toggles, and **never covers the composer**. |
| ⌨️ **Four ways to toggle** | `Esc` / `Ctrl+Alt+R` / a book button in the top bar / a button in the pane itself. |
| 🪟 **Transparent background** | The pane does not paint a colour; it reveals the shell behind it, so static themes *and* animated wallpapers stay in sync. |
| 📚 **Shelf + table of contents** | Scans a folder you choose; epub chapters come from the NCX/nav, with cover / copyright / original TOC pages named properly. |
| 🔁 **Resume anywhere** | Same book, same position, across sessions and tabs. |
| 🙈 **Hides on session switch** | Clicking another session (or starting a new one) silently closes the pane. |
| 🚫 **No trace** | No scrollbar, no page numbers, no borders, no focus ring, no text selection. |
| 🔒 **Local only** | Books are never uploaded; settings and progress live in your browser. |

---

## 📦 Install

Requires **DeepSeek Harness ≥ 0.2.0** and **Node ≥ 20**.

### Via the plugin market (recommended)

1. DSH → **Plugins → Discover → Manage index sources…**
2. Add:

```
https://cdn.jsdelivr.net/gh/yuuuuu778/dsh-reader-disguise@main/publish/index.json
```

3. Search for "Reader Disguise" → install → **restart DSH**

### From GitHub

```bash
dsh plugin --profile web add "github:yuuuuu778/dsh-reader-disguise"
```

### From npm

```bash
dsh plugin --profile web add dsh-reader-disguise
```

> **A restart is required.** The host half registers routes at process start; refreshing the browser alone is not enough.

---

## 🚀 Quick start

1. **Click the small book button** in the top bar (left of the bottom-panel and right-sidebar toggles) — the shelf opens the first time.
2. Empty shelf? Open settings → **Library folder**, type the folder that holds your books (e.g. `D:\Books`), save.
3. Click a book title. It renders like this:

```
第一章 中国社会分层概述

一、什么是社会分层

我们知道，社会分层现象是普遍存在的，我们还没有发现哪一个社会是完全没有层化现象的……
```

4. Turn pages with the wheel, or `↑` `↓` / `PageUp` `PageDown` / `Space`.
5. Someone walks over: press **`Esc`** — it is a normal chat again.

---

## ⌨️ Shortcuts

| Key | Action |
| --- | --- |
| `Esc` | **Hide immediately** (no modifier; works while an IME is composing and while focus is in the composer) |
| `→` / `←` | **Next / previous page** (a full screen, with 14% overlap so no line is lost) |
| `↓` / `↑` | Scroll a few lines down / up inside the page (same feel as one wheel notch) |
| `PageDown` / `PageUp` / `Space` | Next / previous page |
| `Home` / `End` | Jump to the start / end of this chapter |
| `Ctrl + Alt + R` | Show / hide the reading pane |
| `Ctrl + Alt + T` | Table of contents |
| `Ctrl + Alt + B` | Shelf |
| `Ctrl + Alt + S` | Settings |
| `Ctrl + Alt + → / ←` | Next / previous page (with modifiers, so it also works while typing in the composer) |

Keep scrolling past the end of a chapter and it advances to the next one; scroll up past the start and it goes back — the same rule the wheel follows.

All rebindable in settings; there is a "reset to defaults" button too.

---

## ⚙️ Settings

| Option | Default | Notes |
| --- | --- | --- |
| Follow chat styling | on | Font, size, line height and text colour copied from the conversation area |
| Font size / line height / letter spacing | 16px / 1.75 / 0 | Used only when "follow" is off |
| **Measure source** | Follow composer | Follow composer / follow message column / fixed width |
| Fixed width | 780px | Only for the "fixed" mode, 360–1200 |
| **Background source** | Reveal shell | Reveal shell (works with animated themes) / custom colour |
| Background colour | — | Only for "custom" |
| **Library folder** | see below | Where your `.txt` / `.epub` files live |
| Shortcuts | see table | Click, then press the new combo (Ctrl or Alt required) |

**Library folder defaults:** the legacy `D:\满汉全席\Books` if it exists, otherwise `~/Documents/书架`; once set, `$DSH_HOME/storages/reader-disguise/config.json` wins.

---

## 🎭 How the disguise works

The goal is not "a reader you can hide" — it is **letting the interface itself become the book**. Three ideas:

**1. Measure, don't imitate.**
Every frame reads `getComputedStyle` on `[data-conversation-content]`: `font-family`, `font-size`, `line-height`, `color`. The measure matches the composer width, so line breaks land exactly where a real answer's would.

**2. Reveal, don't paint.**
While reading, the message nodes underneath get `visibility: hidden` (layout preserved, scrolling unaffected) and the pane's background is transparent — so the background *is* the shell. Animated wallpapers keep animating; nothing has to be sampled or matched. Restoration is guaranteed by `try/finally`, a 400 ms self-heal poll, and a `beforeunload` handler.

**3. Close the tells.**
No scrollbar, a progress hint at 28% opacity, `outline: none` (fixes the "whole pane turns blue after a page turn" artifact), `user-select: none`, auto-hide on session switch, and no buttons unless the pointer comes near.

---

## ❓ FAQ

<img src="./docs/settings.png" alt="Settings" width="720">

**Why only txt / epub?**
PDF text extraction is a different project (layout analysis, columns, figures). It is on the roadmap rather than in the first release.

**Where are my books? Are they uploaded?**
In the folder you pick. The plugin reads, never moves. **Nothing is uploaded, no network calls, no logs** — the host half just streams the file to your own browser.

**Why does it need a restart?**
The host half registers routes and injects the loader at process start. The browser half only needs a refresh.

**Do I keep my position on another machine?**
No. Progress and settings live in `localStorage`; books are re-read from disk each time.

**Can it hide my conversation for good?**
No. "Reveal shell" only sets `visibility: hidden` on message nodes; it is restored on hide, self-healed every 400 ms, and released on `beforeunload`.

---

## 🔒 Privacy

- Library scan: reads only `.txt` / `.epub` in the folder you choose
- Network: **no external requests**; `fetch` only hits local `/reader-disguise/api/*`
- Storage: `localStorage` (settings, progress) + `$DSH_HOME/storages/reader-disguise/config.json` (library path)
- Telemetry: none

---

## 🗺️ Roadmap

- [ ] PDF support (text layer extraction)
- [ ] Bilingual side-by-side
- [ ] Search inside the table of contents
- [ ] Paragraph bookmarks and notes
- [ ] Option to hide the top-bar book button
- [ ] i18n for the UI

---

## 🛠️ Development

```bash
git clone https://github.com/yuuuuu778/dsh-reader-disguise.git
cd dsh-reader-disguise
dsh plugin --profile web add "link:$(pwd)"
```

Layout:

```
index.js              host half: /reader-disguise/* routes, library scan, library path config, index injection
client.js             browser half (optional): mounts the settings panel into DSH Settings
web/parser.js         parsing: zip/OPF/NCX, txt decoding, chapter splitting, paragraphs
web/ui.js             UI: reading pane, book button, shelf, TOC, settings, progress
cordis.patch.yml      bundle declaration
```

There is **no build step** on the host side: `index.js` reads the files off disk per request, `?v=<mtime>` busts the cache, `no-store` throughout. Editing `web/*.js` needs only a page refresh; editing `index.js` needs a DSH restart.

---

## 🤝 Contributing

Issues and PRs welcome. Before submitting:

- `node --check` passes on every `.js`
- no build step, no runtime dependencies (two plain JS files is the point)
- every new option has a default that equals current behaviour

## 📄 License

[MIT](./LICENSE)
