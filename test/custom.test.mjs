import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { buildLanguageQuestion, resolveLanguageAnswer } from '../lib/catalog.js'
import {
  CUSTOM_LANGUAGES_FILE,
  CustomLanguageStore,
  customLanguageOption,
  customRuntimeMarker,
  resolveCustomExecutable,
} from '../lib/custom.js'
import { SessionChoiceStore, createChoice, isChoiceReady } from '../lib/state.js'
import { removeTempDir, makeTempDir } from './helpers.mjs'

function makeFakeExecutable(dir, name = 'rustc.exe') {
  const path = join(dir, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, 'fake executable')
  return path
}

test('custom executable resolution supports absolute paths and PATH command names without running anything', () => {
  const base = makeTempDir('dsh custom exe-')
  try {
    const direct = makeFakeExecutable(join(base, 'tools'), 'rustc.exe')
    assert.equal(resolveCustomExecutable(direct, { env: {}, platform: 'win32' }), direct)
    assert.equal(resolveCustomExecutable(`"${direct}"`, { env: {}, platform: 'win32' }), direct)
    assert.equal(resolveCustomExecutable('rustc', {
      env: { Path: join(base, 'tools'), PATHEXT: '.EXE;.CMD' },
      platform: 'win32',
    }), direct)
    assert.equal(resolveCustomExecutable('rustc.exe', {
      env: { Path: join(base, 'tools'), PATHEXT: '.EXE' },
      platform: 'win32',
    }), direct)
    assert.throws(
      () => resolveCustomExecutable(join(base, 'missing.exe'), { env: {}, platform: 'win32' }),
      (error) => error.code === 'EXECUTABLE_NOT_FOUND',
    )
    assert.throws(
      () => resolveCustomExecutable(join(base, 'tools', 'missing'), { env: {}, platform: 'win32' }),
      (error) => error.code === 'EXECUTABLE_NOT_FOUND',
    )
    assert.throws(
      () => resolveCustomExecutable('./relative/rustc.exe', { env: {}, platform: 'win32' }),
      (error) => error.code === 'INVALID_EXECUTABLE',
    )
    assert.throws(
      () => resolveCustomExecutable('not-on-path', { env: { Path: join(base, 'tools'), PATHEXT: '.EXE' }, platform: 'win32' }),
      (error) => error.code === 'EXECUTABLE_NOT_FOUND',
    )
    assert.throws(() => resolveCustomExecutable('', { env: {} }), (error) => error.code === 'INVALID_EXECUTABLE')
  } finally {
    removeTempDir(base)
  }
})

test('custom languages can be added, listed, persisted, and removed without deleting files', () => {
  const base = makeTempDir('dsh custom store-')
  try {
    const envDir = join(base, 'env')
    const toolsDir = join(base, 'tools')
    const rustc = makeFakeExecutable(toolsDir, 'rustc.exe')
    const fakecmd = makeFakeExecutable(toolsDir, 'fakecmd.exe')
    const fixedNow = new Date('2026-12-28T04:00:00.000Z')
    const store = new CustomLanguageStore(envDir, {
      env: { Path: toolsDir, PATHEXT: '.EXE;.CMD' },
      platform: 'win32',
      now: () => fixedNow,
    })

    const rust = store.add({ displayName: ' Rust ', version: ' 1.80.0 ', executable: rustc })
    assert.equal(rust.id, 'custom-rust')
    assert.equal(rust.displayName, 'Rust')
    assert.equal(rust.version, '1.80.0')
    assert.equal(rust.executablePath, rustc)
    assert.equal(rust.executableName, 'rustc')
    assert.equal(rust.createdAt, fixedNow.toISOString())
    assert.deepEqual(store.list(), [rust])
    assert.deepEqual(store.get('custom-rust'), rust)
    assert.equal(store.get('missing'), undefined)

    const byCommand = store.add({ displayName: 'Fake Language', executable: 'fakecmd' })
    assert.equal(byCommand.id, 'custom-fake-language')
    assert.equal(byCommand.version, 'custom')
    assert.equal(byCommand.executablePath, fakecmd)
    assert.equal(byCommand.executableName, 'fakecmd')
    assert.equal(store.list().length, 2)

    const chinese = store.add({ displayName: '我的语言', executable: rustc })
    assert.match(chinese.id, /^custom-[0-9a-f]+$/)
    assert.equal(store.list().length, 3)

    const stored = JSON.parse(readFileSync(join(envDir, '.state', CUSTOM_LANGUAGES_FILE), 'utf8'))
    assert.equal(stored.schemaVersion, 1)
    assert.equal(stored.languages.length, 3)
    assert.equal(stored.languages[0].displayName, 'Rust')

    const reloaded = new CustomLanguageStore(envDir, { env: {}, platform: 'win32' })
    assert.deepEqual(reloaded.list().map((entry) => entry.id), ['custom-rust', 'custom-fake-language', chinese.id])
    assert.equal(reloaded.remove('custom-rust'), true)
    assert.equal(reloaded.remove('custom-rust'), false)
    assert.equal(reloaded.get('custom-rust'), undefined)
    assert.equal(existsSync(rustc), true)
    assert.equal(existsSync(fakecmd), true)
  } finally {
    removeTempDir(base)
  }
})

