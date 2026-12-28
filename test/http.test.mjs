import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { downloadVerified, fetchJson, fetchText } from '../lib/http.js'
import { makeTempDir, removeTempDir, sha256 } from './helpers.mjs'

function digestOf(data, algorithm = 'sha256') {
  return createHash(algorithm).update(data).digest('hex')
}

test('streams a verified download to disk and reports its size and digest', async () => {
  const dir = makeTempDir()
  try {
    const data = Buffer.from('runtime archive bytes\n'.repeat(2000))
    const dest = join(dir, 'archive.zip')
    const result = await downloadVerified({
      url: 'https://example.test/runtime.zip',
      dest,
      digest: digestOf(data),
      fetchImpl: async () => new Response(data, { status: 200 }),
    })
    assert.equal(result.digest, digestOf(data))
    assert.equal(result.size, data.length)
    assert.equal(result.algorithm, 'sha256')
    assert.deepEqual(readFileSync(dest), data)
  } finally {
    removeTempDir(dir)
  }
})

test('rejects a digest mismatch, removes the part file, and never returns success', async () => {
  const dir = makeTempDir()
  try {
    const dest = join(dir, 'archive.zip')
    const data = Buffer.from('not the expected bytes')
    await assert.rejects(
      downloadVerified({
        url: 'https://example.test/runtime.zip',
        dest,
        digest: 'a'.repeat(64),
        fetchImpl: async () => new Response(data, { status: 200 }),
      }),
      (error) => error.code === 'CHECKSUM_MISMATCH' && /discarded/.test(error.message),
    )
    assert.equal(existsSync(dest), false)
  } finally {
    removeTempDir(dir)
  }
})

test('supports SHA-512 metadata and rejects invalid checksum metadata before fetching', async () => {
  const dir = makeTempDir()
  try {
    const data = Buffer.from('sha512 body')
    const dest = join(dir, 'archive.zip')
    await downloadVerified({
      url: 'https://example.test/runtime.zip',
      dest,
      digest: digestOf(data, 'sha512'),
      algorithm: 'sha512',
      fetchImpl: async () => new Response(data, { status: 200 }),
    })
    assert.deepEqual(readFileSync(dest), data)

    let called = false
    await assert.rejects(
      downloadVerified({
        url: 'https://example.test/runtime.zip',
        dest: join(dir, 'bad.zip'),
        digest: 'xyz',
        algorithm: 'sha256',
        fetchImpl: async () => {
          called = true
          return new Response('x')
        },
      }),
      (error) => error.code === 'INVALID_CHECKSUM_METADATA',
    )
    assert.equal(called, false)
  } finally {
    removeTempDir(dir)
  }
})

test('rejects non-HTTPS URLs and non-2xx responses without retrying 404', async () => {
  const dir = makeTempDir()
  try {
    await assert.rejects(
      downloadVerified({
        url: 'http://example.test/runtime.zip',
        dest: join(dir, 'x.zip'),
        digest: 'a'.repeat(64),
      }),
      (error) => error.code === 'INSECURE_URL',
    )

    let calls = 0
    const dest = join(dir, 'missing.zip')
    await assert.rejects(
      downloadVerified({
        url: 'https://example.test/missing.zip',
        dest,
        digest: 'a'.repeat(64),
        fetchImpl: async () => {
          calls += 1
          return new Response('not found', { status: 404, statusText: 'Not Found' })
        },
      }),
      (error) => error.code === 'HTTP_ERROR' && /404/.test(error.message),
    )
    assert.equal(calls, 1)
    assert.equal(existsSync(dest), false)
  } finally {
    removeTempDir(dir)
  }
})

