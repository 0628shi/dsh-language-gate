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
      'page.subtitle': '查看和管理语言运行时，也可以新增自己已经安装的语言。',
      'folder.label': '固定环境目录',
      'folder.notCreated': '目录尚未创建；第一次安装或登记语言环境时会自动创建。',
      'action.add': '新增语言',
      'action.refresh': '刷新',
      'action.refreshing': '刷新中…',
      'list.title': '已安装的环境',
      'list.count': '共 {count} 个',
      'list.loading': '正在读取环境…',
      'list.empty.title': '还没有安装语言环境',
      'list.empty.body': '当你在会话中选择语言并开始写代码时，内置运行时会下载到上面的固定目录；你也可以点击“新增语言”登记已经安装好的语言。',
      'list.empty.supported': '内置语言：',
      'list.error.title': '暂时无法读取环境',
      'list.error.banner': '刷新失败：{message}',
      'list.error.retry': '重试',
      'list.error.generic': '操作失败，请稍后重试。',
      'card.ready': '已就绪',
      'card.custom': '自定义',
      'card.installedAt': '安装于 {date}',
      'card.runtimeDir': '运行时目录',
      'card.executables': '可执行文件',
      'card.remove': '移除登记',
      'card.confirmRemove': '只移除登记，不会删除任何文件。',
      'card.confirm': '确认移除',
      'card.cancel': '取消',
      'card.removing': '正在移除…',
      'version.custom': '自定义版本',
      'form.title': '新增自定义语言',
      'form.description': '填写已安装语言的可执行文件。插件会把它加入语言选择，不会下载或修改文件。',
      'form.name': '语言名称',
      'form.namePlaceholder': '例如 Rust',
      'form.version': '版本（可选）',
      'form.versionPlaceholder': '例如 1.80.0',
      'form.executable': '可执行文件',
      'form.executablePlaceholder': '例如 rustc 或 C:\\...\\rustc.exe',
      'form.executableHint': '可填写已经在 PATH 中的命令名，或可执行文件的绝对路径。',
      'form.submit': '添加',
      'form.submitting': '添加中…',
      'form.cancel': '取消',
      'form.error.invalid': '请填写语言名称和可执行文件。',
      'error.INVALID_NAME': '语言名称不能为空，且不能超过 60 个字符。',
      'error.INVALID_VERSION': '版本格式不正确。',
      'error.INVALID_EXECUTABLE': '请填写 PATH 中的命令名，或可执行文件的绝对路径。',
      'error.EXECUTABLE_NOT_FOUND': '找不到这个可执行文件。',
      'error.BUILTIN_LANGUAGE': '这个名称已被内置语言占用。',
      'error.DUPLICATE_NAME': '已经有同名的自定义语言。',
      'error.CUSTOM_LANGUAGE_NOT_FOUND': '这个自定义语言已经不存在。',
      'error.INVALID_INPUT': '填写的内容不完整。',
      'error.INVALID_JSON': '请求格式不正确。',
      'error.INVALID_STATE': '自定义语言数据无法读取。',
      'error.INTERNAL_ERROR': '操作失败，请稍后重试。',
      'error.NETWORK': '请求失败，请检查连接后重试。',
      'footer.note': '内置运行时由插件管理；自定义语言只登记可执行文件，不会自动下载、更新或删除。',
    }

    const en = {
      'panel.label': 'Environments',
      'header.action': 'View environments',
      'page.title': 'Environments',
      'page.aria': 'Environments',
      'page.subtitle': 'Inspect and manage language runtimes, or add a language that is already installed.',
      'folder.label': 'Fixed environment folder',
      'folder.notCreated': 'The folder does not exist yet; it is created on the first installation or custom-language registration.',
      'action.add': 'Add language',
      'action.refresh': 'Refresh',
      'action.refreshing': 'Refreshing…',
      'list.title': 'Installed environments',
      'list.count': '{count} total',
      'list.loading': 'Loading environments…',
      'list.empty.title': 'No environments installed yet',
      'list.empty.body': 'When you choose a language in a session and start coding, built-in runtimes are downloaded into the folder above. You can also click “Add language” to register a runtime that is already installed.',
      'list.empty.supported': 'Built-in languages:',
      'list.error.title': 'Unable to read environments',
      'list.error.banner': 'Refresh failed: {message}',
      'list.error.retry': 'Retry',
      'list.error.generic': 'The operation failed. Try again.',
      'card.ready': 'Ready',
      'card.custom': 'Custom',
      'card.installedAt': 'Installed {date}',
      'card.runtimeDir': 'Runtime folder',
      'card.executables': 'Executables',
      'card.remove': 'Remove',
      'card.confirmRemove': 'Only the registration is removed; no files are deleted.',
      'card.confirm': 'Remove',
      'card.cancel': 'Cancel',
      'card.removing': 'Removing…',
      'version.custom': 'Custom version',
      'form.title': 'Add a custom language',
      'form.description': 'Point to an executable that is already installed. The plugin adds it to the language picker and never downloads or changes files.',
      'form.name': 'Language name',
      'form.namePlaceholder': 'For example, Rust',
      'form.version': 'Version (optional)',
      'form.versionPlaceholder': 'For example, 1.80.0',
      'form.executable': 'Executable',
      'form.executablePlaceholder': 'For example, rustc or C:\\...\\rustc.exe',
      'form.executableHint': 'Enter a command name already on PATH, or an absolute path to the executable.',
      'form.submit': 'Add',
      'form.submitting': 'Adding…',
      'form.cancel': 'Cancel',
      'form.error.invalid': 'Enter a language name and an executable.',
      'error.INVALID_NAME': 'Language name is required and must be at most 60 characters.',
      'error.INVALID_VERSION': 'That version is not valid.',
      'error.INVALID_EXECUTABLE': 'Enter a command name on PATH or an absolute executable path.',
      'error.EXECUTABLE_NOT_FOUND': 'That executable could not be found.',
      'error.BUILTIN_LANGUAGE': 'That name is already used by a built-in language.',
      'error.DUPLICATE_NAME': 'A custom language with that name already exists.',
      'error.CUSTOM_LANGUAGE_NOT_FOUND': 'That custom language no longer exists.',
      'error.INVALID_INPUT': 'Some required fields are missing.',
      'error.INVALID_JSON': 'The request was not valid.',
      'error.INVALID_STATE': 'The custom language data could not be read.',
      'error.INTERNAL_ERROR': 'The operation failed. Try again.',
      'error.NETWORK': 'The request failed. Check the connection and try again.',
      'footer.note': 'Built-in runtimes are managed by the plugin; custom languages only register an executable and are never downloaded, updated, or deleted here.',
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
.dsh-lg-headingActions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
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
.dsh-lg-button--primary {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
.dsh-lg-button--danger {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, var(--dsw-alias-border-l3));
  color: var(--dsw-alias-state-error-primary);
}
@media (hover: hover) {
  .dsh-lg-button--primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--dsw-alias-brand-primary) 86%, var(--dsw-alias-label-primary));
    border-color: var(--dsw-alias-brand-primary);
  }
}
.dsh-lg-folder, .dsh-lg-card, .dsh-lg-empty, .dsh-lg-error {
  box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-lg-folder { display: flex; flex-direction: column; gap: 8px; padding: 16px 18px; min-width: 0; }
.dsh-lg-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-sizing: border-box;
  padding: 18px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-lg-formHead h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 500; }
