import assert from 'node:assert/strict'
import test from 'node:test'
import {
  LANGUAGES,
  SUPPORTED_LANGUAGE_LIST,
  buildLanguageQuestion,
  detectLanguageFamily,
  matchLanguage,
  resolveLanguageAnswer,
} from '../lib/catalog.js'

test('offers exactly the five tested languages', () => {
  assert.deepEqual(LANGUAGES.map((language) => language.id), ['python', 'node', 'java', 'go', 'dotnet'])
  assert.match(SUPPORTED_LANGUAGE_LIST, /Python.*Node\.js.*Java.*Go.*\.NET/)
  for (const language of LANGUAGES) {
    assert.ok(language.optionDescription.length > 20)
    assert.match(language.optionDescription, /优点：/)
    assert.match(language.optionDescription, /缺点：/)
    assert.equal(matchLanguage(language.optionLabel), language.id)
    assert.equal(matchLanguage(language.displayName), language.id)
  }
})

test('detects the language family of local custom choices for their tradeoffs', () => {
  assert.equal(detectLanguageFamily('本地 Python', 'python'), 'python')
  assert.equal(detectLanguageFamily('本地 Node.js', 'node'), 'node')
  assert.equal(detectLanguageFamily('JavaScript', 'node'), 'node')
  assert.equal(detectLanguageFamily('本地 Java', 'java'), 'java')
  assert.equal(detectLanguageFamily('本地 .NET 运行时', 'dotnet'), 'dotnet')
  assert.equal(detectLanguageFamily('Golang', 'go'), 'go')
  assert.equal(detectLanguageFamily('Rust', 'cargo'), 'rust')
  assert.equal(detectLanguageFamily('Rust', 'rustc'), 'rust')
  assert.equal(detectLanguageFamily('C++', 'g++'), 'cpp')
  assert.equal(detectLanguageFamily('cpp', 'clang++'), 'cpp')
  assert.equal(detectLanguageFamily('Zig', 'zig'), undefined)
})

test('normalizes common aliases and labels', () => {
  const cases = new Map([
    ['python3', 'python'],
    ['CPython', 'python'],
    ['JavaScript', 'node'],
    ['TypeScript', 'node'],
    ['node.js', 'node'],
    ['NODEJS', 'node'],
    ['Golang', 'go'],
    ['JDK', 'java'],
    ['OpenJDK', 'java'],
    ['.NET (C#)', 'dotnet'],
    ['c#', 'dotnet'],
    ['C Sharp', 'dotnet'],
    ['ASP.NET', 'dotnet'],
  ])
  for (const [input, expected] of cases) assert.equal(matchLanguage(input), expected, input)
  assert.equal(matchLanguage('Rust'), undefined)
  assert.equal(matchLanguage('C++'), undefined)
  assert.equal(matchLanguage(''), undefined)
  assert.equal(matchLanguage(undefined), undefined)
})

test('structured answers prefer a usable custom answer, then a selected label', () => {
  assert.deepEqual(resolveLanguageAnswer({ selected: ['.NET (C#)'] }), { kind: 'language', languageId: 'dotnet' })
  assert.deepEqual(resolveLanguageAnswer({ selected: ['Python'], custom: 'JavaScript' }), { kind: 'language', languageId: 'node' })
  assert.deepEqual(resolveLanguageAnswer({ selected: ['Python'], custom: 'prefer 3.12 please' }), { kind: 'language', languageId: 'python' })
  assert.deepEqual(resolveLanguageAnswer({ selected: [], custom: 'Rust' }), { kind: 'unsupported', raw: 'Rust' })
  assert.deepEqual(resolveLanguageAnswer({ selected: [], custom: '' }), { kind: 'skipped' })
  assert.deepEqual(resolveLanguageAnswer(undefined), { kind: 'skipped' })
})

test('question is single-select and exposes one option per supported language', () => {
  const question = buildLanguageQuestion()
  assert.equal(question.id, 'programming_language')
  assert.equal(question.multiSelect, false)
  assert.equal(question.options.length, 5)
  assert.deepEqual(question.options.map((option) => option.label), LANGUAGES.map((language) => language.optionLabel))
  assert.match(question.detail, /固定环境文件夹/)
  assert.match(question.question, /哪种编程语言/)
})
