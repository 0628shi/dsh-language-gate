/**
 * Official runtime sources for Windows x64.
 *
 * Versions and checksums are read from each vendor's own HTTPS metadata
 * endpoints. Python uses a pinned official build because python.org does not
 * publish a checksum file for that full-layout ZIP next to the artifact.
 */

import { join } from 'node:path'
import { RuntimeInstallError, UnsupportedPlatformError, throwIfAborted } from './errors.js'
import { fetchJson, fetchText } from './http.js'

const NODE_INDEX = 'https://nodejs.org/dist/index.json'
const GO_INDEX = 'https://go.dev/dl/?mode=json'
const DOTNET_INDEX = 'https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json'
const MICROSOFT_JDK_MAJOR = 25
const MICROSOFT_JDK_ZIP = `https://aka.ms/download-jdk/microsoft-jdk-${MICROSOFT_JDK_MAJOR}-windows-x64.zip`
const MICROSOFT_JDK_CHECKSUM = `${MICROSOFT_JDK_ZIP}.sha256sum.txt`

// Python 3.15.3's full-layout amd64 ZIP. Unlike the embeddable ZIP it includes
// the standard library and pip, so `python -m pip` works immediately.
export const PYTHON_RELEASE = Object.freeze({
  version: '3.15.3',
  dirVersion: '3.15.3',
  archiveName: 'python-3.15.3-amd64.zip',
  archiveType: 'zip',
  url: 'https://www.python.org/ftp/python/3.15.3/python-3.15.3-amd64.zip',
  algorithm: 'sha256',
  digest: 'dbc2e800084e725942726e67cc8d9e65574b3c8287f3f09bb89429a8ac284307',
})

export function assertRuntimePlatform(platform, arch) {
  if (platform !== 'win32' || arch !== 'x64') throw new UnsupportedPlatformError(platform, arch)
}

function metadataError(message) {
  return new RuntimeInstallError(message, 'INVALID_METADATA')
}

function requiredString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') throw metadataError(`Missing ${label} in the official runtime metadata`)
  return value
}

function checkedSource(source, label) {
  requiredString(source?.url, `${label} download URL`)
  requiredString(source?.version, `${label} version`)
  requiredString(source?.dirVersion, `${label} directory version`)
  requiredString(source?.digest, `${label} checksum`)
  if (source.algorithm !== 'sha256' && source.algorithm !== 'sha512') {
    throw metadataError(`Unsupported ${label} checksum algorithm: ${String(source.algorithm)}`)
  }
  const length = source.algorithm === 'sha256' ? 64 : 128
  if (!new RegExp(`^[0-9a-f]{${length}}$`).test(source.digest)) {
    throw metadataError(`Invalid ${label} checksum in the official metadata`)
  }
  let parsed
  try {
    parsed = new URL(source.url)
  } catch (error) {
    throw metadataError(`Invalid ${label} download URL: ${source.url}`)
  }
  if (parsed.protocol !== 'https:') throw metadataError(`The ${label} download URL is not HTTPS: ${source.url}`)
  return {
    version: source.version,
    dirVersion: source.dirVersion,
    archiveName: source.archiveName ?? `${source.version}.zip`,
    archiveType: source.archiveType ?? 'zip',
    url: source.url,
    algorithm: source.algorithm,
    digest: source.digest.toLowerCase(),
  }
}

async function resolvePythonSource({ fetchImpl, signal, platform, arch }) {
  assertRuntimePlatform(platform, arch)
  throwIfAborted(signal)
  return checkedSource({ ...PYTHON_RELEASE }, 'Python')
}

async function resolveNodeSource({ fetchImpl, signal, platform, arch }) {
  assertRuntimePlatform(platform, arch)
  const index = await fetchJson(NODE_INDEX, { fetchImpl, signal })
  if (!Array.isArray(index)) throw metadataError('The Node.js release index was not an array')
  const release = index.find((entry) =>
    entry && typeof entry.version === 'string' && /^v\d+\.\d+\.\d+$/.test(entry.version) && Boolean(entry.lts),
  )
  if (!release) throw metadataError('No stable Node.js LTS release was found in the official release index')
  const version = release.version.slice(1)
  const archiveName = `node-${release.version}-win-x64.zip`
  const sums = await fetchText(`https://nodejs.org/dist/${release.version}/SHASUMS256.txt`, { fetchImpl, signal })
  let digest
  for (const line of sums.split(/\r?\n/)) {
    const match = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/)
    if (match && match[2] === archiveName) {
      digest = match[1].toLowerCase()
      break
    }
  }
  if (!digest) throw metadataError(`The Node.js checksum file did not list ${archiveName}`)
  return checkedSource({
    version,
    dirVersion: version,
    archiveName,
    archiveType: 'zip',
    url: `https://nodejs.org/dist/${release.version}/${archiveName}`,
    algorithm: 'sha256',
    digest,
  }, 'Node.js')
}

