/** Convert an installer marker into the stable, model-facing tool result. */

import { join, resolve } from 'node:path'

/**
 * @param {any} marker the record written by RuntimeInstaller
 * @param {{ reused: boolean }} options
 */
export function formatRuntimeResult(marker, { reused }) {
  const runtimeDir = resolve(marker.runtimeDir)
  const custom = marker.custom === true
  const executables = marker.executables.map((entry) => ({
    name: entry.name,
    path: resolve(runtimeDir, entry.relativePath),
  }))
  const pathEntries = marker.pathEntries.map((entry) => (entry === '' ? runtimeDir : resolve(runtimeDir, entry)))
  const env = marker.environment.map((entry) => ({ name: entry.name, value: entry.value }))
  const note = marker.note ? ` ${marker.note}` : ''
  const instructions = (custom
    ? [
        `Use ${marker.displayName} ${marker.version} from the custom environment added by the user at ${runtimeDir}.`,
        'Invoke the absolute executable listed in "executables"; prepend "pathEntries" to PATH in the listed order and apply every entry in "env" before building, running, or testing.',
        reused ? 'This custom environment is already registered and was reused.' : 'This custom environment was just registered.',
        'The plugin did not download, verify, or unpack this runtime; it is managed by the user and is not updated automatically.',
        note,
        'Keep using this custom runtime for the session; install no substitute runtime unless the user explicitly asks.',
      ]
    : [
        `Use ${marker.displayName} ${marker.version} from the fixed environment folder ${marker.envDir}.`,
        'Invoke the absolute executables listed in "executables"; prepend "pathEntries" to PATH in the listed order and apply every entry in "env" before building, running, or testing.',
        reused
          ? 'This runtime was already installed and verified, so it was reused without another download.'
          : 'This runtime was downloaded, checksum-verified, and unpacked during this call.',
        note,
        'Keep using this managed runtime for the session; install no substitute runtime unless the user explicitly asks.',
      ]).join(' ').replace(/\s+/g, ' ').trim()

  return {
    status: 'ready',
    reused,
    custom,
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
  const first = result.custom
    ? `${result.displayName} ${result.version} is registered as a custom environment${result.runtimeDir ? ` at ${result.runtimeDir}` : ''}; the attempted code-writing action was blocked and did not run.`
    : `${result.displayName} ${result.version} is installed in the fixed environment folder ${result.envDir}; the attempted code-writing action was blocked and did not run.`
  return [
    first,
    result.custom
      ? 'Do not ask the user again. Retry the same action now with this custom runtime.'
      : 'Do not ask the user again. Retry the same action now with this managed runtime.',
    `Executables: ${executables}.`,
    `Prepend these PATH entries in order: ${result.pathEntries.join('; ')}.`,
    env ? `Environment: ${env}.` : 'No extra environment variables are required.',
    result.instructions,
  ].join(' ')
}
