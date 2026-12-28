import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import {
  ENVIRONMENTS_ROUTE_PATH,
  createEnvironmentsRoute,
  listInstalledEnvironments,
} from '../lib/environments.js'
import { makeTempDir, removeTempDir, writeFakeRuntime } from './helpers.mjs'

test('listing a missing environment folder is read-only and returns an empty inventory', () => {
  const envDir = join(makeTempDir(), 'not-created-yet')
  const fixedNow = new Date('2026-12-28T03:00:00.000Z')
  const result = listInstalledEnvironments(envDir, { now: () => fixedNow })
  assert.equal(result.envDir, envDir)
  assert.equal(result.exists, false)
  assert.equal(existsSync(envDir), false)
  assert.deepEqual(result.environments, [])
  assert.equal(result.generatedAt, fixedNow.toISOString())
  assert.deepEqual(result.supported.map((language) => language.id), ['python', 'node', 'java', 'go', 'dotnet'])
  rmSync(join(envDir, '..'), { recursive: true, force: true })
})

test('listing returns valid installed runtimes, including multiple versions, and hides broken ones', () => {
  const envDir = makeTempDir('dsh environments 测试-')
  try {
    const py = writeFakeRuntime(envDir, 'python', '3.15.3')
    const nodeOld = writeFakeRuntime(envDir, 'node', '24.0.0', [
      { name: 'node', relativePath: 'node.exe' },
      { name: 'npm', relativePath: 'npm.cmd' },
    ])
    const nodeNew = writeFakeRuntime(envDir, 'node', '26.15.1', [
      { name: 'node', relativePath: 'node.exe' },
    ])
    // A directory whose executable disappeared must not be advertised.
    const broken = writeFakeRuntime(envDir, 'go', '1.27.5')
    rmSync(join(broken.runtimeDir, 'go.exe'), { force: true })
    const result = listInstalledEnvironments(envDir, { now: () => new Date('2026-12-28T03:00:00.000Z') })
    assert.equal(result.exists, true)
    assert.deepEqual(result.environments.map((entry) => `${entry.language}@${entry.version}`), [
      'python@3.15.3',
      'node@26.15.1',
      'node@24.0.0',
    ])
    const listedNode = result.environments.find((entry) => entry.version === '24.0.0')
    assert.equal(listedNode.displayName, 'Node.js')
    assert.equal(listedNode.runtimeDir, nodeOld.runtimeDir)
    assert.equal(listedNode.installedAt, nodeOld.marker.installedAt)
    assert.deepEqual(listedNode.executables.map((entry) => entry.name), ['node', 'npm'])
    assert.equal(listedNode.executables[0].path, join(nodeOld.runtimeDir, 'node.exe'))
    assert.equal(JSON.stringify(result).includes('keep.txt'), false)
    assert.equal(result.environments.some((entry) => entry.language === 'go'), false)
    assert.equal(result.environments.some((entry) => entry.language === 'java'), false)
    // Presence check only: no environment file was modified by listing.
    assert.equal(existsSync(join(nodeNew.runtimeDir, 'node.exe')), true)
  } finally {
    removeTempDir(envDir)
  }
})

