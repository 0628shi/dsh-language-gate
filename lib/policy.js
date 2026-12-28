/**
 * Decide which ordinary tool calls count as "starting to write a program".
 *
 * The prompt rule is the primary mechanism. This heuristic is the hard
 * backstop for the common filesystem and shell tools: source/project files,
 * shell invocations of language/build tools, and shell writes to source files.
 * Unknown tools are left to the prompt rule rather than blocked broadly.
 */

export const PREPARE_LANGUAGE_TOOL_NAME = 'prepare_language'

export const CODE_EXTENSIONS = new Set([
  'py', 'pyw', 'pyi', 'pyx', 'ipynb',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx',
  'java', 'kt', 'kts', 'scala', 'groovy', 'gradle',
  'go', 'rs', 'zig', 'nim', 'jl', 'd', 'v',
  'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'hxx',
  'cs', 'fs', 'fsx', 'vb', 'csproj', 'fsproj', 'vbproj', 'sln', 'vcxproj',
  'rb', 'php', 'swift', 'm', 'mm', 'dart', 'lua', 'r', 'pl', 'pm',
  'ex', 'exs', 'erl', 'hrl', 'hs', 'lhs', 'clj', 'cljs', 'cljc',
  'sql', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd', 'vbs',
  'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'astro',
  'sol', 'asm', 's', 'f', 'f90', 'f95', 'for', 'cob', 'cbl', 'vhd', 'vhdl', 'ino', 'pde',
  'proto', 'thrift', 'wit', 'wasm', 'sbt', 'pbxproj', 'gd',
])

export const CODE_FILENAMES = new Set([
  'package.json', 'package-lock.json', 'tsconfig.json', 'jsconfig.json', 'deno.json', 'deno.jsonc',
  'composer.json', 'bower.json', 'makefile', 'gnumakefile', 'cmakelists.txt', 'meson.build',
  'build', 'build.bazel', 'workspace', 'module.bazel',
  'dockerfile', 'containerfile', 'compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml',
  'pyproject.toml', 'poetry.lock', 'requirements.txt', 'pipfile', 'setup.cfg',
  'cargo.toml', 'cargo.lock', 'rust-toolchain.toml',
  'go.mod', 'go.sum', 'go.work', 'go.work.sum',
  'gemfile', 'gemfile.lock', 'rakefile', 'podfile',
  'pom.xml', 'gradle.properties', 'settings.gradle', 'settings.gradle.kts',
  'build.gradle', 'build.gradle.kts', 'gradlew', 'mvnw',
  'rebar.config', 'stack.yaml', 'cabal.project', '.bashrc', '.zshrc', '.profile',
])

export const FILE_EDIT_TOOL_NAMES = new Set([
  'write', 'edit', 'apply_patch', 'multi_edit',
  'write_file', 'edit_file', 'create_file', 'delete_file', 'move_file',
  'str_replace_editor', 'str_replace_based_edit_tool', 'notebook_edit',
  'file_write', 'file_edit', 'replace_in_file',
])

export const SHELL_TOOL_NAMES = new Set([
  'pwsh', 'bash', 'shell', 'execute', 'exec', 'run_code', 'cua_run_code',
  'terminal', 'terminal_create', 'terminal_send', 'terminal_run',
  'bash_persistent', 'pwsh_persistent',
])

const PROGRAM_NAMES = [
  'python3?', 'py', 'pip3?', 'uv', 'poetry', 'pdm', 'hatch', 'conda', 'mamba',
  'node', 'npm', 'npx', 'pnpm', 'yarn', 'bun', 'deno', 'tsc', 'vite', 'webpack',
  'eslint', 'prettier', 'jest', 'vitest', 'pytest',
  'java', 'javac', 'kotlinc', 'mvn', 'mvnw', 'gradle', 'gradlew',
  'go', 'gofmt', 'cargo', 'rustc', 'dotnet',
  'gcc', 'g\\+\\+', 'clang', 'clang\\+\\+', 'make', 'cmake', 'ninja', 'zig',
  'ruby', 'php', 'perl', 'swiftc', 'ghc',
].join('|')

// A program or build tool at the beginning of a shell command segment. Path
// prefixes such as ./gradlew or C:\Python\python.exe are accepted.
const PROGRAM_INVOCATION_RE = new RegExp(
  `(?:^|[\\r\\n;|&(])\\s*(?:&\\s*)?(?:(?:[A-Za-z]:)?[^\\s;|&"']*[\\\\/])?(?:${PROGRAM_NAMES})(?:\\.exe|\\.cmd|\\.bat)?(?=\\s|$|[;|&)])`,
  'i',
)

