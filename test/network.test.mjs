/**
 * Opt-in end-to-end checks. These tests use real official endpoints, download
 * real runtimes into a temporary environment directory, and execute each
 * runtime's version command. Run with `npm run test:network`.
 *
 * Limit languages with DSH_LANGUAGE_NETWORK_LANGS=node,python.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { formatRuntimeResult } from '../lib/format.js'
import { RuntimeInstaller, readRuntimeMarker } from '../lib/installer.js'
import { PROVIDERS } from '../lib/providers.js'
import { makeTempDir, removeTempDir } from './helpers.mjs'

const allLanguages = ['node', 'python', 'java', 'go', 'dotnet']
const selected = (process.env.DSH_LANGUAGE_NETWORK_LANGS || allLanguages.join(','))
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
if (selected.length === 0) throw new Error('DSH_LANGUAGE_NETWORK_LANGS selected no languages')
for (const language of selected) {
  if (!allLanguages.includes(language)) throw new Error(`Unknown DSH_LANGUAGE_NETWORK_LANGS entry: ${language}`)
}

function run(executable, args, env) {
  const result = spawnSync(executable, args, {
    encoding: 'utf8',
    env,
    windowsHide: true,
    timeout: 120_000,
    shell: /\.(?:cmd|bat)$/i.test(executable),
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${executable} ${args.join(' ')} exited with ${result.status}: ${result.stderr || result.stdout}`)
  return `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()
}

function runtimeEnvironment(result) {
  const env = { ...process.env }
  for (const entry of result.env) env[entry.name] = entry.value
  const pathKey = process.platform === 'win32'
    ? Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'Path'
    : 'PATH'
  env[pathKey] = [...result.pathEntries, env[pathKey] ?? ''].join(process.platform === 'win32' ? ';' : ':')
  return env
}

for (const language of selected) {
  test(`resolves official metadata for ${language}`, async () => {
    const source = await PROVIDERS[language].resolveSource({ fetchImpl: fetch, platform: 'win32', arch: 'x64' })
    assert.match(source.url, /^https:\/\//)
    assert.ok(source.version.length > 0)
    assert.ok(source.algorithm === 'sha256' || source.algorithm === 'sha512')
    const expectedLength = source.algorithm === 'sha256' ? 64 : 128
    assert.equal(source.digest.length, expectedLength)
    console.log(`${language}: official version ${source.version}; ${source.url}`)
  })
}

for (const language of selected) {
  test(`downloads, checks, extracts, and executes ${language}`, { timeout: 45 * 60 * 1000 }, async () => {
    const envDir = makeTempDir(`dsh-language-${language}-`)
    try {
      const installer = new RuntimeInstaller({ envDir, platform: 'win32', arch: 'x64' })
      const installed = await installer.ensure(language)
      assert.equal(installed.reused, false)
      assert.equal(installed.runtimeDir.startsWith(`${envDir}\\`) || installed.runtimeDir.startsWith(`${envDir}/`), true)
      assert.equal(readRuntimeMarker(installed.runtimeDir)?.language, language)

      const result = formatRuntimeResult(installed.marker, { reused: false })
      const env = runtimeEnvironment(result)
      const executable = (name) => {
        const found = result.executables.find((entry) => entry.name === name)
        assert.ok(found, `missing executable ${name} in ${JSON.stringify(result.executables)}`)
        assert.equal(existsSync(found.path), true)
        return found.path
      }

      if (language === 'node') {
        assert.equal(run(executable('node'), ['--version'], env), `v${result.version}`)
        assert.match(run(executable('npm'), ['--version'], env), /^\d+\.\d+\.\d+/)
      } else if (language === 'python') {
        assert.match(run(executable('python'), ['--version'], env), /Python 3\.15\.3/)
        assert.match(run(executable('python'), ['-m', 'pip', '--version'], env), /^pip \d+\.\d+/)
      } else if (language === 'java') {
        assert.match(run(executable('java'), ['-version'], env), /(?:openjdk|java) version/i)
        assert.match(run(executable('javac'), ['-version'], env), /javac /i)
      } else if (language === 'go') {
        assert.match(run(executable('go'), ['version'], env), new RegExp(`go version go${result.version.replace(/\./g, '\\.')} `))
      } else if (language === 'dotnet') {
        assert.equal(run(executable('dotnet'), ['--version'], env), result.version)
      }

      const reused = await installer.ensure(language)
      assert.equal(reused.reused, true)
      assert.equal(reused.runtimeDir, installed.runtimeDir)
      console.log(`${language} ${result.version}: installed at ${installed.runtimeDir} and version command passed`)
    } finally {
      removeTempDir(envDir)
    }
  })
}
