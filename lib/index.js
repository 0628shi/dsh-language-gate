/**
 * dsh-language-gate Host plugin.
 *
 * It contributes:
 * - a system-prompt rule requiring a user language choice before coding;
 * - prepare_language, which asks the user, downloads the selected runtime,
 *   and returns the managed executables and environment;
 * - a tools/pre-execute backstop that asks the same question if a model tries
 *   to write source code without calling the tool first.
 */

import { homedir } from 'node:os'
import { isAbsolute, join, parse, resolve } from 'node:path'
import { SUPPORTED_LANGUAGE_LIST } from './catalog.js'
import { CustomLanguageStore } from './custom.js'
import { createEnvironmentsRoute } from './environments.js'
import { LanguageGateError } from './errors.js'
import { formatPreparedNotice } from './format.js'
import { RuntimeInstaller } from './installer.js'
import { PREPARE_LANGUAGE_TOOL_NAME, shouldGateToolCall } from './policy.js'
import { LanguageService } from './service.js'
import { SessionChoiceStore } from './state.js'

export const name = 'language-gate'
export const inject = ['tools', 'systemPrompt', 'userQuestions']

export const PREPARE_LANGUAGE_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    change: {
      type: 'boolean',
      description: 'Ask the user again to switch languages or install another runtime. Omit this normally; set it only when the user explicitly asks to switch.',
    },
  },
  additionalProperties: false,
})

export const RUNTIME_OUTPUT_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['ready'] },
    reused: { type: 'boolean' },
    custom: { type: 'boolean' },
    language: { type: 'string' },
    displayName: { type: 'string' },
    version: { type: 'string' },
    envDir: { type: 'string' },
    runtimeDir: { type: 'string' },
    executables: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          path: { type: 'string' },
        },
        required: ['name', 'path'],
      },
    },
    pathEntries: {
      type: 'array',
      items: { type: 'string' },
    },
    env: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          value: { type: 'string' },
        },
        required: ['name', 'value'],
      },
    },
    instructions: { type: 'string' },
  },
  required: [
    'status', 'reused', 'custom', 'language', 'displayName', 'version', 'envDir',
    'runtimeDir', 'executables', 'pathEntries', 'env', 'instructions',
  ],
})

const TOOL_DESCRIPTION = [
  'Ask the user which programming language to use for this session, then download or reuse that language runtime inside the fixed environment folder.',
  'Call this before writing program code, creating or editing source or project files, or running language/build commands. Do this even when the user named a language in the request, so they can confirm or change it.',
  'The first call shows the user the supported choices and returns the managed runtime\'s absolute executables, PATH entries, and environment variables. Repeat calls reuse the session\'s choice. Only pass {"change": true} when the user explicitly asks to switch languages.',
  `Supported automatic downloads: ${SUPPORTED_LANGUAGE_LIST}. Automatic downloads currently target Windows x64.`,
  'The picker also includes any custom languages the user registered on the “语言环境” page; those point to existing executables and are not downloaded by the plugin.',
].join(' ')

/** Resolve the one fixed environment directory configured for this plugin row. */
export function resolveEnvDir(config = {}) {
  const raw = config?.envDir
    ?? process.env.DSH_LANGUAGE_ENV_DIR
    ?? join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'language-environments')
  if (typeof raw !== 'string' || raw.trim() === '') throw new Error('language-gate: config.envDir must be a non-empty absolute path')
  if (!isAbsolute(raw)) throw new Error(`language-gate: config.envDir must be an absolute path, got ${JSON.stringify(raw)}`)
  const absolute = resolve(raw)
  if (parse(absolute).root === absolute) throw new Error('language-gate: config.envDir must not be a filesystem root')
  return absolute
}

