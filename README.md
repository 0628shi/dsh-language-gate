# 语言环境门禁（dsh-language-gate）

GitHub 仓库：<https://github.com/0628shi/dsh-language-gate>

本机工作区目录：`D:/DSH_Tools/dsh-language-gate`

一个 DeepSeek Harness 插件：**在开始写程序之前，先让用户选择编程语言；然后把所选语言的运行时下载并保存到一个固定的环境文件夹。**

它由三部分组成：

1. **提示词规则**：要求模型在写源码、改项目文件、运行语言或构建命令前调用 `prepare_language`；即使用户在请求里已经提到语言，也要让用户确认或更换。
2. **`prepare_language` 工具**：向用户显示 Python、Node.js、Java、Go、.NET（C#）选项；下载、校验并解压所选运行时到固定目录，返回可执行文件、PATH 和环境变量。
3. **写代码前的自动门禁**：如果模型没有调用工具就尝试写源码或运行语言/构建命令，`tools/pre-execute` 会直接弹出同一个语言选择。安装完成后本次调用被拦截并附上运行时路径，模型随后使用受管运行时重试。

本插件只有 Host 部分，没有额外页面。插件行和工具由 DSH 的插件机制加载。

## 固定环境文件夹

本机安装的 `cordis.patch.yml` 把 `envDir` 设为：

```text
D:/DSH_Tools/language-runtimes
```

它只在这里配置一次，之后不随会话或工作目录变化。所有运行时、缓存和会话选择状态都保存在这个目录下：

```text
<envDir>/
  python/<version>/             Python 运行时
  node/<version>/               Node.js + npm
  java/<version>/               Microsoft Build of OpenJDK
  go/<version>/                 Go
  dotnet/<version>/             .NET SDK
  .downloads/                   临时下载
  .staging/                     临时解压
  .state/sessions/<hash>.json   每个会话的语言选择
```

每个运行时目录里有 `.dsh-runtime.json`，记录语言、版本、官方来源、摘要和可执行文件。插件不会删除或覆盖已经安装的其他版本；要更换固定目录，修改安装行的 `envDir` 后重新启用插件即可。`envDir` 必须是绝对路径，不能是磁盘根目录。

## 使用方式

在启用了本插件的会话里直接提出编程需求，例如“用 Python 写一个命令行工具”。模型应先调用 `prepare_language`，界面会出现语言选择：

- **Python**：3.15.3，官方完整 64 位 ZIP，自带 pip。
- **Node.js（JavaScript / TypeScript）**：最新 Node.js LTS，带 npm。
- **Java**：Microsoft Build of OpenJDK 25 LTS，带 java / javac。
- **Go**：最新稳定版 Go。
- **.NET（C#）**：最新 .NET LTS SDK。

选择后，插件下载对应运行时（已安装且校验一致时直接复用），并返回类似下面的结果：

```json
{
  "status": "ready",
  "reused": false,
  "language": "python",
  "displayName": "Python",
  "version": "3.15.3",
  "envDir": "E:\\安卓\\environment\\language-runtimes",
  "runtimeDir": "E:\\安卓\\environment\\language-runtimes\\python\\3.15.3",
  "executables": [
    { "name": "python", "path": "E:\\安卓\\environment\\language-runtimes\\python\\3.15.3\\python.exe" }
  ],
  "pathEntries": ["E:\\安卓\\environment\\language-runtimes\\python\\3.15.3"],
  "env": [
    { "name": "PYTHONUSERBASE", "value": "E:\\安卓\\environment\\language-runtimes\\python\\user-base" }
  ],
  "instructions": "Use Python 3.15.3 from the fixed environment folder ..."
}
```

之后模型应使用这些绝对可执行文件、把 `pathEntries` 按顺序加到 PATH 前面，并设置 `env` 中的变量。包缓存也尽量放在固定目录里：Python 使用 `PYTHONUSERBASE` 和 `python -m pip`；Node.js 用 `NPM_CONFIG_PREFIX` / `NPM_CONFIG_CACHE`；Go 用 `GOPATH` / `GOMODCACHE` / `GOCACHE`；.NET 用 `DOTNET_CLI_HOME` / `NUGET_PACKAGES`。Java 返回 `JAVA_HOME`。

