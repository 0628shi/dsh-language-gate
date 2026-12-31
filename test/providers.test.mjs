import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PROVIDERS,
  PYTHON_RELEASE,
  assertRuntimePlatform,
} from '../lib/providers.js'
import { jsonResponse, routedFetch, textResponse } from './helpers.mjs'

const options = (fetchImpl, overrides = {}) => ({
  fetchImpl,
  platform: 'win32',
  arch: 'x64',
  ...overrides,
})

test('all providers expose a primary executable, PATH entries, and environment hints', () => {
  assert.deepEqual(Object.keys(PROVIDERS), ['python', 'node', 'java', 'go', 'dotnet'])
  const envDir = 'C:\\fixed-env'
  for (const provider of Object.values(PROVIDERS)) {
    assert.ok(provider.primaryExecutable.length > 0)
    assert.ok(provider.executables.some((entry) => entry.relativePath === provider.primaryExecutable))
    assert.ok(provider.pathEntries.length > 0)
    for (const entry of provider.environment) {
      const value = typeof entry.value === 'function' ? entry.value('C:\\fixed-env\\lang\\1', envDir) : entry.value
      assert.equal(typeof value, 'string')
      assert.ok(value.length > 0)
    }
  }
})

test('the .NET provider keeps its CLI and NuGet state inside the fixed environment folder', () => {
  const envDir = 'C:\\fixed-env'
  const runtimeDir = 'C:\\fixed-env\\dotnet\\10.0.405'
  const values = Object.fromEntries(PROVIDERS.dotnet.environment.map((entry) => [
    entry.name,
    typeof entry.value === 'function' ? entry.value(runtimeDir, envDir) : entry.value,
  ]))
  assert.equal(values.DOTNET_ROOT, runtimeDir)
  assert.equal(values.DOTNET_CLI_HOME, 'C:\\fixed-env\\dotnet\\home')
  assert.equal(values.APPDATA, 'C:\\fixed-env\\dotnet\\home\\AppData\\Roaming')
  assert.equal(values.LOCALAPPDATA, 'C:\\fixed-env\\dotnet\\home\\AppData\\Local')
  assert.equal(values.NUGET_PACKAGES, 'C:\\fixed-env\\dotnet\\nuget-packages')
  assert.equal(values.DOTNET_MULTILEVEL_LOOKUP, '0')
})

test('only Windows x64 is accepted by the automatic downloader', () => {
  assert.doesNotThrow(() => assertRuntimePlatform('win32', 'x64'))
  assert.throws(() => assertRuntimePlatform('linux', 'x64'), (error) => error.code === 'UNSUPPORTED_PLATFORM')
  assert.throws(() => assertRuntimePlatform('win32', 'arm64'), (error) => error.code === 'UNSUPPORTED_PLATFORM')
})

test('Python is the pinned official full ZIP with an embedded digest', async () => {
  const source = await PROVIDERS.python.resolveSource(options(routedFetch(new Map())))
  assert.equal(source.version, '3.15.3')
  assert.equal(source.dirVersion, '3.15.3')
  assert.equal(source.url, PYTHON_RELEASE.url)
  assert.equal(source.algorithm, 'sha256')
  assert.equal(source.digest, PYTHON_RELEASE.digest)
  assert.equal(source.archiveType, 'zip')
  assert.match(source.url, /^https:\/\/www\.python\.org\/ftp\/python\/3\.15\.3\/python-3\.15\.3-amd64\.zip$/)
  await assert.rejects(
    PROVIDERS.python.resolveSource(options(routedFetch(new Map()), { platform: 'linux' })),
    (error) => error.code === 'UNSUPPORTED_PLATFORM',
  )
})

test('Node.js picks the first LTS release and reads its SHASUMS256 entry', async () => {
  const digest = 'a'.repeat(64)
  const routes = new Map([
    ['https://nodejs.org/dist/index.json', () => jsonResponse([
      { version: 'v27.0.0', lts: false },
      { version: 'v26.15.1', lts: 'Lithium' },
      { version: 'v24.0.0', lts: 'Krypton' },
    ])],
    ['https://nodejs.org/dist/v26.15.1/SHASUMS256.txt', () => textResponse([
      `${'f'.repeat(64)}  node-v26.15.1-win-arm64.zip`,
      `${digest}  node-v26.15.1-win-x64.zip`,
    ].join('\n'))],
  ])
  const fetchImpl = routedFetch(routes)
  const source = await PROVIDERS.node.resolveSource(options(fetchImpl))
  assert.equal(source.version, '26.15.1')
  assert.equal(source.digest, digest)
  assert.equal(source.url, 'https://nodejs.org/dist/v26.15.1/node-v26.15.1-win-x64.zip')
  assert.equal(fetchImpl.calls.length, 2)
})

test('Node.js rejects an index without LTS and a SHASUMS file without its archive', async () => {
  await assert.rejects(
    PROVIDERS.node.resolveSource(options(routedFetch(new Map([
      ['https://nodejs.org/dist/index.json', () => jsonResponse([{ version: 'v27.0.0', lts: false }])],
    ])))),
    (error) => error.code === 'INVALID_METADATA',
  )
  await assert.rejects(
    PROVIDERS.node.resolveSource(options(routedFetch(new Map([
      ['https://nodejs.org/dist/index.json', () => jsonResponse([{ version: 'v26.15.1', lts: 'Lithium' }])],
      ['https://nodejs.org/dist/v26.15.1/SHASUMS256.txt', () => textResponse(`${'a'.repeat(64)}  other.zip\n`)],
    ])))),
    (error) => error.code === 'INVALID_METADATA',
  )
})