async function resolveJavaSource({ fetchImpl, signal, platform, arch }) {
  assertRuntimePlatform(platform, arch)
  // Microsoft's major-version URL always points at the newest update of its
  // current LTS line, and its adjacent checksum file names the exact patch
  // version. This avoids the GitHub release CDN, which is unreliable from
  // some networks where this plugin runs.
  const checksumText = await fetchText(MICROSOFT_JDK_CHECKSUM, { fetchImpl, signal })
  let digest
  let archiveName
  let version
  for (const line of checksumText.split(/\r?\n/)) {
    const match = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/)
    if (!match) continue
    const name = match[2]
    const versionMatch = name.match(/^microsoft-jdk-(.+?)-windows-x64\.zip$/)
    if (!versionMatch) continue
    digest = match[1].toLowerCase()
    archiveName = name
    version = versionMatch[1]
    break
  }
  if (!digest || !archiveName || !version) {
    throw metadataError('The Microsoft Build of OpenJDK checksum file did not list a Windows x64 ZIP')
  }
  const dirVersion = version.replace(/[^A-Za-z0-9._-]+/g, '_')
  return checkedSource({
    version,
    dirVersion,
    archiveName,
    archiveType: 'zip',
    url: MICROSOFT_JDK_ZIP,
    algorithm: 'sha256',
    digest,
  }, 'Java')
}

async function resolveGoSource({ fetchImpl, signal, platform, arch }) {
  assertRuntimePlatform(platform, arch)
  const list = await fetchJson(GO_INDEX, { fetchImpl, signal })
  if (!Array.isArray(list)) throw metadataError('The Go release index was not an array')
  const release = list.find((entry) =>
    entry && typeof entry.version === 'string' && !/(?:rc|beta|alpha)/i.test(entry.version) && Array.isArray(entry.files),
  )
  if (!release) throw metadataError('No stable Go release was found in the official release index')
  const file = release.files.find((entry) =>
    entry && entry.os === 'windows' && entry.arch === 'amd64' && entry.kind === 'archive' && /\.zip$/i.test(entry.filename ?? ''),
  )
  if (!file) throw metadataError(`No Windows x64 ZIP was found for ${release.version}`)
  const version = release.version.replace(/^go/, '')
  return checkedSource({
    version,
    dirVersion: version,
    archiveName: file.filename,
    archiveType: 'zip',
    url: `https://go.dev/dl/${file.filename}`,
    algorithm: 'sha256',
    digest: requiredString(file.sha256, 'Go archive checksum').toLowerCase(),
  }, 'Go')
}

async function resolveDotnetSource({ fetchImpl, signal, platform, arch }) {
  assertRuntimePlatform(platform, arch)
  const index = await fetchJson(DOTNET_INDEX, { fetchImpl, signal })
  const channels = index?.['releases-index']
  if (!Array.isArray(channels)) throw metadataError('The .NET releases index did not contain a releases-index array')
  const channel = channels.find((entry) => entry?.['release-type'] === 'lts' && entry?.['support-phase'] !== 'eol')
    ?? channels.find((entry) => entry?.['support-phase'] !== 'eol')
    ?? channels[0]
  if (!channel) throw metadataError('No active .NET release channel was found')
  const releasesUrl = requiredString(channel['releases.json'], '.NET releases metadata URL')
  const document = await fetchJson(releasesUrl, { fetchImpl, signal })
  const releases = document?.releases
  if (!Array.isArray(releases)) throw metadataError('The .NET channel metadata did not contain a releases array')
  const sdkVersion = channel['latest-sdk']
  const release = releases.find((entry) => entry?.sdk?.version === sdkVersion && Array.isArray(entry.sdk.files))
    ?? releases.find((entry) => entry?.sdk && Array.isArray(entry.sdk.files))
  if (!release) throw metadataError('No .NET SDK release was found in the active channel')
  const sdk = release.sdk
  const file = sdk.files.find((entry) => entry?.rid === 'win-x64' && /\.zip$/i.test(entry.name ?? ''))
    ?? sdk.files.find((entry) => /dotnet-sdk-.*-win-x64\.zip$/i.test(entry.name ?? ''))
  if (!file) throw metadataError(`No Windows x64 SDK ZIP was found for .NET ${sdk.version}`)
  const digest = requiredString(file.hash, '.NET SDK archive checksum').toLowerCase()
  const algorithm = digest.length === 128 ? 'sha512' : digest.length === 64 ? 'sha256' : undefined
  if (!algorithm) throw metadataError('The .NET SDK archive checksum had an unsupported length')
  return checkedSource({
    version: requiredString(sdk.version, '.NET SDK version'),
    dirVersion: requiredString(sdk.version, '.NET SDK version'),
    archiveName: requiredString(file.name, '.NET SDK archive name'),
    archiveType: 'zip',
    url: requiredString(file.url, '.NET SDK archive link'),
    algorithm,
    digest,
  }, '.NET SDK')
}

/**
 * A provider describes one language runtime:
 * - primaryExecutable and executables are relative to the extracted runtime root;
 * - pathEntries are relative directories to prepend to PATH;
 * - environment values may be functions of (runtimeDir, envDir).
 */