const SHELL_WRITE_COMMAND_RE = /(?:^|[\r\n;|&(])\s*(?:&\s*)?(?:Set-Content|Add-Content|Out-File|Clear-Content|New-Item|Copy-Item|Move-Item|Rename-Item|Remove-Item|tee|touch|mkdir|md|apply_patch)\b/i
const SHELL_REDIRECT_RE = /(?:^|[^0-9&])>{1,2}(?![&])/
const CODE_API_WRITE_RE = /\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|copyFile(?:Sync)?|rename(?:Sync)?|rm(?:Sync)?|unlink(?:Sync)?|mkdir(?:Sync)?)\b/
const CODE_API_EXEC_RE = /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync)\s*\(\s*['"`](?:[^'"`]*[\\/])?(?:python3?|py|node|npm|npx|java|javac|mvn|gradle|go|cargo|dotnet)(?:\.exe|\.cmd)?['"`]/i

const CODE_EXTENSION_ALT = [...CODE_EXTENSIONS].sort((a, b) => b.length - a.length).join('|')
const CODE_EXTENSION_MENTION_RE = new RegExp(`\\.(?:${CODE_EXTENSION_ALT})(?=$|[\\s;|&"'()<>])`, 'i')

function cleanPath(value) {
  return String(value).trim().replace(/^['"`]|['"`]$/g, '').replace(/\\/g, '/')
}

/** Whether a filename/path names source code or a project build file. */
export function isCodePath(value) {
  if (typeof value !== 'string' || value.trim() === '') return false
  const normalized = cleanPath(value)
  const base = normalized.split('/').pop()?.toLowerCase() ?? ''
  if (base === '') return false
  if (CODE_FILENAMES.has(base)) return true
  const dot = base.lastIndexOf('.')
  if (dot < 0) return false
  return CODE_EXTENSIONS.has(base.slice(dot + 1))
}

/** Extract target paths from the special apply_patch grammar (and unified diffs). */
export function extractPatchPaths(patch) {
  if (typeof patch !== 'string') return []
  const paths = []
  const special = /^\*\*\* (?:Add File|Update File|Delete File|Move to):\s*(.+?)\s*$/gm
  for (const match of patch.matchAll(special)) paths.push(match[1])
  if (paths.length === 0) {
    const unified = /^(?:\+\+\+|---)\s+(?:[ab]\/)?([^\t\n]+?)(?:\t.*)?$/gm
    for (const match of patch.matchAll(unified)) {
      if (match[1] !== '/dev/null') paths.push(match[1].trim())
    }
  }
  return paths
}

function collectPathValues(value, output, key = '', depth = 0) {
  if (depth > 8 || value === null || value === undefined) return
  if (typeof value === 'string') {
    if (/^(?:file_?path|filePath|path|target_?file|targetFile|target|filename|file)$/i.test(key)) output.push(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPathValues(item, output, key, depth + 1)
    return
  }
  if (typeof value === 'object') {
    for (const [childKey, child] of Object.entries(value)) collectPathValues(child, output, childKey, depth + 1)
  }
}

/** Text arguments a shell-like tool would execute. */
export function shellCommandText(args) {
  if (typeof args === 'string') return args
  if (!args || typeof args !== 'object') return ''
  const keys = ['command', 'cmd', 'script', 'code', 'input']
  const parts = []
  for (const key of keys) {
    const value = args[key]
    if (typeof value === 'string') parts.push(value)
  }
  if (parts.length > 0) return parts.join('\n')
  try {
    return JSON.stringify(args)
  } catch {
    return ''
  }
}

/** Whether shell/code arguments show a program/build invocation or a source-file write. */
export function isShellCodeWork(args) {
  const text = shellCommandText(args)
  if (text.trim() === '') return false
  if (PROGRAM_INVOCATION_RE.test(text)) return true
  if (CODE_API_EXEC_RE.test(text)) return true
  const writes = SHELL_WRITE_COMMAND_RE.test(text)
    || SHELL_REDIRECT_RE.test(text)
    || CODE_API_WRITE_RE.test(text)
  return writes && CODE_EXTENSION_MENTION_RE.test(text)
}

/**
 * Decide whether a tool execution must wait for a language choice.
 * @param {{ name?: string, arguments?: unknown }} exec
 */
export function shouldGateToolCall(exec) {
  const name = typeof exec?.name === 'string' ? exec.name : ''
  if (name === '') return false
  if (name === PREPARE_LANGUAGE_TOOL_NAME) return false
  const args = exec.arguments

  if (FILE_EDIT_TOOL_NAMES.has(name)) {
    if (name === 'apply_patch' && typeof args?.input === 'string') {
      const paths = extractPatchPaths(args.input)
      // If the patch grammar cannot be read, fail closed: this is a write tool.
      return paths.length === 0 ? true : paths.some((path) => isCodePath(path))
    }
    const paths = []
    collectPathValues(args, paths)
    if (paths.length === 0) return true
    return paths.some((path) => isCodePath(path))
  }

  if (SHELL_TOOL_NAMES.has(name) || name.endsWith('_shell')) {
    return isShellCodeWork(args)
  }
  return false
}
