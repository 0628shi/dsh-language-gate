/**
 * The user-facing language choices and answer normalization.
 *
 * Only languages with a tested, self-contained Windows x64 downloader are
 * offered. Users may still type a custom answer; the caller reports that
 * choice as unsupported instead of silently substituting a different language.
 */

export const LANGUAGE_QUESTION_ID = 'programming_language'

export const LANGUAGES = Object.freeze([
  Object.freeze({
    id: 'python',
    displayName: 'Python',
    optionLabel: 'Python',
    optionDescription: 'Python 3.15.3（64 位，内置 pip），安装到独立的版本目录。',
    aliases: Object.freeze(['python', 'python3', 'py', 'cpython']),
  }),
  Object.freeze({
    id: 'node',
    displayName: 'Node.js',
    optionLabel: 'Node.js（JavaScript / TypeScript）',
    optionDescription: '最新 Node.js LTS，内置 npm，适用于 JavaScript 和 TypeScript 项目。',
    aliases: Object.freeze(['node', 'nodejs', 'javascript', 'js', 'typescript', 'ts']),
  }),
  Object.freeze({
    id: 'java',
    displayName: 'Java',
    optionLabel: 'Java',
    optionDescription: 'Microsoft Build of OpenJDK 25 LTS，内含 java 和 javac。',
    aliases: Object.freeze(['java', 'jdk', 'openjdk']),
  }),
  Object.freeze({
    id: 'go',
    displayName: 'Go',
    optionLabel: 'Go',
    optionDescription: '最新稳定版 Go 工具链，工作区和模块缓存保存在固定环境目录。',
    aliases: Object.freeze(['go', 'golang']),
  }),
  Object.freeze({
    id: 'dotnet',
    displayName: '.NET',
    optionLabel: '.NET（C#）',
    optionDescription: '最新 .NET LTS SDK，支持 C#、F# 和 Visual Basic。',
    aliases: Object.freeze(['dotnet', 'net', 'aspnet', 'csharp', 'c#', 'fsharp', 'f#', 'vbnet', 'visualbasic']),
  }),
])

export const LANGUAGE_BY_ID = new Map(LANGUAGES.map((language) => [language.id, language]))

function compact(value) {
  return String(value)
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s._-]+/g, '')
}

const COMPACT_ALIASES = new Map()
for (const language of LANGUAGES) {
  for (const alias of [language.id, language.displayName, language.optionLabel, ...language.aliases]) {
    COMPACT_ALIASES.set(compact(alias), language.id)
  }
}

/**
 * Resolve a free-form language name or an offered label.
 * @param {unknown} value
 * @returns {string | undefined} a catalog language id
 */
export function matchLanguage(value) {
  if (typeof value !== 'string') return undefined
  const whole = value.normalize('NFKC').trim().toLowerCase()
  if (whole === '') return undefined
  for (const language of LANGUAGES) {
    if (whole === language.id || whole === language.displayName.toLowerCase() || whole === language.optionLabel.toLowerCase()) {
      return language.id
    }
  }
  // Parentheses describe an option, e.g. ".NET (C#)"; try both forms.
  const withoutParens = whole.replace(/[（(][^）)]*[）)]/g, ' ')
  return COMPACT_ALIASES.get(compact(whole)) ?? COMPACT_ALIASES.get(compact(withoutParens))
}

/**
 * Interpret one structured answer item from ctx.userQuestions.
 * @param {{ selected?: unknown, custom?: unknown } | undefined} answer
 * @param {ReadonlyArray<{ id: string, displayName: string }>} [extraLanguages] user-added custom languages
 * @returns {{ kind: 'language', languageId: string } | { kind: 'skipped' } | { kind: 'unsupported', raw: string }}
 */
export function resolveLanguageAnswer(answer, extraLanguages = []) {
  const custom = typeof answer?.custom === 'string' ? answer.custom.trim() : ''
  const selected = Array.isArray(answer?.selected)
    ? answer.selected.filter((value) => typeof value === 'string' && value.trim() !== '')
    : []
  const extra = new Map()
  for (const language of extraLanguages) {
    if (!language || typeof language.id !== 'string' || typeof language.displayName !== 'string') continue
    extra.set(compact(language.id), language.id)
    extra.set(compact(language.displayName), language.id)
  }

  for (const candidate of [custom, ...selected]) {
    const languageId = matchLanguage(candidate) ?? extra.get(compact(candidate))
    if (languageId !== undefined) return { kind: 'language', languageId }
  }

  const raw = custom || selected.join(', ')
  if (raw.trim() === '') return { kind: 'skipped' }
  return { kind: 'unsupported', raw }
}

/**
 * Build the single-choice question shown by the language picker.
 * @param {ReadonlyArray<{ label: string, description?: string }>} [extraOptions] custom language choices appended after the built-ins
 */
export function buildLanguageQuestion(extraOptions = []) {
  return {
    id: LANGUAGE_QUESTION_ID,
    header: '选择编程语言',
    question: '这个会话要使用哪种编程语言？',
    detail: '所选运行时会下载到插件的固定环境文件夹，并在同一会话及之后的会话中复用。请选择一种受支持的语言，也可以直接输入其他语言名称查看是否支持；需要其它语言时，可以在“语言环境”页面添加自定义语言。',
    options: [
      ...LANGUAGES.map((language) => ({
        label: language.optionLabel,
        description: language.optionDescription,
      })),
      ...extraOptions,
    ],
    multiSelect: false,
  }
}

/** A compact list for denial messages and tool descriptions. */
export const SUPPORTED_LANGUAGE_LIST = LANGUAGES.map((language) => language.optionLabel).join(', ')
