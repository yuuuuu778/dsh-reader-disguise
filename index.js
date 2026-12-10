/**
 * dsh-reader-disguise —— 宿主半区
 *
 * 职责只有三件：
 *   1. /reader-disguise/*：把两个前端脚本原文发给浏览器（每次读盘，改完刷新即生效）；
 *   2. /reader-disguise/api/*：列出书库目录、按名字发一本书的原始字节；
 *   3. webserver/index-inject + tapIndex：在页面里塞一行 loader，把前端脚本拉起来。
 *
 * 阅读、排版、书架、设置全部在浏览器里；宿主不做解析。
 */
import { readFile, readdir, stat, mkdir, writeFile } from 'node:fs/promises'
import { statSync, existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)))
const WEB_DIR = path.join(PACKAGE_ROOT, 'web')

const ROUTE_PREFIX = '/reader-disguise/'
const READABLE_EXT = new Set(['.txt', '.epub'])

/** 别人的机器上没有 D:\满汉全席\Books —— 首次启动的默认目录按平台推。 */
const LEGACY_LIBRARY = 'D:\\满汉全席\\Books'
const FALLBACK_LIBRARY = path.join(homedir(), 'Documents', '书架')

/** 配置落在 $DSH_HOME/storages/reader-disguise/config.json：界面里改，不用碰源码。 */
function dshHome() {
  return process.env.DSH_HOME || path.join(homedir(), '.dsh')
}

const CONFIG_DIR = path.join(dshHome(), 'storages', 'reader-disguise')
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json')

