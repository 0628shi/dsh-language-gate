import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  PREPARE_LANGUAGE_PARAMETERS,
  RUNTIME_OUTPUT_SCHEMA,
  apply,
  renderPromptSection,
  resolveEnvDir,
  validatePrepareArgs,
} from '../lib/index.js'
import { CustomLanguageStore } from '../lib/custom.js'
import {
  createNodeFixture,
  makeTempDir,
  removeTempDir,
  routedFetch,
} from './helpers.mjs'

function answerWith(choice) {
  return (request) => ({
    answers: request.questions.map((question) => ({
      id: question.id,
      selected: choice === undefined ? [] : [choice],
      ...(choice === undefined ? {} : { custom: '' }),
    })),
  })
}

function answerCustom(custom) {
  return (request) => ({
    answers: request.questions.map((question) => ({
      id: question.id,
      selected: [],
      custom,
    })),
  })
}

function fakeContext(api) {
  const sections = []
  const tools = []
  const listeners = []
  const questions = []
  const routes = []
  const answerer = { value: answerWith('Node.js (JavaScript / TypeScript)') }
  const agents = new Map()
  const ctx = {
    systemPrompt: {
      section(section) {
        sections.push(section)
        return () => {}
      },
    },
    tools: {
      register(tool) {
        tools.push(tool)
        return () => {}
      },
    },
    userQuestions: {
      async ask(request) {
        questions.push(request)
        return answerer.value(request)
      },
    },
    on(event, listener) {
      if (event === 'tools/pre-execute') listeners.push(listener)
      return () => {}
    },
    get(name) {
      if (name === 'agents') return { get: (id) => agents.get(id) }
      return undefined
    },
    inject(names, callback) {
      if (!names.includes('webServer')) return
      callback({
        webServer: {
          register(route) {
            routes.push(route)
            return () => {}
          },
        },
        effect(fn) {
          const cleanup = fn()
          return () => {
            if (typeof cleanup === 'function') cleanup()
          }
        },
      })
    },
  }
  function gate(exec) {
    assert.equal(listeners.length, 1, 'the plugin must register exactly one pre-execute listener')
    let nextCalled = false
    return listeners[0](exec, async () => {
      nextCalled = true
      return { kind: 'allow' }
    }).then((result) => ({ result, nextCalled }))
  }
  return { ctx, sections, tools, questions, agents, answerer, gate, routes }
}

function plainAgent(id) {
  return { id, session: { header: { id } } }
}

async function withNodeFixture(fn, version = '26.15.1') {
  const base = makeTempDir('dsh plugin 测试-')
  const envDir = join(base, 'fixed env')
  const fixture = createNodeFixture(base, version)
  const fetchImpl = routedFetch(fixture.routes)
  const previousFetch = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    return await fn({ base, envDir, fixture, fetchImpl })
  } finally {
    globalThis.fetch = previousFetch
    removeTempDir(base)
  }
}

test('config requires a non-empty absolute envDir that is not a filesystem root', () => {
  assert.throws(() => resolveEnvDir({ envDir: 'relative/folder' }), /absolute path/)
  assert.throws(() => resolveEnvDir({ envDir: '' }), /non-empty absolute path/)
  assert.throws(() => resolveEnvDir({ envDir: '\\\\' }), /filesystem root|absolute path/)
  const envDir = join(makeTempDir(), 'fixed')
  try {
    assert.equal(resolveEnvDir({ envDir }), envDir)
  } finally {
    removeTempDir(envDir.split('fixed')[0])
  }
})

