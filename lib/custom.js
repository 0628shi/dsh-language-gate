/**
 * User-added language environments.
 *
 * A custom language is a small registration, not a download recipe: the user
 * supplies a display name and an existing executable (an absolute path or a
 * command found on PATH). The plugin remembers that executable in the fixed
 * environment folder and can then offer it in the language picker. It never
 * downloads, updates, or deletes the user's runtime files.
 */

import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, delimiter, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { LANGUAGE_TRADEOFFS, detectLanguageFamily, matchLanguage } from './catalog.js'

export const CUSTOM_LANGUAGES_STATE_VERSION = 1
export const CUSTOM_LANGUAGES_FILE = 'custom-languages.json'

export class CustomLanguageError extends Error {
  constructor(message, code = 'CUSTOM_LANGUAGE_ERROR', status = 400) {
    super(message)
    this.name = 'CustomLanguageError'
    this.code = code
    this.status = status
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function compact(value) {
  return String(value)
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s._-]+/g, '')
}

function normalizeDisplayName(value) {
  if (typeof value !== 'string') throw new CustomLanguageError('Language name is required.', 'INVALID_NAME')
  const name = value.normalize('NFKC').trim().replace(/\s+/g, ' ')
  if (name === '') throw new CustomLanguageError('Language name is required.', 'INVALID_NAME')
  if (name.length > 60) throw new CustomLanguageError('Language name must be at most 60 characters.', 'INVALID_NAME')
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new CustomLanguageError('Language name contains unsupported control characters.', 'INVALID_NAME')
  return name
}

function normalizeVersion(value) {
  if (value === undefined || value === null) return 'custom'
  if (typeof value !== 'string') throw new CustomLanguageError('Version must be text.', 'INVALID_VERSION')
  const version = value.normalize('NFKC').trim().replace(/\s+/g, ' ')
  if (/[\u0000-\u001f\u007f]/.test(version)) throw new CustomLanguageError('Version contains unsupported control characters.', 'INVALID_VERSION')
  if (version.length > 40) throw new CustomLanguageError('Version must be at most 40 characters.', 'INVALID_VERSION')
  return version || 'custom'
}

function pathValueFor(env) {
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === 'path' && typeof value === 'string') return value
  }
  return ''
}

/**
 * Resolve an absolute executable path or a bare command name from PATH.
 * No process is started and no shell is involved.
 *
 * @param {string} input
 * @param {{ env?: Record<string, string | undefined>, platform?: NodeJS.Platform }} [options]
 */
export function resolveCustomExecutable(input, { env = process.env, platform = process.platform } = {}) {
  if (typeof input !== 'string') throw new CustomLanguageError('Executable is required.', 'INVALID_EXECUTABLE')
  let value = input.trim()
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim()
  }
  if (value === '') throw new CustomLanguageError('Executable is required.', 'INVALID_EXECUTABLE')
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new CustomLanguageError('Executable contains unsupported control characters.', 'INVALID_EXECUTABLE')
  if (value.length > 2048) throw new CustomLanguageError('Executable path is too long.', 'INVALID_EXECUTABLE')

  if (isAbsolute(value)) {
    const absolute = resolve(value)
    if (isFile(absolute)) return absolute
    throw new CustomLanguageError(`Executable not found: ${absolute}`, 'EXECUTABLE_NOT_FOUND')
  }
  if (value.includes('/') || value.includes('\\')) {
    throw new CustomLanguageError('Enter an absolute executable path, or a command name found on PATH.', 'INVALID_EXECUTABLE')
  }

  const dirs = pathValueFor(env).split(delimiter).filter(Boolean)
  const candidates = []
  if (platform === 'win32') {
    const extensions = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    if (extname(value) !== '') {
      candidates.push(value)
    } else {
      candidates.push(value)
      for (const extension of extensions) {
        candidates.push(`${value}${extension.toLowerCase()}`)
        candidates.push(`${value}${extension}`)
      }
    }
  } else {
    candidates.push(value)
  }
  const seen = new Set()
  for (const dir of dirs) {
    for (const candidate of candidates) {
      const full = join(dir, candidate)
      const normalized = resolve(full)
      if (seen.has(normalized)) continue
      seen.add(normalized)
      if (isFile(normalized)) return normalized
    }
  }
  throw new CustomLanguageError(`Executable not found on PATH: ${value}`, 'EXECUTABLE_NOT_FOUND')
}

function sanitizeDefinition(value) {
  if (!value || typeof value !== 'object') throw new CustomLanguageError('The custom language state is malformed.', 'INVALID_STATE', 500)
  const required = ['id', 'displayName', 'version', 'executablePath', 'executableName', 'createdAt']
  for (const key of required) {
    if (typeof value[key] !== 'string' || value[key] === '') throw new CustomLanguageError('The custom language state is malformed.', 'INVALID_STATE', 500)
  }
  return {
    id: value.id,
    displayName: value.displayName,
    version: value.version,
    executablePath: value.executablePath,
    executableName: value.executableName,
    createdAt: value.createdAt,
  }
}

/**
 * The question option for a custom language. It is appended after the built-in
 * choices, so the picker shows user-added languages without hiding the built-ins.
 */
