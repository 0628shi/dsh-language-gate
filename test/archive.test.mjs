import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  defaultTarCommand,
  extractRuntimeArchive,
  locateRuntimeRoot,
  resolveInside,
  verifyExecutables,
} from '../lib/archive.js'
import { makeTempDir, removeTempDir, zipDirectory } from './helpers.mjs'

function archiveAndExtract(root) {
  const base = makeTempDir()
  try {
    const sourceDir = join(base, 'src', 'wrapper')
    mkdirSync(join(sourceDir, 'bin'), { recursive: true })
    writeFileSync(join(sourceDir, 'bin', 'tool.exe'), 'fake')
    writeFileSync(join(sourceDir, 'data.txt'), 'data')
    const archivePath = join(base, 'fixture.zip')
    zipDirectory(sourceDir, archivePath)
    const destination = join(base, 'out')
    mkdirSync(destination, { recursive: true })
    return { base, archivePath, destination }
  } catch (error) {
    removeTempDir(base)
    throw error
  }
}

test('extracts a ZIP and finds a single wrapper directory', async () => {
  const fixture = archiveAndExtract()
  try {
    await extractRuntimeArchive({ archivePath: fixture.archivePath, destination: fixture.destination })
    const root = await locateRuntimeRoot(fixture.destination, 'bin/tool.exe')
    assert.equal(root, join(fixture.destination, 'wrapper'))
    assert.equal(existsSync(join(root, 'bin', 'tool.exe')), true)
    await verifyExecutables(root, [{ name: 'tool', relativePath: 'bin/tool.exe' }])
  } finally {
    removeTempDir(fixture.base)
  }
})

test('finds an executable at the archive root', async () => {
  const base = makeTempDir()
  try {
    mkdirSync(join(base, 'src', 'flat'), { recursive: true })
    writeFileSync(join(base, 'src', 'flat', 'tool.exe'), 'fake')
    const archivePath = join(base, 'flat.zip')
    zipDirectory(join(base, 'src', 'flat'), archivePath)
    const destination = join(base, 'out')
    mkdirSync(destination)
    await extractRuntimeArchive({ archivePath, destination })
    // zipDirectory wraps in its basename, so "flat" is the single wrapper here.
    // Moving the file up exercises the no-wrapper branch.
    const flatRoot = await locateRuntimeRoot(join(destination, 'flat'), 'tool.exe')
    assert.equal(flatRoot, join(destination, 'flat'))
  } finally {
    removeTempDir(base)
  }
})

test('locateRuntimeRoot reports a missing executable and ambiguous roots', async () => {
  const base = makeTempDir()
  try {
    assert.throws(
      () => resolveInside(base, '../outside'),
      (error) => error.code === 'INVALID_ARCHIVE',
    )
    await assert.rejects(
      locateRuntimeRoot(base, 'main.exe'),
      (error) => error.code === 'INVALID_ARCHIVE' && /did not contain main\.exe/.test(error.message),
    )
    mkdirSync(join(base, 'one', 'bin'), { recursive: true })
    mkdirSync(join(base, 'two', 'bin'), { recursive: true })
    writeFileSync(join(base, 'one', 'bin', 'main.exe'), 'fake')
    writeFileSync(join(base, 'two', 'bin', 'main.exe'), 'fake')
    await assert.rejects(
      locateRuntimeRoot(base, 'bin/main.exe'),
      (error) => error.code === 'INVALID_ARCHIVE' && /more than one directory/.test(error.message),
    )
    await assert.rejects(
      verifyExecutables(join(base, 'one'), [
        { name: 'main', relativePath: 'bin/main.exe' },
        { name: 'missing', relativePath: 'bin/missing.exe' },
      ]),
      (error) => error.code === 'INVALID_ARCHIVE' && /bin\/missing\.exe/.test(error.message),
    )
  } finally {
    removeTempDir(base)
  }
})

test('extractRuntimeArchive reports a non-zero tar exit', async () => {
  const base = makeTempDir()
  try {
    const destination = join(base, 'out')
    mkdirSync(destination)
    writeFileSync(join(base, 'not-a-valid-archive.zip'), 'this is not an archive')
    await assert.rejects(
      extractRuntimeArchive({ archivePath: join(base, 'not-a-valid-archive.zip'), destination }),
      (error) => error.code === 'EXTRACTION_FAILED',
    )
  } finally {
    removeTempDir(base)
  }
})

test('uses tar.exe on Windows and tar elsewhere', () => {
  assert.equal(defaultTarCommand('win32'), 'tar.exe')
  assert.equal(defaultTarCommand('linux'), 'tar')
  assert.equal(spawnSync('tar.exe', ['--version'], { encoding: 'utf8' }).status, 0)
})
