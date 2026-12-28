import assert from 'node:assert/strict'
import { rmSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  SESSION_STATE_VERSION,
  SessionChoiceStore,
  createChoice,
  findReadyChoice,
  isChoiceReady,
} from '../lib/state.js'
import { makeTempDir, removeTempDir, writeFakeRuntime } from './helpers.mjs'

function setup() {
  const envDir = makeTempDir()
  const runtime = writeFakeRuntime(envDir, 'python', '3.15.3')
  const store = new SessionChoiceStore(envDir)
  const choice = createChoice({
    sessionId: 'session-a',
    language: 'python',
    version: '3.15.3',
    runtimeDir: runtime.runtimeDir,
    envDir,
  })
  store.write('session-a', choice)
  return { envDir, runtime, store, choice }
}

test('stores a session choice under a hashed filename and reads it back', () => {
  const { envDir, store, choice } = setup()
  try {
    const file = store.fileFor('session-a')
    assert.match(file, /\.state[\\/]sessions[\\/][0-9a-f]{64}\.json$/)
    assert.equal(file.includes('session-a'), false)
    assert.deepEqual(store.read('session-a'), { ...choice, runtimeDir: store.read('session-a').runtimeDir })
    assert.equal(store.readReady('session-a').schemaVersion, SESSION_STATE_VERSION)
    assert.equal(store.readReady('session-missing'), null)
    assert.equal(store.read('session-missing'), null)
  } finally {
    removeTempDir(envDir)
  }
})

test('a choice is not ready after its executable or marker is removed or envDir changes', () => {
  const { envDir, runtime, choice } = setup()
  try {
    assert.equal(isChoiceReady(choice, envDir), true)
    assert.equal(isChoiceReady(choice, join(envDir, 'other')), false)

    unlinkSync(join(runtime.runtimeDir, 'python.exe'))
    const store = new SessionChoiceStore(envDir)
    assert.equal(store.readReady('session-a'), null)
    assert.equal(isChoiceReady(choice, envDir), false)
  } finally {
    removeTempDir(envDir)
  }
})

test('findReadyChoice returns only an ordinary session\'s own ready choice', () => {
  const { envDir, store } = setup()
  try {
    const plain = { id: 'session-a', session: { header: { id: 'session-a' } } }
    const other = { id: 'session-b', session: { header: { id: 'session-b' } } }
    assert.equal(findReadyChoice({ agent: plain, store, envDir })?.ownerId, 'session-a')
    assert.equal(findReadyChoice({ agent: other, store, envDir }), null)
    assert.equal(findReadyChoice({ agent: undefined, store, envDir }), null)
  } finally {
    removeTempDir(envDir)
  }
})

test('subagents inherit the nearest ordinary ancestor choice through live parent sessions', () => {
  const { envDir, store } = setup()
  try {
    const sub = {
      id: 'session-sub',
      session: { header: { id: 'session-sub', origin: 'subagent', parentSession: 'session-a' } },
    }
    const nested = {
      id: 'session-nested',
      session: { header: { id: 'session-nested', origin: 'subagent', parentSession: 'session-sub' } },
    }
    const live = new Map([['session-sub', sub]])
    const getAgent = (id) => live.get(id)

    assert.equal(findReadyChoice({ agent: sub, store, envDir, getAgent })?.ownerId, 'session-a')
    assert.equal(findReadyChoice({ agent: nested, store, envDir, getAgent })?.ownerId, 'session-a')

    // Ordinary forks do not inherit; they must ask the user for themselves.
    const side = {
      id: 'session-side',
      session: { header: { id: 'session-side', origin: 'side', parentSession: 'session-a' } },
    }
    const rewind = {
      id: 'session-rewind',
      session: { header: { id: 'session-rewind', origin: 'rewind', parentSession: 'session-a' } },
    }
    assert.equal(findReadyChoice({ agent: side, store, envDir }), null)
    assert.equal(findReadyChoice({ agent: rewind, store, envDir }), null)
  } finally {
    removeTempDir(envDir)
  }
})

test('a subagent without a ready parent gets null and a parent cycle terminates', () => {
  const { envDir, store } = setup()
  try {
    const orphan = {
      id: 'session-orphan',
      session: { header: { id: 'session-orphan', origin: 'subagent', parentSession: 'session-missing' } },
    }
    assert.equal(findReadyChoice({ agent: orphan, store, envDir }), null)
    const loopA = {
      id: 'loop-a',
      session: { header: { id: 'loop-a', origin: 'subagent', parentSession: 'loop-b' } },
    }
    const loopB = {
      id: 'loop-b',
      session: { header: { id: 'loop-b', origin: 'subagent', parentSession: 'loop-a' } },
    }
    const getAgent = (id) => ({ 'loop-a': loopA, 'loop-b': loopB }[id])
    assert.equal(findReadyChoice({ agent: loopA, store, envDir, getAgent }), null)
  } finally {
    removeTempDir(envDir)
  }
})

test('lookup handles deleted state directories and corrupt state files safely', () => {
  const { envDir, store } = setup()
  try {
    rmSync(join(envDir, '.state'), { recursive: true, force: true })
    assert.equal(store.readReady('session-a'), null)
    // Rewriting after deletion recreates all state directories.
    const next = createChoice({
      sessionId: 'session-a',
      language: 'python',
      version: '3.15.3',
      runtimeDir: join(envDir, 'python', '3.15.3'),
      envDir,
    })
    store.write('session-a', next)
    assert.equal(store.readReady('session-a')?.language, 'python')
  } finally {
    removeTempDir(envDir)
  }
})
