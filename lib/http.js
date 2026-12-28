/**
 * Small, dependency-free HTTP helpers.
 *
 * Metadata requests use short timeouts and a few retries. Runtime archives are
 * streamed to disk and hashed while downloading; nothing is extracted until
 * the digest matches the official metadata.
 */

import { createHash } from 'node:crypto'
import { open, rm } from 'node:fs/promises'
import { LanguageGateError, RuntimeInstallError, abortError, throwIfAborted } from './errors.js'

const USER_AGENT = 'dsh-language-gate/0.1.0'
const REQUEST_TIMEOUT_MS = 60_000
const DOWNLOAD_TIMEOUT_MS = 60 * 60 * 1000
const DOWNLOAD_IDLE_TIMEOUT_MS = 120_000
const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024
const HASH_ALGORITHMS = new Set(['sha256', 'sha512'])

function assertHttpsUrl(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch (error) {
    throw new RuntimeInstallError(`Invalid download URL: ${String(url)}`, 'INVALID_URL', { cause: error })
  }
  if (parsed.protocol !== 'https:') {
    throw new RuntimeInstallError(`Refusing a non-HTTPS download URL: ${url}`, 'INSECURE_URL')
  }
  return parsed
}

/** A timeout that also cancels when the caller's signal aborts. */
export function createRequestScope(parentSignal, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new Error(`Request timed out after ${timeoutMs} ms`))
  }, timeoutMs)
  timer.unref?.()

  const onAbort = () => controller.abort(parentSignal.reason ?? abortError(parentSignal))
  if (parentSignal) {
    if (parentSignal.aborted) onAbort()
    else parentSignal.addEventListener('abort', onAbort, { once: true })
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    abort(reason) {
      if (!controller.signal.aborted) controller.abort(reason)
    },
    dispose() {
      clearTimeout(timer)
      parentSignal?.removeEventListener('abort', onAbort)
    },
  }
}

async function pause(ms, signal) {
  throwIfAborted(signal)
  await new Promise((resolve) => setTimeout(resolve, ms))
  throwIfAborted(signal)
}

function httpError(url, status, statusText, detail) {
  const suffix = detail ? `: ${detail.slice(0, 240)}` : ''
  const error = new RuntimeInstallError(
    `Request failed with HTTP ${status}${statusText ? ` ${statusText}` : ''} for ${url}${suffix}`,
    'HTTP_ERROR',
  )
  // Retry only failures that can plausibly be transient.
  error.retryable = status >= 500 || status === 429
  return error
}

async function fetchTextOnce(url, { fetchImpl, signal, timeoutMs, headers }) {
  assertHttpsUrl(url)
  const scope = createRequestScope(signal, timeoutMs)
  let response
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT, ...headers },
      signal: scope.signal,
    })
    if (!response || typeof response.text !== 'function') {
      throw new RuntimeInstallError(`The HTTP client returned no response body for ${url}`, 'NETWORK_ERROR')
    }
    const status = Number(response.status) || 0
    if (response.ok === false || status < 200 || status >= 300) {
      let detail = ''
      try {
        detail = await response.text()
      } catch {
        // A failed error-body read must not hide the HTTP status.
      }
      throw httpError(url, status, response.statusText, detail)
    }
    return await response.text()
  } catch (error) {
    if (signal?.aborted) throw abortError(signal)
    if (error instanceof LanguageGateError) throw error
    if (scope.didTimeout()) {
      throw new RuntimeInstallError(`Timed out requesting ${url}`, 'REQUEST_TIMEOUT', { cause: error })
    }
    throw new RuntimeInstallError(`Could not request ${url}: ${error?.message ?? String(error)}`, 'NETWORK_ERROR', { cause: error })
  } finally {
    scope.dispose()
  }
}

/**
 * Fetch UTF-8 text from an HTTPS URL.
 * @param {string} url
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, timeoutMs?: number, headers?: Record<string, string>, attempts?: number, retryDelayMs?: number }} [options]
 * @returns {Promise<string>}
 */
export async function fetchText(url, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    signal,
    timeoutMs = REQUEST_TIMEOUT_MS,
    headers = {},
    attempts = 3,
    retryDelayMs = 350,
  } = options
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fetchTextOnce(url, { fetchImpl, signal, timeoutMs, headers })
    } catch (error) {
      lastError = error
      if (signal?.aborted) throw abortError(signal)
      if (error instanceof RuntimeInstallError && error.code === 'HTTP_ERROR' && error.retryable !== true) throw error
      if (attempt >= attempts) break
      await pause(retryDelayMs * attempt, signal)
    }
  }
  throw lastError instanceof LanguageGateError
    ? lastError
    : new RuntimeInstallError(`Could not fetch ${url}: ${lastError?.message ?? String(lastError)}`, 'NETWORK_ERROR', { cause: lastError })
}

/** Fetch and parse a JSON document from an HTTPS URL. */
export async function fetchJson(url, options = {}) {
  const text = await fetchText(url, { ...options, headers: { accept: 'application/json', ...options.headers } })
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new RuntimeInstallError(`The response from ${url} was not valid JSON`, 'INVALID_METADATA', { cause: error })
  }
}