test('aborts a streaming download and cleans up the part file', async () => {
  const dir = makeTempDir()
  try {
    const controller = new AbortController()
    let timer
    let cleanup = () => {}
    const fetchImpl = async (_url, init) => {
      let interval
      const stream = new ReadableStream({
        start(streamController) {
          streamController.enqueue(new Uint8Array([1, 2, 3]))
          interval = setInterval(() => streamController.enqueue(new Uint8Array([4, 5, 6])), 15)
          cleanup = () => clearInterval(interval)
          init.signal.addEventListener('abort', () => {
            clearInterval(interval)
            try {
              streamController.error(init.signal.reason ?? new DOMException('Aborted', 'AbortError'))
            } catch {
              // The stream might already be closed by the reader cancelling it.
            }
          }, { once: true })
        },
        cancel() {
          clearInterval(interval)
        },
      })
      return { ok: true, status: 200, body: stream }
    }
    const dest = join(dir, 'aborted.zip')
    timer = setTimeout(() => controller.abort(), 45)
    try {
      await assert.rejects(
        downloadVerified({
          url: 'https://example.test/stream.zip',
          dest,
          digest: 'a'.repeat(64),
          fetchImpl,
          signal: controller.signal,
        }),
        (error) => error.name === 'AbortError',
      )
    } finally {
      clearTimeout(timer)
      cleanup()
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(existsSync(dest), false)
  } finally {
    removeTempDir(dir)
  }
})

test('enforces the download byte safety limit and removes the partial file', async () => {
  const dir = makeTempDir()
  try {
    const dest = join(dir, 'too-big.zip')
    const big = new Uint8Array(200)
    await assert.rejects(
      downloadVerified({
        url: 'https://example.test/big.zip',
        dest,
        digest: 'a'.repeat(64),
        maxBytes: 100,
        fetchImpl: async () => new Response(big, { status: 200 }),
      }),
      (error) => error.code === 'DOWNLOAD_TOO_LARGE',
    )
    assert.equal(existsSync(dest), false)
  } finally {
    removeTempDir(dir)
  }
})

test('a stalled download is aborted by the idle timeout instead of hanging', async () => {
  const dir = makeTempDir()
  try {
    const fetchImpl = async (_url, init) => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]))
          init.signal.addEventListener('abort', () => {
            try {
              controller.error(init.signal.reason ?? new DOMException('Aborted', 'AbortError'))
            } catch {
              // The reader might already be cancelled.
            }
          }, { once: true })
        },
      })
      return { ok: true, status: 200, body: stream }
    }
    const dest = join(dir, 'stalled.zip')
    await assert.rejects(
      downloadVerified({
        url: 'https://example.test/stalled.zip',
        dest,
        digest: 'a'.repeat(64),
        idleTimeoutMs: 60,
        fetchImpl,
      }),
      (error) => error.code === 'DOWNLOAD_STALLED',
    )
    assert.equal(existsSync(dest), false)
  } finally {
    removeTempDir(dir)
  }
})

test('fetchText retries transient 5xx responses and fetchJson parses the final body', async () => {
  let calls = 0
  const result = await fetchJson('https://example.test/data.json', {
    retryDelayMs: 1,
    fetchImpl: async () => {
      calls += 1
      if (calls === 1) return new Response('temporarily unavailable', { status: 503, statusText: 'Unavailable' })
      return new Response('{"ok":true}', { status: 200 })
    },
  })
  assert.equal(calls, 2)
  assert.deepEqual(result, { ok: true })
})

test('fetchText times out a hanging request and reports REQUEST_TIMEOUT', async () => {
  await assert.rejects(
    fetchText('https://example.test/hang', {
      attempts: 1,
      timeoutMs: 20,
      fetchImpl: async (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason ?? new DOMException('Aborted', 'AbortError')), { once: true })
      }),
    }),
    (error) => error.code === 'REQUEST_TIMEOUT',
  )
})

test('fetchJson reports invalid JSON as INVALID_METADATA', async () => {
  await assert.rejects(
    fetchJson('https://example.test/bad.json', {
      attempts: 1,
      fetchImpl: async () => new Response('not-json', { status: 200 }),
    }),
    (error) => error.code === 'INVALID_METADATA',
  )
})

test('cleanup of an unused test artifact is safe', async () => {
  // This tiny test keeps a direct check that our own rm import works with the
  // experimental test temp files.
  const dir = makeTempDir()
  await rm(dir, { recursive: true, force: true })
  assert.equal(existsSync(dir), false)
})
