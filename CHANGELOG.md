# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows [SemVer](https://semver.org/).

## [0.2.2] — 2026-12-11

### Changed

- **Page turning moved to `←` / `→`.** A page is a full screen with 14% overlap, so the last line of the previous screen stays visible and reading does not jump.
- **`↑` / `↓` now scroll a few lines inside the page** — the same distance one wheel notch moves — instead of turning the page. Scrolling past the end of a chapter advances to the next one, up past the start goes back, exactly like the wheel.
- Default modifiers follow: `Ctrl + Alt + → / ←` is the page-turn pair (previously `↑ / ↓`), so it still works while the caret sits in the composer.
- Settings label reads 下一页 / 上一页 instead of 下一屏 / 上一屏.

## [0.2.1] — 2026-12-10

### Fixed

- **A fresh install showed `书库读取失败（HTTP 500）` instead of an empty shelf.** The default library folder does not exist on someone else's machine, and the host treated "directory missing" as a server error. `GET /api/list` now always answers `200` and reports `missing` / `notDir` / `denied` separately, so the shelf can explain what is actually wrong.
- The shelf now offers a way out instead of a dead end: **选择文件夹…** (opens the system folder picker, so each user keeps books wherever they already do), **手动输入路径…** (jumps straight to the library setting), **就用默认目录** (creates the default `~/Documents/书架`), **重试**.
- **Picking your own folder is the primary action**, not creating a hard-coded one. The system picker comes from DSH's `remote.directoryPicker` through the client half (`client.js`), and falls back to typing a path when that service is unavailable.
- `POST /api/config` distinguishes `404 missing` from `400 bad` and accepts `create: true` to make the folder; the settings field retries with `create: true` when the path the user typed does not exist yet, so typing a new folder just works.
- Error text now carries the host's own reason instead of only an HTTP code.

## [0.2.0] — 2026-12-10

First public release.

### Added

- **Reading pane over the conversation column** — sits on `[data-conversation-scroll]`, follows column resize / window resize / sidebar toggles, and never covers the composer.
- **Transparent background mode** (default) — message nodes underneath get `visibility: hidden` (layout preserved), so the pane reveals the shell itself. Works with static themes *and* animated wallpaper themes. Restored via `finally`, a 400 ms self-heal poll and `beforeunload`.
- **Measure source** setting — follow composer (default) / follow message column / fixed width (360–1200px).
- **Shelf** — scans a configurable folder for `.txt` / `.epub`, shows size and resume position.
- **Table of contents** — epub chapters from NCX/nav; cover, copyright and the book's own TOC page are detected and named.
- **Global reading position** — `localStorage` keyed by book name, shared across sessions and tabs.
- **Auto-hide on session switch** — silent, no toast.
- Rebindable shortcuts with a "reset to defaults" button.
- Bilingual README (EN / 中文), MIT license, plugin icon, market index (`publish/index.json`).
- Configurable library folder, stored in `$DSH_HOME/storages/reader-disguise/config.json`, with a legacy-path and home-directory fallback.

### Changed

- Background is no longer sampled from an opaque ancestor; it is revealed instead. Sampling remains as the "custom colour" fallback.
- Width is clamped to 360–1200px (was hard-coded 420–1000).

### Fixed

- **Whole pane turned blue after a keyboard page turn** — Chromium's focus ring on a `tabindex="-1"` element. Fixed with `outline: none`, `user-select: none`, and `preventDefault` on the text layer's `mousedown`.
- **Book button did nothing** — the same element had two `click` handlers (one in the builder, one in `wire()`), so `toggle()` ran twice: open then immediately close. Now bound once.
- **Hide shortcut was unreliable** — three causes: `isComposing` swallowed every key while an IME was composing; Windows reports `Ctrl+Alt+<letter>` as AltGr (only `altKey` set); and a missing DOM node aborted the rest of `wire()`, so the keydown listener was never attached. All three fixed.
- Library folder was hard-coded to a developer-specific path, leaving every other installation with an empty shelf.

### Known limitations

- No PDF support.
- The top-bar book button cannot be hidden yet.
- Progress does not sync across machines.