test('custom language names and versions are validated without changing the stored list', () => {
  const base = makeTempDir('dsh custom validation-')
  try {
    const envDir = join(base, 'env')
    const exe = makeFakeExecutable(join(base, 'tools'), 'tool.exe')
    const store = new CustomLanguageStore(envDir, { env: {}, platform: 'win32' })
    const initial = store.add({ displayName: 'Alpha', executable: exe })

    const fails = (input, code) => assert.throws(() => store.add(input), (error) => error.code === code)
    fails({ displayName: '  ', executable: exe }, 'INVALID_NAME')
    fails({ displayName: 'Go', executable: exe }, 'BUILTIN_LANGUAGE')
    fails({ displayName: 'JavaScript', executable: exe }, 'BUILTIN_LANGUAGE')
    fails({ displayName: 'alpha', executable: exe }, 'DUPLICATE_NAME')
    fails({ displayName: initial.id, executable: exe }, 'DUPLICATE_NAME')
    fails({ displayName: 'Beta', version: 'x'.repeat(41), executable: exe }, 'INVALID_VERSION')
    fails({ displayName: 'Beta', version: 12, executable: exe }, 'INVALID_VERSION')
    fails({ displayName: 'Beta', executable: join(base, 'missing.exe') }, 'EXECUTABLE_NOT_FOUND')
    fails({ displayName: 'Beta', executable: 'definitely-not-on-path' }, 'EXECUTABLE_NOT_FOUND')
    fails(null, 'INVALID_INPUT')
    assert.deepEqual(store.list(), [initial])

    const beta = store.add({ displayName: 'Alpha!', executable: exe })
    assert.equal(beta.id, 'custom-alpha-2')
    assert.equal(store.list().length, 2)
  } finally {
    removeTempDir(base)
  }
})

test('a corrupt custom-language state file is reported, not silently overwritten', () => {
  const base = makeTempDir('dsh custom corrupt-')
  try {
    const envDir = join(base, 'env')
    const exe = makeFakeExecutable(join(base, 'tools'), 'tool.exe')
    const stateDir = join(envDir, '.state')
    mkdirSync(stateDir, { recursive: true })
    writeFileSync(join(stateDir, CUSTOM_LANGUAGES_FILE), '{ this is not json')
    const store = new CustomLanguageStore(envDir, { env: {}, platform: 'win32' })
    assert.throws(() => store.list(), (error) => error.code === 'INVALID_STATE')
    assert.throws(() => store.add({ displayName: 'Rust', executable: exe }), (error) => error.code === 'INVALID_STATE')
    assert.equal(readFileSync(join(stateDir, CUSTOM_LANGUAGES_FILE), 'utf8'), '{ this is not json')
  } finally {
    removeTempDir(base)
  }
})

test('the picker appends custom languages and resolves their names and ids', () => {
  const base = makeTempDir('dsh custom picker-')
  try {
    const envDir = join(base, 'env')
    const exe = makeFakeExecutable(join(base, 'tools'), 'rustc.exe')
    const store = new CustomLanguageStore(envDir, { env: {}, platform: 'win32' })
    const rust = store.add({ displayName: 'Rust', version: '1.80.0', executable: exe })
    const question = buildLanguageQuestion(store.list().map(customLanguageOption))
    assert.equal(question.options.length, 6)
    assert.deepEqual(question.options[5], {
      label: 'Rust',
      description: '自定义环境，版本 1.80.0，可执行文件 rustc。优点：内存安全、性能接近 C/C++，编译器检查严格，适合系统编程和命令行工具；缺点：学习曲线较陡、编译时间偏长，GUI 和数据科学生态相对较小。',
    })
    assert.match(question.detail, /需要其它语言时/)
    assert.deepEqual(resolveLanguageAnswer({ selected: ['Rust'] }, store.list()), { kind: 'language', languageId: rust.id })
    assert.deepEqual(resolveLanguageAnswer({ selected: [], custom: 'rust' }, store.list()), { kind: 'language', languageId: rust.id })
    assert.deepEqual(resolveLanguageAnswer({ selected: [rust.id] }, store.list()), { kind: 'language', languageId: rust.id })
    assert.deepEqual(resolveLanguageAnswer({ selected: ['Rust'] }, []), { kind: 'unsupported', raw: 'Rust' })
  } finally {
    removeTempDir(base)
  }
})