test('prompt section and tool schemas describe the language-first contract', () => {
  const prompt = renderPromptSection('C:\\fixed-env')
  assert.match(prompt, /prepare_language/)
  assert.match(prompt, /C:\\fixed-env/)
  assert.match(prompt, /MUST make the user choose/)
  assert.match(prompt, /delegated subagent/)
  assert.equal(PREPARE_LANGUAGE_PARAMETERS.type, 'object')
  assert.deepEqual(Object.keys(PREPARE_LANGUAGE_PARAMETERS.properties), ['change'])
  assert.equal(PREPARE_LANGUAGE_PARAMETERS.additionalProperties, false)
  assert.equal(RUNTIME_OUTPUT_SCHEMA.type, 'object')
  assert.equal(RUNTIME_OUTPUT_SCHEMA.additionalProperties, false)
  for (const required of ['status', 'language', 'version', 'envDir', 'runtimeDir', 'executables', 'pathEntries', 'env']) {
    assert.ok(RUNTIME_OUTPUT_SCHEMA.required.includes(required), required)
  }
  assert.deepEqual(validatePrepareArgs(undefined), { change: false })
  assert.deepEqual(validatePrepareArgs({}), { change: false })
  assert.deepEqual(validatePrepareArgs({ change: true }), { change: true })
  assert.throws(() => validatePrepareArgs({ change: 'yes' }), (error) => error.code === 'INVALID_ARGUMENTS')
  assert.throws(() => validatePrepareArgs({ extra: true }), (error) => error.code === 'INVALID_ARGUMENTS')
})