test('the HTTP resource returns authenticated GET/HEAD JSON and rejects other methods', async () => {
  const envDir = makeTempDir('dsh environments route-')
  try {
    writeFakeRuntime(envDir, 'python', '3.15.3')
    const route = createEnvironmentsRoute(envDir, { now: () => new Date('2026-12-28T03:00:00.000Z') })
    assert.equal(route.kind, 'exact')
    assert.equal(route.path, ENVIRONMENTS_ROUTE_PATH)
    assert.equal(route.path, '/api/language-gate/environments')
    assert.equal(route.auth, 'required')
    assert.equal(typeof route.resource, 'function')

    const get = await route.resource(new Request(`http://127.0.0.1${ENVIRONMENTS_ROUTE_PATH}`, { method: 'GET' }))
    assert.equal(get.status, 200)
    assert.equal(get.headers.get('content-type'), 'application/json; charset=utf-8')
    assert.equal(get.headers.get('cache-control'), 'no-store')
    assert.equal(get.headers.get('x-content-type-options'), 'nosniff')
    const body = await get.json()
    assert.equal(body.exists, true)
    assert.equal(body.environments.length, 1)
    assert.equal(body.environments[0].language, 'python')
    assert.equal(body.generatedAt, '2026-12-28T03:00:00.000Z')

    const head = await route.resource(new Request(`http://127.0.0.1${ENVIRONMENTS_ROUTE_PATH}`, { method: 'HEAD' }))
    assert.equal(head.status, 200)
    assert.equal(head.body, null)
    assert.equal(head.headers.get('content-type'), 'application/json; charset=utf-8')

    const patch = await route.resource(new Request(`http://127.0.0.1${ENVIRONMENTS_ROUTE_PATH}`, { method: 'PATCH' }))
    assert.equal(patch.status, 405)
    assert.equal(patch.headers.get('allow'), 'GET, HEAD, POST, DELETE')
    assert.deepEqual(await patch.json(), { error: 'method_not_allowed' })
  } finally {
    removeTempDir(envDir)
  }
})

test('POST adds a custom language to the inventory and DELETE removes only its registration', async () => {
  const base = makeTempDir('dsh environments custom api-')
  try {
    const envDir = join(base, 'env')
    const exeDir = join(base, 'tools')
    mkdirSync(exeDir, { recursive: true })
    const rustc = join(exeDir, 'rustc.exe')
    writeFileSync(rustc, 'fake executable')
    const route = createEnvironmentsRoute(envDir, { now: () => new Date('2026-12-28T05:00:00.000Z') })
    const url = `http://127.0.0.1${ENVIRONMENTS_ROUTE_PATH}`
    const send = (method, body) => route.resource(new Request(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }))

    const missing = await send('POST', { displayName: 'Rust' })
    assert.equal(missing.status, 400)
    assert.equal((await missing.json()).error, 'INVALID_EXECUTABLE')

    const malformed = await send('POST', '{not json')
    assert.equal(malformed.status, 400)
    assert.equal((await malformed.json()).error, 'INVALID_JSON')

    const created = await send('POST', { displayName: ' Rust ', version: '1.80.0', executable: rustc })
    assert.equal(created.status, 201)
    assert.deepEqual(await created.json(), { ok: true, id: 'custom-rust' })

    const duplicate = await send('POST', { displayName: 'rust', executable: rustc })
    assert.equal(duplicate.status, 409)
    assert.equal((await duplicate.json()).error, 'DUPLICATE_NAME')

    const builtin = await send('POST', { displayName: 'Go', executable: rustc })
    assert.equal(builtin.status, 409)
    assert.equal((await builtin.json()).error, 'BUILTIN_LANGUAGE')

    const recorded = await (await route.resource(new Request(url))).json()
    assert.equal(recorded.environments.length, 1)
    const entry = recorded.environments[0]
    assert.equal(entry.custom, true)
    assert.equal(entry.language, 'custom-rust')
    assert.equal(entry.displayName, 'Rust')
    assert.equal(entry.version, '1.80.0')
    assert.equal(entry.runtimeDir, exeDir)
    assert.deepEqual(entry.executables, [{ name: 'rustc', path: rustc }])
    assert.equal(recorded.supported.length, 5)

    const unknown = await send('DELETE', { id: 'custom-missing' })
    assert.equal(unknown.status, 404)
    assert.equal((await unknown.json()).error, 'CUSTOM_LANGUAGE_NOT_FOUND')

    const removed = await send('DELETE', { id: 'custom-rust' })
    assert.equal(removed.status, 200)
    assert.deepEqual(await removed.json(), { ok: true })
    const after = await (await route.resource(new Request(url))).json()
    assert.deepEqual(after.environments, [])
    assert.equal(existsSync(rustc), true)
    assert.equal(existsSync(dirname(rustc)), true)
  } finally {
    removeTempDir(base)
  }
})
