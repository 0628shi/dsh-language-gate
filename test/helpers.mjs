/** Shared test fixtures. Only Node built-ins and the system tar are used. */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { defaultTarCommand } from '../lib/archive.js'

export function makeTempDir(prefix = 'dsh-language-gate-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

export function removeTempDir(path) {
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

export function sha512(buffer) {
  return createHash('sha512').update(buffer).digest('hex')
}

/**
 * Create a ZIP archive whose top-level entry is the basename of sourceDir.
 * @param {string} sourceDir directory to pack (its basename becomes the wrapper)
 * @param {string} archivePath destination .zip
 */
export function zipDirectory(sourceDir, archivePath) {
  mkdirSync(dirname(archivePath), { recursive: true })
  const tar = defaultTarCommand()
  const result = spawnSync(tar, ['-a', '-c', '-f', archivePath, '-C', dirname(sourceDir), resolve(sourceDir).split(/[\\/]/).pop()], {
    encoding: 'utf8',
    windowsHide: true,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`tar could not create the ZIP fixture: ${result.stderr || result.stdout}`)
  return readFileSync(archivePath)
}

/**
 * Build a fake Node.js distribution and metadata routes. The archive only
 * contains fake executables, which is enough to exercise download, extraction,
 * layout, and checksum logic without fetching a real runtime.
 */
export function createNodeFixture(baseDir, version = '99.0.0') {
  const tag = `v${version}`
  const dirName = `node-${tag}-win-x64`
  const sourceDir = join(baseDir, 'fixture-src', dirName)
  mkdirSync(sourceDir, { recursive: true })
  for (const name of ['node.exe', 'npm.cmd', 'npx.cmd']) {
    writeFileSync(join(sourceDir, name), `fake ${name} ${version}\n`, 'utf8')
  }
  const archivePath = join(baseDir, `node-${tag}-win-x64.zip`)
  const archive = zipDirectory(sourceDir, archivePath)
  const digest = sha256(archive)
  const archiveName = `node-${tag}-win-x64.zip`
  const routes = new Map([
    ['https://nodejs.org/dist/index.json', () => jsonResponse([{ version: tag, lts: 'TestLTS' }])],
    [`https://nodejs.org/dist/${tag}/SHASUMS256.txt`, () => textResponse(`${digest}  ${archiveName}\n`)],
    [`https://nodejs.org/dist/${tag}/${archiveName}`, () => binaryResponse(archive)],
  ])
  return { version, tag, dirName, archivePath, archive, digest, archiveName, routes }
}

export function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
}

export function textResponse(value, status = 200) {
  return new Response(value, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

export function binaryResponse(bytes, status = 200) {
  return new Response(bytes, { status, headers: { 'content-type': 'application/zip' } })
}

/** A fetch implementation backed by exact URL routes. Unknown URLs fail loudly. */
export function routedFetch(routes) {
  const calls = []
  async function fetchImpl(url, init = {}) {
    calls.push({ url: String(url), init })
    const route = routes.get(String(url))
    if (!route) throw new Error(`Unexpected fetch URL in test: ${url}`)
    const value = await route(init)
    return value instanceof Response ? value : value?.clone instanceof Function ? value.clone() : new Response(value)
  }
  fetchImpl.calls = calls
  return fetchImpl
}

/** Write a minimal valid runtime marker for state/gate tests without downloading. */
export function writeFakeRuntime(envDir, language = 'python', version = '0.0.1', executables = null) {
  const runtimeDir = join(envDir, language, version)
  mkdirSync(runtimeDir, { recursive: true })
  const list = executables ?? [{ name: language, relativePath: `${language}.exe` }]
  for (const executable of list) {
    const target = join(runtimeDir, executable.relativePath)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, 'fake executable\n', 'utf8')
  }
  const marker = {
    schemaVersion: 1,
    language,
    displayName: language,
    version,
    dirVersion: version,
    platform: 'win32',
    arch: 'x64',
    envDir,
    runtimeDir,
    primaryExecutable: list[0].relativePath,
    executables: list,
    pathEntries: [''],
    environment: [],
    note: '',
    source: { url: 'https://example.invalid/runtime.zip', archiveName: 'runtime.zip', algorithm: 'sha256', digest: '0'.repeat(64) },
    installedAt: new Date().toISOString(),
  }
  writeFileSync(join(runtimeDir, '.dsh-runtime.json'), `${JSON.stringify(marker, null, 2)}\n`, 'utf8')
  return { runtimeDir, marker }
}