如果用户想更换语言，对模型说“换成 …”或“换一种语言”，模型会以 `prepare_language {"change": true}` 再次询问。已经下载的旧运行时保留在固定目录中。

## 自动门禁与子代理

硬门禁覆盖常见的写文件与命令工具：

- `write` / `edit` / `apply_patch` 等：修改源码或项目文件（如 `.py`、`.js`、`.ts`、`.java`、`.go`、`.cs`、`package.json`、`Cargo.toml`、`go.mod`、构建脚本）时要求已有选择；只改 README、笔记等非源码文件不触发。补丁中无法识别路径时按写代码处理。
- `pwsh` / `bash` / 终端 / `run_code` / `cua_run_code`：命令在命令段开头调用语言、包管理器或构建工具（`python`、`node`、`npm`、`pip`、`java`、`gradle`、`go`、`cargo`、`dotnet` 等），或命令/代码向源码文件写入时触发；只读的 `Get-ChildItem`、`git status`、`Get-Content` 等不触发。
- 其它不常见的工具或自定义工具由提示词规则约束；硬门禁不假装理解它们的语义。
- 模型只在聊天正文里写代码而不调用工具时，没有工具可拦截，只由提示词规则要求先选择语言。

**子代理不询问用户。** 它们通过会话头的 `parentSession` 链继承最近的主会话选择；主会话还没有选择时，子代理的写代码调用会被拒绝并提示主会话先调用 `prepare_language`。子代理不能更换语言。

用户跳过问题（空答案）或填写不支持的语言时，插件不会悄悄替用户选一个，而是返回明确错误，保持未选择状态。

## 运行时来源与校验

自动下载仅在 **Windows x64** 上实现；其它平台仍可看到并选择语言，但下载器会返回“不支持自动下载”的明确错误。所有下载都走 HTTPS，并在解压前校验官方摘要：

| 语言 | 来源 | 版本策略 | 摘要 |
|---|---|---|---|
| Python | python.org，`python-3.15.3-amd64.zip` | 固定 3.15.3 | SHA-256，内置常量 |
| Node.js | nodejs.org 的 `index.json` 与 `SHASUMS256.txt` | 最新 LTS | SHA-256 |
| Java | Microsoft Build of OpenJDK 25，`aka.ms/download-jdk/...windows-x64.zip` 及其 `.sha256sum.txt` | 25 LTS 的最新补丁 | SHA-256 |
| Go | go.dev 的 `?mode=json` | 最新稳定版 | SHA-256 |
| .NET | Microsoft 的 .NET releases metadata | 最新 LTS SDK | SHA-512（元数据给出的长度） |

校验失败、下载中断或解压失败时，临时文件会被清理，不会留下一个被标记为已安装的运行时。已经存在的同名目录如果不是本插件创建的有效运行时，插件不会删除它，而是报错让用户自行处理。ZIP 由系统自带的 `tar.exe`（Windows 的 bsdtar）解压；摘要通过后才解压。

没有自动下载 **C/C++、Rust、Kotlin、Ruby、PHP** 等其它语言。用户填写这些名称时会收到“不支持”的说明，而不是被替换成别的语言。Python 版本是固定的；其它语言的“最新”由官方元数据在安装时决定，所以官方发布了更新的版本后，下一次在新会话选择该语言会安装新版本，旧版本保留。

## 插件配置

```yaml
- insert:
    - id: language-gate
      name: dsh-language-gate
      config:
        envDir: 'D:/DSH_Tools/language-runtimes'
```

`envDir` 只在这个插件行的 `config` 中读取。未配置时回退到 `DSH_LANGUAGE_ENV_DIR`，再回退到 `<DSH_HOME>/language-environments`。修改后通过插件管理器重新启用该插件；已经写下的会话选择若其 `envDir` 与当前配置不一致，会被视为未选择并重新询问。

## 权限、联网与数据

