/**
 * dsh-language-gate — browser half.
 *
 * Adds one global sidebar entry ("语言环境" / "Environments") and a read-only
 * main panel listing the runtimes installed in the plugin's fixed folder.
 * The page fetches a small same-origin JSON inventory from the Host half.
 *
 * This keeps to the Web runtime's lazy-CJS module contract.
 */
window.__ModuleLoader__.load({
  id: 'dsh-language-gate',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const react = require('react')
    const { jsx, jsxs } = require('react/jsx-runtime')

    const NS = 'language-gate'
    const PANEL_ID = 'language-environments'

    const zh = {
      'panel.label': '语言环境',
      'header.action': '查看语言环境',
      'page.title': '语言环境',
      'page.aria': '语言环境',
      'page.subtitle': '查看插件管理的编程语言运行时。',
      'folder.label': '固定环境目录',
      'folder.notCreated': '目录尚未创建；第一次安装语言环境时会自动创建。',
      'action.refresh': '刷新',
      'action.refreshing': '刷新中…',
      'list.title': '已安装的环境',
      'list.count': '共 {count} 个',
      'list.loading': '正在读取环境…',
      'list.empty.title': '还没有安装语言环境',
      'list.empty.body': '当你在会话中选择一种编程语言并开始写代码时，插件会把运行时下载到上面的固定目录。',
      'list.empty.supported': '支持自动下载：',
      'list.error.title': '暂时无法读取环境',
      'list.error.banner': '刷新失败：{message}',
      'list.error.retry': '重试',
      'card.ready': '已就绪',
      'card.installedAt': '安装于 {date}',
      'card.runtimeDir': '运行时目录',
      'card.executables': '可执行文件',
      'footer.note': '此页面只读，不会修改或删除任何环境。',
    }

    const en = {
      'panel.label': 'Environments',
      'header.action': 'View environments',
      'page.title': 'Environments',
      'page.aria': 'Environments',
      'page.subtitle': 'Inspect the programming-language runtimes managed by this plugin.',
      'folder.label': 'Fixed environment folder',
      'folder.notCreated': 'The folder does not exist yet; it is created on the first language installation.',
      'action.refresh': 'Refresh',
      'action.refreshing': 'Refreshing…',
      'list.title': 'Installed environments',
      'list.count': '{count} total',
      'list.loading': 'Loading environments…',
      'list.empty.title': 'No environments installed yet',
      'list.empty.body': 'When you choose a programming language in a session and start coding, the plugin downloads its runtime into the folder above.',
      'list.empty.supported': 'Automatic downloads:',
      'list.error.title': 'Unable to read environments',
      'list.error.banner': 'Refresh failed: {message}',
      'list.error.retry': 'Retry',
      'card.ready': 'Ready',
      'card.installedAt': 'Installed {date}',
      'card.runtimeDir': 'Runtime folder',
      'card.executables': 'Executables',
      'footer.note': 'This page is read-only and never changes or removes an environment.',
    }

    const CSS = `
.dsh-lg-page {
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 14px;
  line-height: 1.6;
}
.dsh-lg-scroll {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
}
.dsh-lg-content {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 20px;
  width: 100%;
  min-height: 100%;
  max-width: calc(960px + 2 * clamp(24px, 4vw, 48px));
  margin: 0 auto;
  padding: 0 clamp(24px, 4vw, 48px) 48px;
}
.dsh-lg-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding-top: 28px;
}
html[data-platform='darwin'] .dsh-lg-heading {
  padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px));
}
.dsh-lg-headingText { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-lg-heading h1 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 500; }
.dsh-lg-subtitle { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.dsh-lg-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  height: 32px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md, 10px);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s, border-color 0.15s, opacity 0.15s;
}
@media (hover: hover) {
  .dsh-lg-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-lg-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsh-lg-button:disabled { opacity: 0.5; cursor: default; }
.dsh-lg-folder, .dsh-lg-card, .dsh-lg-empty, .dsh-lg-error {
  box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-lg-folder { display: flex; flex-direction: column; gap: 8px; padding: 16px 18px; min-width: 0; }
.dsh-lg-label { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; line-height: 18px; }
.dsh-lg-folderPath {
  display: block;
  box-sizing: border-box;
  max-width: 100%;
  padding: 9px 12px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsh-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
  user-select: text;
}
.dsh-lg-note { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.dsh-lg-section { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dsh-lg-sectionHead { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; min-width: 0; }
.dsh-lg-sectionHead h2 { margin: 0; font-size: 14px; line-height: 20px; font-weight: 500; }
.dsh-lg-count { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsh-lg-list { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0; list-style: none; }
.dsh-lg-card { display: flex; flex-direction: column; gap: 12px; padding: 16px 18px; min-width: 0; }
.dsh-lg-cardHead { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.dsh-lg-titleWrap { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; min-width: 0; }
.dsh-lg-cardTitle { margin: 0; font-size: 15px; line-height: 22px; font-weight: 500; }
.dsh-lg-version {
  padding: 1px 7px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsh-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 11px;
  line-height: 18px;
}
.dsh-lg-ready {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}
.dsh-lg-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
.dsh-lg-detail { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-lg-detailLabel { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.dsh-lg-path {
  display: block;
  min-width: 0;
  max-width: 100%;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsh-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
  user-select: text;
}
.dsh-lg-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.dsh-lg-chip {
  padding: 1px 7px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsh-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 11px;
  line-height: 18px;
}
.dsh-lg-meta { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.dsh-lg-empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 32px 24px; text-align: center; }
.dsh-lg-emptyIcon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
}
.dsh-lg-empty h3 { margin: 4px 0 0; font-size: 15px; line-height: 22px; font-weight: 500; }
.dsh-lg-empty p { margin: 0; max-width: 520px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.dsh-lg-supported { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px; margin-top: 4px; }
.dsh-lg-supportedLabel { color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.dsh-lg-tag {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-lg-loading { display: flex; align-items: center; gap: 10px; padding: 20px 4px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.dsh-lg-spinner {
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid color-mix(in srgb, currentColor 25%, transparent);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: dsh-lg-spin 0.8s linear infinite;
}
.dsh-lg-error { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 24px; }
.dsh-lg-error h3 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 500; }
.dsh-lg-error p { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.dsh-lg-inlineError {
  padding: 10px 12px;
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, var(--dsw-alias-border-l3));
  border-radius: 10px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.dsh-lg-footer { margin-top: 4px; }
.dsh-lg-headerTrigger {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 28px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}
.dsh-lg-headerTrigger svg { flex: none; }
.dsh-lg-headerTrigger:focus-visible {
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-interactive-bg-hover);
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
@media (hover: hover) {
  .dsh-lg-headerTrigger:hover {
    color: var(--dsw-alias-label-secondary);
    background: var(--dsw-alias-interactive-bg-hover);
  }
}
@keyframes dsh-lg-spin { to { transform: rotate(360deg); } }
@media (max-width: 767px) {
  .dsh-lg-content { padding-inline: 20px; }
  .dsh-lg-folder, .dsh-lg-card { padding-inline: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-lg-button { transition: none; }
  .dsh-lg-spinner { animation: none; }
}
`

    /** Decorative cube icon used both by the sidebar entry and the empty state. */
    function EnvironmentIcon({ size = 18 }) {
      return jsxs('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        children: [
          jsx('path', {
            key: 'outline',
            d: 'M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z',
            stroke: 'currentColor',
            strokeWidth: 1.6,
            strokeLinejoin: 'round',
          }),
          jsx('path', {
            key: 'edges',
            d: 'M4 7.5 12 12l8-4.5M12 12v9',
            stroke: 'currentColor',
            strokeWidth: 1.6,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }),
        ],
      })
    }

    /** The sidebar owns the button and its accessible label; we draw only the glyph. */
    function EnvironmentPanelIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 18
      return jsx(EnvironmentIcon, { size })
    }

    /** Compact, always-visible Session header button that opens the panel. */
    function EnvironmentHeaderButton(props) {
      const openState = typeof props.useSession === 'function'
        ? props.useSession((snapshot) => snapshot.openState)
        : 'open'
      if (openState !== 'open') return null
      const label = props.t('header.action')
      return jsx('button', {
        type: 'button',
        className: 'dsh-lg-headerTrigger',
        'aria-label': label,
        title: label,
        'data-language-gate-entry': 'header',
        onClick: props.openEnvironments,
        children: jsx(EnvironmentIcon, { size: 16 }),
      })
    }

    function formatDate(value) {
      if (typeof value !== 'string' || value === '') return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(date)
      } catch {
        return date.toLocaleDateString()
      }
    }

    async function fetchEnvironments(signal) {
      const response = await fetch('/api/language-gate/environments', {
        method: 'GET',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal,
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const raw = await response.json()
      if (!raw || typeof raw !== 'object') throw new Error('Invalid environment response')
      const environments = Array.isArray(raw.environments)
        ? raw.environments
          .filter((entry) => entry && typeof entry === 'object'
            && typeof entry.language === 'string'
            && typeof entry.displayName === 'string'
            && typeof entry.version === 'string'
            && typeof entry.runtimeDir === 'string')
          .map((entry) => ({
            language: entry.language,
            displayName: entry.displayName,
            version: entry.version,
            runtimeDir: entry.runtimeDir,
            installedAt: typeof entry.installedAt === 'string' ? entry.installedAt : null,
            executables: Array.isArray(entry.executables)
              ? entry.executables.filter((executable) => executable && typeof executable.name === 'string')
              : [],
          }))
        : []
      return {
        envDir: typeof raw.envDir === 'string' ? raw.envDir : '',
        exists: raw.exists === true,
        environments,
        supported: Array.isArray(raw.supported)
          ? raw.supported.filter((entry) => entry && typeof entry.id === 'string' && typeof entry.displayName === 'string')
          : [],
      }
    }

    function EnvironmentCard({ environment, t }) {
      const installedAt = formatDate(environment.installedAt)
      return jsxs('li', {
        className: 'dsh-lg-card',
        children: [
          jsxs('div', {
            className: 'dsh-lg-cardHead',
            children: [
              jsxs('div', {
                className: 'dsh-lg-titleWrap',
                children: [
                  jsx('h3', { className: 'dsh-lg-cardTitle', children: environment.displayName }),
                  jsx('span', { className: 'dsh-lg-version', children: environment.version }),
                ],
              }),
              jsxs('span', {
                className: 'dsh-lg-ready',
                children: [
                  jsx('span', { className: 'dsh-lg-dot', 'aria-hidden': 'true' }),
                  t('card.ready'),
                ],
              }),
            ],
          }),
          jsxs('div', {
            className: 'dsh-lg-detail',
            children: [
              jsx('span', { className: 'dsh-lg-detailLabel', children: t('card.runtimeDir') }),
              jsx('code', { className: 'dsh-lg-path', children: environment.runtimeDir }),
            ],
          }),
          environment.executables.length > 0
            ? jsxs('div', {
              className: 'dsh-lg-detail',
              children: [
                jsx('span', { className: 'dsh-lg-detailLabel', children: t('card.executables') }),
                jsx('div', {
                  className: 'dsh-lg-chips',
                  children: environment.executables.map((executable) => jsx('code', {
                    className: 'dsh-lg-chip',
                    children: executable.name,
                  }, executable.name)),
                }),
              ],
            })
            : null,
          installedAt
            ? jsx('span', { className: 'dsh-lg-meta', children: t('card.installedAt', { date: installedAt }) })
            : null,
        ],
      })
    }

    function EnvironmentsPage(props) {
      const t = props.t
      const [data, setData] = react.useState(null)
      const [loading, setLoading] = react.useState(true)
      const [error, setError] = react.useState(null)
      const requestRef = react.useRef(null)

      const load = react.useCallback(() => {
        if (requestRef.current) requestRef.current.abort()
        const controller = new AbortController()
        requestRef.current = controller
        setLoading(true)
        setError(null)
        fetchEnvironments(controller.signal)
          .then((next) => {
            if (controller.signal.aborted) return
            setData(next)
            setLoading(false)
          })
          .catch((reason) => {
            if (controller.signal.aborted) return
            setError(reason instanceof Error ? reason.message : String(reason))
            setLoading(false)
          })
      }, [])

      react.useEffect(() => {
        load()
        return () => {
          if (requestRef.current) requestRef.current.abort()
        }
      }, [load])

      const installed = data ? data.environments : []
      const refreshLabel = loading ? t('action.refreshing') : t('action.refresh')

      let environmentsBody
      if (loading && data === null) {
        environmentsBody = jsxs('div', {
          className: 'dsh-lg-loading',
          role: 'status',
          children: [
            jsx('span', { className: 'dsh-lg-spinner', 'aria-hidden': 'true' }),
            jsx('span', { children: t('list.loading') }),
          ],
        })
      } else if (error !== null && data === null) {
        environmentsBody = jsxs('div', {
          className: 'dsh-lg-error',
          role: 'alert',
          children: [
            jsx('h3', { children: t('list.error.title') }),
            jsx('p', { children: error }),
            jsx('button', {
              type: 'button',
              className: 'dsh-lg-button',
              onClick: load,
              children: t('list.error.retry'),
            }),
          ],
        })
      } else if (installed.length === 0) {
        environmentsBody = jsxs('div', {
          className: 'dsh-lg-empty',
          children: [
            jsx('div', {
              className: 'dsh-lg-emptyIcon',
              children: jsx(EnvironmentIcon, { size: 22 }),
            }),
            jsx('h3', { children: t('list.empty.title') }),
            jsx('p', { children: t('list.empty.body') }),
            data && data.supported.length > 0
              ? jsxs('div', {
                className: 'dsh-lg-supported',
                children: [
                  jsx('span', { className: 'dsh-lg-supportedLabel', children: t('list.empty.supported') }),
                  ...data.supported.map((language) => jsx('span', {
                    className: 'dsh-lg-tag',
                    children: language.displayName,
                  }, language.id)),
                ],
              })
              : null,
          ],
        })
      } else {
        environmentsBody = jsx('ul', {
          className: 'dsh-lg-list',
          children: installed.map((environment) => jsx(EnvironmentCard, {
            environment,
            t,
          }, `${environment.language}:${environment.version}:${environment.runtimeDir}`)),
        })
      }

      return jsx('section', {
        className: 'dsh-lg-page',
        'aria-label': t('page.aria'),
        'aria-busy': loading ? 'true' : undefined,
        children: jsx('div', {
          className: 'dsh-lg-scroll',
          children: jsxs('div', {
            className: 'dsh-lg-content',
            children: [
              jsxs('header', {
                className: 'dsh-lg-heading',
                children: [
                  jsxs('div', {
                    className: 'dsh-lg-headingText',
                    children: [
                      jsx('h1', { children: t('page.title') }),
                      jsx('p', { className: 'dsh-lg-subtitle', children: t('page.subtitle') }),
                    ],
                  }),
                  jsx('button', {
                    type: 'button',
                    className: 'dsh-lg-button',
                    disabled: loading,
                    onClick: load,
                    children: refreshLabel,
                  }),
                ],
              }),
              data !== null
                ? jsxs('div', {
                  className: 'dsh-lg-folder',
                  children: [
                    jsx('span', { className: 'dsh-lg-label', children: t('folder.label') }),
                    jsx('code', { className: 'dsh-lg-folderPath', children: data.envDir }),
                    data.exists
                      ? null
                      : jsx('p', { className: 'dsh-lg-note', children: t('folder.notCreated') }),
                  ],
                })
                : null,
              error !== null && data !== null
                ? jsx('div', {
                  className: 'dsh-lg-inlineError',
                  role: 'alert',
                  children: t('list.error.banner', { message: error }),
                })
                : null,
              jsxs('section', {
                className: 'dsh-lg-section',
                children: [
                  jsxs('div', {
                    className: 'dsh-lg-sectionHead',
                    children: [
                      jsx('h2', { children: t('list.title') }),
                      jsx('span', {
                        className: 'dsh-lg-count',
                        children: t('list.count', { count: installed.length }),
                      }),
                    ],
                  }),
                  environmentsBody,
                ],
              }),
              jsx('p', {
                className: 'dsh-lg-note dsh-lg-footer',
                children: t('footer.note'),
              }),
            ],
          }),
        }),
      })
    }

    function installStyles() {
      if (document.querySelector('style[data-language-gate-styles]') !== null) return () => {}
      const style = document.createElement('style')
      style.dataset.languageGateStyles = ''
      style.dataset.plugin = 'dsh-language-gate'
      style.textContent = CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    /**
     * Register the global Environments panel and its sidebar entry.
     * @param ctx Client root context with slots and locale services.
     */
    function apply(ctx) {
      ctx.effect(installStyles, 'language-gate: styles')
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'language-gate: dictionaries')
      const t = ctx.locale.bind(NS)

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, EnvironmentsPage))

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        locale: NS,
        label: () => t('panel.label'),
      }, EnvironmentPanelIcon))

      ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
        name: 'conversation.session.header.utilities',
        id: 'language-gate.environments',
        order: -2,
        locale: NS,
        inject: () => ({
          openEnvironments: () => ctx.layout.selectPanel(PANEL_ID),
        }),
      }, EnvironmentHeaderButton))
    }

    exports.name = 'language-gate'
    exports.inject = ['slots', 'locale', 'layout']
    exports.apply = apply
    return module.exports
  },
})
