/**
 * Language environment inventory and the user-added language registry.
 *
 * Listing never creates the environment folder and never mutates installed
 * runtimes. Adding or removing a custom language changes only the plugin's
 * registration file under `<envDir>/.state/`; user files are never deleted.
 */

import { readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { LANGUAGES } from './catalog.js'
import { CustomLanguageError, CustomLanguageStore, customRuntimeMarker } from './custom.js'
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

function markerEnvironment(marker, root) {
  return {
    language: marker.language,
    displayName: marker.displayName,
    version: marker.version,
    runtimeDir: marker.runtimeDir,
    installedAt: typeof marker.installedAt === 'string' ? marker.installedAt : null,
    executables: marker.executables.map((executable) => ({
      name: executable.name,
      path: resolve(marker.runtimeDir, executable.relativePath),
    })),
    source: {
      url: marker.source?.url ?? '',
      algorithm: marker.source?.algorithm ?? '',
      digest: marker.source?.digest ?? '',
    },
    custom: marker.custom === true,
  }
}

/**
 * @param {string} envDir fixed environment root
 * @param {{ now?: () => Date, customStore?: CustomLanguageStore }} [options]
 */
export function listInstalledEnvironments(envDir, { now = () => new Date(), customStore } = {}) {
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
        environments.push(markerEnvironment({ ...marker, displayName: language.displayName, language: language.id }, root))
      }
    }
  }

  const custom = customStore ?? new CustomLanguageStore(root)
  for (const definition of custom.list()) {
    const marker = customRuntimeMarker(definition, root)
    if (marker) environments.push(markerEnvironment(marker, root))
  }

  environments.sort((left, right) => {
    const customOrder = Number(left.custom === true) - Number(right.custom === true)
    if (customOrder !== 0) return customOrder
    if (left.custom === true) return left.displayName.localeCompare(right.displayName, 'en', { numeric: true })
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

function jsonResponse(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: jsonHeaders(extraHeaders),
  })
}

function errorResponse(error) {
  const status = Number.isInteger(error?.status) ? error.status : 500
  const code = typeof error?.code === 'string' ? error.code : 'INTERNAL_ERROR'
  const message = error instanceof Error ? error.message : String(error)
  return jsonResponse({ error: code, message }, status)
}

async function readJson(request) {
  try {
    return await request.json()
  } catch {
    throw new CustomLanguageError('The request body must be valid JSON.', 'INVALID_JSON', 400)
  }
}

/**
 * A same-origin, owner-only WebResource route for the browser page.
 *
 * GET/HEAD returns the inventory. POST registers a custom language; DELETE
 * removes a custom-language registration. No endpoint deletes or modifies
 * downloaded runtime files or custom executables.
 *
 * @param {string} envDir
 * @param {{ now?: () => Date, customStore?: CustomLanguageStore }} [options]
 */
export function createEnvironmentsRoute(envDir, options = {}) {
  const root = resolve(envDir)
  const customStore = options.customStore ?? new CustomLanguageStore(root)
  return {
    kind: 'exact',
    path: ENVIRONMENTS_ROUTE_PATH,
    auth: 'required',
    async resource(request) {
      const method = String(request.method || 'GET').toUpperCase()
      try {
        if (method === 'GET' || method === 'HEAD') {
          const body = JSON.stringify(listInstalledEnvironments(root, { ...options, customStore }))
          return new Response(method === 'HEAD' ? null : body, { status: 200, headers: jsonHeaders() })
        }
        if (method === 'POST') {
          const definition = customStore.add(await readJson(request))
          return jsonResponse({ ok: true, id: definition.id }, 201)
        }
        if (method === 'DELETE') {
          const body = await readJson(request)
          if (!customStore.remove(body?.id)) {
            return jsonResponse({ error: 'CUSTOM_LANGUAGE_NOT_FOUND', message: 'That custom language does not exist.' }, 404)
          }
          return jsonResponse({ ok: true })
        }
        return jsonResponse({ error: 'method_not_allowed' }, 405, { allow: 'GET, HEAD, POST, DELETE' })
      } catch (error) {
        return errorResponse(error)
      }
    },
  }
}
