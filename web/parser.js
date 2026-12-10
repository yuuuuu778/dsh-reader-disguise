/**
 * dsh-reader-disguise —— 解析层（浏览器）
 *
 * 只做「字节 → 章节」这一件事，不碰 DOM、不读设置：
 *   - decodeText：UTF-8 / UTF-16 BOM / GB18030 自适应解码
 *   - parseEpub：手写 zip 中央目录 + DecompressionStream，读 container.xml / OPF / spine / NCX
 *   - splitChapters：txt 按「第X章 / Chapter N」切章，超长章节再切块
 *   - toParagraphs：正文 → 段落数组（渲染层只认这个）
 */
(function (global) {
  'use strict'

  const EOCD_SIG = 0x06054b50
  const CEN_SIG = 0x02014b50
  const LOC_SIG = 0x04034b50
  const MAX_CHAPTER_CHARS = 26000

  /* ------------------------------------------------------------------ bytes */

  function toU8(input) {
    if (!input) throw new TypeError('空的文件内容')
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    if (Object.prototype.toString.call(input) === '[object ArrayBuffer]') return new Uint8Array(input)
    throw new TypeError('期望 ArrayBuffer 或 Uint8Array')
  }

  function u16(b, o) {
    return b[o] | (b[o + 1] << 8)
  }

  function u32(b, o) {
    return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
  }

  function utf8(bytes) {
    return new TextDecoder('utf-8').decode(bytes)
  }

  /* -------------------------------------------------------------------- zip */

  function findEocd(b) {
    const floor = Math.max(0, b.length - 66000)
    for (let i = b.length - 22; i >= floor; i -= 1) {
      if (u32(b, i) === EOCD_SIG) return i
    }
    return -1
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream !== 'function') throw new Error('这个浏览器不支持 DecompressionStream，无法解开 epub')
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  }

  /** 读出中央目录里的所有条目：name → { method, dataStart, compSize } */
  function readCentralDirectory(bytes) {
    const b = toU8(bytes)
    const eocd = findEocd(b)
    if (eocd < 0) throw new Error('不是标准的 zip/epub（找不到 EOCD）')
    const count = u16(b, eocd + 10)
    let p = u32(b, eocd + 16)
    const entries = new Map()
    for (let i = 0; i < count; i += 1) {
      if (p + 46 > b.length || u32(b, p) !== CEN_SIG) break
      const method = u16(b, p + 10)
      const compSize = u32(b, p + 20)
      const nameLen = u16(b, p + 28)
      const extraLen = u16(b, p + 30)
      const commentLen = u16(b, p + 32)
      const localOffset = u32(b, p + 42)
      const name = utf8(b.subarray(p + 46, p + 46 + nameLen))
      let dataStart = 0
      let dataSize = compSize
      if (localOffset + 30 <= b.length && u32(b, localOffset) === LOC_SIG) {
        const lNameLen = u16(b, localOffset + 26)
        const lExtraLen = u16(b, localOffset + 28)
        dataStart = localOffset + 30 + lNameLen + lExtraLen
      }
      entries.set(name, { method, dataStart, compSize: dataSize })
      p += 46 + nameLen + extraLen + commentLen
    }
    return { bytes: b, entries }
  }

  async function readZipEntry(zip, name) {
    const entry = zip.entries.get(name)
    if (!entry) return null
    const raw = zip.bytes.subarray(entry.dataStart, entry.dataStart + entry.compSize)
    if (entry.method === 0) return raw
    if (entry.method === 8) return inflateRaw(raw)
    throw new Error('不支持的压缩方式：' + entry.method)
  }

  async function readZipText(zip, name) {
    const bytes = await readZipEntry(zip, name)
    return bytes === null ? null : utf8(bytes)
  }

  /* ------------------------------------------------------------------ text */

  function decodeEntities(input) {
    return String(input || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
      .replace(/&amp;/gi, '&')
  }

  const BLOCK_RE =
    /<\/?(?:p|div|h[1-6]|li|ul|ol|tr|table|section|article|aside|blockquote|pre|figure|figcaption|dd|dt|header|footer|nav|center)\b[^>]*>/gi

  function htmlToText(html) {
    let s = String(html || '')
    s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ')
    s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ')
    s = s.replace(/<!--[\s\S]*?-->/g, ' ')
    s = s.replace(/<br\s*\/?>/gi, '\n')
    s = s.replace(BLOCK_RE, '\n\n')
    s = s.replace(/<[^>]+>/g, '')
    s = decodeEntities(s)
    s = s.replace(/\r\n?/g, '\n')
    s = s.replace(/[ \t\u00a0]+/g, ' ')
    s = s.replace(/ *\n */g, '\n')
    s = s.replace(/\n{3,}/g, '\n\n')
    return s.trim()
  }

  /** 把正文切成渲染层直接可用的段落数组。 */
  function toParagraphs(text) {
    return String(text || '')
      .replace(/\r\n?/g, '\n')
      .split(/\n+/)
      .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
      .filter((line) => line.length > 0)
  }

  function decodeText(bytes) {
    const b = toU8(bytes)
    if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return utf8(b.subarray(3))
    if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2))
    if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2))
    for (const encoding of ['utf-8', 'gb18030', 'big5']) {
      try {
        return new TextDecoder(encoding, { fatal: true }).decode(b)
      } catch {
        /* 换下一个编码 */
      }
    }
    return utf8(b)
  }

  /* ---------------------------------------------------------------- chapter */

  /** 超长章节按段落累加切开，宁可多一段也别让一章几十万字一次性渲染。 */
  function chunkParagraphs(paragraphs, maxChars) {
    const chunks = []
    let current = []
    let size = 0
    for (const paragraph of paragraphs) {
      if (size > 0 && size + paragraph.length > maxChars) {
        chunks.push(current.join('\n'))
        current = []
        size = 0
      }
      current.push(paragraph)
      size += paragraph.length
    }
    if (current.length) chunks.push(current.join('\n'))
    return chunks.length ? chunks : ['']
  }

  const CHAPTER_RE =
    /^\s*(?:第[零一二三四五六七八九十百千万\d]+[章节回卷部篇]|Chapter\s+[0-9IVXLC]+|序言|前言|序章|楔子|引子|尾声|后记|附录|目录)(?=$|[\s:：·、])/

  function splitChapters(text, fallbackTitle) {
    const paragraphs = toParagraphs(text)
    const chapters = []
    let title = fallbackTitle || ''
    let buffer = []
    const flush = () => {
      if (!buffer.length) return
      for (const chunk of chunkParagraphs(buffer, MAX_CHAPTER_CHARS)) {
        chapters.push({ title, text: chunk })
      }
      buffer = []
    }
    for (const paragraph of paragraphs) {
      const looksLikeHeading = paragraph.length <= 40 && CHAPTER_RE.test(paragraph)
      if (looksLikeHeading) {
        flush()
        title = paragraph
        continue
      }
      buffer.push(paragraph)
    }
    flush()
    if (!chapters.length) chapters.push({ title: fallbackTitle || '', text: paragraphs.join('\n') })
    return chapters
  }

  /* ------------------------------------------------------------------- epub */

  function resolvePath(dir, href) {
    if (!href) return ''
    if (href.startsWith('/')) return href.slice(1)
    const parts = (dir ? dir.split('/') : []).concat(href.split('/'))
    const out = []
    for (const part of parts) {
      if (!part || part === '.') continue
      if (part === '..') out.pop()
      else out.push(part)
    }
    return out.join('/')
  }

  function dirOf(path) {
    const index = path.lastIndexOf('/')
    return index < 0 ? '' : path.slice(0, index)
  }

  /** NCX / nav 里的章节名：href（去掉锚点）→ 标题 */
  function collectTitles(xml, baseDir, into) {
    const text = String(xml || '')
    // NCX: <navPoint><navLabel><text>标题</text></navLabel><content src="x.xhtml"/></navPoint>
    const navPointRe = /<navPoint\b[^>]*>([\s\S]*?)<\/navPoint>/gi
    let match
    while ((match = navPointRe.exec(text))) {
      const body = match[1]
      const label = /<text[^>]*>([\s\S]*?)<\/text>/i.exec(body)
      const src = /<content[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(body)
      if (!label || !src) continue
      const href = resolvePath(baseDir, src[1].split('#')[0])
      const name = htmlToText(label[1]).replace(/\s+/g, ' ').trim()
      if (href && name && !into.has(href)) into.set(href, name)
    }
    // nav.xhtml: <a href="x.xhtml">标题</a>
    const anchorRe = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
    while ((match = anchorRe.exec(text))) {
      const href = resolvePath(baseDir, match[1].split('#')[0])
      const name = htmlToText(match[2]).replace(/\s+/g, ' ').trim()
      if (href && name && !into.has(href)) into.set(href, name)
    }
  }

  async function parseEpub(input, fileName) {
    const zip = readCentralDirectory(input)
    const container = await readZipText(zip, 'META-INF/container.xml')
    if (!container) throw new Error('不是合法的 epub（缺 META-INF/container.xml）')
    const opfPathRaw = /<rootfile\b[^>]*\bfull-path\s*=\s*["']([^"']+)["']/i.exec(container)
    if (!opfPathRaw) throw new Error('epub 里找不到 OPF 路径')
    const opfPath = opfPathRaw[1]
    const opf = await readZipText(zip, opfPath)
    if (!opf) throw new Error('epub 里读不到 OPF')
    const opfDir = dirOf(opfPath)

    // manifest
    const manifest = new Map()
    const itemRe = /<item\b([^>]*)\/?>/gi
    let m
    while ((m = itemRe.exec(opf))) {
      const attrs = m[1]
      const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(attrs)
      const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs)
      const type = /\bmedia-type\s*=\s*["']([^"']+)["']/i.exec(attrs)
      const props = /\bproperties\s*=\s*["']([^"']+)["']/i.exec(attrs)
      if (!id || !href) continue
      manifest.set(id[1], {
        href: href[1],
        type: type ? type[1] : '',
        properties: props ? props[1] : '',
        path: resolvePath(opfDir, href[1]),
      })
    }

    // spine
    const spine = []
    const spineBlock = /<spine\b[^>]*>([\s\S]*?)<\/spine>/i.exec(opf)
    const tocId = spineBlock ? (/<spine\b[^>]*\btoc\s*=\s*["']([^"']+)["']/i.exec(spineBlock[0]) || [])[1] : ''
    if (spineBlock) {
      const refRe = /<itemref\b([^>]*)\/?>/gi
      let ref
      while ((ref = refRe.exec(spineBlock[1]))) {
        const idref = /\bidref\s*=\s*["']([^"']+)["']/i.exec(ref[1])
        if (!idref) continue
        const item = manifest.get(idref[1])
        if (item) spine.push(item)
      }
    }
    if (!spine.length) throw new Error('epub 的 spine 是空的')

    // 章节名
    const titles = new Map()
    const ncxItem = tocId ? manifest.get(tocId) : null
    if (ncxItem) collectTitles(await readZipText(zip, ncxItem.path), dirOf(ncxItem.path), titles)
    for (const item of manifest.values()) {
      if (!/nav/.test(item.properties)) continue
      const nav = await readZipText(zip, item.path)
      if (nav) collectTitles(nav, dirOf(item.path), titles)
    }

    // 正文
    const chapters = []
    for (const item of spine) {
      if (item.type && !/html|xml/i.test(item.type)) continue
      const html = await readZipText(zip, item.path)
      if (!html) continue
      const text = htmlToText(html)
      if (!text) continue
      const title = titles.get(item.path) || titles.get(item.path.split('/').pop()) || ''
      const paragraphs = toParagraphs(text)
      const chunks = chunkParagraphs(paragraphs, MAX_CHAPTER_CHARS)
      chunks.forEach((chunk, index) => {
        chapters.push({ title: index === 0 ? title : title ? title + '（续）' : '', text: chunk })
      })
    }
    if (!chapters.length) throw new Error('epub 里没有可读正文')

    const titleMeta = /<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf)
    const authorMeta = /<dc:creator\b[^>]*>([\s\S]*?)<\/dc:creator>/i.exec(opf)

    // 收尾：给「没进 NCX 的卷首页」起个像样的名字，太短的碎页并进上一章，
    // 免得目录里出现一堆「第 N 节」。
    return {
      title: titleMeta ? htmlToText(titleMeta[1]).trim() : (fileName || '').replace(/\.[^.]+$/, ''),
      author: authorMeta ? htmlToText(authorMeta[1]).trim() : '',
      chapters: tidyChapters(chapters),
    }
  }

  function tidyChapters(chapters) {
    const out = []
    for (const chapter of chapters) {
      const text = chapter.text || ''
      let title = (chapter.title || '').trim()
      if (!title) {
        const head = text.slice(0, 200)
        if (/^\s*(cover|封面)\b/i.test(head)) title = '封面'
        else if (/目\s*录/.test(head)) title = '目录'
        else if (/copyright|all rights reserved|isbn|图书在版编目|责任编辑|出版发行/i.test(head)) title = '版权信息'
        else if (/作者简介|内容简介|about the author/i.test(head)) title = '作者简介'
      }
      const chars = text.replace(/\s+/g, '').length
      if (!title && chars < 40 && out.length) {
        out[out.length - 1].text += '\n' + text
        continue
      }
      out.push({ title, text })
    }
    return out.length ? out : chapters
  }

  function sniffFormat(bytes, fileName) {
    const b = toU8(bytes)
    if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b) return 'epub'
    if (/\.epub$/i.test(fileName || '')) return 'epub'
    return 'txt'
  }

  async function parseBook(bytes, fileName) {
    const format = sniffFormat(bytes, fileName)
    const fallback = String(fileName || '').replace(/\.[^.]+$/, '')
    if (format === 'epub') return { ...(await parseEpub(bytes, fileName)), format }
    const text = decodeText(bytes)
    return { title: fallback, author: '', chapters: splitChapters(text, fallback), format: 'txt' }
  }

  global.__ReaderDisguiseParser = {
    version: '1.0.0',
    parseBook,
    parseEpub,
    splitChapters,
    decodeText,
    htmlToText,
    toParagraphs,
    sniffFormat,
  }
})(typeof globalThis !== 'undefined' ? globalThis : this)
