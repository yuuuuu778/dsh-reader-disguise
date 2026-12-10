/**
 * dsh-reader-disguise —— 浏览器半区（可选）
 *
 * 这一份只做一件事：在 DSH 的「设置」里挂一个「阅读伪装」分区。
 * 界面的全部实现都在 web/ui.js（由宿主注入的 loader 拉起来），这里只是把
 * 同一个设置面板塞进官方设置页；ui.js 没起来时这里静默重试，不会报错。
 */
window.__ModuleLoader__.load({
  id: 'dsh-reader-disguise',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /**
     * 把系统的「选一个文件夹」能力挂到 globalThis，给 web/ui.js（纯脚本体）用。
     *
     * 阅读器本体不是 Cordis 模块，拿不到 ctx，所以由这一半做桥：
     *   globalThis.__readerDisguisePickDirectory()  →  绝对路径，或 null（用户取消）
     *
     * 拿不到 remote 服务时不报错、不挂载，ui.js 会自动退回「手动输入路径」。
     */
    function installDirectoryPicker(ctx) {
      const attach = (holder) => {
        try {
          const pick = async () => {
            const remote = (holder && holder.remote) || (ctx && ctx.remote)
            const picker = remote && remote.directoryPicker
            if (!picker || typeof picker.pick !== 'function') return null
            let result = await picker.pick()
            // typert 的 Remote 有的层返回裸值，有的层包一层 { value }，两种都认。
            if (result && typeof result === 'object') {
              result = result.value ?? result.data ?? result.result ?? null
            }
            return typeof result === 'string' && result.trim() ? result.trim() : null
          }
          globalThis.__readerDisguisePickDirectory = pick
        } catch {
          /* 装不上就算了，ui.js 会退回手填路径 */
        }
      }
      // 先试注入；服务已经在的话直接拿到。两条路都走一遍是幂等的。
      try {
        ctx.inject(['remote'], attach)
      } catch {
        /* 老版本没有 ctx.inject 就退到直接读 */
      }
      attach(ctx)
    }

    /** 设置分区：一个空 div，交给 ui.js 往里面画。 */
    function SettingsSection() {
      const holder = React.useRef(null)
      const [ready, setReady] = React.useState(Boolean(globalThis.__readerDisguise))

      React.useEffect(() => {
        if (ready) return undefined
        const timer = setInterval(() => {
          if (globalThis.__readerDisguise) {
            setReady(true)
            clearInterval(timer)
          }
        }, 300)
        return () => clearInterval(timer)
      }, [ready])

      React.useEffect(() => {
        const el = holder.current
        const api = globalThis.__readerDisguise
        if (!ready || !el || !api || typeof api.mountSettings !== 'function') return undefined
        let dispose = null
        try {
          dispose = api.mountSettings(el)
        } catch {
          /* 挂不上就留空，用户还能用顶栏按钮打开同一个设置 */
        }
        return () => {
          if (typeof dispose === 'function') dispose()
          else el.replaceChildren()
        }
      }, [ready])

      return h('div', {
        ref: holder,
        style: { padding: '2px 0 6px', minHeight: ready ? undefined : '48px' },
      }, ready ? null : h('p', {
        style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
      }, '阅读器正在加载…'))
    }

    return {
      name: 'dsh-reader-disguise-client',
      inject: ['slots'],
      apply(ctx) {
        installDirectoryPicker(ctx)
        ctx.effect(() =>
          ctx.slots.inject('settings.section', () =>
            ctx.slots.register(
              {
                name: 'settings.section',
                id: 'dsh-reader-disguise',
                order: 97,
                label: '阅读伪装',
              },
              SettingsSection,
            ),
          ),
        )
      },
    }
  },
})