- 联网仅用于读取官方版本元数据和下载所选运行时，以及用户调用语言工具（如 pip/npm）时的正常联网。
- 插件不发送遥测。会话选择状态只保存在本地固定目录中。
- 下载器在本机运行，使用系统 `tar.exe` 解压已校验的官方 ZIP；它会把运行时文件写入固定环境目录。这是插件被安装后的预期行为。
- 禁用它后，提示词规则、`prepare_language` 工具和自动门禁都会移除；已下载的运行时与选择状态仍留在固定目录。

## 测试

```powershell
cd D:/DSH_Tools/dsh-language-gate
npm.cmd test               # 离线单元/集成测试（不需要联网）
npm.cmd run test:network   # 真正联网下载并执行各运行时（较大，默认测试全部语言）
```

在 Windows PowerShell 里若 `npm` 被脚本执行策略拦截，使用 `npm.cmd`（上面的写法）；其它终端可用 `npm`。`npm.cmd run test:network` 可用环境变量 `DSH_LANGUAGE_NETWORK_LANGS=node,python` 限定语言。网络测试会创建临时环境目录并在结束后清理，不会写入上面配置的固定环境目录。

离线测试覆盖语言答案归一化、写源码/只读命令的分类、HTTP 流式下载与摘要拒绝、ZIP 解压与根目录定位、五种语言元数据解析、会话状态与父会话继承、安装器校验与复用，以及用假的 DSH 上下文验证工具注册、提问、安装结果和门禁行为。

### 本次交付的验证记录（2026-12-28，Windows x64，DSH 0.3.0-rc.5）

- 离线测试：57 项通过，0 失败。
- 真实联网测试：Node.js 26.15.1、Python 3.15.3、Java 25.0.5.1、Go 1.27.5、.NET SDK 10.0.405 均成功下载、校验、解压到临时环境目录，并执行了各自的版本命令（`node --version` / `npm --version`、`python --version` / `pip --version`、`java -version` / `javac -version`、`go version`、`dotnet --version`）。再次调用安装器时均复用了已安装版本。
- 本机安装：已通过 DSH 插件管理器装入 `desktop` profile，安装返回 `application: applied`；`include:language-gate` 行的 fiber 为 `active`，`prepare_language` 出现在当前工具表中，提示词段也已生效。插件包以目录链接方式装入，后续编辑该目录会在重新启用时生效。
- 尚未在真实插件管理页面做可视化点击检查，也没有替用户在本会话中选择语言。元数据和图标资源已按格式检查；真实页面中的渲染效果由用户打开插件管理器确认。

## 开发与文件

```text
package.json / cordis.patch.yml   包清单和 DSH 插件行
lib/index.js                      插件激活、提示词、工具、pre-execute 门禁
lib/catalog.js                    语言选项与答案归一化
lib/providers.js                  五种语言的官方下载源
lib/http.js                       HTTPS 请求、流式下载、摘要校验
lib/archive.js                    tar 解压与运行时根目录定位
lib/installer.js                  固定目录安装、复用和来源记录
lib/state.js                      会话选择与子代理继承
lib/service.js                    提问 → 安装 → 返回结果的流程
lib/format.js                     模型可见结果与已准备提示
lib/policy.js                     源码路径/命令分类启发式
locale/en.json, locale/zh.json   插件管理器显示的元数据
icon.svg                          图标
test/                             离线测试与网络测试
```

许可证：MIT。

---

## English summary

`dsh-language-gate` is a Host-only DSH plugin. Before code is written, it makes the user choose a language and installs that runtime in one fixed environment directory. It adds the `prepare_language` tool, a system-prompt rule, and a `tools/pre-execute` backstop for source-file writes and language/build shell commands. Automatic downloads support **Windows x64** for Python 3.15.3, latest Node.js LTS, Microsoft Build of OpenJDK 25 LTS, latest stable Go, and latest .NET LTS SDK. Downloads are HTTPS-only and checksum-verified. Delegated subagents inherit the lead session's choice and never ask the user. Configure the folder with the plugin row's `envDir`; this installation uses `D:/DSH_Tools/language-runtimes`. See the Chinese sections above for sources, layout, limitations, and tests.
