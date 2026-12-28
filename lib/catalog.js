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
    optionDescription: 'Python 3.15.3 (64-bit, includes pip); installed into its own versioned folder.',
    aliases: Object.freeze(['python', 'python3', 'py', 'cpython']),
  }),
  Object.freeze({
    id: 'node',
    displayName: 'Node.js',
    optionLabel: 'Node.js (JavaScript / TypeScript)',
    optionDescription: 'Latest Node.js LTS with npm; used for JavaScript and TypeScript projects.',
    aliases: Object.freeze(['node', 'nodejs', 'javascript', 'js', 'typescript', 'ts']),
  }),
  Object.freeze({
    id: 'java',
    displayName: 'Java',
    optionLabel: 'Java',
    optionDescription: 'Microsoft Build of OpenJDK 25 LTS, including java and javac.',
    aliases: Object.freeze(['java', 'jdk', 'openjdk']),
  }),
  Object.freeze({
    id: 'go',
    displayName: 'Go',
    optionLabel: 'Go',
    optionDescription: 'Latest stable Go toolchain; the workspace and module caches stay in the environment folder.',
    aliases: Object.freeze(['go', 'golang']),
  }),
  Object.freeze({
    id: 'dotnet',
    displayName: '.NET',
    optionLabel: '.NET (C#)',
    optionDescription: 'Latest .NET LTS SDK for C#, F#, and Visual Basic.',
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
 * @returns {{ kind: 'language', languageId: string } | { kind: 'skipped' } | { kind: 'unsupported', raw: string }}
 */
export function resolveLanguageAnswer(answer) {
  const custom = typeof answer?.custom === 'string' ? answer.custom.trim() : ''
  const selected = Array.isArray(answer?.selected)
    ? answer.selected.filter((value) => typeof value === 'string' && value.trim() !== '')
    : []

  for (const candidate of [custom, ...selected]) {
    const languageId = matchLanguage(candidate)
    if (languageId !== undefined) return { kind: 'language', languageId }
  }

  const raw = custom || selected.join(', ')
  if (raw.trim() === '') return { kind: 'skipped' }
  return { kind: 'unsupported', raw }
}

/** Build the single-choice question shown by the language picker. */
export function buildLanguageQuestion() {
  return {
    id: LANGUAGE_QUESTION_ID,
    header: 'Programming language',
    question: 'Which programming language should this session use?',
    detail: 'The selected runtime is downloaded into the plugin\'s fixed environment folder and reused later. Choose one of the supported languages, or type another name to see whether it is supported.',
    options: LANGUAGES.map((language) => ({
      label: language.optionLabel,
      description: language.optionDescription,
    })),
    multiSelect: false,
  }
}

/** A compact list for denial messages and tool descriptions. */
export const SUPPORTED_LANGUAGE_LIST = LANGUAGES.map((language) => language.optionLabel).join(', ')
