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