export function customLanguageOption(definition) {
  const family = detectLanguageFamily(definition.displayName, definition.executableName)
  const tradeoff = family ? LANGUAGE_TRADEOFFS[family] : undefined
  const version = definition.version === 'custom' ? '自定义版本' : definition.version
  let pros
  let cons
  if (family === 'dotnet' && /运行时|runtime/i.test(definition.displayName)) {
    pros = '直接复用本机 .NET 运行时，类型安全、性能好'
    cons = '本机未安装 SDK/C# 编译器，不能直接用 dotnet 编译；体积较大，跨平台生态较弱'
  } else if (tradeoff) {
    pros = tradeoff.pros
    cons = tradeoff.cons
  } else {
    pros = '直接使用本机已有运行时，无需下载'
    cons = '由用户自行维护，插件不会下载、验证或更新它'
  }
  return {
    label: definition.displayName,
    description: `自定义环境，版本 ${version}，可执行文件 ${definition.executableName}。优点：${pros}；缺点：${cons}。`,
  }
}

/**
 * Build the marker-like descriptor used by formatRuntimeResult and the Host
 * inventory. Returns null when the executable behind the definition is gone.
 */
export function customRuntimeMarker(definition, envDir) {
  if (!definition || !isFile(definition.executablePath)) return null
  const executable = resolve(definition.executablePath)
  const runtimeDir = dirname(executable)
  return {
    schemaVersion: 1,
    custom: true,
    language: definition.id,
    displayName: definition.displayName,
    version: definition.version,
    envDir: resolve(envDir),
    runtimeDir,
    primaryExecutable: basename(executable),
    executables: [{ name: definition.executableName, relativePath: basename(executable) }],
    pathEntries: [''],
    environment: [],
    note: '这是用户手动添加的自定义语言环境；插件不会自动下载或更新它。',
    source: { url: '', archiveName: '', algorithm: '', digest: '' },
    installedAt: definition.createdAt,
  }
}

export class CustomLanguageStore {
  constructor(envDir, { env = process.env, platform = process.platform, now = () => new Date() } = {}) {
    if (typeof envDir !== 'string' || envDir.trim() === '') throw new Error('envDir must be a non-empty path')
    this.envDir = resolve(envDir)
    this.filePath = join(this.envDir, '.state', CUSTOM_LANGUAGES_FILE)
    this.env = env
    this.platform = platform
    this.now = now
  }

  #read() {
    let text
    try {
      text = readFileSync(this.filePath, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') return { schemaVersion: CUSTOM_LANGUAGES_STATE_VERSION, languages: [] }
      throw new CustomLanguageError(`Cannot read custom languages: ${error.message}`, 'INVALID_STATE', 500)
    }
    let state
    try {
      state = JSON.parse(text)
    } catch {
      throw new CustomLanguageError('The custom language state is not valid JSON.', 'INVALID_STATE', 500)
    }
    if (!state || state.schemaVersion !== CUSTOM_LANGUAGES_STATE_VERSION || !Array.isArray(state.languages)) {
      throw new CustomLanguageError('The custom language state has an unsupported shape.', 'INVALID_STATE', 500)
    }
    return {
      schemaVersion: CUSTOM_LANGUAGES_STATE_VERSION,
      languages: state.languages.map(sanitizeDefinition),
    }
  }

  #write(state) {
    mkdirSync(dirname(this.filePath), { recursive: true })
    const temp = `${this.filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    try {
      renameSync(temp, this.filePath)
    } catch (error) {
      try {
        rmSync(temp, { force: true })
      } catch {
        // Keep the original rename failure.
      }
      throw error
    }
  }

  /** All custom languages in registration order. */
  list() {
    return this.#read().languages.map((definition) => ({ ...definition }))
  }

  get(id) {
    if (typeof id !== 'string') return undefined
    const found = this.#read().languages.find((definition) => definition.id === id)
    return found ? { ...found } : undefined
  }

  /**
   * Register one custom language. Invalid input, a built-in/duplicate name, or
   * a missing executable is rejected without changing the stored list.
   */
  add(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new CustomLanguageError('A JSON object with a language name and executable is required.', 'INVALID_INPUT')
    }
    const displayName = normalizeDisplayName(input.displayName)
    const version = normalizeVersion(input.version)
    if (matchLanguage(displayName) !== undefined) {
      throw new CustomLanguageError(`"${displayName}" is already a built-in language.`, 'BUILTIN_LANGUAGE', 409)
    }
    const state = this.#read()
    const key = compact(displayName)
    if (state.languages.some((definition) => compact(definition.displayName) === key || compact(definition.id) === key)) {
      throw new CustomLanguageError(`A custom language named "${displayName}" already exists.`, 'DUPLICATE_NAME', 409)
    }
    const executablePath = resolveCustomExecutable(input.executable, { env: this.env, platform: this.platform })
    const stem = basename(executablePath, extname(executablePath))
    const executableName = (stem || 'executable').slice(0, 80)
    const slug = displayName
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32)
    const root = slug ? `custom-${slug}` : `custom-${randomBytes(3).toString('hex')}`
    const used = new Set(state.languages.map((definition) => definition.id))
    let id = root
    let suffix = 2
    while (used.has(id)) {
      id = `${root}-${suffix}`
      suffix += 1
    }
    const definition = {
      id,
      displayName,
      version,
      executablePath,
      executableName,
      createdAt: this.now().toISOString(),
    }
    this.#write({
      schemaVersion: CUSTOM_LANGUAGES_STATE_VERSION,
      languages: [...state.languages, definition],
    })
    return { ...definition }
  }

  /** Remove only the registration. Runtime files on disk are never touched. */
  remove(id) {
    if (typeof id !== 'string' || id.trim() === '') {
      throw new CustomLanguageError('A custom language id is required.', 'INVALID_INPUT')
    }
    const state = this.#read()
    if (!state.languages.some((definition) => definition.id === id)) return false
    this.#write({
      schemaVersion: CUSTOM_LANGUAGES_STATE_VERSION,
      languages: state.languages.filter((definition) => definition.id !== id),
    })
    return true
  }
}
