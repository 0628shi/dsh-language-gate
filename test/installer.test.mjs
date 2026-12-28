import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { RUNTIME_MARKER, RuntimeInstaller, isRuntimeReady, readRuntimeMarker } from '../lib/installer.js'
import {
  createNodeFixture,
  makeTempDir,
  removeTempDir,
  routedFetch,
  sha256,
  textResponse,
} from './helpers.mjs'

function installerFor(envDir, fetchImpl, overrides = {}) {
  return new RuntimeInstaller({ envDir, fetchImpl, platform: 'win32', arch: 'x64', ...overrides })
}

function countZipRequests(fetchImpl) {
  return fetchImpl.calls.filter((call) => call.url.endsWith('.zip')).length
}

test('installs a fixture runtime, reuses it, and keeps npm caches inside envDir', async () => {
  const base = makeTempDir('dsh lang 测试-')
  try {
    const envDir = join(base, 'fixed env')
    const fixture = createNodeFixture(base, '26.15.1')
    const fetchImpl = routedFetch(fixture.routes)
    const installer = installerFor(envDir, fetchImpl)

    const first = await installer.ensure('node')
    const target = join(envDir, 'node', '26.15.1')
    assert.equal(first.reused, false)
    assert.equal(first.runtimeDir, target)
    assert.equal(isRuntimeReady(target), true)
    assert.equal(existsSync(join(target, 'node.exe')), true)
    assert.equal(existsSync(join(target, 'npm.cmd')), true)
    assert.equal(existsSync(join(target, 'npx.cmd')), true)
    assert.equal(existsSync(join(target, '.dsh-runtime.json')), true)
    assert.equal(countZipRequests(fetchImpl), 1)

    const marker = readRuntimeMarker(target)
    assert.equal(marker.language, 'node')
    assert.equal(marker.version, '26.15.1')
    assert.equal(marker.envDir, envDir)
    assert.equal(marker.runtimeDir, target)
    assert.deepEqual(marker.executables.map((entry) => entry.name), ['node', 'npm', 'npx'])
    assert.equal(marker.source.digest, fixture.digest)
    assert.equal(marker.environment.find((entry) => entry.name === 'NPM_CONFIG_PREFIX').value, target)
    assert.equal(marker.environment.find((entry) => entry.name === 'NPM_CONFIG_CACHE').value, join(envDir, 'node', 'npm-cache'))
    assert.match(readFileSync(join(target, 'node.exe'), 'utf8'), /fake node\.exe 26\.15\.1/)

    const second = await installer.ensure('node')
    assert.equal(second.reused, true)
    assert.equal(second.runtimeDir, target)
    assert.equal(countZipRequests(fetchImpl), 1)

    assert.deepEqual(readdirSync(join(envDir, '.downloads')), [])
    assert.deepEqual(readdirSync(join(envDir, '.staging')), [])
  } finally {
    removeTempDir(base)
  }
})

test('a checksum mismatch leaves no installed target or temporary archive', async () => {
  const base = makeTempDir()
  try {
    const envDir = join(base, 'env')
    const fixture = createNodeFixture(base, '26.15.1')
    const routes = new Map(fixture.routes)
    const archiveUrl = `https://nodejs.org/dist/v26.15.1/${fixture.archiveName}`
    const altered = Buffer.from(fixture.archive)
    altered[altered.length - 1] ^= 0xff
    routes.set(archiveUrl, () => new Response(altered, { status: 200 }))
    const fetchImpl = routedFetch(routes)
    const installer = installerFor(envDir, fetchImpl)
    await assert.rejects(
      installer.ensure('node'),
      (error) => error.code === 'CHECKSUM_MISMATCH',
    )
    if (existsSync(join(envDir, 'node'))) {
      assert.deepEqual(readdirSync(join(envDir, 'node')), [])
    }
    if (existsSync(join(envDir, '.downloads'))) assert.deepEqual(readdirSync(join(envDir, '.downloads')), [])
    if (existsSync(join(envDir, '.staging'))) assert.deepEqual(readdirSync(join(envDir, '.staging')), [])
  } finally {
    removeTempDir(base)
  }
})