/** 同步读：apply 阶段就要知道书库在哪，异步会赶不上第一轮注入。 */
function readConfig() {
  try {
    if (statSync(CONFIG_FILE).size > 64 * 1024) return {}
    const parsed = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** 当前生效的书库目录：配置 > 老路径（存在就沿用）> 平台默认。 */
function resolveLibraryDir() {
  const configured = readConfig().libraryDir
  if (typeof configured === 'string' && configured.trim()) return configured.trim()
  if (existsSync(LEGACY_LIBRARY)) return LEGACY_LIBRARY
  return FALLBACK_LIBRARY
}

async function saveConfig(patch) {
  await mkdir(CONFIG_DIR, { recursive: true })
  const next = { ...readConfig(), ...patch }
  await writeFile(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8')
  return next
}

/** 前端静态资源表：路由 → [文件名, MIME] */
const ASSETS = new Map([
  ['/reader-disguise/parser.js', ['parser.js', 'application/javascript; charset=utf-8']],
  ['/reader-disguise/ui.js', ['ui.js', 'application/javascript; charset=utf-8']],
])

/** loader 的版本戳：文件 mtime，改完刷新即生效。必须同步（注入表 emit 后立刻被遍历）。 */
function assetVersion() {
  let newest = 0
  for (const [file] of ASSETS.values()) {
    try {
      newest = Math.max(newest, Math.floor(statSync(path.join(WEB_DIR, file)).mtimeMs))
    } catch {
      /* 文件缺失时退化为 0，路由会回 500 便于排查 */
    }
  }
  return String(newest)
}

function loaderText(version) {
  const suffix = `?v=${encodeURIComponent(version)}`
  return [
    '(function(){try{',
    'if(globalThis.__dshReaderDisguiseBoot__)return;',
    'globalThis.__dshReaderDisguiseBoot__=1;',
    'function add(src,next){var s=document.createElement("script");s.src=src;s.async=false;',
    's.onload=function(){if(next){var f=next;next=null;try{f()}catch(e){console.warn(e)}}};',
    's.onerror=function(){if(next){var f=next;next=null;try{f()}catch(e){}}};',
    '(document.body||document.head||document.documentElement).appendChild(s);}',
    `add("/reader-disguise/parser.js${suffix}",function(){add("/reader-disguise/ui.js${suffix}")});`,
    '}catch(e){}})()',
  ].join('')
}

function json(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': String(body.length),
  })
  res.end(body)
}

/** 只允许直接位于书库目录下、且扩展名可读的文件。 */
function resolveBookPath(libraryDir, name) {
  const base = path.basename(String(name || ''))
  if (!base || base !== String(name || '')) return null
  const ext = path.extname(base).toLowerCase()
  if (!READABLE_EXT.has(ext)) return null
  const full = path.join(libraryDir, base)
  if (path.dirname(full) !== path.resolve(libraryDir)) return null
  return full
}

/**
 * 列书库。
 *
 * 目录不存在不是错误：新用户第一次打开时那个目录本来就还没建，报 500 只会让人
 * 以为插件坏了。这里把三种情况分开返回，界面照着实情说话：
 *   missing  —— 目录不存在（多半是第一次用）
 *   notDir   —— 路径存在但不是文件夹
 *   denied   —— 没有读权限
 * 只有真正的未知异常才抛出去。
 */
async function listLibrary(libraryDir) {
  let entries
  try {
    entries = await readdir(libraryDir, { withFileTypes: true })
  } catch (error) {
    const code = error && error.code
    if (code === 'ENOENT') return { rows: [], missing: true }
    if (code === 'ENOTDIR') return { rows: [], missing: true, notDir: true }
    if (code === 'EACCES' || code === 'EPERM') return { rows: [], denied: true }
    throw error
  }
  const rows = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const ext = path.extname(entry.name).toLowerCase()
    if (!READABLE_EXT.has(ext)) continue
    const full = path.join(libraryDir, entry.name)
    let info
    try {
      info = await stat(full)
    } catch {
      continue
    }
    rows.push({
      name: entry.name,
      ext: ext.slice(1),
      size: info.size,
      mtime: Math.floor(info.mtimeMs),
    })
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
  return { rows }
}

export default {
  name: 'dsh-reader-disguise',
  apply(root) {
    const disposers = []
    // 每次读盘算一次：界面里改了书库目录，不重启也能立刻生效。
    const libraryDir = () => resolveLibraryDir()

    if (typeof root.effect === 'function') {
      root.effect(() => () => {
        for (const dispose of disposers.splice(0)) {
          try {
            dispose()
          } catch {
            /* 单个 disposer 失败不影响其它资源释放 */
          }
        }
      })
    }

    // ① 结构化注入行：桌面端 index 由渲染层按行应用，这是唯一通道。
    const seenTables = new WeakSet()
    const offInject = root.on('webserver/index-inject', (table) => {
      try {
        if (!table || typeof table !== 'object' || seenTables.has(table)) return
        seenTables.add(table)
        if (Array.isArray(table)) {
          for (const row of table) {
            if (!row) continue
            if (row.kind === 'script' && typeof row.text === 'string' && row.text.includes('/reader-disguise/ui.js')) return
            if (row.kind === 'script-src' && String(row.src || '').startsWith(ROUTE_PREFIX)) return
          }
        }
        table.push({ kind: 'script', placement: 'body', text: loaderText(assetVersion()) })
      } catch {
        /* 注入失败不能让宿主启动失败 */
      }
    })
    disposers.push(offInject)

    // ② 路由 + index tap
    root.inject(['webServer'], (ctx) => {
      const webServer = ctx.webServer
      if (!webServer) return

      for (const [route, [file, type]] of ASSETS) {
        disposers.push(
          webServer.register({
            kind: 'exact',
            path: route,
            handler: async (req, res) => {
              try {
                const body = await readFile(path.join(WEB_DIR, file))
                res.writeHead(200, {
                  'Content-Type': type,
                  'Cache-Control': 'no-store',
                  'Content-Length': String(body.length),
                })
                if (req.method === 'HEAD') res.end()
                else res.end(body)
              } catch (err) {
                res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
                res.end(`dsh-reader-disguise: 无法读取 ${file}\n${err instanceof Error ? err.message : String(err)}`)
              }
            },
          }),
        )
      }

      disposers.push(
        webServer.register({
          kind: 'exact',
          path: '/reader-disguise/api/ping',
          handler: (_req, res) => json(res, 200, {
            ok: true,
            plugin: 'dsh-reader-disguise',
            libraryDir: libraryDir(),
            fallbackLibrary: FALLBACK_LIBRARY,
            version: assetVersion(),
          }),
        }),
      )

      disposers.push(
        webServer.register({
          kind: 'exact',
          path: '/reader-disguise/api/list',
          handler: async (_req, res) => {
            try {
              const dir = libraryDir()
              const result = await listLibrary(dir)
              json(res, 200, {
                ok: true,
                libraryDir: dir,
                books: result.rows,
                missing: Boolean(result.missing),
                notDir: Boolean(result.notDir),
                denied: Boolean(result.denied),
              })
            } catch (err) {
              json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) })
            }
          },
        }),
      )

      // 读 / 写书库目录：界面里改，落 $DSH_HOME/storages/reader-disguise/config.json
      disposers.push(
        webServer.register({
          kind: 'exact',
          path: '/reader-disguise/api/config',
          handler: async (req, res) => {
            try {
              if (req.method === 'POST') {
                const chunks = []
                for await (const chunk of req) chunks.push(chunk)
                const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
                const wanted = typeof body.libraryDir === 'string' ? body.libraryDir.trim() : ''
                if (!wanted) {
                  json(res, 400, { ok: false, error: '书库目录不能为空' })
                  return
                }
                const resolved = path.resolve(wanted)
                // create=true：目录不存在就建出来（新用户第一次用就是这个场景）
                if (!existsSync(resolved)) {
                  if (body.create !== true) {
                    json(res, 404, { ok: false, error: '这个目录不存在：' + resolved, missing: true })
                    return
                  }
                  try {
                    await mkdir(resolved, { recursive: true })
                  } catch (error) {
                    json(res, 400, { ok: false, error: '建不了这个目录：' + (error instanceof Error ? error.message : String(error)) })
                    return
                  }
                } else if (!statSync(resolved).isDirectory()) {
                  json(res, 400, { ok: false, error: '这个路径是个文件，不是文件夹：' + resolved })
                  return
                }
                await saveConfig({ libraryDir: resolved })
                json(res, 200, { ok: true, libraryDir: resolved, created: body.create === true })
                return
              }
              json(res, 200, {
                ok: true,
                libraryDir: libraryDir(),
                fallbackLibrary: FALLBACK_LIBRARY,
                configFile: CONFIG_FILE,
              })
            } catch (err) {
              json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) })
            }
          },
        }),
      )

      disposers.push(
        webServer.register({
          kind: 'exact',
          path: '/reader-disguise/api/file',
          handler: async (req, res) => {
            try {
              const url = new URL(String(req.url || ''), 'http://127.0.0.1')
              const full = resolveBookPath(libraryDir(), url.searchParams.get('name'))
              if (!full) {
                res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
                res.end('bad name')
                return
              }
              const body = await readFile(full)
              res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Cache-Control': 'no-store',
                'Content-Length': String(body.length),
              })
              if (req.method === 'HEAD') res.end()
              else res.end(body)
            } catch (err) {
              res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
              res.end(`dsh-reader-disguise: ${err instanceof Error ? err.message : String(err)}`)
            }
          },
        }),
      )

      // http 形态的 index：补两行 defer 脚本
      disposers.push(
        webServer.tapIndex((html) => {
          if (typeof html !== 'string') return html
          if (html.includes('/reader-disguise/ui.js')) return html
          const tag =
            '<script defer src="/reader-disguise/parser.js"></script>' +
            '<script defer src="/reader-disguise/ui.js"></script>'
          if (html.includes('</body>')) return html.replace('</body>', tag + '</body>')
          return html + tag
        }),
      )

      ctx.logger?.info?.(`dsh-reader-disguise: 书库 ${libraryDir()}，路由已挂载 (/reader-disguise/*)`)
    })
  },
}