function checkDigestMetadata(url, digest, algorithm) {
  if (!HASH_ALGORITHMS.has(algorithm)) {
    throw new RuntimeInstallError(`Unsupported checksum algorithm ${JSON.stringify(algorithm)} for ${url}`, 'INVALID_CHECKSUM_METADATA')
  }
  const expected = String(digest ?? '').trim().toLowerCase()
  const expectedLength = createHash(algorithm).digest('hex').length
  if (!new RegExp(`^[0-9a-f]{${expectedLength}}$`).test(expected)) {
    throw new RuntimeInstallError(`The official metadata for ${url} did not contain a valid ${algorithm} checksum`, 'INVALID_CHECKSUM_METADATA')
  }
  return expected
}

/**
 * Download a file from HTTPS, hashing it as it streams to disk.
 * The destination is removed on any error, including a checksum mismatch.
 * @param {{ url: string, dest: string, digest: string, algorithm?: 'sha256' | 'sha512', fetchImpl?: typeof fetch, signal?: AbortSignal, timeoutMs?: number, idleTimeoutMs?: number, maxBytes?: number }} options
 * @returns {Promise<{ size: number, algorithm: string, digest: string }>}
 */
export async function downloadVerified(options) {
  const {
    url,
    dest,
    digest,
    algorithm = 'sha256',
    fetchImpl = globalThis.fetch,
    signal,
    timeoutMs = DOWNLOAD_TIMEOUT_MS,
    idleTimeoutMs = DOWNLOAD_IDLE_TIMEOUT_MS,
    maxBytes = MAX_DOWNLOAD_BYTES,
  } = options
  assertHttpsUrl(url)
  const expected = checkDigestMetadata(url, digest, algorithm)
  throwIfAborted(signal)

  const scope = createRequestScope(signal, timeoutMs)
  let response
  let reader
  let success = false
  let handle
  let idleTimedOut = false
  let idleTimer
  const touch = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimedOut = true
      scope.abort(new RuntimeInstallError(`The download from ${url} stalled for ${idleTimeoutMs} ms`, 'DOWNLOAD_STALLED'))
    }, idleTimeoutMs)
    idleTimer.unref?.()
  }
  try {
    touch()
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT },
      signal: scope.signal,
    })
    if (!response) throw new RuntimeInstallError(`The HTTP client returned no response for ${url}`, 'NETWORK_ERROR')
    const status = Number(response.status) || 0
    if (response.ok === false || status < 200 || status >= 300) {
      let detail = ''
      try {
        detail = typeof response.text === 'function' ? await response.text() : ''
      } catch {
        // Preserve the status when the error body is unreadable.
      }
      throw httpError(url, status, response.statusText, detail)
    }
    if (!response.body || typeof response.body.getReader !== 'function') {
      throw new RuntimeInstallError(`The response for ${url} has no readable body`, 'DOWNLOAD_FAILED')
    }

    throwIfAborted(signal)
    touch()
    reader = response.body.getReader()
    const hash = createHash(algorithm)
    let size = 0
    let closed = false
    handle = await open(dest, 'w')
    try {
      for (;;) {
        throwIfAborted(signal)
        touch()
        const { done, value } = await reader.read()
        if (done) break
        touch()
        if (!value || value.byteLength === 0) continue
        size += value.byteLength
        if (size > maxBytes) {
          throw new RuntimeInstallError(`The download from ${url} exceeded the ${maxBytes}-byte safety limit`, 'DOWNLOAD_TOO_LARGE')
        }
        hash.update(value)
        let offset = 0
        while (offset < value.byteLength) {
          const { bytesWritten } = await handle.write(value, offset, value.byteLength - offset)
          if (!(bytesWritten > 0)) throw new RuntimeInstallError(`Failed to write the download from ${url} to disk`, 'DOWNLOAD_FAILED')
          offset += bytesWritten
        }
      }
      await handle.close()
      closed = true
    } finally {
      if (!closed) await handle.close().catch(() => {})
    }

    const actual = hash.digest('hex')
    if (actual !== expected) {
      throw new RuntimeInstallError(
        `Checksum mismatch for ${url}: expected ${algorithm} ${expected}, got ${actual}. The download was discarded.`,
        'CHECKSUM_MISMATCH',
      )
    }
    success = true
    return { size, algorithm, digest: actual }
  } catch (error) {
    if (signal?.aborted) throw abortError(signal)
    if (idleTimedOut) {
      throw error instanceof LanguageGateError
        ? error
        : new RuntimeInstallError(`The download from ${url} stalled for ${idleTimeoutMs} ms`, 'DOWNLOAD_STALLED', { cause: error })
    }
    if (error instanceof LanguageGateError) throw error
    if (scope.didTimeout()) {
      throw new RuntimeInstallError(`Timed out downloading ${url}`, 'REQUEST_TIMEOUT', { cause: error })
    }
    throw new RuntimeInstallError(`Download failed for ${url}: ${error?.message ?? String(error)}`, 'DOWNLOAD_FAILED', { cause: error })
  } finally {
    if (idleTimer) clearTimeout(idleTimer)
    scope.dispose()
    if (!success) {
      if (reader) await reader.cancel().catch(() => {})
      else if (response?.body && typeof response.body.cancel === 'function') await response.body.cancel().catch(() => {})
      await rm(dest, { force: true }).catch(() => {})
    }
  }
}
