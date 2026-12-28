/**
 * The language-choice workflow shared by the prepare_language tool and the
 * pre-execute gate. The gate can ask the same question when a model tries to
 * write code without calling the tool first.
 */

import { LANGUAGE_BY_ID, LANGUAGE_QUESTION_ID, buildLanguageQuestion, resolveLanguageAnswer } from './catalog.js'
import { customLanguageOption, customRuntimeMarker } from './custom.js'
import {
  DelegatedLanguageError,
  LanguageChoiceSkippedError,
  LanguageGateError,
  UnsupportedLanguageError,
  isAbortError,
} from './errors.js'
import { formatPreparedNotice, formatRuntimeResult } from './format.js'
import { readRuntimeMarker } from './installer.js'
import { createChoice, findReadyChoice } from './state.js'

export function isSubagentAgent(agent) {
  return agent?.session?.header?.origin === 'subagent'
}

export function gateReasonForError(error) {
  let reason
  if (error instanceof UnsupportedLanguageError) reason = error.message
  else if (error instanceof LanguageChoiceSkippedError) reason = error.message
  else if (error instanceof DelegatedLanguageError) reason = error.message
  else reason = `Could not prepare a programming-language runtime, so the code-writing action was blocked: ${error?.message ?? String(error)}. Explain the failure to the user; do not write program code until prepare_language succeeds.`
  return reason.length > 2200 ? `${reason.slice(0, 2197)}...` : reason
}

export class LanguageService {
  constructor({ envDir, installer, store, userQuestions, getAgent, customStore }) {
    this.envDir = envDir
    this.installer = installer
    this.store = store
    this.userQuestions = userQuestions
    this.getAgent = getAgent
    this.customStore = customStore
  }

  customListSafe() {
    try {
      return this.customStore?.list() ?? []
    } catch {
      return []
    }
  }

  customDefinition(id) {
    try {
      return this.customStore?.get(id)
    } catch {
      return undefined
    }
  }

  /** Return the current ready runtime for an agent, inheriting only in subagents. */
  readyResult(agent) {
    const found = findReadyChoice({
      agent,
      store: this.store,
      envDir: this.envDir,
      getAgent: this.getAgent,
    })
    if (!found) return null
    if (found.choice.kind === 'custom') {
      const marker = customRuntimeMarker(this.customDefinition(found.choice.language), this.envDir)
      if (!marker) return null
      return {
        result: formatRuntimeResult(marker, { reused: true }),
        marker,
        reused: true,
        ownerId: found.ownerId,
      }
    }
    const marker = readRuntimeMarker(found.choice.runtimeDir)
    if (!marker) return null
    return {
      result: formatRuntimeResult(marker, { reused: true }),
      marker,
      reused: true,
      ownerId: found.ownerId,
    }
  }

  /**
   * Ask the user (unless a ready choice exists and change is false) and install
   * the chosen runtime. Throws typed LanguageGateError subclasses on refusal,
   * skip, unsupported language, cancellation, or installation failure.
   * @param {any} agent
   * @param {{ signal?: AbortSignal, change?: boolean }} [options]
   */
  async ensure(agent, { signal, change = false } = {}) {
    if (!agent || typeof agent.id !== 'string') {
      throw new LanguageGateError('A live agent is required to ask for a programming language', 'AGENT_REQUIRED')
    }
    if (!change) {
      const ready = this.readyResult(agent)
      if (ready) return ready
    }

    if (isSubagentAgent(agent)) {
      if (change) {
        throw new DelegatedLanguageError(
          'A delegated subagent cannot change the programming language. The lead session must call prepare_language with {"change": true}.',
        )
      }
      throw new DelegatedLanguageError(
        'This is a delegated subagent, so it cannot ask the user for a programming language. The lead session must call prepare_language first (or retry its own code-writing action); the subagent can then use the inherited runtime.',
      )
    }

    if (!this.userQuestions || typeof this.userQuestions.ask !== 'function') {
      throw new LanguageGateError('The user-question service is unavailable, so the language choice cannot be shown', 'QUESTIONS_UNAVAILABLE')
    }

    const customLanguages = this.customListSafe()
    const answer = await this.userQuestions.ask({
      questions: [buildLanguageQuestion(customLanguages.map(customLanguageOption))],
      agent,
      ...(signal ? { signal } : {}),
    })
    const item = answer?.answers?.find((candidate) => candidate?.id === LANGUAGE_QUESTION_ID)
    const resolved = resolveLanguageAnswer(item, customLanguages)
    if (resolved.kind === 'skipped') throw new LanguageChoiceSkippedError()
    if (resolved.kind === 'unsupported') throw new UnsupportedLanguageError(resolved.raw)

    if (!LANGUAGE_BY_ID.has(resolved.languageId)) {
      const definition = this.customDefinition(resolved.languageId)
      const marker = customRuntimeMarker(definition, this.envDir)
      if (!definition || !marker) {
        throw new LanguageGateError(
          'The selected custom language is no longer registered or its executable is missing. Add it again from the “语言环境” page, then retry.',
          'CUSTOM_LANGUAGE_UNAVAILABLE',
        )
      }
      this.store.write(agent.id, createChoice({
        sessionId: agent.id,
        language: definition.id,
        version: marker.version,
        runtimeDir: marker.runtimeDir,
        envDir: this.envDir,
        kind: 'custom',
        executablePath: definition.executablePath,
      }))
      return {
        result: formatRuntimeResult(marker, { reused: true }),
        marker,
        reused: true,
        ownerId: agent.id,
      }
    }

    const runtime = await this.installer.ensure(resolved.languageId, { signal })
    const marker = runtime.marker
    this.store.write(agent.id, createChoice({
      sessionId: agent.id,
      language: resolved.languageId,
      version: marker.version,
      runtimeDir: runtime.runtimeDir,
      envDir: this.envDir,
    }))
    return {
      result: formatRuntimeResult(marker, { reused: runtime.reused }),
      marker,
      reused: runtime.reused,
      ownerId: agent.id,
    }
  }

  /**
   * Gate decision helper. It asks and installs on demand when no usable choice
   * exists, and reports a "prepared" denial so the model receives the runtime
   * paths before retrying the blocked call.
   * @param {any} agent
   * @param {{ signal?: AbortSignal }} [options]
   * @returns {Promise<{ kind: 'allow', selection: any } | { kind: 'prepared', selection: any } | { kind: 'deny', reason: string } | { kind: 'cancel' }>}
   */
  async beforeCoding(agent, { signal } = {}) {
    const ready = this.readyResult(agent)
    if (ready) return { kind: 'allow', selection: ready }
    try {
      const selection = await this.ensure(agent, { signal, change: false })
      return { kind: 'prepared', selection }
    } catch (error) {
      if (signal?.aborted || isAbortError(error, signal)) return { kind: 'cancel' }
      return { kind: 'deny', reason: gateReasonForError(error) }
    }
  }
}

export { formatPreparedNotice }