.dsh-lg-formHead p { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dsh-lg-formGrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
.dsh-lg-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dsh-lg-field--wide { grid-column: 1 / -1; }
.dsh-lg-input {
  box-sizing: border-box;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
}
.dsh-lg-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.dsh-lg-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; border-color: var(--dsw-alias-brand-primary); }
.dsh-lg-formActions { display: flex; flex-wrap: wrap; gap: 8px; }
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
.dsh-lg-customTag {
  padding: 1px 7px;
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent);
  border-radius: 999px;
  color: var(--dsw-alias-brand-primary);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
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
.dsh-lg-cardFoot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-lg-cardFoot .dsh-lg-meta { margin: 0; }
.dsh-lg-linkButton {
  flex: none;
  padding: 2px 8px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.dsh-lg-linkButton:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsh-lg-confirm { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.dsh-lg-confirmText { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dsh-lg-confirmActions { display: flex; flex-wrap: wrap; gap: 8px; }
@media (hover: hover) {
  .dsh-lg-linkButton:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
}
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
  .dsh-lg-form { padding-inline: 14px; }
  .dsh-lg-formGrid { grid-template-columns: 1fr; }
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

    const ENVIRONMENTS_ENDPOINT = '/api/language-gate/environments'

    function normalizeEnvironment(entry) {
      if (!entry || typeof entry !== 'object'
        || typeof entry.language !== 'string'
        || typeof entry.displayName !== 'string'
        || typeof entry.version !== 'string'
        || typeof entry.runtimeDir !== 'string') return null
      return {
        language: entry.language,
        displayName: entry.displayName,
        version: entry.version,
        runtimeDir: entry.runtimeDir,
        installedAt: typeof entry.installedAt === 'string' ? entry.installedAt : null,
        custom: entry.custom === true,
        executables: Array.isArray(entry.executables)
          ? entry.executables.filter((executable) => executable && typeof executable.name === 'string')
          : [],
      }
    }

    async function fetchEnvironments(signal) {
      const response = await fetch(ENVIRONMENTS_ENDPOINT, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal,
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const raw = await response.json()
      if (!raw || typeof raw !== 'object') throw new Error('Invalid environment response')
      const environments = Array.isArray(raw.environments)
        ? raw.environments.map(normalizeEnvironment).filter(Boolean)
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

    async function mutateEnvironments(method, body, signal) {
      let response
      try {
        response = await fetch(ENVIRONMENTS_ENDPOINT, {
          method,
          credentials: 'same-origin',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        })
      } catch (reason) {
        const error = new Error(reason instanceof Error ? reason.message : String(reason))
        error.code = 'NETWORK'
        throw error
      }
      let payload = null
      try {
        payload = await response.json()
      } catch {
        // Preserve the HTTP status if the error body is not JSON.
      }
      if (!response.ok) {
        const error = new Error(typeof payload?.message === 'string' ? payload.message : `HTTP ${response.status}`)
        error.code = typeof payload?.error === 'string' ? payload.error : undefined
        error.status = response.status
        throw error
      }
      return payload
    }

    function translatedError(reason, t) {
      if (reason && typeof reason.code === 'string') {
        const key = `error.${reason.code}`
        const translated = t(key)
        if (translated !== key) return translated
      }
      if (reason instanceof Error && reason.message) return reason.message
      return t('list.error.generic')
    }

    function AddLanguageForm({ t, form, adding, error, onFieldChange, onSubmit, onCancel }) {
      const change = (field) => (event) => onFieldChange(field, event.target.value)
      return jsxs('form', {
        className: 'dsh-lg-form',
        onSubmit,
        noValidate: true,
        'aria-label': t('form.title'),
        children: [
          jsxs('div', {
            className: 'dsh-lg-formHead',
            children: [
              jsx('h2', { children: t('form.title') }),
              jsx('p', { children: t('form.description') }),
            ],
          }),
          jsxs('div', {
            className: 'dsh-lg-formGrid',
            children: [
              jsxs('label', {
                className: 'dsh-lg-field',
                children: [
                  jsx('span', { children: t('form.name') }),
                  jsx('input', {
                    className: 'dsh-lg-input',
                    type: 'text',
                    name: 'displayName',
                    value: form.displayName,
                    placeholder: t('form.namePlaceholder'),
                    onChange: change('displayName'),
                    autoFocus: true,
                    autoComplete: 'off',
                    maxLength: 60,
                  }),
                ],
              }),
              jsxs('label', {
                className: 'dsh-lg-field',
                children: [
                  jsx('span', { children: t('form.version') }),
                  jsx('input', {
                    className: 'dsh-lg-input',
                    type: 'text',
                    name: 'version',
                    value: form.version,
                    placeholder: t('form.versionPlaceholder'),
                    onChange: change('version'),
                    autoComplete: 'off',
                    maxLength: 40,
                  }),
                ],
              }),
              jsxs('label', {
                className: 'dsh-lg-field dsh-lg-field--wide',
                children: [
                  jsx('span', { children: t('form.executable') }),
                  jsx('input', {
                    className: 'dsh-lg-input',
                    type: 'text',
                    name: 'executable',
                    value: form.executable,
                    placeholder: t('form.executablePlaceholder'),
                    onChange: change('executable'),
                    autoComplete: 'off',
                    autoCorrect: 'off',
                    spellCheck: false,
                    maxLength: 2048,
                  }),
                ],
              }),
            ],
          }),
          jsx('p', { className: 'dsh-lg-note', children: t('form.executableHint') }),
          error
            ? jsx('div', { className: 'dsh-lg-inlineError', role: 'alert', children: error })
            : null,
          jsxs('div', {
            className: 'dsh-lg-formActions',
            children: [
              jsx('button', {
                type: 'submit',
                className: 'dsh-lg-button dsh-lg-button--primary',
                disabled: adding,
                children: adding ? t('form.submitting') : t('form.submit'),
              }),
              jsx('button', {
                type: 'button',
                className: 'dsh-lg-button',
                disabled: adding,
                onClick: onCancel,
                children: t('form.cancel'),
              }),
            ],
          }),
        ],
      })
    }

    function EnvironmentCard({
      environment, t, confirming, removing, onAskRemove, onCancelRemove, onConfirmRemove,
    }) {
      const installedAt = formatDate(environment.installedAt)
      const versionLabel = environment.custom && environment.version === 'custom'
        ? t('version.custom')
        : environment.version
      const footer = confirming
        ? jsxs('div', {
          className: 'dsh-lg-confirm',
          children: [
            jsx('span', { className: 'dsh-lg-confirmText', children: t('card.confirmRemove') }),
            jsxs('div', {
              className: 'dsh-lg-confirmActions',
              children: [
                jsx('button', {
                  type: 'button',
                  className: 'dsh-lg-button dsh-lg-button--danger',
                  disabled: removing,
                  onClick: onConfirmRemove,
                  children: removing ? t('card.removing') : t('card.confirm'),
                }),
                jsx('button', {
                  type: 'button',
                  className: 'dsh-lg-button',
                  disabled: removing,
                  onClick: onCancelRemove,
                  children: t('card.cancel'),
                }),
              ],
            }),
          ],
        })
        : installedAt || environment.custom
          ? jsxs('div', {
            className: 'dsh-lg-cardFoot',
            children: [
              installedAt
                ? jsx('span', { className: 'dsh-lg-meta', children: t('card.installedAt', { date: installedAt }) })
                : null,
              environment.custom
                ? jsx('button', {
                  type: 'button',
                  className: 'dsh-lg-linkButton',
                  onClick: onAskRemove,
                  children: t('card.remove'),
                })
                : null,
            ],
          })
          : null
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
                  jsx('span', { className: 'dsh-lg-version', children: versionLabel }),
                  environment.custom
                    ? jsx('span', { className: 'dsh-lg-customTag', children: t('card.custom') })
                    : null,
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
          footer,
        ],
      })
    }

    function EnvironmentsPage(props) {
      const t = props.t
      const [data, setData] = react.useState(null)
      const [loading, setLoading] = react.useState(true)
      const [error, setError] = react.useState(null)
      const [actionError, setActionError] = react.useState(null)
      const [formOpen, setFormOpen] = react.useState(false)
      const [form, setForm] = react.useState({ displayName: '', version: '', executable: '' })
      const [formError, setFormError] = react.useState(null)
      const [adding, setAdding] = react.useState(false)
      const [confirmingId, setConfirmingId] = react.useState(null)
      const [removingId, setRemovingId] = react.useState(null)
      const requestRef = react.useRef(null)

      const load = react.useCallback(() => {
        if (requestRef.current) requestRef.current.abort()
        const controller = new AbortController()
        requestRef.current = controller
        setLoading(true)
        setError(null)
        setActionError(null)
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

      const handleFieldChange = (field, value) => {
        setForm((current) => ({ ...current, [field]: value }))
        if (formError !== null) setFormError(null)
      }

      const openForm = () => {
        setActionError(null)
        setFormError(null)
        setFormOpen(true)
      }

      const closeForm = () => {
        if (adding) return
        setFormOpen(false)
        setFormError(null)
      }

      const submitAdd = async (event) => {
        if (event && typeof event.preventDefault === 'function') event.preventDefault()
        if (adding) return
        const displayName = form.displayName.trim()
        const executable = form.executable.trim()
        if (displayName === '' || executable === '') {
          setFormError(t('form.error.invalid'))
          return
        }
        setAdding(true)
        setFormError(null)
        setActionError(null)
        try {
          await mutateEnvironments('POST', {
            displayName,
            executable,
            ...(form.version.trim() === '' ? {} : { version: form.version.trim() }),
          })
          setFormOpen(false)
          setForm({ displayName: '', version: '', executable: '' })
          load()
        } catch (reason) {
          setFormError(translatedError(reason, t))
        } finally {
          setAdding(false)
        }
      }

      const askRemove = (language) => {
        setActionError(null)
        setConfirmingId(language)
      }

      const cancelRemove = () => {
        if (removingId !== null) return
        setConfirmingId(null)
      }

      const confirmRemove = async (language) => {
        if (removingId !== null) return
        setRemovingId(language)
        setActionError(null)
        try {
          await mutateEnvironments('DELETE', { id: language })
          setConfirmingId(null)
          load()
        } catch (reason) {
          setConfirmingId(null)
          setActionError(translatedError(reason, t))
        } finally {
          setRemovingId(null)
        }
      }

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
            confirming: confirmingId === environment.language,
            removing: removingId === environment.language,
            onAskRemove: () => askRemove(environment.language),
            onCancelRemove: cancelRemove,
            onConfirmRemove: () => { void confirmRemove(environment.language) },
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
                  jsxs('div', {
                    className: 'dsh-lg-headingActions',
                    children: [
                      jsx('button', {
                        type: 'button',
                        className: 'dsh-lg-button dsh-lg-button--primary',
                        disabled: formOpen,
                        'aria-expanded': formOpen,
                        onClick: openForm,
                        children: t('action.add'),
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
                ],
              }),
              formOpen
                ? jsx(AddLanguageForm, {
                  t,
                  form,
                  adding,
                  error: formError,
                  onFieldChange: handleFieldChange,
                  onSubmit: submitAdd,
                  onCancel: closeForm,
                })
                : null,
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
              actionError !== null
                ? jsx('div', {
                  className: 'dsh-lg-inlineError',
                  role: 'alert',
                  children: actionError,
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
