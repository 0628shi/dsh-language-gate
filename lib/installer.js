/**
 * RuntimeInstaller: downloads, verifies, extracts, and records runtimes under
 * one fixed environment directory.
 *
 * Layout:
 *   <envDir>/<language>/<version>/          installed runtime
 *     .dsh-runtime.json                     ownership and integrity record
 *   <envDir>/.downloads/                    transient archives
 *   <envDir>/.staging/                      transient extraction directories
 *   <envDir>/.state/sessions/               per-session language choices
 */

import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { extractRuntimeArchive, locateRuntimeRoot, resolveInside, verifyExecutables } from './archive.js'
import { RuntimeInstallError, abortError, throwIfAborted } from './errors.js'
import { downloadVerified } from './http.js'
import { PROVIDERS, assertRuntimePlatform } from './providers.js'

export const RUNTIME_MARKER = '.dsh-runtime.json'
const SAFE_DIR_VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function markerError(message) {
  return new RuntimeInstallError(message, 'RUNTIME_MARKER_INVALID')
}

/** Read and lightly validate an installed runtime's ownership record. */
export function readRuntimeMarker(runtimeDir) {
  if (typeof runtimeDir !== 'string' || runtimeDir === '') return null
  try {
    const marker = JSON.parse(readFileSync(join(runtimeDir, RUNTIME_MARKER), 'utf8'))
    if (!marker || marker.schemaVersion !== 1 || typeof marker.language !== 'string' || typeof marker.version !== 'string') return null
    return marker
  } catch {
    return null
  }
}

/** Whether the marker, its declared executables, and the runtime are still present. */
export function isRuntimeReady(runtimeDir) {
  const marker = readRuntimeMarker(runtimeDir)
  if (!marker || !Array.isArray(marker.executables) || marker.executables.length === 0) return false
  if (resolve(marker.runtimeDir ?? '') !== resolve(runtimeDir)) return false
  try {
    for (const executable of marker.executables) {
      if (typeof executable?.relativePath !== 'string') return false
      if (!existsSync(resolveInside(runtimeDir, executable.relativePath))) return false
    }
    return true
  } catch {
    return false
  }
}

function buildMarker({ provider, source, target, envDir, platform, arch }) {
  return {
    schemaVersion: 1,
    language: provider.id,
    displayName: provider.displayName,
    version: source.version,
    dirVersion: source.dirVersion,
    platform,
    arch,
    envDir,
    runtimeDir: target,
    primaryExecutable: provider.primaryExecutable,
    executables: provider.executables.map((entry) => ({ name: entry.name, relativePath: entry.relativePath })),
    // Relative to runtimeDir; the result builder expands these for the caller.
    pathEntries: [...provider.pathEntries],
    // Absolute values computed for this fixed environment directory.
    environment: provider.environment.map((entry) => ({
      name: entry.name,
      value: typeof entry.value === 'function' ? entry.value(target, envDir) : String(entry.value),
    })),
    note: provider.note ?? '',
    source: {
      url: source.url,
      archiveName: source.archiveName,
      algorithm: source.algorithm,
      digest: source.digest,
    },
    installedAt: new Date().toISOString(),
  }
}

async function validateExistingTarget({ target, languageId, provider, source, envDir, platform, arch }) {
  if (!existsSync(target)) return null
  let raw
  try {
    raw = await readFile(join(target, RUNTIME_MARKER), 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new RuntimeInstallError(
        `The destination ${target} already exists but is not a runtime managed by this plugin. It was left untouched; move it away or choose a different envDir.`,
        'RUNTIME_DIR_CONFLICT',
      )
    }
    throw error
  }
  let marker
  try {
    marker = JSON.parse(raw)
  } catch (error) {
    throw markerError(`The managed runtime marker at ${join(target, RUNTIME_MARKER)} is not valid JSON: ${error.message}`)
  }
  if (marker?.schemaVersion !== 1) throw markerError(`The runtime at ${target} has an unsupported marker version`)
  if (marker.language !== languageId || marker.displayName !== provider.displayName) {
    throw markerError(`The runtime at ${target} belongs to a different language`)
  }
  if (marker.envDir !== envDir || resolve(marker.runtimeDir ?? '') !== resolve(target)) {
    throw markerError(`The runtime at ${target} belongs to a different environment folder`)
  }
  if (marker.platform !== platform || marker.arch !== arch) {
    throw markerError(`The runtime at ${target} was installed for ${String(marker.platform)}/${String(marker.arch)}, not ${platform}/${arch}`)
  }
  if (marker.source?.algorithm !== source.algorithm || marker.source?.digest !== source.digest) {
    throw new RuntimeInstallError(
      `The runtime at ${target} was installed from a different archive digest than the official ${provider.displayName} source now publishes. It was left untouched; remove that versioned folder and retry if you want to reinstall it.`,
      'RUNTIME_SOURCE_CHANGED',
    )
  }
  if (!Array.isArray(marker.executables) || marker.executables.length === 0) {
    throw markerError(`The runtime marker at ${target} has no executables`)
  }
  const expected = provider.executables.map((entry) => `${entry.name}:${entry.relativePath}`).join('|')
  const actual = marker.executables.map((entry) => `${entry.name}:${entry.relativePath}`).join('|')
  if (expected !== actual) throw markerError(`The runtime at ${target} does not match this plugin's ${provider.displayName} executable list`)
  try {
    await verifyExecutables(target, provider.executables)
  } catch (error) {
    throw markerError(`The runtime at ${target} is incomplete: ${error.message}`)
  }
  return marker
}