test('Java reads the Microsoft Build of OpenJDK 25 checksum and version URL', async () => {
  const digest = 'b'.repeat(64)
  const zipUrl = 'https://aka.ms/download-jdk/microsoft-jdk-25-windows-x64.zip'
  const sumsUrl = `${zipUrl}.sha256sum.txt`
  const routes = new Map([
    [sumsUrl, () => textResponse(`${digest}  microsoft-jdk-25.0.5.1-windows-x64.zip\n`)],
  ])
  const source = await PROVIDERS.java.resolveSource(options(routedFetch(routes)))
  assert.equal(source.version, '25.0.5.1')
  assert.equal(source.dirVersion, '25.0.5.1')
  assert.equal(source.digest, digest)
  assert.equal(source.algorithm, 'sha256')
  assert.equal(source.url, zipUrl)
  assert.equal(source.archiveName, 'microsoft-jdk-25.0.5.1-windows-x64.zip')
})

test('Java rejects a checksum response without a Windows x64 ZIP line', async () => {
  await assert.rejects(
    PROVIDERS.java.resolveSource(options(routedFetch(new Map([
      ['https://aka.ms/download-jdk/microsoft-jdk-25-windows-x64.zip.sha256sum.txt', () => textResponse('not a checksum line\n')],
    ])))),
    (error) => error.code === 'INVALID_METADATA',
  )
})

test('Go picks a stable release and the Windows amd64 archive', async () => {
  const digest = 'c'.repeat(64)
  const routes = new Map([
    ['https://go.dev/dl/?mode=json', () => jsonResponse([
      { version: 'go1.28rc1', files: [{ os: 'windows', arch: 'amd64', kind: 'archive', filename: 'go1.28rc1.windows-amd64.zip', sha256: 'd'.repeat(64) }] },
      { version: 'go1.27.5', files: [
        { os: 'windows', arch: 'amd64', kind: 'archive', filename: 'go1.27.5.windows-amd64.zip', sha256: digest },
        { os: 'linux', arch: 'amd64', kind: 'archive', filename: 'go1.27.5.linux-amd64.tar.gz', sha256: 'e'.repeat(64) },
      ] },
    ])],
  ])
  const source = await PROVIDERS.go.resolveSource(options(routedFetch(routes)))
  assert.equal(source.version, '1.27.5')
  assert.equal(source.url, 'https://go.dev/dl/go1.27.5.windows-amd64.zip')
  assert.equal(source.digest, digest)
})

test('.NET reads the active LTS channel, SDK file, and SHA-512 hash', async () => {
  const digest = 'e'.repeat(128)
  const releasesUrl = 'https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json'
  const routes = new Map([
    ['https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json', () => jsonResponse({
      'releases-index': [
        { 'channel-version': '11.0', 'release-type': 'sts', 'support-phase': 'active', 'latest-sdk': '11.0.101', 'releases.json': 'https://example.test/11.json' },
        { 'channel-version': '10.0', 'release-type': 'lts', 'support-phase': 'active', 'latest-sdk': '10.0.405', 'releases.json': releasesUrl },
        { 'channel-version': '9.0', 'release-type': 'lts', 'support-phase': 'eol', 'latest-sdk': '9.0.321', 'releases.json': 'https://example.test/9.json' },
      ],
    })],
    [releasesUrl, () => jsonResponse({
      releases: [
        { 'release-version': '10.0.15', sdk: { version: '10.0.404', files: [] } },
        {
          'release-version': '10.0.16',
          sdk: {
            version: '10.0.405',
            files: [
              { rid: 'win-x64', name: 'dotnet-sdk-win-x64.zip', url: 'https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-win-x64.zip', hash: digest },
            ],
          },
        },
      ],
    })],
  ])
  const source = await PROVIDERS.dotnet.resolveSource(options(routedFetch(routes)))
  assert.equal(source.version, '10.0.405')
  assert.equal(source.algorithm, 'sha512')
  assert.equal(source.digest, digest)
  assert.equal(source.url, 'https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-win-x64.zip')
})

test('.NET rejects metadata with no active channel or no usable SDK file', async () => {
  await assert.rejects(
    PROVIDERS.dotnet.resolveSource(options(routedFetch(new Map([
      ['https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json', () => jsonResponse({ 'releases-index': [] })],
    ])))),
    (error) => error.code === 'INVALID_METADATA',
  )
  const releasesUrl = 'https://example.test/releases.json'
  await assert.rejects(
    PROVIDERS.dotnet.resolveSource(options(routedFetch(new Map([
      ['https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json', () => jsonResponse({ 'releases-index': [{ 'release-type': 'lts', 'support-phase': 'active', 'latest-sdk': '10.0.405', 'releases.json': releasesUrl }] })],
      [releasesUrl, () => jsonResponse({ releases: [{ sdk: { version: '10.0.405', files: [] } }] })],
    ])))),
    (error) => error.code === 'INVALID_METADATA',
  )
})

test('an HTTP failure in metadata is reported with a clear code', async () => {
  await assert.rejects(
    PROVIDERS.go.resolveSource(options(routedFetch(new Map([
      ['https://go.dev/dl/?mode=json', () => new Response('down', { status: 503, statusText: 'Service Unavailable' })],
    ]), { retryDelayMs: 1 }))),
    (error) => error.code === 'HTTP_ERROR' && /503/.test(error.message),
  )
})
