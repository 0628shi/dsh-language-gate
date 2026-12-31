/**
 * The user-facing language choices and answer normalization.
 *
 * Only languages with a tested, self-contained Windows x64 downloader are
 * offered. Users may still type a custom answer; the caller reports that
 * choice as unsupported instead of silently substituting a different language.
 */

export const LANGUAGE_QUESTION_ID = 'programming_language'

/** Short, user-facing tradeoffs shown beside every language choice. */
export const LANGUAGE_TRADEOFFS = Object.freeze({
  python: Object.freeze({
    pros: '语法直观、生态广，适合脚本、数据和 AI',
    cons: '执行较慢，打包分发和环境隔离需要额外处理',
  }),
  node: Object.freeze({
    pros: 'JavaScript/TypeScript 全栈，异步 I/O 和包生态强',
    cons: 'CPU 密集任务较弱，大型项目的依赖与类型管理成本较高',
  }),
  java: Object.freeze({
    pros: '跨平台、类型严谨，企业级框架和后端生态成熟',
    cons: '语法较冗长，JVM 内存占用高、启动较慢',
  }),
  go: Object.freeze({
    pros: '编译快、单文件部署、并发模型简单，适合服务和命令行工具',
    cons: '语言特性精简，GUI 和数据处理生态相对较弱',
  }),
  rust: Object.freeze({
    pros: '内存安全、性能接近 C/C++，编译器检查严格，适合系统编程和命令行工具',
    cons: '学习曲线较陡、编译时间偏长，GUI 和数据科学生态相对较小',
  }),
  cpp: Object.freeze({
    pros: '原生编译、性能高，可直接控制系统接口和内存，游戏与桌面生态成熟',
    cons: '手动管理内存风险高，编译配置和跨平台构建复杂，开发效率较低',
  }),
  dotnet: Object.freeze({
    pros: '类型安全、性能好，工具链成熟，Windows 集成强',
    cons: '安装体积较大，跨平台和部分开源生态不如 JS/JVM',
  }),
})

function tradeoffText(languageId) {
  const tradeoff = LANGUAGE_TRADEOFFS[languageId]
  return `优点：${tradeoff.pros}；缺点：${tradeoff.cons}。`
}

export const LANGUAGES = Object.freeze([
  Object.freeze({
    id: 'python',
    displayName: 'Python',
    optionLabel: 'Python',
    optionDescription: `Python 3.15.3，内置 pip。${tradeoffText('python')}`,
    aliases: Object.freeze(['python', 'python3', 'py', 'cpython']),
  }),
  Object.freeze({
    id: 'node',
    displayName: 'Node.js',
    optionLabel: 'Node.js（JavaScript / TypeScript）',
    optionDescription: `最新 Node.js LTS，内置 npm。${tradeoffText('node')}`,
    aliases: Object.freeze(['node', 'nodejs', 'javascript', 'js', 'typescript', 'ts']),
  }),
  Object.freeze({
    id: 'java',
    displayName: 'Java',
    optionLabel: 'Java',
    optionDescription: `Microsoft Build of OpenJDK 25 LTS，内含 java 和 javac。${tradeoffText('java')}`,
    aliases: Object.freeze(['java', 'jdk', 'openjdk']),
  }),
  Object.freeze({
    id: 'go',
    displayName: 'Go',
    optionLabel: 'Go',
    optionDescription: `最新稳定版 Go 工具链，缓存放在固定环境目录。${tradeoffText('go')}`,
    aliases: Object.freeze(['go', 'golang']),
  }),
  Object.freeze({
    id: 'dotnet',
    displayName: '.NET',
    optionLabel: '.NET（C#）',
    optionDescription: `最新 .NET LTS SDK，支持 C#、F# 和 Visual Basic。${tradeoffText('dotnet')}`,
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
 * Best-effort language family of a user-added environment, used to show the
 * same pros/cons on a custom choice as on the corresponding built-in choice.
 * @param {...unknown} values display name, executable name, etc.
 * @returns {'python' | 'node' | 'java' | 'go' | 'dotnet' | 'rust' | 'cpp' | undefined}
 */
export function detectLanguageFamily(...values) {
  const text = values.filter((value) => typeof value === 'string').join(' ').toLowerCase()
  if (text === '') return undefined
  if (/python/.test(text)) return 'python'
  if (/node(?:\.js)?|javascript|typescript/.test(text)) return 'node'
  if (/dotnet|\.net|c#|csharp/.test(text)) return 'dotnet'
  if (/\bjava\b/.test(text)) return 'java'
  if (/\bgo(?:lang)?\b/.test(text)) return 'go'
  if (/\brustc?\b|\bcargo\b/.test(text)) return 'rust'
  if (/c\+\+|cpp\b|cxx|clang\+\+|g\+\+|msvc|cl\.exe/.test(text)) return 'cpp'
  return undefined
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
    detail: '每个选项都列出优点和缺点。内置运行时会下载到插件的固定环境文件夹，自定义语言会直接使用本机已安装的可执行文件，并在同一会话及之后的会话中复用。请选择一种语言，也可以直接输入其他语言名称；需要其它语言时，可以在“语言环境”页面添加自定义语言。',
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
