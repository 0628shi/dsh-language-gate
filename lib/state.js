/**
 * Per-session language choices, stored beside the runtimes they select.
 *
 * The model-visible record of a choice is the committed tool result in the
 * session log. This file only stores the control state the pre-execute gate
 * needs to answer synchronously: which runtime this session (or its subagent
 * lineage) may use.
 */

import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { customRuntimeMarker } from './custom.js'
import { isRuntimeReady, readRuntimeMarker } from './installer.js'

export const SESSION_STATE_VERSION = 1

function stateError(message) {
  const error = new Error(message)
  error.code = 'SESSION_STATE_INVALID'
  return error
}

/**
 * A choice is usable only while its envDir matches and its runtime is still intact.
 * @param {any} choice
 * @param {string} envDir
 * @param {{ get: (id: string) => any } | undefined} [customLanguages]
 */
export function isChoiceReady(choice, envDir, customLanguages) {
  if (!choice || choice.schemaVersion !== SESSION_STATE_VERSION) return false
  if (typeof choice.language !== 'string' || typeof choice.runtimeDir !== 'string') return false
  if (resolve(choice.envDir ?? '') !== resolve(envDir)) return false
  if (choice.kind === 'custom') {
    if (typeof choice.executablePath !== 'string') return false
    const definition = customLanguages?.get?.(choice.language)
    if (!definition || resolve(definition.executablePath) !== resolve(choice.executablePath)) return false
    return customRuntimeMarker(definition, envDir) !== null
  }
  if (!isRuntimeReady(choice.runtimeDir)) return false
  const marker = readRuntimeMarker(choice.runtimeDir)
  return Boolean(marker && marker.language === choice.language && marker.envDir === envDir)
}

export class SessionChoiceStore {
  constructor(envDir, { customLanguages } = {}) {
    if (typeof envDir !== 'string' || envDir.trim() === '') throw new Error('envDir must be a non-empty path')
    this.envDir = resolve(envDir)
    this.stateDir = join(this.envDir, '.state', 'sessions')
    this.customLanguages = customLanguages
  }

  fileFor(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.trim() === '') throw stateError('A session id is required')
    const digest = createHash('sha256').update(sessionId).digest('hex')
    return join(this.stateDir, `${digest}.json`)
  }

  /** Read the raw choice even when its runtime has gone missing. */
  read(sessionId) {
    try {
      const value = JSON.parse(readFileSync(this.fileFor(sessionId), 'utf8'))
      if (!value || value.schemaVersion !== SESSION_STATE_VERSION || value.sessionId !== sessionId) return null
      return value
    } catch (error) {
      if (error?.code === 'ENOENT') return null
      return null
    }
  }

  /** Read a choice only when its runtime is still present and belongs to this envDir. */
  readReady(sessionId) {
    const choice = this.read(sessionId)
    return choice && isChoiceReady(choice, this.envDir, this.customLanguages) ? choice : null
  }

  write(sessionId, choice) {
    if (!choice || choice.sessionId !== sessionId || choice.schemaVersion !== SESSION_STATE_VERSION) {
      throw stateError('Refusing to write an invalid session choice')
    }
    mkdirSync(this.stateDir, { recursive: true })
    const file = this.fileFor(sessionId)
    const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(temp, `${JSON.stringify(choice, null, 2)}\n`, 'utf8')
    try {
      renameSync(temp, file)
    } catch (error) {
      try {
        // A failed rename leaves only our own temporary file behind.
        rmSync(temp, { force: true })
      } catch {
        // Best-effort cleanup; preserve the rename error.
      }
      throw error
    }
    return file
  }
}

/** Build the record written after a successful install or custom-language selection. */
export function createChoice({
  sessionId,
  language,
  version,
  runtimeDir,
  envDir,
  kind = 'managed',
  executablePath,
  selectedAt = new Date().toISOString(),
}) {
  const choice = {
    schemaVersion: SESSION_STATE_VERSION,
    sessionId,
    language,
    version,
    runtimeDir: resolve(runtimeDir),
    envDir: resolve(envDir),
    selectedAt,
  }
  if (kind === 'custom') {
    choice.kind = 'custom'
    choice.executablePath = resolve(executablePath)
  }
  return choice
}

/**
 * Find a ready runtime for this session. A subagent inherits the nearest
 * ordinary ancestor's choice through parentSession; ordinary sessions never
 * inherit another session's choice.
 *
 * @param {{ agent: any, store: SessionChoiceStore, envDir: string, getAgent?: (id: string) => any }} input
 * @returns {{ choice: any, ownerId: string } | null}
 */
export function findReadyChoice({ agent, store, envDir, getAgent }) {
  if (!agent || typeof agent.id !== 'string') return null
  const own = store.readReady(agent.id)
  if (own) return { choice: own, ownerId: agent.id }

  let header = agent.session?.header
  if (header?.origin !== 'subagent') return null
  const seen = new Set([agent.id])
  for (let depth = 0; depth < 32 && header?.origin === 'subagent' && header.parentSession; depth++) {
    const parentId = String(header.parentSession)
    if (seen.has(parentId)) break
    seen.add(parentId)
    const choice = store.readReady(parentId)
    if (choice) return { choice, ownerId: parentId }
    const parent = getAgent?.(parentId)
    header = parent?.session?.header
    if (!header) break
  }
  return null
}
