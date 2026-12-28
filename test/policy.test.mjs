import assert from 'node:assert/strict'
import test from 'node:test'
import {
  extractPatchPaths,
  isCodePath,
  isShellCodeWork,
  shouldGateToolCall,
} from '../lib/policy.js'

test('recognizes source and project files without treating ordinary documents as code', () => {
  for (const path of ['main.py', 'src/App.tsx', 'pkg\\main.go', 'Game.java', 'Program.cs', 'lib.js', 'style.css', 'index.html', 'Cargo.toml', 'package.json', 'go.mod', 'Makefile', 'Dockerfile', '.bashrc']) {
    assert.equal(isCodePath(path), true, path)
  }
  for (const path of ['README.md', 'notes.txt', 'data.csv', 'image.png', 'docs/guide.md', 'config.yaml', 'archive.zip']) {
    assert.equal(isCodePath(path), false, path)
  }
  assert.equal(isCodePath(''), false)
  assert.equal(isCodePath(null), false)
})

test('extracts apply_patch targets, including moves', () => {
  const patch = [
    '*** Begin Patch',
    '*** Update File: src/main.py',
    '@@',
    '-print(1)',
    '+print(2)',
    '*** Add File: README.md',
    '+hello',
    '*** Move to: lib/helpers.js',
    '*** End Patch',
  ].join('\n')
  assert.deepEqual(extractPatchPaths(patch), ['src/main.py', 'README.md', 'lib/helpers.js'])
  assert.deepEqual(extractPatchPaths('--- a/main.go\n+++ b/main.go\n@@'), ['main.go', 'main.go'])
  assert.deepEqual(extractPatchPaths(''), [])
})

test('gates filesystem writes only when the target is code or a project file', () => {
  const call = (name, args) => shouldGateToolCall({ name, arguments: args })
  assert.equal(call('write', { file_path: 'README.md', content: 'docs' }), false)
  assert.equal(call('write', { file_path: 'src/main.py', content: 'print(1)' }), true)
  assert.equal(call('write', { file_path: 'package.json', content: '{}' }), true)
  assert.equal(call('edit', { file_path: 'notes.txt' }), false)
  assert.equal(call('edit', { file_path: 'lib/app.ts' }), true)
  assert.equal(call('write_file', { path: 'src/lib.rs' }), true)
  // If a write tool gives no recognizable path, fail closed.
  assert.equal(call('write', { content: 'print(1)' }), true)
  assert.equal(call('apply_patch', { input: '*** Begin Patch\n*** Update File: README.md\n*** End Patch' }), false)
  assert.equal(call('apply_patch', { input: '*** Begin Patch\n*** Add File: main.py\n+x=1\n*** End Patch' }), true)
  assert.equal(call('apply_patch', { input: '*** Begin Patch\n*** Update File: README.md\n*** Add File: src/app.cs\n*** End Patch' }), true)
  assert.equal(call('apply_patch', { input: 'unreadable patch' }), true)
})

test('allows read-only tools and lets prepare_language through', () => {
  for (const name of ['read', 'glob', 'grep', 'web_search', 'web_fetch', 'load_workspace_dependencies', 'todo_write', 'ask_user_question', 'prepare_language']) {
    assert.equal(shouldGateToolCall({ name, arguments: { file_path: 'main.py' } }), false, name)
  }
})

test('classifies shell commands without blocking ordinary read-only commands', () => {
  const gate = (command) => isShellCodeWork({ command })
  assert.equal(gate('Get-ChildItem -Force'), false)
  assert.equal(gate('git status'), false)
  assert.equal(gate('Get-Content src/main.py'), false)
  assert.equal(gate('Select-String -Pattern "x" src/main.py'), false)
  assert.equal(gate('Set-Content notes.md "hello"'), false)
  assert.equal(gate('Copy-Item a.txt b.txt'), false)
  assert.equal(gate(''), false)

  assert.equal(gate('python -m venv .venv'), true)
  assert.equal(gate('python3 -m pip install requests'), true)
  assert.equal(gate('pip install requests'), true)
  assert.equal(gate('node --version'), true)
  assert.equal(gate('npm install'), true)
  assert.equal(gate('npx create-vite app'), true)
  assert.equal(gate('java -version'), true)
  assert.equal(gate('javac Main.java'), true)
  assert.equal(gate('./gradlew.bat assembleDebug'), true)
  assert.equal(gate('go run .'), true)
  assert.equal(gate('cargo test'), true)
  assert.equal(gate('dotnet build'), true)
  assert.equal(gate('C:\\Python\\python.exe script.py'), true)
  assert.equal(gate('Set-Content src/main.py "print(1)"'), true)
  assert.equal(gate('Set-Content app.ts "const x = 1"'), true)
  assert.equal(gate('echo "print(1)" > src/main.py'), true)
  assert.equal(gate('cd app; npm test'), true)
  assert.equal(gate('Write-Output ok | python -'), true)
  assert.equal(gate('New-Item -ItemType Directory src'), false)
  assert.equal(gate('git log --oneline -5'), false)
})

test('handles hosted code tools by inspecting their code and command arguments', () => {
  assert.equal(shouldGateToolCall({ name: 'pwsh', arguments: { command: 'Get-ChildItem' } }), false)
  assert.equal(shouldGateToolCall({ name: 'pwsh', arguments: { command: 'npm run build' } }), true)
  assert.equal(shouldGateToolCall({ name: 'cua_run_code', arguments: { code: 'const fs = await import("node:fs"); console.log(fs.readFileSync("main.py", "utf8"))' } }), false)
  assert.equal(shouldGateToolCall({ name: 'cua_run_code', arguments: { code: 'const fs = await import("node:fs"); fs.writeFileSync("main.py", "print(1)")' } }), true)
  assert.equal(shouldGateToolCall({ name: 'run_code', arguments: { code: 'await tools.write({ file_path: "main.js", content: "x" })' } }), false)
  assert.equal(shouldGateToolCall({ name: 'run_code', arguments: { code: 'await tools.pwsh({ command: "python -m pytest" })' } }), false)
  assert.equal(shouldGateToolCall({ name: 'custom_tool', arguments: { command: 'npm test' } }), false)
})
