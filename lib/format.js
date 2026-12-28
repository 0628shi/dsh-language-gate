/** Convert an installer marker into the stable, model-facing tool result. */

import { join, resolve } from 'node:path'

/**
 * @param {any} marker the record written by RuntimeInstaller
 * @param {{ reused: boolean }} options
 */
export function formatRuntimeResult(marker, { reused }) {
  const runtimeDir = resolve(marker.runtimeDir)
  const executables = marker.executables.map((entry) => ({
    name: entry.name,
    path: resolve(runtimeDir, entry.relativePath),
  }))
  const pathEntries = marker.pathEntries.map((entry) => (entry === '' ? runtimeDir : resolve(runtimeDir, entry)))
  const env = marker.environment.map((entry) => ({ name: entry.name, value: entry.value }))
  const installState = reused
    ? 'This runtime was already installed and verified, so it was reused without another download.'
    : 'This runtime was downloaded, checksum-verified, and unpacked during this call.'
  const note = marker.note ? ` ${marker.note}` : ''
  const instructions = [
    `Use ${marker.displayName} ${marker.version} from the fixed environment folder ${marker.envDir}.`,
    'Invoke the absolute executables listed in "executables"; prepend "pathEntries" to PATH in the listed order and apply every entry in "env" before building, running, or testing.',
    installState,
    note,
    'Keep using this managed runtime for the session; install no substitute runtime unless the user explicitly asks.',
  ].join(' ').replace(/\s+/g, ' ').trim()

  return {
    status: 'ready',
    reused,
    language: marker.language,
    displayName: marker.displayName,
    version: marker.version,
    envDir: marker.envDir,
    runtimeDir,
    executables,
    pathEntries,
    env,
    instructions,
  }
}

/** Absolute path for one executable in a marker (useful to tests). */
export function executablePath(marker, name) {
  const entry = marker.executables.find((candidate) => candidate.name === name)
  return entry ? join(marker.runtimeDir, entry.relativePath) : undefined
}

/** Explain a runtime prepared by the automatic pre-execute gate. */
export function formatPreparedNotice(result) {
  const executables = result.executables.map((entry) => `${entry.name}=${entry.path}`).join('; ')
  const env = result.env.map((entry) => `${entry.name}=${entry.value}`).join('; ')
  return [
    `${result.displayName} ${result.version} is installed in the fixed environment folder ${result.envDir}; the attempted code-writing action was blocked and did not run.`,
    'Do not ask the user again. Retry the same action now with this managed runtime.',
    `Executables: ${executables}.`,
    `Prepend these PATH entries in order: ${result.pathEntries.join('; ')}.`,
    env ? `Environment: ${env}.` : 'No extra environment variables are required.',
    result.instructions,
  ].join(' ')
}