test('custom choices in the picker show pros and cons for their detected language family', () => {
  const base = makeTempDir('dsh custom tradeoffs-')
  try {
    const envDir = join(base, 'env')
    const tools = join(base, 'tools')
    const store = new CustomLanguageStore(envDir, { env: {}, platform: 'win32' })
    const localPython = store.add({ displayName: '本地 Python', version: '3.14.7', executable: makeFakeExecutable(tools, 'python.exe') })
    const localNode = store.add({ displayName: '本地 Node.js', version: '26.7.0', executable: makeFakeExecutable(tools, 'node.exe') })
    const localJava = store.add({ displayName: '本地 Java', version: '17.0.20.1', executable: makeFakeExecutable(tools, 'java.exe') })
    const localNet = store.add({ displayName: '本地 .NET 运行时', version: '6.0.36', executable: makeFakeExecutable(tools, 'dotnet.exe') })
    const rust = store.add({ displayName: 'Rust', version: '1.93.0', executable: makeFakeExecutable(tools, 'cargo.exe') })
    const cpp = store.add({ displayName: 'C++', version: '16.2.0', executable: makeFakeExecutable(tools, 'g++.exe') })
    const python = customLanguageOption(localPython)
    const node = customLanguageOption(localNode)
    const java = customLanguageOption(localJava)
    const dotnet = customLanguageOption(localNet)
    const rustOption = customLanguageOption(rust)
    const cppOption = customLanguageOption(cpp)
    assert.match(python.description, /版本 3\.14\.7，可执行文件 python。优点：语法直观、生态广/)
    assert.match(python.description, /缺点：执行较慢/)
    assert.match(node.description, /JavaScript\/TypeScript 全栈/)
    assert.match(node.description, /缺点：CPU 密集任务较弱/)
    assert.match(java.description, /跨平台、类型严谨/)
    assert.match(java.description, /缺点：语法较冗长/)
    assert.match(dotnet.description, /版本 6\.0\.36，可执行文件 dotnet。优点：直接复用本机 \.NET 运行时/)
    assert.match(dotnet.description, /缺点：本机未安装 SDK\/C# 编译器/)
    assert.match(rustOption.description, /版本 1\.93\.0，可执行文件 cargo。优点：内存安全、性能接近 C\/C\+\+/)
    assert.match(rustOption.description, /缺点：学习曲线较陡、编译时间偏长/)
    assert.match(cppOption.description, /版本 16\.2\.0，可执行文件 g\+\+。优点：原生编译、性能高/)
    assert.match(cppOption.description, /缺点：手动管理内存风险高/)
    const customDefaultVersion = store.add({ displayName: 'Ruby', executable: makeFakeExecutable(tools, 'ruby.exe') })
    assert.match(customLanguageOption(customDefaultVersion).description, /自定义环境，版本 自定义版本，可执行文件 ruby。优点：直接使用本机已有运行时/)
  } finally {
    removeTempDir(base)
  }
})

test('a custom-language session choice is ready only while its registration and executable remain', () => {
  const base = makeTempDir('dsh custom state-')
  try {
    const envDir = join(base, 'env')
    const exe = makeFakeExecutable(join(base, 'tools'), 'rustc.exe')
    const customStore = new CustomLanguageStore(envDir, { env: {}, platform: 'win32' })
    const rust = customStore.add({ displayName: 'Rust', version: '1.80.0', executable: exe })
    const store = new SessionChoiceStore(envDir, { customLanguages: customStore })
    const choice = createChoice({
      sessionId: 'session-custom',
      language: rust.id,
      version: rust.version,
      runtimeDir: join(base, 'tools'),
      envDir,
      kind: 'custom',
      executablePath: rust.executablePath,
    })
    store.write('session-custom', choice)
    assert.equal(store.readReady('session-custom')?.kind, 'custom')
    assert.equal(isChoiceReady(choice, envDir, customStore), true)
    assert.equal(isChoiceReady(choice, envDir), false)
    assert.equal(isChoiceReady(choice, join(base, 'other-env'), customStore), false)
    const marker = customRuntimeMarker(rust, envDir)
    assert.equal(marker.custom, true)
    assert.equal(marker.runtimeDir, join(base, 'tools'))
    assert.deepEqual(marker.executables, [{ name: 'rustc', relativePath: 'rustc.exe' }])

    customStore.remove(rust.id)
    assert.equal(store.readReady('session-custom'), null)
    const again = customStore.add({ displayName: 'Rust', version: '1.80.0', executable: exe })
    store.write('session-custom', createChoice({
      sessionId: 'session-custom', language: again.id, version: again.version,
      runtimeDir: join(base, 'tools'), envDir, kind: 'custom', executablePath: again.executablePath,
    }))
    assert.equal(store.readReady('session-custom')?.kind, 'custom')
    writeFileSync(exe, '')
    // Still a file, so the custom registration remains usable.
    assert.equal(store.readReady('session-custom')?.kind, 'custom')
    removeTempDir(dirname(exe))
    assert.equal(store.readReady('session-custom'), null)
    assert.equal(customRuntimeMarker(again, envDir), null)
  } finally {
    removeTempDir(base)
  }
})
