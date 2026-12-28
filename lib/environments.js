/**
 * Read-only inventory of the managed language environments.
 *
 * Both the Host HTTP route and the browser page use this shape. Listing never
 * creates the environment directory and never mutates installed runtimes.
 */

import { readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { LANGUAGES } from './catalog.js'
import { isRuntimeReady, readRuntimeMarker } from './installer.js'

export const ENVIRONMENTS_ROUTE_PATH = '/api/language-gate/environments'

function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function languageOrder(languageId) {
  const index = LANGUAGES.findIndex((language) => language.id === languageId)
  return index < 0 ? LANGUAGES.length : index
}

/**
 * @param {string} envDir fixed environment root
 * @param {{ now?: () => Date }} [options]
 */
export function listInstalledEnvironments(envDir, { now = () => new Date() } = {}) {
  const root = resolve(envDir)
  const exists = isDirectory(root)
  const environments = []

  if (exists) {
    for (const language of LANGUAGES) {
      const languageDir = join(root, language.id)
      let entries
      try {
        entries = readdirSync(languageDir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const runtimeDir = join(languageDir, entry.name)
        if (!isRuntimeReady(runtimeDir)) continue
        const marker = readRuntimeMarker(runtimeDir)
        if (!marker || marker.language !== language.id || resolve(marker.envDir ?? '') !== root) continue
        environments.push({
          language: language.id,
          displayName: language.displayName,
          version: marker.version,
          runtimeDir,
          installedAt: typeof marker.installedAt === 'string' ? marker.installedAt : null,
          executables: marker.executables.map((executable) => ({
            name: executable.name,
            path: resolve(runtimeDir, executable.relativePath),
          })),
          source: {
            url: marker.source?.url ?? '',
            algorithm: marker.source?.algorithm ?? '',
            digest: marker.source?.digest ?? '',
          },
        })
      }
    }
  }

  environments.sort((left, right) => {
    const order = languageOrder(left.language) - languageOrder(right.language)
    if (order !== 0) return order
    return right.version.localeCompare(left.version, 'en', { numeric: true })
  })

  return {
    envDir: root,
    exists,
    generatedAt: now().toISOString(),
    environments,
    supported: LANGUAGES.map((language) => ({
      id: language.id,
      displayName: language.displayName,
    })),
  }
}

function jsonHeaders(extra = {}) {
  return {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extra,
  }
}

/**
 * A same-origin, owner-only WebResource route for the browser page.
 * @param {string} envDir
 * @param {{ now?: () => Date }} [options]
 */
export function createEnvironmentsRoute(envDir, options = {}) {
  return {
    kind: 'exact',
    path: ENVIRONMENTS_ROUTE_PATH,
    auth: 'required',
    async resource(request) {
      const method = String(request.method || 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
          status: 405,
          headers: jsonHeaders({ allow: 'GET, HEAD' }),
        })
      }
      const body = JSON.stringify(listInstalledEnvironments(envDir, options))
      return new Response(method === 'HEAD' ? null : body, {
        status: 200,
        headers: jsonHeaders(),
      })
    },
  }
}