test('an archive with a valid checksum but a corrupt ZIP fails extraction and is cleaned up', async () => {
  const base = makeTempDir()
  try {
    const envDir = join(base, 'env')
    const fixture = createNodeFixture(base, '26.15.1')
    const corrupt = Buffer.from('this is not a zip archive')
    const routes = new Map([
      ['https://nodejs.org/dist/index.json', fixture.routes.get('https://nodejs.org/dist/index.json')],
      ['https://nodejs.org/dist/v26.15.1/SHASUMS256.txt', () => textResponse(`${sha256(corrupt)}  ${fixture.archiveName}\n`)],
      [`https://nodejs.org/dist/v26.15.1/${fixture.archiveName}`, () => new Response(corrupt, { status: 200 })],
    ])
    const installer = installerFor(envDir, routedFetch(routes))
    await assert.rejects(installer.ensure('node'), (error) => error.code === 'EXTRACTION_FAILED')
    assert.equal(existsSync(join(envDir, 'node', '26.15.1')), false)
    assert.deepEqual(readdirSync(join(envDir, '.downloads')), [])
    assert.deepEqual(readdirSync(join(envDir, '.staging')), [])
  } finally {
    removeTempDir(base)
  }
})

test('a pre-existing unmanaged target directory is protected, not overwritten', async () => {
  const base = makeTempDir()
  try {
    const envDir = join(base, 'env')
    const target = join(envDir, 'node', '26.15.1')
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, 'keep.txt'), 'user data')
    const fixture = createNodeFixture(base, '26.15.1')
    const installer = installerFor(envDir, routedFetch(fixture.routes))
    await assert.rejects(
      installer.ensure('node'),
      (error) => error.code === 'RUNTIME_DIR_CONFLICT' && /left untouched/.test(error.message),
    )
    assert.equal(readFileSync(join(target, 'keep.txt'), 'utf8'), 'user data')
    assert.equal(existsSync(join(target, RUNTIME_MARKER)), false)
  } finally {
    removeTempDir(base)
  }
})

test('an existing runtime with a changed official digest is not silently overwritten', async () => {
  const base = makeTempDir()
  try {
    const envDir = join(base, 'env')
    const fixture = createNodeFixture(base, '26.15.1')
    const first = installerFor(envDir, routedFetch(fixture.routes))
    const installed = await first.ensure('node')
    const markerFile = join(installed.runtimeDir, RUNTIME_MARKER)
    const marker = JSON.parse(readFileSync(markerFile, 'utf8'))
    marker.source.digest = 'f'.repeat(64)
    writeFileSync(markerFile, JSON.stringify(marker))

    await assert.rejects(
      first.ensure('node'),
      (error) => error.code === 'RUNTIME_SOURCE_CHANGED',
    )
    assert.equal(existsSync(join(installed.runtimeDir, 'keep-not-created')), false)
  } finally {
    removeTempDir(base)
  }
})

test('rejects unknown languages and non-Windows-x64 platforms before any fetch', async () => {
  const base = makeTempDir()
  try {
    const envDir = join(base, 'env')
    const fixture = createNodeFixture(base, '26.15.1')
    const fetchImpl = routedFetch(fixture.routes)
    const installer = installerFor(envDir, fetchImpl)
    await assert.rejects(installer.ensure('rust'), (error) => error.code === 'UNKNOWN_LANGUAGE')
    assert.equal(fetchImpl.calls.length, 0)

    const linux = new RuntimeInstaller({ envDir, fetchImpl, platform: 'linux', arch: 'x64' })
    await assert.rejects(linux.ensure('node'), (error) => error.code === 'UNSUPPORTED_PLATFORM')
    assert.equal(fetchImpl.calls.length, 0)
  } finally {
    removeTempDir(base)
  }
})

test('an aborted install returns AbortError and leaves no runtime or archive', async () => {
  const base = makeTempDir()
  try {
    const envDir = join(base, 'env')
    const fixture = createNodeFixture(base, '26.15.1')
    const controller = new AbortController()
    const routes = new Map(fixture.routes)
    routes.set(`https://nodejs.org/dist/v26.15.1/${fixture.archiveName}`, async () => {
      controller.abort()
      throw new DOMException('Aborted', 'AbortError')
    })
    const installer = installerFor(envDir, routedFetch(routes))
    await assert.rejects(installer.ensure('node', { signal: controller.signal }), (error) => error.name === 'AbortError')
    assert.equal(existsSync(join(envDir, 'node', '26.15.1')), false)
    if (existsSync(join(envDir, '.downloads'))) assert.deepEqual(readdirSync(join(envDir, '.downloads')), [])
  } finally {
    removeTempDir(base)
  }
})
