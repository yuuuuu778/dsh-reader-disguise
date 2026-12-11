/**
 * dsh-reader-disguise —— 界面层（浏览器）
 *
 * 一个 body 级 Shadow DOM 宿主，里面装四样东西：
 *   #reading  阅读区：精确贴在对话滚动区上，排版抄聊天区，不遮输入框
 *   #bookbtn  右上角小书按钮（在底栏/侧栏开关左边），点一下显示或藏起来
 *   #shelf / #toc / #settings  三个弹层
 *   #toast
 *
 * 全部自绘，不依赖任何插件的槽位；对外的入口挂在 globalThis.__readerDisguise。
 */
(function (global) {
  'use strict'

  if (global.__dshReaderDisguiseUI__) return
  global.__dshReaderDisguiseUI__ = 1

  const HOST_ID = 'dsh-reader-disguise-host'
  const SETTINGS_KEY = 'reader-disguise:settings'
  const CURRENT_KEY = 'reader-disguise:current'
  const POS_PREFIX = 'reader-disguise:pos:'

  const DEFAULT_KEYS = {
    toggle: { code: 'KeyR', ctrl: true, alt: true },
    next: { code: 'ArrowRight', ctrl: true, alt: true },
    prev: { code: 'ArrowLeft', ctrl: true, alt: true },
    toc: { code: 'KeyT', ctrl: true, alt: true },
    shelf: { code: 'KeyB', ctrl: true, alt: true },
    settings: { code: 'KeyS', ctrl: true, alt: true },
  }

  /** toggle 额外的固定别名：Esc 任何时候都能收起，不参与录制、不会被改掉。 */
  const ESC_HINT = 'Esc'

  const KEY_LABELS = {
    toggle: '显示 / 隐藏阅读',
    next: '下一页',
    prev: '上一页',
    toc: '目录',
    shelf: '书架',
    settings: '设置',
  }

  const DEFAULT_SETTINGS = {
    followChat: true,
    fontSize: 16,
    lineHeight: 1.75,
    letterSpacing: 0,
    color: '',
    background: '',
    measure: 0,
    /** 行宽来源：composer = 跟输入框（默认），content = 跟消息列，fixed = 自定义像素 */
    widthMode: 'composer',
    /** 背景来源：auto = 透出外壳（支持动态壁纸），custom = 用下面的颜色 */
    backgroundMode: 'auto',
    keys: DEFAULT_KEYS,
  }

  const state = {
    book: null,
    chapter: 0,
    visible: false,
    typo: null,
    meta: new Map(),
    sessionId: '',
  }

  let host, shadow
  let reading, paper, flow, toolbar, hud, bookBtn
  let shelfEl, shelfList, tocEl, tocList, settingsEl, toastEl
  let shelfOpen = false
  let tocOpen = false
  let settingsOpen = false
  let recording = null
  let toastTimer = 0
  let geoRaf = 0
  let geoProxy = null
  let sessionObserver = null
  let sessionCounter = 0

  /* ------------------------------------------------------------- settings */

  function loadSettings() {
    const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
    try {
      const raw = localStorage.getItem(SETTINGS_KEY)
      if (!raw) return settings
      const saved = JSON.parse(raw)
      if (!saved || typeof saved !== 'object') return settings
      if (typeof saved.followChat === 'boolean') settings.followChat = saved.followChat
      for (const key of ['fontSize', 'lineHeight', 'letterSpacing', 'measure']) {
        if (Number.isFinite(saved[key]) && saved[key] > 0) settings[key] = saved[key]
      }
      if (typeof saved.color === 'string') settings.color = saved.color
      if (typeof saved.background === 'string') settings.background = saved.background
      if (saved.widthMode === 'composer' || saved.widthMode === 'content' || saved.widthMode === 'fixed') {
        settings.widthMode = saved.widthMode
      }
      if (saved.backgroundMode === 'auto' || saved.backgroundMode === 'custom') {
        settings.backgroundMode = saved.backgroundMode
      }
      if (saved.keys && typeof saved.keys === 'object') {
        for (const name of Object.keys(DEFAULT_KEYS)) {
          const value = saved.keys[name]
          if (value && typeof value.code === 'string' && value.code) {
            settings.keys[name] = {
              code: value.code,
              ctrl: Boolean(value.ctrl),
              alt: Boolean(value.alt),
              shift: Boolean(value.shift),
            }
          }
        }
      }
    } catch {
      /* 坏数据回默认 */
    }
    return settings
  }

  let settings = loadSettings()

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
    } catch {
      /* 存不下就算了 */
    }
  }

  function keyLabel(key) {
    if (!key) return ''
    const parts = []
    if (key.ctrl) parts.push('Ctrl')
    if (key.alt) parts.push('Alt')
    if (key.shift) parts.push('Shift')
    let name = key.code
    if (name.startsWith('Key')) name = name.slice(3)
    else if (name.startsWith('Digit')) name = name.slice(5)
    else if (name === 'ArrowDown') name = '↓'
    else if (name === 'ArrowUp') name = '↑'
    else if (name === 'ArrowLeft') name = '←'
    else if (name === 'ArrowRight') name = '→'
    else if (name === 'Space') name = 'Space'
    parts.push(name)
    return parts.join(' + ')
  }

  function matchKey(event, key) {
    if (!key) return false
    const wantCtrl = Boolean(key.ctrl)
    const wantAlt = Boolean(key.alt)
    const wantShift = Boolean(key.shift)
    const letter = key.code.startsWith('Key') ? key.code.slice(3) : ''
    const codeHit = event.code === key.code
    const keyHit = letter !== '' && String(event.key || '').toLowerCase() === letter.toLowerCase()
    if (!codeHit && !keyHit) return false
    if (event.shiftKey !== wantShift) return false
    // 关键：Windows 上 Ctrl+Alt+字母 常被浏览器当成 AltGr，此时 ctrlKey 会被吃掉、
    // 只报 altKey。所以「Ctrl+Alt」这种组合两种形态都认。
    if (wantCtrl && wantAlt) return event.altKey === true
    return event.ctrlKey === wantCtrl && event.altKey === wantAlt
  }

  /* ---------------------------------------------------------------- toast */

  function toast(message, duration) {
    if (!toastEl) return
    toastEl.textContent = String(message || '')
    toastEl.classList.add('on')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), duration || 2200)
  }

  /* ------------------------------------------------------------- 样式 */

  const STYLE = `
  :host { all: initial; }
  * { box-sizing: border-box; }

  /* 阅读区：贴在对话区上，本身不参与页面布局 */
  #reading {
    position: fixed;
    display: none;
    overflow: hidden;
    z-index: 1;
    pointer-events: auto;
    background: var(--rd-bg, #191a1c);
    color: var(--rd-color, #e6e8ee);
    font-family: var(--rd-font, system-ui, sans-serif);
    font-size: var(--rd-size, 16px);
    line-height: var(--rd-lh, 1.75);
    letter-spacing: var(--rd-ls, 0);
    /* 不漏破绽：焦点框、选区高亮、输入光标一律不出现 */
    outline: none !important;
    user-select: none;
    -webkit-user-select: none;
    caret-color: transparent;
  }
  #reading:focus, #reading:focus-visible, #reading:focus-within { outline: none !important; }
  #reading ::selection { background: transparent; }
  #reading.on { display: block; }

  #paper {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: none;
    padding: 0 0 8vh;
    user-select: none;
    -webkit-user-select: none;
  }
  #paper::-webkit-scrollbar { width: 0; height: 0; }

  #flow {
    width: var(--rd-measure, 780px);
    max-width: calc(100% - 32px);
    margin: 0 auto;
    padding-top: 4px;
  }

  #flow .ch-title {
    margin: 28px 0 18px;
    font-size: 1.28em;
    font-weight: 600;
    line-height: 1.5;
    letter-spacing: 0.01em;
  }
  #flow p {
    margin: 0 0 0.95em;
    text-indent: 0;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  #flow .ch-title:first-child { margin-top: 12px; }

  /* 幽灵工具条：平时看不见，鼠标靠近右上角才浮出来 */
  #toolbar {
    position: absolute;
    top: 6px;
    right: 10px;
    display: flex;
    gap: 6px;
    opacity: 0;
    transition: opacity 140ms linear;
    pointer-events: none;
  }
  #reading:hover #toolbar { opacity: 0.35; pointer-events: auto; }
  #toolbar:hover { opacity: 0.95 !important; }
  #toolbar button {
    font: inherit;
    font-size: 12px;
    line-height: 20px;
    padding: 3px 9px;
    color: inherit;
    background: color-mix(in srgb, currentColor 10%, transparent);
    border: 0;
    border-radius: 7px;
    cursor: pointer;
    backdrop-filter: blur(6px);
  }
  #toolbar button:hover { background: color-mix(in srgb, currentColor 20%, transparent); }

  #hud {
    position: absolute;
    right: 12px;
    bottom: 6px;
    font-size: 11px;
    line-height: 16px;
    font-variant-numeric: tabular-nums;
    opacity: 0.28;
    pointer-events: none;
  }

  /* 右上角小书按钮 */
  #bookbtn {
    position: fixed;
    display: none;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--rd-btn-color, rgba(255,255,255,0.62));
    cursor: pointer;
    pointer-events: auto;
    z-index: 5;
  }
  #bookbtn.on { display: flex; }
  #bookbtn:hover { background: var(--rd-btn-hover, rgba(255,255,255,0.1)); }
  #bookbtn.active { color: var(--rd-btn-active, #7fb6ff); }

  /* 弹层通用 */
  .modal { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; z-index: 20; pointer-events: auto; }
  .modal.on { display: flex; }
  .mask { position: absolute; inset: 0; background: rgba(4, 6, 10, 0.58); }
  .card {
    position: relative;
    width: min(680px, calc(100vw - 48px));
    max-height: min(76vh, 720px);
    display: flex;
    flex-direction: column;
    background: #171a21;
    color: #e6e9ef;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 14px;
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
    font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    font-size: 13px;
    overflow: hidden;
  }
  .card header { display: flex; align-items: center; gap: 10px; padding: 13px 16px 10px; }
  .card h1 { margin: 0; font-size: 14px; font-weight: 600; flex: 1; }
  .card .count { color: rgba(230, 233, 239, 0.42); font-size: 11px; font-variant-numeric: tabular-nums; }
  .card button {
    font: inherit; color: inherit;
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 8px;
    padding: 5px 11px;
    cursor: pointer;
  }
  .card button:hover { background: rgba(255,255,255,0.12); }
  .card button.primary { background: #2b6cd4; border-color: #2b6cd4; color: #fff; }
  .card button.primary:hover { background: #3478e6; }
  .card footer { padding: 8px 16px 11px; font-size: 11px; color: rgba(230,233,239,0.36); border-top: 1px solid rgba(255,255,255,0.07); }

  /* 书架 */
  #shelf-list { flex: 1; overflow: auto; padding: 4px 10px 12px; }
  .book {
    display: flex; align-items: center; gap: 12px;
    padding: 10px 12px; border-radius: 10px; cursor: pointer;
  }
  .book:hover { background: rgba(255,255,255,0.055); }
  .book .cover {
    width: 34px; height: 46px; flex: none; border-radius: 4px;
    background: linear-gradient(160deg, rgba(255,255,255,0.16), rgba(255,255,255,0.04));
    display: flex; align-items: center; justify-content: center;
    font-size: 10px; color: rgba(255,255,255,0.5); letter-spacing: 0.05em;
  }
  .book .main { flex: 1; min-width: 0; }
  .book .title { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .book .sub { font-size: 11px; color: rgba(230,233,239,0.42); margin-top: 3px; display: flex; gap: 10px; }
  .book .bar { height: 3px; border-radius: 2px; background: rgba(255,255,255,0.1); margin-top: 6px; overflow: hidden; }
  .book .bar i { display: block; height: 100%; background: #2b6cd4; }
  .book.active .title { color: #9fc4ff; }
  .empty { padding: 26px 12px; text-align: center; color: rgba(230,233,239,0.4); font-size: 12px; line-height: 1.9; }

  /* 目录 */
  #toc-list { flex: 1; overflow: auto; padding: 2px 8px 10px; }
  .toc-row { display: flex; align-items: baseline; gap: 10px; padding: 7px 10px; border-radius: 8px; cursor: pointer; }
  .toc-row:hover { background: rgba(255,255,255,0.05); }
  .toc-row .no { width: 32px; flex: none; text-align: right; color: rgba(230,233,239,0.32); font-size: 11px; font-variant-numeric: tabular-nums; }
  .toc-row .name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .toc-row .len { flex: none; color: rgba(230,233,239,0.3); font-size: 11px; font-variant-numeric: tabular-nums; }
  .toc-row.active { background: rgba(43,108,212,0.18); }
  .toc-row.active .name { color: #9fc4ff; }

  /* 设置 */
  #settings-body { flex: 1; overflow: auto; padding: 4px 16px 14px; }
  .row { display: flex; align-items: center; gap: 10px; margin: 9px 0; }
  .row label { width: 96px; flex: none; color: rgba(230,233,239,0.66); font-size: 12px; }
  .row input[type=range] { flex: 1; accent-color: #2b6cd4; }
  .row input[type=color] { width: 42px; height: 22px; padding: 0; border: 1px solid rgba(255,255,255,0.18); border-radius: 5px; background: transparent; cursor: pointer; flex: none; }
  .row output { width: 54px; text-align: right; font-size: 12px; color: rgba(230,233,239,0.55); font-variant-numeric: tabular-nums; }
  .row .hint { font-size: 11px; color: rgba(230,233,239,0.36); }
  .row input[type=checkbox] { accent-color: #2b6cd4; }
  .row .text-input {
    flex: 1 1 240px; min-width: 0;
    font: inherit; font-size: 12px;
    color: #e6e9ef;
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 7px;
    padding: 5px 9px;
  }
  .row .text-input:focus { outline: none; border-color: #2b6cd4; }
  .row.disabled { opacity: 0.45; }
  .section { margin: 16px 0 6px; font-size: 12px; color: rgba(230,233,239,0.5); border-top: 1px solid rgba(255,255,255,0.07); padding-top: 12px; }
  .keys { display: flex; flex-wrap: wrap; gap: 6px; }
  .keychip { font-size: 11px; padding: 4px 9px; border-radius: 7px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); cursor: pointer; color: rgba(230,233,239,0.72); }
  .keychip b { color: #9fc4ff; font-weight: 600; }
  .keychip.rec { border-color: #2b6cd4; color: #9fc4ff; }

  /* 提示 */
  #toast {
    position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%);
    max-width: min(560px, calc(100vw - 40px));
    padding: 7px 14px; border-radius: 9px;
    background: rgba(18,20,26,0.94);
    border: 1px solid rgba(255,255,255,0.09);
    color: rgba(232,236,244,0.92);
    font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    font-size: 12px; pointer-events: none; opacity: 0;
    transition: opacity 160ms linear; z-index: 30;
  }
  #toast.on { opacity: 1; }
  `

  const BOOK_ICON =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6.5A2.5 2.5 0 0 1 4 17.5Z"/>' +
    '<path d="M8 3v18"/><path d="M12 8h4"/><path d="M12 12h4"/></svg>'

  const MARKUP = `
  <div id="reading" tabindex="-1">
    <div id="paper"><div id="flow"></div></div>
    <div id="toolbar">
      <button id="tb-toc" title="目录">目录</button>
      <button id="tb-shelf" title="书架">书架</button>
      <button id="tb-hide" title="收起（Esc）">收起</button>
    </div>
    <div id="hud"></div>
  </div>

  <button id="bookbtn" title="显示 / 隐藏阅读">${BOOK_ICON}</button>

  <div class="modal" id="shelf">
    <div class="mask" data-close="shelf"></div>
    <div class="card">
      <header>
        <h1>书架</h1>
        <span class="count" id="shelf-dir"></span>
        <button data-close="shelf">关闭</button>
      </header>
      <div id="shelf-list"></div>
      <footer>点书打开 · <span id="shelf-key"></span> 随时唤起 · 进度全局共用</footer>
    </div>
  </div>

  <div class="modal" id="toc">
    <div class="mask" data-close="toc"></div>
    <div class="card">
      <header>
        <h1>目录</h1>
        <span class="count" id="toc-count"></span>
        <button data-close="toc">关闭</button>
      </header>
      <div id="toc-list"></div>
      <footer>↑ ↓ 选择 · Enter 跳过去 · Esc 关闭</footer>
    </div>
  </div>

  <div class="modal" id="settings">
    <div class="mask" data-close="settings"></div>
    <div class="card">
      <header>
        <h1>阅读器设置</h1>
        <button data-close="settings">关闭</button>
      </header>
      <div id="settings-body"></div>
      <footer>改动立即生效，存在本机浏览器里</footer>
    </div>
  </div>

  <div id="toast"></div>
  `

  /* -------------------------------------------------------- 几何与排版 */

  /** shadow 内部取节点：document.getElementById 看不到影子树。 */
  function $(id) {
    return shadow ? shadow.querySelector('#' + id) : null
  }

  /** rgb()/rgba() 文本 → 指定透明度的 rgba()，给小书按钮上色用。 */
  function withAlpha(color, alpha) {
    const text = String(color || '').trim()
    const rgb = /^rgba?\(([^)]+)\)$/i.exec(text)
    if (!rgb) return 'rgba(255,255,255,' + alpha + ')'
    const parts = rgb[1].split(/[,/\s]+/).filter(Boolean).map(Number)
    if (parts.length < 3) return 'rgba(255,255,255,' + alpha + ')'
    return 'rgba(' + parts[0] + ',' + parts[1] + ',' + parts[2] + ',' + alpha + ')'
  }

  function conversationScrollEl() {
    return document.querySelector('[data-conversation-scroll]')
      || document.querySelector('[data-conversation-content]')?.parentElement
      || null
  }

  function conversationContentEl() {
    return document.querySelector('[data-conversation-content]') || null
  }

  function opaqueBackground(el) {
    let node = el
    while (node && node !== document.documentElement) {
      const bg = getComputedStyle(node).backgroundColor
      if (bg && bg !== 'transparent' && !/rgba\(0, 0, 0, 0\)/.test(bg)) return bg
      node = node.parentElement
    }
    return ''
  }

  /** 从聊天区现量一份样式。量不到就返回 null，调用方保留上一次的结果。 */
  function measureChat() {
    const el = conversationContentEl()
    if (!el) return null
    const cs = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    // 两个候选宽度都量下来，具体用哪个由设置里的「行宽来源」决定：
    // composer = 输入框宽度（默认，看起来像一屏正常的回答），content = 消息列宽度。
    let composerWidth = Math.round(rect.width)
    const composer = document.querySelector('[data-composer-card], [data-composer-dock]')
    if (composer) {
      const seat = composer.getBoundingClientRect()
      if (seat.width > 320) composerWidth = Math.round(seat.width)
    }
    return {
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      lineHeight: cs.lineHeight,
      color: cs.color,
      background: opaqueBackground(el),
      contentWidth: Math.round(rect.width),
      composerWidth,
    }
  }

  function clampWidth(value) {
    return Math.max(360, Math.min(1200, Math.round(Number(value) || 780)))
  }

  /** 按「行宽来源」算这一屏正文该多宽。 */
  function resolveWidth() {
    const typo = state.typo || {}
    const mode = settings.widthMode || 'composer'
    if (mode === 'fixed') return clampWidth(settings.measure || 780)
    if (mode === 'content') return clampWidth(typo.contentWidth || settings.measure)
    return clampWidth(typo.composerWidth || settings.measure)
  }

  function refreshTypo() {
    if (settings.followChat) {
      const measured = measureChat()
      if (measured) state.typo = measured
    }
    const typo = state.typo || {}
    const follow = settings.followChat && state.typo
    const size = follow ? typo.fontSize : settings.fontSize + 'px'
    const lh = follow ? typo.lineHeight : settings.lineHeight
    const color = follow ? typo.color : (settings.color || '#e6e8ee')
    // 背景两档：auto 透出外壳（动态壁纸/主题自动跟随），custom 用下面选的颜色。
    const autoBg = (settings.backgroundMode || 'auto') === 'auto'
    const bg = autoBg ? 'transparent' : (settings.background || typo.background || '#191a1c')
    const clamped = resolveWidth()
    host.style.setProperty('--rd-font', follow ? typo.fontFamily : 'system-ui, sans-serif')
    host.style.setProperty('--rd-size', size)
    host.style.setProperty('--rd-lh', String(lh))
    host.style.setProperty('--rd-ls', String(settings.letterSpacing || 0) + 'px')
    host.style.setProperty('--rd-color', color || '#e6e8ee')
    host.style.setProperty('--rd-bg', bg || '#191a1c')
    host.style.setProperty('--rd-measure', clamped + 'px')
    // 小书按钮跟着主题走，深色主题上是浅字，浅色主题上是深字
    host.style.setProperty('--rd-btn-color', withAlpha(color || 'rgb(230,232,238)', 0.62))
    host.style.setProperty('--rd-btn-hover', withAlpha(color || 'rgb(230,232,238)', 0.12))
  }

  /* ------------------------------------------------ 透出背景时藏起底层正文 */

  /** 被藏起来的节点们（只在 reading 打开期间隐身，收起时逐个还原）。 */
  let hiddenNodes = []

  const COMPOSER_SELECTOR = '[data-composer-seat], [data-composer-dock], [data-conversation-region="composer"]'

  /**
   * 打开阅读时把底下的「消息」藏起来，背景就能原样露出来。
   * 注意只藏消息、不藏输入框：新会话里输入框就在滚动区内部，连它一起藏掉
   * 屏幕上会空一块，反而不像 DSH。
   */
  function hideUnderlying() {
    restoreUnderlying()
    if ((settings.backgroundMode || 'auto') !== 'auto') return
    const target = conversationScrollEl()
    if (!target) return
    try {
      for (const child of Array.from(target.children)) {
        if (child.matches && child.matches(COMPOSER_SELECTOR)) continue
        if (child.querySelector && child.querySelector(COMPOSER_SELECTOR)) continue
        child.style.visibility = 'hidden'
        hiddenNodes.push(child)
      }
    } catch {
      restoreUnderlying()
    }
  }

  /** 一定要还原：异常路径上也别让用户的对话一直是隐形的。 */
  function restoreUnderlying() {
    if (!hiddenNodes.length) return
    for (const node of hiddenNodes) {
      try {
        node.style.visibility = ''
      } catch {
        /* 节点没了就算了 */
      }
    }
    hiddenNodes = []
  }

  /** 把阅读区贴到对话滚动区上，并让小书按钮落在顶栏两个开关的左边。 */
  function syncGeometry() {
    const scrollEl = conversationScrollEl()
    if (scrollEl) {
      const rect = scrollEl.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        // 输入区永远不许被盖住：底边取「滚动区底」和「输入区顶」里更靠上的那个。
        let bottom = rect.bottom
        const composer = document.querySelector('[data-composer-seat], [data-conversation-region="composer"]')
        if (composer) {
          const seat = composer.getBoundingClientRect()
          if (seat.height > 0 && seat.top > rect.top) bottom = Math.min(bottom, seat.top)
        }
        const height = Math.max(120, bottom - rect.top)
        reading.style.left = Math.round(rect.left) + 'px'
        reading.style.top = Math.round(rect.top) + 'px'
        reading.style.width = Math.round(rect.width) + 'px'
        reading.style.height = Math.round(height) + 'px'
      }
    }
    // 小书按钮：找顶栏那两个开关里最靠左的那颗，落在它左边。
    // 只认「底栏开关」和「右侧栏开关」；左侧栏那颗在左上角，不能算进来。
    const toggles = document.querySelectorAll(
      'button[aria-label="展开底部面板"], button[aria-label="折叠底部面板"],' +
      'button[aria-label="展开右侧边栏"], button[aria-label="收起右侧边栏"]',
    )
    let leftMost = Infinity
    let top = 8
    for (const node of toggles) {
      const rect = node.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      if (rect.left < leftMost) {
        leftMost = rect.left
        top = rect.top
      }
    }
    if (leftMost !== Infinity) {
      bookBtn.style.right = Math.max(8, Math.round(window.innerWidth - leftMost + 6)) + 'px'
      bookBtn.style.top = Math.round(top) + 'px'
    } else {
      bookBtn.style.right = '104px'
      bookBtn.style.top = '8px'
    }
  }

  function scheduleGeometry() {
    if (geoRaf) return
    geoRaf = requestAnimationFrame(() => {
      geoRaf = 0
      syncGeometry()
    })
  }

  /* ------------------------------------------------------- 会话切换检测 */

  /** 当前会话的稳定标识：优先用 DSH 自己写在节点上的会话 id。 */
  function currentSessionId() {
    const el = conversationContentEl()
    if (!el) return ''
    const attr = el.dataset.conversationSession || el.getAttribute('data-conversation-session')
    if (attr) return 'id:' + attr
    // 兜底：这个节点没有 id 属性时，给它打个自家标记——
    // 会话切换会把正文节点整个换掉，标记跟着消失，也就等于“换了会话”。
    if (!el.dataset.rdSessionKey) {
      sessionCounter += 1
      el.dataset.rdSessionKey = 'n' + sessionCounter
    }
    return 'node:' + el.dataset.rdSessionKey
  }

  /**
   * 换会话就收起阅读区：阅读区盖着的是「上一个会话的正文」，换过去还留着，
   * 既容易被发现，也让新会话看不见。只在「一个会话」切到「另一个会话」时动作，
   * 过渡期间读不到节点就跳过，不误伤。
   */
  function trackSession() {
    const id = currentSessionId()
    if (!id) return
    if (!state.sessionId) {
      state.sessionId = id
      return
    }
    if (id === state.sessionId) return
    state.sessionId = id
    // 静默收起：不弹提示。换会话本来就该悄无声息地藏起来。
    if (state.visible) hide()
  }

  function watchSession() {
    // ① 会话 id 是同一个节点上的属性，切会话时 React 改的就是它：
    //    只盯这一个属性，流式输出时不会被打扰。
    if (typeof MutationObserver === 'function') {
      sessionObserver = new MutationObserver(() => trackSession())
      try {
        sessionObserver.observe(document.body, {
          subtree: true,
          attributes: true,
          attributeFilter: ['data-conversation-session'],
        })
      } catch {
        /* 观察不到就靠下面的轮询 */
      }
    }
    // ② 节点整体被替换掉的情况（React 重挂载）只能靠轮询兜底。
    setInterval(() => {
      trackSession()
      // 兜底自愈：阅读区已经关了但底层还藏着，就把对话放出来。
      if (!state.visible && hiddenNodes.length) restoreUnderlying()
    }, 400)
    trackSession()
  }

  function watchGeometry() {
    const scrollEl = conversationScrollEl()
    if (typeof ResizeObserver === 'function') {
      if (geoProxy) geoProxy.disconnect()
      geoProxy = new ResizeObserver(() => {
        scheduleGeometry()
        refreshTypo()
      })
      if (scrollEl) geoProxy.observe(scrollEl)
      const content = conversationContentEl()
      if (content) geoProxy.observe(content)
    }
    window.addEventListener('resize', () => {
      scheduleGeometry()
      refreshTypo()
    })
    // 拖动宽度写的是 localStorage，面板开合改的是 DOM：低频兜底扫一遍
    setInterval(() => {
      scheduleGeometry()
      if (settings.followChat) refreshTypo()
    }, 800)
  }

  /* --------------------------------------------------------------- 渲染 */

  function chapterParagraphs(chapter, title) {
    const lines = (chapter && chapter.text ? chapter.text : '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    // 正文开头常有「第一章」「中国社会分层概述」这种把标题再拆一遍的行，
    // 标题已经渲染过了，这里把它们削掉，读起来才像一段正常的回答。
    const flatTitle = String(title || '').replace(/\s+/g, '')
    let index = 0
    while (index < lines.length) {
      const line = lines[index]
      const flat = line.replace(/\s+/g, '')
      const isEcho = flatTitle.length > 0
        && (flat === flatTitle || flatTitle.includes(flat))
        && flat.length >= 2
      const isBareHeading = /^第[零一二三四五六七八九十百千万\d]+[章节回卷部篇]$/.test(flat)
      const isTooShort = flat.length <= 2 && !/[，。！？；：]/.test(line)
      if (flat.length <= 24 && (isEcho || isBareHeading || isTooShort)) {
        index += 1
        continue
      }
      break
    }
    return lines.slice(index)
  }

  function chapterTitle(chapter, index) {
    const title = chapter && chapter.title ? chapter.title.trim() : ''
    return title || '第 ' + (index + 1) + ' 节'
  }

  function renderChapter() {
    const book = state.book
    if (!book) return
    const chapter = book.chapters[state.chapter] || book.chapters[0]
    const title = chapterTitle(chapter, state.chapter)
    const frag = document.createDocumentFragment()
    const head = document.createElement('div')
    head.className = 'ch-title'
    head.textContent = title
    frag.appendChild(head)
    for (const line of chapterParagraphs(chapter, title)) {
      const p = document.createElement('p')
      p.textContent = line
      frag.appendChild(p)
    }
    flow.replaceChildren(frag)
    paper.scrollTop = 0
    updateHud()
  }

  function updateHud() {
    if (!state.book) {
      hud.textContent = ''
      return
    }
    const total = state.book.chapters.length
    const rect = paper
    const percent = rect.scrollHeight > rect.clientHeight
      ? Math.round((rect.scrollTop / (rect.scrollHeight - rect.clientHeight)) * 100)
      : 0
    hud.textContent = `${state.chapter + 1}/${total} · ${percent}%`
  }

  function savePosition() {
    if (!state.book) return
    const paperEl = paper
    const ratio = paperEl.scrollHeight > paperEl.clientHeight
      ? paperEl.scrollTop / (paperEl.scrollHeight - paperEl.clientHeight)
      : 0
    try {
      localStorage.setItem(POS_PREFIX + state.book.name, JSON.stringify({
        chapter: state.chapter,
        ratio: Math.max(0, Math.min(1, ratio)),
        at: Date.now(),
      }))
      localStorage.setItem(CURRENT_KEY, state.book.name)
    } catch {
      /* 存不下就不记 */
    }
  }

  function readPosition(name) {
    try {
      const raw = localStorage.getItem(POS_PREFIX + name)
      if (!raw) return null
      const saved = JSON.parse(raw)
      if (!saved || !Number.isFinite(saved.chapter)) return null
      return saved
    } catch {
      return null
    }
  }

  function gotoChapter(index, ratio) {
    if (!state.book) return
    const total = state.book.chapters.length
    state.chapter = Math.max(0, Math.min(total - 1, index))
    renderChapter()
    if (Number.isFinite(ratio) && ratio > 0.01) {
      requestAnimationFrame(() => {
        const max = paper.scrollHeight - paper.clientHeight
        if (max > 0) paper.scrollTop = Math.round(max * Math.min(1, ratio))
        updateHud()
      })
    }
    savePosition()
  }

  function nextChapter() {
    if (!state.book) return
    if (state.chapter >= state.book.chapters.length - 1) {
      toast('已经是最后一章')
      return
    }
    gotoChapter(state.chapter + 1, 0)
    toast(chapterTitle(state.book.chapters[state.chapter], state.chapter), 1400)
  }

  function prevChapter() {
    if (!state.book) return
    if (state.chapter <= 0) {
      toast('已经是第一章')
      return
    }
    const target = state.chapter - 1
    state.chapter = target
    renderChapter()
    requestAnimationFrame(() => {
      paper.scrollTop = paper.scrollHeight
      updateHud()
      savePosition()
    })
  }

  /** 一行的高度（跟随聊天区时按量到的行距算）。 */
  function lineStep() {
    const typo = state.typo
    const size = typo ? parseFloat(typo.fontSize) || 16 : settings.fontSize || 16
    const lh = typo ? parseFloat(typo.lineHeight) || 1.75 : settings.lineHeight || 1.75
    return Math.max(14, Math.round(size * lh))
  }

  /**
   * 章内滚动 + 章界衔接（滚轮、↑↓、←→ 共用同一套规则）：
   * 滚到底继续往下 = 下一章，滚到顶继续往上 = 上一章。
   * @returns true 表示已经跨章，调用方不用再滚。
   */
  function scrollWithinChapter(direction, stepPx) {
    const max = paper.scrollHeight - paper.clientHeight
    const atBottom = max <= 0 || paper.scrollTop >= max - 2
    const atTop = paper.scrollTop <= 1
    if (direction > 0 && atBottom) {
      if (state.book && state.chapter < state.book.chapters.length - 1) {
        nextChapter()
        return true
      }
      return false
    }
    if (direction < 0 && atTop) {
      if (state.book && state.chapter > 0) {
        prevChapter()
        return true
      }
      return false
    }
    paper.scrollBy({ top: direction * stepPx, behavior: 'auto' })
    updateHud()
    savePosition()
    return false
  }

  /** 一屏：←/→ 用。留 14% 重叠，翻页时上一屏末尾还有一句能看见，读着不跳。 */
  function pageScroll(direction) {
    if (!state.book) return
    const step = Math.max(120, Math.round(paper.clientHeight * 0.86))
    scrollWithinChapter(direction, step)
  }

  /** 滚**页内**几行：↑/↓ 用，一次约三行，和滚轮一格的手感一致。 */
  function lineScroll(direction) {
    if (!state.book) return
    scrollWithinChapter(direction, lineStep() * 3)
  }

  /* ---------------------------------------------------------------- 书架 */

  async function fetchLibrary() {
    const response = await fetch('/reader-disguise/api/list', { cache: 'no-store' })
    if (!response.ok) {
      // 把宿主返回的具体原因带出来，别只丢一个 HTTP 码给用户
      let detail = ''
      try {
        const body = await response.json()
        detail = body && body.error ? '：' + body.error : ''
      } catch {
        /* 响应不是 JSON 就算了 */
      }
      throw new Error('书库读取失败（HTTP ' + response.status + '）' + detail)
    }
    return response.json()
  }

  function formatSize(bytes) {
    if (!bytes) return ''
    if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB'
    return Math.max(1, Math.round(bytes / 1024)) + ' KB'
  }

  /**
   * 书库不可用时的引导面板：把「路径 + 为什么 + 下一步按钮」一次说清。
   * 新用户第一次打开就是这个场景——默认目录还不存在，绝不能报错吓人。
   */
  function shelfGuide(options) {
    const box = document.createElement('div')
    box.className = 'empty'
    box.style.textAlign = 'left'
    box.style.padding = '18px 14px'
    box.style.lineHeight = '1.9'

    const head = document.createElement('div')
    head.style.fontSize = '13px'
    head.style.color = 'rgba(230,233,239,0.82)'
    head.textContent = options.title
    box.appendChild(head)

    if (options.dir) {
      const pathLine = document.createElement('div')
      pathLine.style.fontSize = '11px'
      pathLine.style.color = 'rgba(230,233,239,0.5)'
      pathLine.style.wordBreak = 'break-all'
      pathLine.textContent = '当前书库目录：' + options.dir
      box.appendChild(pathLine)
    }

    if (options.detail) {
      const detail = document.createElement('div')
      detail.style.fontSize = '11px'
      detail.style.color = 'rgba(230,233,239,0.42)'
      detail.textContent = options.detail
      box.appendChild(detail)
    }

    const actions = document.createElement('div')
    actions.style.display = 'flex'
    actions.style.flexWrap = 'wrap'
    actions.style.gap = '8px'
    actions.style.marginTop = '12px'

    for (const action of options.actions || []) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = action.label
      if (action.primary) button.className = 'primary'
      button.addEventListener('click', action.run)
      actions.appendChild(button)
    }
    box.appendChild(actions)
    return box
  }

  async function createLibraryDir(dir) {
    await applyLibraryDir(dir)
  }

  /** 把选好的目录记到宿主配置里（不存在就建），然后重刷书架。 */
  async function applyLibraryDir(dir) {
    const wanted = String(dir || '').trim()
    if (!wanted) return
    try {
      const response = await fetch('/reader-disguise/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ libraryDir: wanted, create: true }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + response.status))
      libraryDirCache = data.libraryDir || wanted
      toast('书库已设为 ' + libraryDirCache, 2800)
      renderShelf()
    } catch (error) {
      toast('设置失败：' + (error?.message || error), 4000)
    }
  }

  /**
   * 让别人挑自己的文件夹，而不是只能往一个写死的默认位置建。
   * 系统目录选择框由浏览器半区（client.js）挂到 globalThis 上；没有时就退回手填。
   */
  async function pickLibraryDir() {
    const pick = globalThis.__readerDisguisePickDirectory
    if (typeof pick !== 'function') {
      openShelfSettings()
      toast('这一版还没接上系统选目录，请在上面填路径；或者直接用「用默认目录」', 3600)
      return
    }
    let dir = null
    try {
      dir = await pick()
    } catch (error) {
      toast('打开选择框失败：' + (error?.message || error), 4000)
      return
    }
    if (!dir) return // 用户取消了
    await applyLibraryDir(dir)
  }

  function openShelfSettings() {
    closeModals()
    openSettings()
    // 设置里书库那一节在列表末尾，滚过去
    setTimeout(() => {
      const body = settingsBodyEl()
      if (body) body.scrollTop = body.scrollHeight
    }, 60)
  }

  async function renderShelf() {
    const dirEl = $('shelf-dir')
    try {
      const data = await fetchLibrary()
      const dir = data.libraryDir || ''
      if (dirEl) dirEl.textContent = dir
      const books = data.books || []
      shelfList.replaceChildren()

      // 目录不存在：最常见的新用户场景。第一个按钮就是「自己挑一个文件夹」。
      if (data.missing) {
        shelfList.appendChild(shelfGuide({
          title: data.notDir ? '这个路径不是文件夹' : '先选一个放书的文件夹',
          dir,
          detail: '挑你自己电脑上任意一个文件夹当书库；里面放 .txt / .epub，书架就会列出来。',
          actions: [
            { label: '选择文件夹…', primary: true, run: () => pickLibraryDir() },
            { label: '手动输入路径…', run: openShelfSettings },
            { label: '就用默认目录', run: () => createLibraryDir(dir) },
          ],
        }))
        return
      }

      if (data.denied) {
        shelfList.appendChild(shelfGuide({
          title: '没有权限读这个文件夹',
          dir,
          detail: '换一个你自己有读写权限的目录，或者调整系统权限后重开 DSH。',
          actions: [
            { label: '选择文件夹…', primary: true, run: () => pickLibraryDir() },
            { label: '手动输入路径…', run: openShelfSettings },
          ],
        }))
        return
      }

      if (!books.length) {
        shelfList.appendChild(shelfGuide({
          title: '书库是空的',
          dir,
          detail: '把 .txt 或 .epub 放进这个文件夹，然后点「刷新」；也可以换一个放书的目录。',
          actions: [
            { label: '刷新', primary: true, run: () => renderShelf() },
            { label: '选择文件夹…', run: () => pickLibraryDir() },
          ],
        }))
        return
      }
      for (const book of books) {
        const pos = readPosition(book.name)
        const card = document.createElement('div')
        card.className = 'book' + (state.book && state.book.name === book.name ? ' active' : '')
        const cover = document.createElement('div')
        cover.className = 'cover'
        cover.textContent = (book.ext || '').toUpperCase()
        const main = document.createElement('div')
        main.className = 'main'
        const title = document.createElement('div')
        title.className = 'title'
        const known = state.meta.get(book.name)
        title.textContent = (known && known.title) || book.name.replace(/\.[^.]+$/, '')
        const sub = document.createElement('div')
        sub.className = 'sub'
        const size = document.createElement('span')
        size.textContent = formatSize(book.size)
        sub.appendChild(size)
        if (known && known.chapters) {
          const chapters = document.createElement('span')
          chapters.textContent = known.chapters + ' 节'
          sub.appendChild(chapters)
        }
        if (pos) {
          const progress = document.createElement('span')
          progress.textContent = '续读 第 ' + (pos.chapter + 1) + ' 节'
          sub.appendChild(progress)
        }
        main.append(title, sub)
        if (pos) {
          const bar = document.createElement('div')
          bar.className = 'bar'
          const fill = document.createElement('i')
          const knownChapters = (known && known.chapters) || 0
          const percent = knownChapters
            ? Math.min(100, Math.round(((pos.chapter + (pos.ratio || 0)) / knownChapters) * 100))
            : 0
          fill.style.width = percent + '%'
          bar.appendChild(fill)
          main.appendChild(bar)
        }
        card.append(cover, main)
        card.addEventListener('click', () => {
          closeModals()
          openBookByName(book.name).catch((error) => toast('打开失败：' + (error?.message || error), 4000))
        })
        shelfList.appendChild(card)
      }
    } catch (error) {
      shelfList.replaceChildren()
      shelfList.appendChild(shelfGuide({
        title: '读不到书库',
        dir: dirEl ? dirEl.textContent : '',
        detail: String(error?.message || error),
        actions: [
          { label: '重试', primary: true, run: () => renderShelf() },
          { label: '选择文件夹…', run: () => pickLibraryDir() },
          { label: '手动输入路径…', run: openShelfSettings },
        ],
      }))
    }
  }

  async function loadBookFile(name) {
    const response = await fetch('/reader-disguise/api/file?name=' + encodeURIComponent(name), { cache: 'no-store' })
    if (!response.ok) throw new Error('取书失败（HTTP ' + response.status + '）')
    const buffer = await response.arrayBuffer()
    const parser = global.__ReaderDisguiseParser
    if (!parser) throw new Error('解析层没加载起来，刷新页面再试')
    const parsed = await parser.parseBook(buffer, name)
    state.meta.set(name, {
      title: parsed.title,
      author: parsed.author,
      chapters: parsed.chapters.length,
    })
    return { name, ...parsed }
  }

  async function openBookByName(name) {
    if (state.book && state.book.name === name) {
      show()
      return
    }
    toast('正在打开…', 1200)
    const book = await loadBookFile(name)
    state.book = book
    try {
      localStorage.setItem(CURRENT_KEY, name)
    } catch {
      /* 忽略 */
    }
    const pos = readPosition(name)
    state.chapter = pos && Number.isFinite(pos.chapter) ? pos.chapter : 0
    renderChapter()
    show()
    if (pos && pos.ratio > 0.01) {
      requestAnimationFrame(() => {
        const max = paper.scrollHeight - paper.clientHeight
        if (max > 0) paper.scrollTop = Math.round(max * pos.ratio)
        updateHud()
      })
    }
    toast('《' + (book.title || name) + '》· ' + book.chapters.length + ' 节', 1800)
  }

  async function ensureCurrentBook() {
    if (state.book) return true
    let name = ''
    try {
      name = localStorage.getItem(CURRENT_KEY) || ''
    } catch {
      name = ''
    }
    if (!name) return false
    try {
      await openBookByName(name)
      return true
    } catch {
      return false
    }
  }

  /* ------------------------------------------------------------ 显示/隐藏 */

  function show() {
    if (!state.book) {
      ensureCurrentBook().then((ok) => {
        if (!ok) {
          openShelf()
          toast('先挑一本书')
        }
      })
      return
    }
    state.visible = true
    refreshTypo()
    syncGeometry()
    renderChapter()
    reading.classList.add('on')
    bookBtn.classList.add('active')
    // 透出背景模式：把底下的对话藏起来，背景就是外壳本身（动态壁纸也能跟着动）
    hideUnderlying()
    paper.focus?.()
  }

  function hide() {
    state.visible = false
    savePosition()
    reading.classList.remove('on')
    bookBtn.classList.remove('active')
    restoreUnderlying()
  }

  function toggle() {
    if (state.visible) hide()
    else show()
  }

  /* ------------------------------------------------------------- 弹层 */

  function openShelf() {
    closeModals()
    shelfOpen = true
    shelfEl.classList.add('on')
    const keyEl = $('shelf-key')
    if (keyEl) keyEl.textContent = keyLabel(settings.keys.shelf)
    renderShelf()
  }

  function openToc() {
    if (!state.book) {
      toast('还没有打开的书')
      return
    }
    closeModals()
    tocOpen = true
    tocEl.classList.add('on')
    const count = $('toc-count')
    if (count) count.textContent = state.book.chapters.length + ' 节'
    tocList.replaceChildren()
    state.book.chapters.forEach((chapter, index) => {
      const row = document.createElement('div')
      row.className = 'toc-row' + (index === state.chapter ? ' active' : '')
      const no = document.createElement('span')
      no.className = 'no'
      no.textContent = String(index + 1)
      const name = document.createElement('span')
      name.className = 'name'
      name.textContent = chapterTitle(chapter, index)
      const len = document.createElement('span')
      len.className = 'len'
      const chars = (chapter.text || '').replace(/\s+/g, '').length
      len.textContent = chars >= 10000 ? (chars / 10000).toFixed(1) + ' 万字' : chars + ' 字'
      row.append(no, name, len)
      row.addEventListener('click', () => {
        gotoChapter(index, 0)
        closeModals()
        show()
      })
      tocList.appendChild(row)
    })
    const active = tocList.querySelector('.toc-row.active')
    if (active) active.scrollIntoView({ block: 'center' })
  }

  function openSettings() {
    closeModals()
    settingsOpen = true
    settingsEl.classList.add('on')
    renderSettings(settingsBodyEl())
  }

  function closeModals() {
    shelfOpen = false
    tocOpen = false
    settingsOpen = false
    if (shelfEl) shelfEl.classList.remove('on')
    if (tocEl) tocEl.classList.remove('on')
    if (settingsEl) settingsEl.classList.remove('on')
  }

  function anyModalOpen() {
    return shelfOpen || tocOpen || settingsOpen
  }

  function settingsBodyEl() {
    return $('settings-body')
  }

  /* ------------------------------------------------------------ 书库目录 */

  let libraryDirCache = ''

  /** 书库目录设置：读宿主配置、写入新目录。宿主太旧没有这个接口时只显示不给改。 */
  function libraryDirSection() {
    const box = document.createElement('div')
    const head = document.createElement('div')
    head.className = 'section'
    head.textContent = '书库目录（放 txt / epub 的文件夹）'
    box.appendChild(head)

    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'text-input'
    input.placeholder = '例如 D:\\Books 或 /Users/you/Documents/书架'
    input.value = libraryDirCache
    input.spellcheck = false

    const save = document.createElement('button')
    save.textContent = '保存'
    save.addEventListener('click', async () => {
      const wanted = input.value.trim()
      if (!wanted) {
        toast('目录不能为空')
        return
      }
      // 先按「目录已存在」提交；不存在就再问一次要不要建出来——
      // 用户手输一个新路径时，建出来才是他想要的。
      const post = (body) => fetch('/reader-disguise/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      try {
        let response = await post({ libraryDir: wanted })
        let data = await response.json().catch(() => ({}))
        if (response.status === 404 && data && data.missing) {
          response = await post({ libraryDir: wanted, create: true })
          data = await response.json().catch(() => ({}))
          if (response.ok && data.ok !== false) {
            libraryDirCache = data.libraryDir || wanted
            input.value = libraryDirCache
            toast('已创建并切到 ' + libraryDirCache, 3000)
            return
          }
        }
        if (!response.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + response.status))
        libraryDirCache = data.libraryDir || wanted
        input.value = libraryDirCache
        toast('书库已切到 ' + libraryDirCache, 2600)
      } catch (error) {
        toast('保存失败：' + (error?.message || error), 4000)
      }
    })

    const choose = document.createElement('button')
    choose.textContent = '选择…'
    choose.addEventListener('click', async () => {
      const pick = globalThis.__readerDisguisePickDirectory
      if (typeof pick !== 'function') {
        toast('这一版还没接上系统选目录，请手动填路径', 3200)
        return
      }
      let dir = null
      try {
        dir = await pick()
      } catch (error) {
        toast('打开选择框失败：' + (error?.message || error), 4000)
        return
      }
      if (!dir) return
      input.value = dir
      save.click()
    })

    const wrap = document.createElement('div')
    wrap.className = 'row'
    wrap.style.flexWrap = 'wrap'
    wrap.append(input, choose, save)
    box.appendChild(wrap)

    const hint = document.createElement('div')
    hint.className = 'row'
    hint.style.fontSize = '11px'
    hint.style.color = 'rgba(230,233,239,0.42)'
    hint.textContent = '第一次用请填上你自己的电子书文件夹；改完立刻生效，不用重启。'
    box.appendChild(hint)

    // 读一次当前值（宿主还没重启到新版时会 404，此时只提示）
    fetch('/reader-disguise/api/config', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data || !data.libraryDir) return
        libraryDirCache = data.libraryDir
        if (!input.value) input.value = libraryDirCache
      })
      .catch(() => {
        hint.textContent = '宿主还没重启到新版，暂时读不到当前目录；重启 DSH 后这里就能改。'
      })

    return box
  }

  /* ------------------------------------------------------------ 设置 UI */

  function row(labelText, control, hint) {
    const wrap = document.createElement('div')
    wrap.className = 'row'
    const label = document.createElement('label')
    label.textContent = labelText
    wrap.appendChild(label)
    wrap.appendChild(control)
    if (hint) {
      const span = document.createElement('span')
      span.className = 'hint'
      span.textContent = hint
      wrap.appendChild(span)
    }
    return wrap
  }

  function rangeControl(min, max, step, value, format, onInput) {
    const input = document.createElement('input')
    input.type = 'range'
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    input.value = String(value)
    const output = document.createElement('output')
    output.textContent = format(value)
    input.addEventListener('input', () => {
      const next = Number(input.value)
      output.textContent = format(next)
      onInput(next)
    })
    const box = document.createDocumentFragment()
    box.append(input, output)
    return { input, output, box }
  }

  function renderSettings(container) {
    if (!container) return
    container.replaceChildren()

    // 跟随聊天区
    const follow = document.createElement('input')
    follow.type = 'checkbox'
    follow.checked = Boolean(settings.followChat)
    follow.addEventListener('change', () => {
      settings.followChat = follow.checked
      saveSettings()
      refreshTypo()
      renderSettings(container)
    })
    const followHint = document.createElement('span')
    followHint.className = 'hint'
    followHint.textContent = '字体、字号、行距、颜色、行宽全部抄聊天区'
    const followRow = document.createElement('div')
    followRow.className = 'row'
    const followLabel = document.createElement('label')
    followLabel.textContent = '跟随聊天区'
    followRow.append(followLabel, follow, followHint)
    container.appendChild(followRow)

    const measured = state.typo
    if (measured) {
      const info = document.createElement('div')
      info.className = 'row'
      info.style.color = 'rgba(230,233,239,0.42)'
      info.style.fontSize = '11px'
      info.textContent = '当前量到：' + measured.fontSize + ' · 行距 ' + measured.lineHeight
        + ' · 输入框 ' + measured.composerWidth + 'px · 消息列 ' + measured.contentWidth + 'px'
      container.appendChild(info)
    }

    const dim = settings.followChat
    const addRange = (label, min, max, step, value, format, apply) => {
      const control = rangeControl(min, max, step, value, format, (next) => {
        apply(next)
        saveSettings()
        refreshTypo()
      })
      const element = row(label, control.box)
      if (dim) element.classList.add('disabled')
      if (dim) control.input.disabled = true
      container.appendChild(element)
    }

    addRange('字号', 12, 30, 1, settings.fontSize, (v) => v + 'px', (v) => { settings.fontSize = v })
    addRange('行距', 1.2, 2.6, 0.05, settings.lineHeight, (v) => v.toFixed(2) + '×', (v) => { settings.lineHeight = v })
    addRange('字距', 0, 3, 0.1, settings.letterSpacing, (v) => v.toFixed(1) + 'px', (v) => { settings.letterSpacing = v })

    // 行宽：三档来源，独立于「跟随聊天区」——宽度是版式，不是字体。
    const widthMode = document.createElement('select')
    for (const [value, text] of [
      ['composer', '跟随输入框（推荐）'],
      ['content', '跟随消息列'],
      ['fixed', '自定义宽度'],
    ]) {
      const option = document.createElement('option')
      option.value = value
      option.textContent = text
      if ((settings.widthMode || 'composer') === value) option.selected = true
      widthMode.appendChild(option)
    }
    widthMode.addEventListener('change', () => {
      settings.widthMode = widthMode.value
      saveSettings()
      refreshTypo()
      renderSettings(container)
    })
    container.appendChild(row('行宽来源', widthMode))

    const fixedControl = rangeControl(360, 1200, 20, settings.measure || 780, (v) => v + 'px', (v) => {
      settings.measure = v
      saveSettings()
      refreshTypo()
    })
    const fixedRow = row('固定宽度', fixedControl.box)
    if ((settings.widthMode || 'composer') !== 'fixed') {
      fixedRow.classList.add('disabled')
      fixedControl.input.disabled = true
    }
    container.appendChild(fixedRow)

    // 颜色
    const colorRow = document.createElement('div')
    colorRow.className = 'row'
    if (dim) colorRow.classList.add('disabled')
    const colorLabel = document.createElement('label')
    colorLabel.textContent = '文字颜色'
    const colorInput = document.createElement('input')
    colorInput.type = 'color'
    colorInput.value = /^#[0-9a-f]{6}$/i.test(settings.color) ? settings.color : '#e6e8ee'
    colorInput.disabled = dim
    colorInput.addEventListener('input', () => {
      settings.color = colorInput.value
      saveSettings()
      refreshTypo()
    })
    colorRow.append(colorLabel, colorInput)
    container.appendChild(colorRow)

    // 背景：透出外壳（动态主题/壁纸也能跟）还是自己指定颜色
    const bgMode = document.createElement('select')
    for (const [value, text] of [
      ['auto', '透出外壳背景（推荐，支持动态主题）'],
      ['custom', '自定义背景颜色'],
    ]) {
      const option = document.createElement('option')
      option.value = value
      option.textContent = text
      if ((settings.backgroundMode || 'auto') === value) option.selected = true
      bgMode.appendChild(option)
    }
    bgMode.addEventListener('change', () => {
      settings.backgroundMode = bgMode.value
      saveSettings()
      refreshTypo()
      if (state.visible) {
        if (settings.backgroundMode === 'auto') hideUnderlying()
        else restoreUnderlying()
      }
      renderSettings(container)
    })
    container.appendChild(row('背景来源', bgMode))

    const bgRow = document.createElement('div')
    bgRow.className = 'row'
    if ((settings.backgroundMode || 'auto') !== 'custom') bgRow.classList.add('disabled')
    const bgLabel = document.createElement('label')
    bgLabel.textContent = '背景颜色'
    const bgInput = document.createElement('input')
    bgInput.type = 'color'
    bgInput.value = /^#[0-9a-f]{6}$/i.test(settings.background) ? settings.background : '#191a1c'
    bgInput.disabled = (settings.backgroundMode || 'auto') !== 'custom'
    bgInput.addEventListener('input', () => {
      settings.background = bgInput.value
      saveSettings()
      refreshTypo()
    })
    bgRow.append(bgLabel, bgInput)
    container.appendChild(bgRow)

    // 书库目录（别人机器上没有固定路径，必须能改）
    container.appendChild(libraryDirSection())

    // 快捷键
    const section = document.createElement('div')
    section.className = 'section'
    section.textContent = '快捷键（点一下，再按新的组合；Esc 取消）'
    container.appendChild(section)

    const tip = document.createElement('div')
    tip.className = 'row'
    tip.style.fontSize = '11px'
    tip.style.color = 'rgba(230,233,239,0.42)'
    tip.textContent = '收起阅读区随时可以按 Esc（不用组合键）。'
    container.appendChild(tip)

    const keys = document.createElement('div')
    keys.className = 'keys'
    for (const name of Object.keys(KEY_LABELS)) {
      const chip = document.createElement('div')
      chip.className = 'keychip' + (recording === name ? ' rec' : '')
      const label = document.createElement('span')
      label.textContent = KEY_LABELS[name] + ' · '
      const value = document.createElement('b')
      value.textContent = recording === name ? '按下新的组合…' : keyLabel(settings.keys[name])
      chip.append(label, value)
      chip.addEventListener('click', () => {
        recording = recording === name ? null : name
        renderSettings(container)
      })
      keys.appendChild(chip)
    }
    container.appendChild(keys)

    // 恢复默认
    const resetRow = document.createElement('div')
    resetRow.className = 'row'
    resetRow.style.marginTop = '14px'
    resetRow.style.flexWrap = 'wrap'

    const resetKeys = document.createElement('button')
    resetKeys.textContent = '恢复默认快捷键'
    resetKeys.addEventListener('click', () => {
      settings.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS))
      saveSettings()
      try {
        document.documentElement.dataset.rdKeys = Object.keys(KEY_LABELS)
          .map((name) => name + '=' + keyLabel(settings.keys[name]))
          .join(' | ')
      } catch {
        /* 忽略 */
      }
      renderSettings(container)
      toast('快捷键已恢复默认：收起 ' + keyLabel(DEFAULT_KEYS.toggle) + '，或 Esc', 3000)
    })
    resetRow.appendChild(resetKeys)

    const reset = document.createElement('button')
    reset.textContent = '恢复默认样式'
    reset.addEventListener('click', () => {
      const keys = settings.keys
      settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
      settings.keys = keys
      saveSettings()
      refreshTypo()
      renderSettings(container)
      toast('已恢复默认（书和进度不受影响）')
    })
    resetRow.appendChild(reset)
    container.appendChild(resetRow)
  }

  /* --------------------------------------------------------- 小书按钮 */

  /** 只负责长得像一本书；点一下干什么由 wire() 统一绑定，避免重复挂监听。 */
  function buildBookButton() {
    if (!bookBtn) return
    bookBtn.innerHTML = BOOK_ICON
    bookBtn.title = '显示 / 隐藏阅读'
  }

  /* ------------------------------------------------------------- 键盘 */

  function isEditable(node) {
    if (!node || !node.tagName) return false
    const tag = node.tagName.toLowerCase()
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
    return Boolean(node.isContentEditable)
  }

  function onKeyDown(event) {
    // 输入法组字期间会吞掉裸键，但带 Ctrl / Alt 的组合不该被吞——中文输入法开着
    // 的时候按收起键是最常见的场景，这里必须放过。
    if (event.isComposing && !event.ctrlKey && !event.altKey) return

    // 录制快捷键
    if (recording) {
      event.preventDefault()
      event.stopPropagation()
      if (event.code === 'Escape') {
        recording = null
        renderSettings(settingsBodyEl())
        return
      }
      if (!event.ctrlKey && !event.altKey) return
      settings.keys[recording] = {
        code: event.code,
        ctrl: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
      }
      recording = null
      saveSettings()
      renderSettings(settingsBodyEl())
      return
    }

    // 弹层打开时：Esc 关，↑↓/Enter 用于目录
    if (anyModalOpen()) {
      if (event.code === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeModals()
        return
      }
      if (tocOpen && (event.code === 'ArrowDown' || event.code === 'ArrowUp' || event.code === 'Enter')) {
        event.preventDefault()
        const rows = [...tocList.querySelectorAll('.toc-row')]
        if (!rows.length) return
        let index = rows.findIndex((row) => row.classList.contains('active'))
        if (index < 0) index = 0
        if (event.code === 'Enter') {
          gotoChapter(index, 0)
          closeModals()
          show()
          return
        }
        index = Math.max(0, Math.min(rows.length - 1, index + (event.code === 'ArrowDown' ? 1 : -1)))
        rows.forEach((row, i) => row.classList.toggle('active', i === index))
        rows[index].scrollIntoView({ block: 'center' })
      }
      return
    }

    const keys = settings.keys
    // 诊断：把最近一次带修饰键的按键记下来（html 上的 data 属性，F12 里一眼可见）。
    if (event.ctrlKey || event.altKey) {
      try {
        document.documentElement.dataset.rdLast = event.code
          + ' c' + (event.ctrlKey ? 1 : 0)
          + 'a' + (event.altKey ? 1 : 0)
          + 's' + (event.shiftKey ? 1 : 0)
          + (matchKey(event, keys.toggle) ? ' HIT' : ' miss')
      } catch {
        /* 写不进去就算了 */
      }
    }
    if (matchKey(event, keys.toggle)) {
      event.preventDefault()
      event.stopPropagation()
      toggle()
      return
    }
    if (matchKey(event, keys.shelf)) {
      event.preventDefault()
      event.stopPropagation()
      openShelf()
      return
    }
    if (matchKey(event, keys.toc)) {
      event.preventDefault()
      event.stopPropagation()
      openToc()
      return
    }
    if (matchKey(event, keys.settings)) {
      event.preventDefault()
      event.stopPropagation()
      openSettings()
      return
    }

    if (!state.visible) return

    if (matchKey(event, keys.next)) {
      event.preventDefault()
      event.stopPropagation()
      pageScroll(1)
      return
    }
    if (matchKey(event, keys.prev)) {
      event.preventDefault()
      event.stopPropagation()
      pageScroll(-1)
      return
    }

    // 收起：Esc 永远有效，哪怕焦点正停在输入框里——「有人过来了」就是这样按的。
    if (event.code === 'Escape' && state.visible) {
      event.preventDefault()
      event.stopPropagation()
      hide()
      return
    }

    // 阅读中直接按方向键也能动（焦点在输入框里时不动）：
    //   ← / →  翻一屏
    //   ↑ / ↓  滚几行（和滚轮一样）
    //   PageUp / PageDown / 空格  翻一屏
    const editable = isEditable(event.target) || isEditable(document.activeElement)
    if (editable) return
    const handled = [
      'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
      'PageUp', 'PageDown', 'Home', 'End', 'Space',
    ]
    if (!handled.includes(event.code)) return
    if (event.ctrlKey || event.altKey) return
    event.preventDefault()
    if (event.code === 'ArrowRight') pageScroll(1)
    else if (event.code === 'ArrowLeft') pageScroll(-1)
    else if (event.code === 'ArrowDown') lineScroll(1)
    else if (event.code === 'ArrowUp') lineScroll(-1)
    else if (event.code === 'PageDown' || event.code === 'Space') pageScroll(1)
    else if (event.code === 'PageUp') pageScroll(-1)
    else if (event.code === 'Home') { paper.scrollTop = 0; updateHud(); savePosition() }
    else if (event.code === 'End') { paper.scrollTop = paper.scrollHeight; updateHud(); savePosition() }
  }

  /* --------------------------------------------------------------- 装配 */

  function wire() {
    reading = $('reading')
    paper = $('paper')
    flow = $('flow')
    toolbar = $('toolbar')
    hud = $('hud')
    bookBtn = $('bookbtn')
    shelfEl = $('shelf')
    shelfList = $('shelf-list')
    tocEl = $('toc')
    tocList = $('toc-list')
    settingsEl = $('settings')
    toastEl = $('toast')

    // 绑定小工具：单个节点缺失或抛错，不影响其它绑定。
    const on = (node, type, handler, options) => {
      if (!node) return
      try {
        node.addEventListener(type, handler, options)
      } catch {
        /* 单个绑定失败不影响其它 */
      }
    }

    // 键盘先挂上：它是唯一「没有鼠标也能救场」的通道，绝不能因为后面某个节点
    // 缺失就整条断掉。两道监听（window + document 捕获），同一次事件只处理一次。
    const guard = (event) => {
      if (event.__rdSeen) return
      event.__rdSeen = true
      try {
        onKeyDown(event)
      } catch (error) {
        console.warn('[reader-disguise] key handler:', error)
      }
    }
    on(window, 'keydown', guard, true)
    on(document, 'keydown', guard, true)
    on(window, 'beforeunload', () => {
      savePosition()
      restoreUnderlying()
    })

    // 把当前绑定写到 html 上，出问题时 F12 里一眼能看出「现在的收起键到底是什么」。
    try {
      document.documentElement.dataset.rdKeys = Object.keys(KEY_LABELS)
        .map((name) => name + '=' + keyLabel(settings.keys[name]))
        .join(' | ')
    } catch {
      /* 忽略 */
    }

    buildBookButton()

    on($('tb-toc'), 'click', openToc)
    on($('tb-shelf'), 'click', openShelf)
    on($('tb-hide'), 'click', hide)
    on(bookBtn, 'click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      toggle()
    })

    for (const node of shadow.querySelectorAll('[data-close]')) {
      on(node, 'click', () => closeModals())
    }

    on(paper, 'scroll', () => {
      updateHud()
    }, { passive: true })

    // 滚轮：页内自由滚动（原生行为），只在章界那一下接管，换成章节切换
    on(paper, 'wheel', (event) => {
      if (!state.visible || anyModalOpen()) return
      if (event.deltaY === 0) return
      const max = paper.scrollHeight - paper.clientHeight
      const atBottom = max <= 0 || paper.scrollTop >= max - 2
      const atTop = paper.scrollTop <= 1
      if (event.deltaY > 0 && atBottom && state.book && state.chapter < state.book.chapters.length - 1) {
        event.preventDefault()
        nextChapter()
        return
      }
      if (event.deltaY < 0 && atTop && state.book && state.chapter > 0) {
        event.preventDefault()
        prevChapter()
        return
      }
      // 页内滚动结束后存一次位置（原生滚动不会触发我们的 keydown 路径）
      updateHud()
      savePosition()
    }, { passive: false })

    // 点阅读区：把焦点收回来（方向键才不会漏到外面），同时不让浏览器起选区——
    // 拖一下就不再出现「整页发蓝」的破绽。
    on(reading, 'mousedown', (event) => {
      const target = event.target
      const isControl = target && typeof target.closest === 'function' && target.closest('#toolbar, button')
      if (!isControl) event.preventDefault()
      reading.focus({ preventScroll: true })
    })
  }

  function boot() {
    if (document.getElementById(HOST_ID)) return
    host = document.createElement('div')
    host.id = HOST_ID
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147482000;pointer-events:none;'
    document.body.appendChild(host)
    shadow = host.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = STYLE
    shadow.appendChild(style)
    const holder = document.createElement('div')
    holder.innerHTML = MARKUP
    shadow.appendChild(holder)

    wire()

    // 后面每一步都可能因为页面上还没挂好而失败，但绝不能让「键盘能收起」这件事失效。
    try {
      if (settings.followChat) refreshTypo()
    } catch (error) {
      console.warn('[reader-disguise] typo:', error)
    }
    try {
      syncGeometry()
    } catch (error) {
      console.warn('[reader-disguise] geometry:', error)
    }
    try {
      watchGeometry()
    } catch (error) {
      console.warn('[reader-disguise] watch:', error)
    }
    try {
      watchSession()
    } catch (error) {
      console.warn('[reader-disguise] session watch:', error)
    }
    bookBtn.classList.add('on')

    // 上次读的那本书：点小书按钮或按快捷键时才真正加载，避免开页面就解析大文件
    global.__readerDisguise = {
      version: '0.1.0',
      show,
      hide,
      toggle,
      openShelf,
      openToc,
      openSettings,
      closeModals,
      getSettings: () => JSON.parse(JSON.stringify(settings)),
      setSettings(patch) {
        if (!patch || typeof patch !== 'object') return
        Object.assign(settings, patch)
        saveSettings()
        refreshTypo()
      },
      mountSettings(el) {
        if (!el) return () => {}
        renderSettings(el)
        return () => el.replaceChildren()
      },
      state: () => ({ visible: state.visible, book: state.book ? state.book.name : null, chapter: state.chapter }),
    }
  }

  function safeBoot() {
    try {
      boot()
    } catch (error) {
      try {
        console.error('[reader-disguise] boot failed:', error)
        document.documentElement.setAttribute(
          'data-reader-disguise-error',
          String((error && error.message) || error),
        )
      } catch {
        /* 连报错都失败就算了 */
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', safeBoot, { once: true })
  } else {
    safeBoot()
  }
})(typeof globalThis !== 'undefined' ? globalThis : this)