export const PROVIDERS = Object.freeze({
  python: Object.freeze({
    id: 'python',
    displayName: 'Python',
    primaryExecutable: 'python.exe',
    executables: Object.freeze([Object.freeze({ name: 'python', relativePath: 'python.exe' })]),
    pathEntries: Object.freeze(['']),
    environment: Object.freeze([
      Object.freeze({ name: 'PYTHONUSERBASE', value: (runtimeDir, envDir) => join(envDir, 'python', 'user-base') }),
    ]),
    note: 'Run pip through the managed interpreter, for example `<python> -m pip install <package>`.',
    resolveSource: resolvePythonSource,
  }),
  node: Object.freeze({
    id: 'node',
    displayName: 'Node.js',
    primaryExecutable: 'node.exe',
    executables: Object.freeze([
      Object.freeze({ name: 'node', relativePath: 'node.exe' }),
      Object.freeze({ name: 'npm', relativePath: 'npm.cmd' }),
      Object.freeze({ name: 'npx', relativePath: 'npx.cmd' }),
    ]),
    pathEntries: Object.freeze(['']),
    environment: Object.freeze([
      Object.freeze({ name: 'NPM_CONFIG_PREFIX', value: (runtimeDir) => runtimeDir }),
      Object.freeze({ name: 'NPM_CONFIG_CACHE', value: (runtimeDir, envDir) => join(envDir, 'node', 'npm-cache') }),
    ]),
    note: 'Global npm packages stay inside the fixed environment folder because NPM_CONFIG_PREFIX points at the runtime.',
    resolveSource: resolveNodeSource,
  }),
  java: Object.freeze({
    id: 'java',
    displayName: 'Java',
    primaryExecutable: 'bin/java.exe',
    executables: Object.freeze([
      Object.freeze({ name: 'java', relativePath: 'bin/java.exe' }),
      Object.freeze({ name: 'javac', relativePath: 'bin/javac.exe' }),
    ]),
    pathEntries: Object.freeze(['bin']),
    environment: Object.freeze([
      Object.freeze({ name: 'JAVA_HOME', value: (runtimeDir) => runtimeDir }),
    ]),
    note: 'JAVA_HOME points at the managed JDK. Use a project\'s Maven/Gradle wrapper when it has one.',
    resolveSource: resolveJavaSource,
  }),
  go: Object.freeze({
    id: 'go',
    displayName: 'Go',
    primaryExecutable: 'bin/go.exe',
    executables: Object.freeze([
      Object.freeze({ name: 'go', relativePath: 'bin/go.exe' }),
      Object.freeze({ name: 'gofmt', relativePath: 'bin/gofmt.exe' }),
    ]),
    pathEntries: Object.freeze(['bin']),
    environment: Object.freeze([
      Object.freeze({ name: 'GOROOT', value: (runtimeDir) => runtimeDir }),
      Object.freeze({ name: 'GOPATH', value: (runtimeDir, envDir) => join(envDir, 'go', 'workspace') }),
      Object.freeze({ name: 'GOMODCACHE', value: (runtimeDir, envDir) => join(envDir, 'go', 'workspace', 'pkg', 'mod') }),
      Object.freeze({ name: 'GOCACHE', value: (runtimeDir, envDir) => join(envDir, 'go', 'cache') }),
    ]),
    note: 'GOPATH, GOMODCACHE, and GOCACHE point inside the fixed environment folder.',
    resolveSource: resolveGoSource,
  }),
  dotnet: Object.freeze({
    id: 'dotnet',
    displayName: '.NET',
    primaryExecutable: 'dotnet.exe',
    executables: Object.freeze([Object.freeze({ name: 'dotnet', relativePath: 'dotnet.exe' })]),
    pathEntries: Object.freeze(['']),
    environment: Object.freeze([
      Object.freeze({ name: 'DOTNET_ROOT', value: (runtimeDir) => runtimeDir }),
      Object.freeze({ name: 'DOTNET_CLI_HOME', value: (runtimeDir, envDir) => join(envDir, 'dotnet', 'home') }),
      Object.freeze({ name: 'APPDATA', value: (runtimeDir, envDir) => join(envDir, 'dotnet', 'home', 'AppData', 'Roaming') }),
      Object.freeze({ name: 'LOCALAPPDATA', value: (runtimeDir, envDir) => join(envDir, 'dotnet', 'home', 'AppData', 'Local') }),
      Object.freeze({ name: 'NUGET_PACKAGES', value: (runtimeDir, envDir) => join(envDir, 'dotnet', 'nuget-packages') }),
      Object.freeze({ name: 'DOTNET_MULTILEVEL_LOOKUP', value: () => '0' }),
    ]),
    note: 'DOTNET_CLI_HOME, APPDATA, LOCALAPPDATA and NUGET_PACKAGES point inside the fixed environment folder, and multilevel lookup is disabled.',
    resolveSource: resolveDotnetSource,
  }),
})