test('apply registers the prompt, prepare_language, and one pre-execute gate', async () => {
  await withNodeFixture(async ({ envDir, fetchImpl }) => {
    const fake = fakeContext()
    apply(fake.ctx, { envDir })
    assert.equal(fake.sections.length, 1)
    assert.equal(fake.sections[0].name, 'language-gate:main')
    assert.equal(fake.sections[0].interpolate, false)
    assert.match(fake.sections[0].text, new RegExp(envDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.equal(fake.tools.length, 1)
    const [tool] = fake.tools
    assert.equal(tool.name, 'prepare_language')
    assert.equal(tool.host, 'independent')
    assert.match(tool.description, /Ask the user which programming language/)
    assert.equal(typeof tool.execute, 'function')
    assert.equal(typeof tool.output.render, 'function')
    assert.equal(fake.routes.length, 1)
    assert.equal(fake.routes[0].kind, 'exact')
    assert.equal(fake.routes[0].path, '/api/language-gate/environments')
    assert.equal(fake.routes[0].auth, 'required')
    assert.equal(fetchImpl.calls.length, 0, 'activation itself must not download or ask anything')
  })
})

test('a README edit is allowed without asking; a source write asks, installs once, and is retried', async () => {
  await withNodeFixture(async ({ envDir, fixture }) => {
    const fake = fakeContext()
    apply(fake.ctx, { envDir })
    const agent = plainAgent('session-main')
    const signal = new AbortController().signal
    fake.answerer.value = answerWith('Node.js (JavaScript / TypeScript)')

    const doc = await fake.gate({ name: 'write', arguments: { file_path: 'README.md', content: 'docs' }, agent, signal })
    assert.equal(doc.result.kind, 'allow')
    assert.equal(doc.nextCalled, true)
    assert.equal(fake.questions.length, 0)

    const code = await fake.gate({ name: 'write', arguments: { file_path: 'src/main.js', content: 'console.log(1)' }, agent, signal })
    assert.equal(code.result.kind, 'deny')
    assert.equal(code.nextCalled, false)
    assert.match(code.result.reason, /did not run/)
    assert.match(code.result.reason, /Node\.js 26\.15\.1/)
    assert.match(code.result.reason, new RegExp(join(envDir, 'node', fixture.version, 'node.exe').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.equal(fake.questions.length, 1)
    assert.equal(fake.questions[0].questions[0].id, 'programming_language')
    assert.equal(fake.questions[0].questions[0].options.length, 5)
    assert.equal(fake.questions[0].agent, agent)
    assert.ok(existsSync(join(envDir, 'node', '26.15.1', 'node.exe')))
    assert.match(code.result.reason, /Do not ask the user again/)

    const retry = await fake.gate({ name: 'write', arguments: { file_path: 'src/main.js', content: 'console.log(1)' }, agent, signal })
    assert.equal(retry.result.kind, 'allow')
    assert.equal(retry.nextCalled, true)
    assert.equal(fake.questions.length, 1)

    const build = await fake.gate({ name: 'pwsh', arguments: { command: 'npm test' }, agent, signal })
    assert.equal(build.result.kind, 'allow')
    assert.equal(fake.questions.length, 1)

    const readOnly = await fake.gate({ name: 'pwsh', arguments: { command: 'Get-ChildItem -Force' }, agent, signal })
    assert.equal(readOnly.result.kind, 'allow')
    assert.equal(fake.questions.length, 1)
  })
})

test('prepare_language asks the user, returns the managed runtime, and reuses its choice', async () => {
  await withNodeFixture(async ({ envDir, fixture, fetchImpl }) => {
    const fake = fakeContext()
    apply(fake.ctx, { envDir })
    const agent = plainAgent('session-tool')
    const signal = new AbortController().signal
    const tool = fake.tools[0]
    const exec = { agent, signal, callId: 'call-1' }

    const first = await tool.execute({}, exec)
    assert.equal(first.status, 'ready')
    assert.equal(first.reused, false)
    assert.equal(first.language, 'node')
    assert.equal(first.displayName, 'Node.js')
    assert.equal(first.version, '26.15.1')
    assert.equal(first.custom, false)
    assert.equal(first.envDir, envDir)
    assert.equal(first.runtimeDir, join(envDir, 'node', '26.15.1'))
    assert.deepEqual(Object.keys(first).sort(), [
      'custom', 'displayName', 'env', 'envDir', 'executables', 'instructions', 'language',
      'pathEntries', 'reused', 'runtimeDir', 'status', 'version',
    ].sort())
    assert.deepEqual(first.executables.map((entry) => entry.name), ['node', 'npm', 'npx'])
    assert.equal(first.pathEntries[0], first.runtimeDir)
    assert.ok(first.env.some((entry) => entry.name === 'NPM_CONFIG_PREFIX' && entry.value === first.runtimeDir))
    assert.match(first.instructions, /fixed environment folder/)
    assert.equal(fake.questions.length, 1)
    const rendered = tool.output.render({}, first)
    assert.equal(rendered[0].type, 'text')
    assert.equal(JSON.parse(rendered[0].text).language, 'node')

    const second = await tool.execute({}, exec)
    assert.equal(second.reused, true)
    assert.equal(second.language, first.language)
    assert.equal(second.runtimeDir, first.runtimeDir)
    assert.deepEqual(second.executables, first.executables)
    assert.equal(second.envDir, first.envDir)
    assert.match(second.instructions, /reused without another download/)
    assert.equal(fake.questions.length, 1)
    assert.equal(fetchImpl.calls.filter((call) => call.url.endsWith('.zip')).length, 1)

    const changed = await tool.execute({ change: true }, exec)
    assert.equal(changed.reused, true)
    assert.equal(fake.questions.length, 2)
    assert.equal(changed.language, 'node')
    assert.ok(existsSync(join(first.runtimeDir, fixture.archiveName)) === false)
  })
})

test('user-added custom languages appear in the picker and are selected without downloading', async () => {
  await withNodeFixture(async ({ base, envDir, fetchImpl }) => {
    const toolsDir = join(base, 'tools')
    mkdirSync(toolsDir, { recursive: true })
    const rustc = join(toolsDir, 'rustc.exe')
    writeFileSync(rustc, 'fake executable')
    const customStore = new CustomLanguageStore(envDir, {
      env: {},
      platform: 'win32',
      now: () => new Date('2026-12-28T05:30:00.000Z'),
    })
    const rust = customStore.add({ displayName: 'Rust', version: '1.80.0', executable: rustc })

    const fake = fakeContext()
    apply(fake.ctx, { envDir })
    const agent = plainAgent('session-custom')
    const signal = new AbortController().signal
    const tool = fake.tools[0]
    const exec = { agent, signal, callId: 'call-custom' }
    fake.answerer.value = answerWith('Rust')

    const result = await tool.execute({}, exec)
    assert.equal(result.custom, true)
    assert.equal(result.language, rust.id)
    assert.equal(result.displayName, 'Rust')
    assert.equal(result.version, '1.80.0')
    assert.equal(result.runtimeDir, toolsDir)
    assert.equal(result.reused, true)
    assert.deepEqual(result.executables, [{ name: 'rustc', path: rustc }])
    assert.deepEqual(result.pathEntries, [toolsDir])
    assert.deepEqual(result.env, [])
    assert.match(result.instructions, /custom environment/)
    assert.match(result.instructions, /did not download/)
    assert.equal(fake.questions.length, 1)
    assert.equal(fake.questions[0].questions[0].options.length, 6)
    assert.equal(fake.questions[0].questions[0].options[5].label, 'Rust')
    assert.equal(fetchImpl.calls.length, 0)

    const second = await tool.execute({}, exec)
    assert.equal(second.reused, true)
    assert.equal(second.custom, true)
    assert.equal(fake.questions.length, 1)
    const gateResult = await fake.gate({
      name: 'write', arguments: { file_path: 'src/main.rs', content: 'fn main() {}' }, agent, signal,
    })
    assert.equal(gateResult.result.kind, 'allow')
    assert.equal(gateResult.nextCalled, true)

    customStore.remove(rust.id)
    assert.equal(existsSync(rustc), true)
    fake.answerer.value = answerWith(undefined)
    const afterRemove = await fake.gate({
      name: 'write', arguments: { file_path: 'src/main.rs', content: 'fn main() {}' }, agent, signal,
    })
    assert.equal(afterRemove.result.kind, 'deny')
    assert.equal(fake.questions.length, 2)
    assert.match(afterRemove.result.reason, /skipped the language selection/)
  })
})

test('the pre-execute gate can ask for and then use a custom language', async () => {
  await withNodeFixture(async ({ base, envDir, fetchImpl }) => {
    const toolsDir = join(base, 'tools')
    mkdirSync(toolsDir, { recursive: true })
    const rustc = join(toolsDir, 'rustc.exe')
    writeFileSync(rustc, 'fake executable')
    const customStore = new CustomLanguageStore(envDir, { env: {}, platform: 'win32' })
    customStore.add({ displayName: 'Rust', version: '1.80.0', executable: rustc })

    const fake = fakeContext()
    apply(fake.ctx, { envDir })
    const agent = plainAgent('session-custom-gate')
    const signal = new AbortController().signal
    fake.answerer.value = answerWith('Rust')
    const exec = {
      name: 'write',
      arguments: { file_path: 'src/main.rs', content: 'fn main() {}' },
      agent,
      signal,
    }

    const first = await fake.gate(exec)
    assert.equal(first.result.kind, 'deny')
    assert.equal(first.nextCalled, false)
    assert.match(first.result.reason, /is registered as a custom environment/)
    assert.match(first.result.reason, new RegExp(rustc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.match(first.result.reason, /Do not ask the user again/)
    assert.equal(fake.questions.length, 1)
    assert.equal(fake.questions[0].questions[0].options.length, 6)

    const retry = await fake.gate(exec)
    assert.equal(retry.result.kind, 'allow')
    assert.equal(retry.nextCalled, true)
    assert.equal(fake.questions.length, 1)
    assert.equal(fetchImpl.calls.length, 0)
  })
})

test('a user skip or unsupported custom language leaves the gate closed without choosing for them', async () => {
  await withNodeFixture(async ({ envDir }) => {
    const agent = plainAgent('session-skip')
    const signal = new AbortController().signal

    const skipped = fakeContext()
    apply(skipped.ctx, { envDir })
    skipped.answerer.value = answerWith(undefined)
    const skippedGate = await skipped.gate({ name: 'write', arguments: { file_path: 'main.py', content: 'print(1)' }, agent, signal })
    assert.equal(skippedGate.result.kind, 'deny')
    assert.equal(skippedGate.nextCalled, false)
    assert.match(skippedGate.result.reason, /skipped the language selection/)
    await assert.rejects(
      skipped.tools[0].execute({}, { agent, signal, callId: 'call-skip' }),
      (error) => error.code === 'LANGUAGE_CHOICE_SKIPPED',
    )
    assert.equal(existsSync(join(envDir, 'python', '3.15.3')), false)

    const otherEnv = join(envDir, '..', 'env-unsupported')
    const unsupported = fakeContext()
    apply(unsupported.ctx, { envDir: otherEnv })
    unsupported.answerer.value = answerCustom('Rust')
    const unsupportedGate = await unsupported.gate({ name: 'write', arguments: { file_path: 'main.py', content: 'print(1)' }, agent, signal })
    assert.equal(unsupportedGate.result.kind, 'deny')
    assert.match(unsupportedGate.result.reason, /"Rust"/)
    assert.match(unsupportedGate.result.reason, /Python, Node\.js/)
    await assert.rejects(
      unsupported.tools[0].execute({}, { agent, signal, callId: 'call-unsupported' }),
      (error) => error.code === 'UNSUPPORTED_LANGUAGE',
    )
  })
})

test('subagents inherit the lead choice and cannot ask or change it', async () => {
  await withNodeFixture(async ({ envDir, fixture }) => {
    const fake = fakeContext()
    const parent = plainAgent('session-parent')
    const sub = {
      id: 'session-sub',
      session: { header: { id: 'session-sub', origin: 'subagent', parentSession: 'session-parent' } },
    }
    const nested = {
      id: 'session-nested',
      session: { header: { id: 'session-nested', origin: 'subagent', parentSession: 'session-sub' } },
    }
    fake.agents.set(parent.id, parent)
    fake.agents.set(sub.id, sub)
    fake.agents.set(nested.id, nested)
    apply(fake.ctx, { envDir })
    const signal = new AbortController().signal

    // Before the lead chooses, a subagent's code-writing attempt is denied and
    // the user is not asked through the subagent.
    const blocked = await fake.gate({ name: 'write', arguments: { file_path: 'src/app.js', content: 'x' }, agent: sub, signal })
    assert.equal(blocked.result.kind, 'deny')
    assert.match(blocked.result.reason, /lead session must call prepare_language/)
    assert.equal(fake.questions.length, 0)
    await assert.rejects(
      fake.tools[0].execute({}, { agent: sub, signal, callId: 'call-sub' }),
      (error) => error.code === 'DELEGATED_LANGUAGE',
    )

    // The lead chooses; this is the one and only user question.
    const leadResult = await fake.tools[0].execute({}, { agent: parent, signal, callId: 'call-parent' })
    assert.equal(leadResult.language, 'node')
    assert.equal(fake.questions.length, 1)

    const subWrite = await fake.gate({ name: 'write', arguments: { file_path: 'src/app.js', content: 'x' }, agent: sub, signal })
    assert.equal(subWrite.result.kind, 'allow')
    assert.equal(subWrite.nextCalled, true)
    const nestedWrite = await fake.gate({ name: 'apply_patch', arguments: { input: '*** Begin Patch\n*** Update File: src/app.ts\n@@\n+x\n*** End Patch' }, agent: nested, signal })
    assert.equal(nestedWrite.result.kind, 'allow')
    assert.equal(fake.questions.length, 1)
    await assert.rejects(
      fake.tools[0].execute({ change: true }, { agent: sub, signal, callId: 'call-sub-change' }),
      (error) => error.code === 'DELEGATED_LANGUAGE',
    )
    assert.equal(existsSync(join(envDir, 'node', fixture.version, fixture.archiveName)), false)
    assert.equal(existsSync(join(envDir, 'node', fixture.version, 'node.exe')), true)
  })
})
