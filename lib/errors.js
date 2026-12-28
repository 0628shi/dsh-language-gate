/** Errors that carry a stable code for tool callers and the pre-execute gate. */

export class LanguageGateError extends Error {
  constructor(message, code = 'LANGUAGE_GATE_ERROR', options) {
    super(message, options)
    this.name = 'LanguageGateError'
    this.code = code
  }
}

export class UnsupportedLanguageError extends LanguageGateError {
  constructor(input) {
    const shown = typeof input === 'string' && input.trim() !== '' ? JSON.stringify(input.trim()) : 'that answer'
    super(
      `${shown} is not a language this plugin can download automatically. Supported choices: Python, Node.js (JavaScript/TypeScript), Java, Go, and .NET (C#). Ask the user to choose one of those, or install the runtime manually inside the configured environment folder.`,
      'UNSUPPORTED_LANGUAGE',
    )
    this.name = 'UnsupportedLanguageError'
  }
}

export class LanguageChoiceSkippedError extends LanguageGateError {
  constructor() {
    super(
      'The user skipped the language selection, so no programming language was chosen. Do not write program code yet; when the user is ready, ask again with prepare_language (or retry the code-writing action).',
      'LANGUAGE_CHOICE_SKIPPED',
    )
    this.name = 'LanguageChoiceSkippedError'
  }
}

export class DelegatedLanguageError extends LanguageGateError {
  constructor(message) {
    super(message, 'DELEGATED_LANGUAGE')
    this.name = 'DelegatedLanguageError'
  }
}

export class UnsupportedPlatformError extends LanguageGateError {
  constructor(platform, arch) {
    super(
      `The automatic runtime downloader currently supports Windows x64 only (this host is ${platform}/${arch}). The language gate still works, but the runtime must be installed manually inside the configured environment folder.`,
      'UNSUPPORTED_PLATFORM',
    )
    this.name = 'UnsupportedPlatformError'
  }
}

export class RuntimeInstallError extends LanguageGateError {
  constructor(message, code = 'RUNTIME_INSTALL_FAILED', options) {
    super(message, code, options)
    this.name = 'RuntimeInstallError'
  }
}

export function isAbortError(error, signal) {
  if (signal?.aborted) return true
  return error?.name === 'AbortError' || error?.code === 'ABORT_ERR'
}

export function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason
  return new DOMException('The operation was aborted.', 'AbortError')
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal)
}
