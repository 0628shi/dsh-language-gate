import assert from 'node:assert/strict'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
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

    const post = await route.resource(new Request(`http://127.0.0.1${ENVIRONMENTS_ROUTE_PATH}`, { method: 'POST' }))
    assert.equal(post.status, 405)
    assert.equal(post.headers.get('allow'), 'GET, HEAD')
    assert.deepEqual(await post.json(), { error: 'method_not_allowed' })
  } finally {
    removeTempDir(envDir)
  }
})
