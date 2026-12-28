/**
 * Extract verified runtime ZIPs with the operating system's tar (bsdtar on
 * Windows) and locate the extracted runtime root.
 */

import { spawn } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { RuntimeInstallError, abortError, throwIfAborted } from './errors.js'

export function defaultTarCommand(platform = process.platform) {
  return platform === 'win32' ? 'tar.exe' : 'tar'
}

export function resolveInside(rootDir, relativePath) {
  if (typeof relativePath !== 'string' || relativePath.trim() === '') {
    throw new RuntimeInstallError('A runtime path must be a non-empty relative path', 'INVALID_ARCHIVE')
  }
  const root = resolve(rootDir)
  const candidate = resolve(root, relativePath)
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
    throw new RuntimeInstallError(`Runtime path escapes its root: ${relativePath}`, 'INVALID_ARCHIVE')
  }
  return candidate
}

async function isFile(path) {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

/**
 * Extract an archive into an existing staging directory.
 * @param {{ archivePath: string, destination: string, tarCommand?: string, signal?: AbortSignal }} options
 */
export async function extractRuntimeArchive({ archivePath, destination, tarCommand = defaultTarCommand(), signal }) {
  throwIfAborted(signal)
  await new Promise((resolvePromise, reject) => {
    let stderr = ''
    let child
    try {
      child = spawn(tarCommand, ['-xf', archivePath, '-C', destination], {
        windowsHide: true,
        signal,
        stdio: ['ignore', 'ignore', 'pipe'],
      })
    } catch (error) {
      reject(new RuntimeInstallError(`Could not start ${tarCommand} to extract the runtime: ${error.message}`, 'EXTRACTION_FAILED', { cause: error }))
      return
    }
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 8192) stderr += chunk.toString('utf8').slice(0, 8192 - stderr.length)
    })
    child.once('error', (error) => {
      if (signal?.aborted) reject(abortError(signal))
      else reject(new RuntimeInstallError(`Could not start ${tarCommand} to extract the runtime: ${error.message}`, 'EXTRACTION_FAILED', { cause: error }))
    })
    child.once('close', (code, exitSignal) => {
      if (signal?.aborted) reject(abortError(signal))
      else if (code === 0) resolvePromise()
      else {
        reject(new RuntimeInstallError(
          `Could not extract the runtime archive (${tarCommand} exited with ${code === null ? exitSignal : `code ${code}`}): ${stderr.trim() || 'no error output'}`,
          'EXTRACTION_FAILED',
        ))
      }
    })
  })
}

/**
 * Locate the directory that contains the primary executable. Archives either
 * have files at their root or one wrapper directory such as `go/`.
 * @param {string} stagingDir
 * @param {string} primaryExecutable a relative executable path
 * @returns {Promise<string>}
 */
export async function locateRuntimeRoot(stagingDir, primaryExecutable) {
  if (await isFile(resolveInside(stagingDir, primaryExecutable))) return resolve(stagingDir)
  const entries = await readdir(stagingDir, { withFileTypes: true })
  const candidates = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const candidate = join(stagingDir, entry.name)
    if (await isFile(resolveInside(candidate, primaryExecutable))) candidates.push(candidate)
  }
  if (candidates.length === 1) return candidates[0]
  if (candidates.length > 1) {
    throw new RuntimeInstallError(
      `The extracted archive contains more than one directory with ${primaryExecutable}: ${candidates.map((value) => value.split(sep).pop()).join(', ')}`,
      'INVALID_ARCHIVE',
    )
  }
  throw new RuntimeInstallError(`The extracted archive did not contain ${primaryExecutable}`, 'INVALID_ARCHIVE')
}

/**
 * Require every declared executable to exist as a file inside the runtime root.
 * @param {string} runtimeRoot
 * @param {ReadonlyArray<{ name: string, relativePath: string }>} executables
 */
export async function verifyExecutables(runtimeRoot, executables) {
  const missing = []
  for (const executable of executables) {
    if (!(await isFile(resolveInside(runtimeRoot, executable.relativePath)))) {
      missing.push(executable.relativePath)
    }
  }
  if (missing.length > 0) {
    throw new RuntimeInstallError(`The downloaded runtime is missing expected files: ${missing.join(', ')}`, 'INVALID_ARCHIVE')
  }
}