export class RuntimeInstaller {
  constructor({
    envDir,
    fetchImpl = globalThis.fetch,
    platform = process.platform,
    arch = process.arch,
    tarCommand,
  }) {
    if (typeof envDir !== 'string' || envDir.trim() === '') throw new Error('envDir must be a non-empty absolute path')
    this.envDir = resolve(envDir)
    this.fetchImpl = fetchImpl
    this.platform = platform
    this.arch = arch
    this.tarCommand = tarCommand
  }

  /**
   * Ensure the latest source for a language is installed in this.envDir.
   * An already-installed matching version is reused without downloading again.
   * @param {string} languageId
   * @param {{ signal?: AbortSignal }} [options]
   * @returns {Promise<{ runtimeDir: string, marker: any, reused: boolean }>}
   */
  async ensure(languageId, { signal } = {}) {
    const provider = PROVIDERS[languageId]
    if (!provider) throw new RuntimeInstallError(`Unknown language id ${JSON.stringify(languageId)}`, 'UNKNOWN_LANGUAGE')
    assertRuntimePlatform(this.platform, this.arch)
    throwIfAborted(signal)

    const source = await provider.resolveSource({
      fetchImpl: this.fetchImpl,
      signal,
      platform: this.platform,
      arch: this.arch,
    })
    if (typeof source.dirVersion !== 'string' || !SAFE_DIR_VERSION.test(source.dirVersion)) {
      throw new RuntimeInstallError(`The official metadata supplied an unsafe version directory: ${String(source.dirVersion)}`, 'INVALID_METADATA')
    }
    if (source.archiveType !== 'zip') {
      throw new RuntimeInstallError(`Unsupported runtime archive type: ${String(source.archiveType)}`, 'INVALID_METADATA')
    }

    const target = join(this.envDir, provider.id, source.dirVersion)
    const existing = await validateExistingTarget({
      target,
      languageId,
      provider,
      source,
      envDir: this.envDir,
      platform: this.platform,
      arch: this.arch,
    })
    if (existing) return { runtimeDir: target, marker: existing, reused: true }

    throwIfAborted(signal)
    const result = await this.#install({ provider, source, target, signal })
    return result
  }

  async #install({ provider, source, target, signal }) {
    const token = `${provider.id}-${source.dirVersion}-${randomBytes(8).toString('hex')}`
    const downloadsDir = join(this.envDir, '.downloads')
    const stagingDir = join(this.envDir, '.staging')
    const archivePath = join(downloadsDir, `${token}.${source.archiveType}`)
    const extractDir = join(stagingDir, token)
    try {
      await mkdir(downloadsDir, { recursive: true })
      await mkdir(extractDir, { recursive: true })
      throwIfAborted(signal)
      await downloadVerified({
        url: source.url,
        dest: archivePath,
        digest: source.digest,
        algorithm: source.algorithm,
        fetchImpl: this.fetchImpl,
        signal,
      })
      throwIfAborted(signal)
      await extractRuntimeArchive({
        archivePath,
        destination: extractDir,
        tarCommand: this.tarCommand,
        signal,
      })
      throwIfAborted(signal)
      const runtimeRoot = await locateRuntimeRoot(extractDir, provider.primaryExecutable)
      await verifyExecutables(runtimeRoot, provider.executables)

      const marker = buildMarker({
        provider,
        source,
        target,
        envDir: this.envDir,
        platform: this.platform,
        arch: this.arch,
      })
      await writeFile(join(runtimeRoot, RUNTIME_MARKER), `${JSON.stringify(marker, null, 2)}\n`, 'utf8')
      await mkdir(dirname(target), { recursive: true })
      throwIfAborted(signal)
      try {
        await rename(runtimeRoot, target)
      } catch (error) {
        // Another session/process may have installed the same version first.
        const existing = await validateExistingTarget({
          target,
          languageId: provider.id,
          provider,
          source,
          envDir: this.envDir,
          platform: this.platform,
          arch: this.arch,
        })
        if (existing) return { runtimeDir: target, marker: existing, reused: true }
        throw new RuntimeInstallError(`Could not move the extracted runtime into ${target}: ${error.message}`, 'INSTALL_FAILED', { cause: error })
      }
      return { runtimeDir: target, marker, reused: false }
    } catch (error) {
      if (signal?.aborted) throw abortError(signal)
      throw error
    } finally {
      await rm(extractDir, { recursive: true, force: true }).catch(() => {})
      await rm(archivePath, { force: true }).catch(() => {})
    }
  }
}
