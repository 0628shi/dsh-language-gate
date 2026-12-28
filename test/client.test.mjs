import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

const clientPath = resolve(import.meta.dirname, '..', 'lib', 'client.js')

function renderText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(renderText).join('')
  if (typeof node === 'object' && node.props) return renderText(node.props.children)
  return ''
}

function findNodes(node, predicate, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    for (const child of node) findNodes(child, predicate, found)
    return found
  }
  if (predicate(node)) found.push(node)
  if (node.props) findNodes(node.props.children, predicate, found)
  return found
}

function loadClient() {
  let loaded
  const documentStub = {
    querySelector: () => null,
    createElement: () => ({ dataset: {}, textContent: '', removed: false, remove() { this.removed = true } }),
    head: { children: [], appendChild(element) { this.children.push(element) } },
  }
  runInNewContext(readFileSync(clientPath, 'utf8'), {
    window: { __ModuleLoader__: { load(definition) { loaded = definition } } },
    document: documentStub,
  })
  assert.ok(loaded, 'the client module must register with window.__ModuleLoader__')

  const reactStub = {
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useRef(initial) { return { current: initial } },
    useCallback(callback) { return callback },
    useEffect() {},
  }
  const createElement = (type, props, key) => ({ type, props: props ?? {}, key })
  const module = loaded.factory((specifier) => {
    if (specifier === 'react') return reactStub
    if (specifier === 'react/jsx-runtime') return { jsx: createElement, jsxs: createElement }
    throw new Error(`Unexpected client require: ${specifier}`)
  })
  return { loaded, module, documentStub }
}

function activateClient(module) {
  const registrations = []
  const dictionaries = []
  const effects = []
  const injected = []
  const selectedPanels = []
  const ctx = {
    layout: {
      selectPanel(panelId) { selectedPanels.push(panelId) },
    },
    locale: {
      register(ns, dicts) {
        dictionaries.push({ ns, dicts })
        return () => {}
      },
      bind() {
        return (key, params = {}) => {
          const template = dictionaries.at(-1)?.dicts.zh[key] ?? key
          return template.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
        }
      },
    },
    slots: {
      inject(name, callback) {
        injected.push(name)
        callback()
        return () => {}
      },
      register(meta, component) {
        registrations.push({ meta, component })
        return () => {}
      },
    },
    effect(fn) {
      const cleanup = fn()
      effects.push(cleanup)
      return cleanup
    },
  }
  module.apply(ctx)
  return { registrations, dictionaries, effects, injected, selectedPanels }
}

test('browser module registers the sidebar entry and the Environments main panel', () => {
  const { loaded, module, documentStub } = loadClient()
  assert.equal(loaded.id, 'dsh-language-gate')
  assert.equal(module.name, 'language-gate')
  assert.equal(module.inject.join(','), 'slots,locale,layout')
  assert.equal(typeof module.apply, 'function')

  const { registrations, dictionaries, injected, selectedPanels } = activateClient(module)
  assert.deepEqual(injected, ['main', 'sidebar.panellist', 'conversation.session.header.utilities'])
  assert.equal(dictionaries.length, 1)
  assert.equal(dictionaries[0].ns, 'language-gate')
  assert.equal(dictionaries[0].dicts.zh['page.title'], '语言环境')
  assert.equal(dictionaries[0].dicts.en['page.title'], 'Environments')
  assert.equal(dictionaries[0].dicts.zh['list.empty.title'], '还没有安装语言环境')

  const main = registrations.find((entry) => entry.meta.name === 'main')
  const sidebar = registrations.find((entry) => entry.meta.name === 'sidebar.panellist')
  const header = registrations.find((entry) => entry.meta.name === 'conversation.session.header.utilities')
  assert.ok(main, 'main panel registration is missing')
  assert.ok(sidebar, 'sidebar panel entry is missing')
  assert.ok(header, 'header utility registration is missing')
  assert.equal(main.meta.key, 'language-environments')
  assert.equal(sidebar.meta.id, 'language-environments')
  assert.equal(sidebar.meta.order, 20)
  assert.equal(sidebar.meta.locale, 'language-gate')
  assert.equal(typeof main.component, 'function')
  assert.equal(typeof sidebar.component, 'function')
  assert.equal(typeof sidebar.meta.label, 'function')
  assert.equal(sidebar.meta.label(), '语言环境')
  assert.equal(header.meta.id, 'language-gate.environments')
  assert.equal(header.meta.order, -2)
  assert.equal(header.meta.locale, 'language-gate')
  assert.equal(typeof header.meta.inject, 'function')
  const headerInjected = header.meta.inject()
  assert.equal(typeof headerInjected.openEnvironments, 'function')
  headerInjected.openEnvironments()
  assert.deepEqual(selectedPanels, ['language-environments'])

  const t = (key, params = {}) => {
    const dict = dictionaries[0].dicts.zh
    return (dict[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
  }
  const headerButton = header.component({
    t,
    useSession: (selector) => selector({ openState: 'open' }),
    openEnvironments: headerInjected.openEnvironments,
  })
  assert.equal(headerButton.type, 'button')
  assert.equal(headerButton.props['aria-label'], '查看语言环境')
  assert.equal(headerButton.props.title, '查看语言环境')
  assert.equal(headerButton.props.className, 'dsh-lg-headerTrigger')
  headerButton.props.onClick()
  assert.deepEqual(selectedPanels, ['language-environments', 'language-environments'])
  assert.equal(header.component({
    t,
    useSession: (selector) => selector({ openState: 'closed' }),
    openEnvironments: headerInjected.openEnvironments,
  }), null)

  const icon = sidebar.component({ size: 18, active: false })
  assert.equal(typeof icon.type, 'function')
  const svg = icon.type(icon.props)
  assert.equal(svg.type, 'svg')
  assert.equal(svg.props.width, 18)
  assert.equal(svg.props['aria-hidden'], 'true')
  assert.equal(findNodes(svg, (node) => node.type === 'path').length, 2)

  assert.equal(documentStub.head.children.length, 1)
  const style = documentStub.head.children[0]
  assert.equal(style.dataset.plugin, 'dsh-language-gate')
  assert.match(style.textContent, /\.dsh-lg-page/)
  assert.match(style.textContent, /--dsw-alias-bg-base/)
})

test('page renders a Chinese loading state before the first inventory response', () => {
  const { module } = loadClient()
  const { registrations } = activateClient(module)
  const main = registrations.find((entry) => entry.meta.name === 'main')
  const t = (key, params = {}) => {
    const zh = {
      'page.aria': '语言环境',
      'page.title': '语言环境',
      'page.subtitle': '查看插件管理的编程语言运行时。',
      'action.refreshing': '刷新中…',
      'list.title': '已安装的环境',
      'list.loading': '正在读取环境…',
      'list.count': '共 {count} 个',
      'footer.note': '此页面只读，不会修改或删除任何环境。',
    }
    return (zh[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
  }
  const tree = main.component({ t })
  assert.equal(tree.type, 'section')
  assert.equal(tree.props['aria-label'], '语言环境')
  assert.equal(tree.props['aria-busy'], 'true')
  const text = renderText(tree)
  assert.match(text, /语言环境/)
  assert.match(text, /正在读取环境…/)
  assert.match(text, /刷新中…/)
  const buttons = findNodes(tree, (node) => node.type === 'button')
  assert.equal(buttons.length, 1)
  assert.equal(buttons[0].props.disabled, true)
})