/** Prompt section contributed while the plugin is active. */
export function renderPromptSection(envDir) {
  return [
    '## Programming language environment',
    'Before you write program code (including code in a reply), create or edit source or project files, or run language/build commands in this session, you MUST make the user choose a programming language by calling the `prepare_language` tool. Do this even if the user named a language in their request, so they can confirm or change it. Never pick a language for the user.',
    'The tool shows the user the built-in choices plus any custom languages the user added on the “语言环境” page. Built-in runtimes are downloaded into the fixed environment folder when needed; custom languages point to executables the user registered and are not downloaded by the plugin. It returns absolute executables, PATH entries, and environment variables; use the returned runtime (managed or custom) for all build, run, and test commands in this session. If the user asks to switch languages, call `prepare_language` with {"change": true}.',
    `Fixed environment folder: ${envDir}. Downloaded built-in runtimes and their caches belong there; custom-language registration metadata is stored there too, while custom executables may live elsewhere. Do not download a built-in runtime anywhere else.`,
    'In a delegated subagent, do not ask the user directly. Use the inherited runtime if the lead already chose one; otherwise stop and report that the lead must call `prepare_language` first.',
  ].join('\n')
}

/** Validate the tool arguments before the service sees them. */
export function validatePrepareArgs(value) {
  if (value === undefined || value === null) return { change: false }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new LanguageGateError('prepare_language accepts only an optional boolean "change" property', 'INVALID_ARGUMENTS')
  }
  for (const key of Object.keys(value)) {
    if (key !== 'change') throw new LanguageGateError(`Unknown prepare_language argument: ${key}`, 'INVALID_ARGUMENTS')
  }
  if (value.change !== undefined && typeof value.change !== 'boolean') {
    throw new LanguageGateError('prepare_language "change" must be a boolean', 'INVALID_ARGUMENTS')
  }
  return { change: value.change === true }
}

function createPrepareLanguageTool(service) {
  return {
    name: PREPARE_LANGUAGE_TOOL_NAME,
    host: 'independent',
    description: TOOL_DESCRIPTION,
    parameters: PREPARE_LANGUAGE_PARAMETERS,
    output: {
      schema: RUNTIME_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(rawArgs, exec) {
      const args = validatePrepareArgs(rawArgs)
      if (!exec.agent) {
        throw new LanguageGateError('prepare_language requires a live agent so it can ask the user', 'AGENT_REQUIRED')
      }
      const selection = await service.ensure(exec.agent, { signal: exec.signal, change: args.change })
      return selection.result
    },
  }
}

/**
 * Activate the Host plugin.
 * @param {any} ctx Cordis context with tools, systemPrompt, userQuestions
 * @param {{ envDir?: string }} [config]
 */
export function apply(ctx, config = {}) {
  const envDir = resolveEnvDir(config)
  const installer = new RuntimeInstaller({ envDir })
  const customStore = new CustomLanguageStore(envDir)
  const store = new SessionChoiceStore(envDir, { customLanguages: customStore })
  const getAgent = (id) => ctx.get?.('agents')?.get?.(id)
  const service = new LanguageService({
    envDir,
    installer,
    store,
    userQuestions: ctx.userQuestions,
    getAgent,
    customStore,
  })

  ctx.systemPrompt.section({
    name: 'language-gate:main',
    order: 100,
    interpolate: false,
    text: renderPromptSection(envDir),
    replacement: 'The programming language environment instructions have changed or no longer apply.',
    retirement: 'The programming language environment instructions no longer apply.',
  })

  ctx.tools.register(createPrepareLanguageTool(service))

  // The settings/view page lives in the browser half. The Web profile serves a
  // small authenticated JSON inventory for it; headless profiles that have no
  // webServer simply keep the language gate without the browser page.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (webCtx) => {
      webCtx.effect(
        () => webCtx.webServer.register(createEnvironmentsRoute(envDir, { customStore })),
        'language-gate: environment inventory route',
      )
    })
  }

  ctx.on('tools/pre-execute', async (exec, next) => {
    if (exec.name === PREPARE_LANGUAGE_TOOL_NAME) return next()
    if (!exec.agent) return next()
    if (!shouldGateToolCall(exec)) return next()

    const decision = await service.beforeCoding(exec.agent, { signal: exec.signal })
    if (decision.kind === 'allow') return next()
    if (decision.kind === 'prepared') return { kind: 'deny', reason: formatPreparedNotice(decision.selection.result) }
    if (decision.kind === 'cancel') return { kind: 'cancel' }
    return { kind: 'deny', reason: decision.reason ?? 'Programming language not selected; call prepare_language first.' }
  })
}

export { formatPreparedNotice }
