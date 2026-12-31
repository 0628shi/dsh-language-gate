# 语言环境门禁（dsh-language-gate）

GitHub 仓库：<https://github.com/0628shi/dsh-language-gate>

本机工作区目录：`D:/DSH_Tools/dsh-language-gate`

一个 DeepSeek Harness 插件：**在开始写程序之前，先让用户选择编程语言；然后把所选语言的运行时下载并保存到一个固定的环境文件夹。**

它由四部分组成：

1. **提示词规则**：要求模型在写源码、改项目文件、运行语言或构建命令前调用 `prepare_language`；即使用户在请求里已经提到语言，也要让用户确认或更换。
2. **`prepare_language` 工具**：用中文询问用户，显示 Python、Node.js、Java、Go、.NET（C#）内置选项，以及用户自己新增的自定义语言；内置运行时会下载、校验并解压到固定目录，然后返回可执行文件、PATH 和环境变量。
3. **写代码前的自动门禁**：如果模型没有调用工具就尝试写源码或运行语言/构建命令，`tools/pre-execute` 会直接弹出同一个语言选择。安装完成后本次调用被拦截并附上运行时路径，模型随后使用受管运行时重试。
4. **独立的环境管理入口**：会话标题栏右侧有一个独立的图标按钮（提示文字和无障碍名称都是“查看语言环境”），点击后在主区域查看环境，并可以新增或移除自定义语言；内置运行时不提供删除按钮。左侧主导航另有一个全局“语言环境”入口（如未固定，可在“更多”菜单中找到），打开同一个页面。

插件同时包含 Host 和 Web Client 两部分。侧边栏页面文字会跟随 DSH 的语言设置（中文 / English）；语言选择问题固定用中文显示。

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
  .state/custom-languages.json  用户新增的自定义语言登记
```

每个内置运行时目录里有 `.dsh-runtime.json`，记录语言、版本、官方来源、摘要和可执行文件。自定义语言只把可执行文件路径登记在 `.state/custom-languages.json` 中，不要求把运行时文件搬进固定目录，插件也不会删除或修改这些文件。插件不会删除或覆盖已经安装的其他版本；要更换固定目录，修改安装行的 `envDir` 后重新启用插件即可。`envDir` 必须是绝对路径，不能是磁盘根目录。

## 使用方式

在启用了本插件的会话里直接提出编程需求，例如“用 Python 写一个命令行工具”。模型应先调用 `prepare_language`，界面会用中文弹出语言选择，标题是“这个会话要使用哪种编程语言？”：

每个选项的说明都会直接列出**优点**和**缺点**：

| 选项 | 版本/内容 | 优点 | 缺点 |
|---|---|---|---|
| **Python** | 3.15.3，含 pip | 语法直观、生态广，适合脚本、数据和 AI | 执行较慢，打包分发和环境隔离需要额外处理 |
| **Node.js（JavaScript / TypeScript）** | 最新 LTS，含 npm | JavaScript/TypeScript 全栈，异步 I/O 和包生态强 | CPU 密集任务较弱，大型项目的依赖与类型管理成本较高 |
| **Java** | Microsoft Build of OpenJDK 25 LTS，含 java / javac | 跨平台、类型严谨，企业级框架和后端生态成熟 | 语法较冗长，JVM 内存占用高、启动较慢 |
| **Go** | 最新稳定版 | 编译快、单文件部署、并发模型简单，适合服务和命令行工具 | 语言特性精简，GUI 和数据处理生态相对较弱 |
| **.NET（C#）** | 最新 LTS SDK，支持 C# / F# / VB | 类型安全、性能好，工具链成熟，Windows 集成强 | 安装体积较大，跨平台和部分开源生态不如 JS/JVM |

用户新增的自定义语言也会显示对应的优缺点：插件会从语言名称和可执行文件名识别 Python、Node.js、Java、Go、.NET、Rust 和 C++；无法识别的语言显示通用的自定义环境说明。本机的 `.NET 运行时` 会特别注明它没有 SDK/C# 编译器。选项说明较长时，DSH 会先折叠为一行，点击选项说明旁的展开按钮即可看到完整优缺点。

选择后，插件下载对应运行时（已安装且校验一致时直接复用），并返回类似下面的结果：

```json
{
  "status": "ready",
  "reused": false,
  "language": "python",
  "displayName": "Python",
  "version": "3.15.3",
  "envDir": "D:\\DSH_Tools\\language-runtimes",
  "runtimeDir": "D:\\DSH_Tools\\language-runtimes\\python\\3.15.3",
  "executables": [
    { "name": "python", "path": "D:\\DSH_Tools\\language-runtimes\\python\\3.15.3\\python.exe" }
  ],
  "pathEntries": ["D:\\DSH_Tools\\language-runtimes\\python\\3.15.3"],
  "env": [
    { "name": "PYTHONUSERBASE", "value": "D:\\DSH_Tools\\language-runtimes\\python\\user-base" }
  ],
  "instructions": "Use Python 3.15.3 from the fixed environment folder ..."
}
```

之后模型应使用这些绝对可执行文件、把 `pathEntries` 按顺序加到 PATH 前面，并设置 `env` 中的变量。包缓存也尽量放在固定目录里：Python 使用 `PYTHONUSERBASE` 和 `python -m pip`；Node.js 用 `NPM_CONFIG_PREFIX` / `NPM_CONFIG_CACHE`；Go 用 `GOPATH` / `GOMODCACHE` / `GOCACHE`；.NET 用 `DOTNET_CLI_HOME` / `APPDATA` / `LOCALAPPDATA` / `NUGET_PACKAGES`。Java 返回 `JAVA_HOME`。

如果用户想更换语言，对模型说“换成 …”或“换一种语言”，模型会以 `prepare_language {"change": true}` 再次询问。已经下载的旧运行时保留在固定目录中；新增的自定义语言也会出现在再次弹出的选择里。

## 查看和管理语言环境（独立入口）

有两种方式打开环境页面：

- 在任意会话的标题栏右侧点击独立的 **查看语言环境** 图标按钮（English UI 中为 **View environments**，位于会话工具区）——这是始终可见的独立按钮。
- 在 DSH 左侧主导航点击 **“语言环境”** 全局入口（English UI 中为 **Environments**，与 Plugins / Automation tasks 同组）。如果它尚未固定，会出现在“更多”菜单中，可从那里的固定按钮把它移到导航栏。

主区域会打开环境页面：

- 顶部显示固定环境目录 `D:/DSH_Tools/language-runtimes`；目录尚未创建时会明确提示。
- 列出每个通过校验的已安装运行时：语言、版本、“已就绪”状态、运行时目录、可执行文件名称和安装日期。同一种语言的多个版本会全部列出。
- 还没有任何环境时显示空状态，并列出支持自动下载的五种语言。
- 顶部的 **新增语言** 按钮会展开“新增自定义语言”表单：填写语言名称、可选版本、可执行文件后点击 **添加**，这个语言会立刻出现在页面列表和之后的语言选择中。详见下一节。
- **刷新** 按钮重新读取环境；读取失败时显示错误和 **重试** 按钮，页面不会清空或修改已有安装。
- 自定义语言卡片带有 **自定义** 标记和 **移除登记** 按钮，点击后要在卡片内再次确认；移除只删除登记记录，不删除任何文件。内置运行时没有删除按钮，页面也不提供删除或清理内置运行时的操作。

页面通过同源的 `/api/language-gate/environments` 与 Host 通信。整个路由要求已认证的 owner 请求，`Cache-Control: no-store`：

- `GET` / `HEAD`：返回固定目录、内置与自定义环境清单。
- `POST`：提交 `{ "displayName", "version"?, "executable" }` 登记一个自定义语言，成功返回 201；字段无效返回 400，名称与内置或已有自定义语言冲突返回 409。
- `DELETE`：提交 `{ "id" }` 只移除对应的自定义语言登记，成功返回 200；未知 id 返回 404。内置语言和文件不会被删除。
- 其他方法返回 405。读取清单不会创建目录；新增或移除自定义语言只会写入 `<envDir>/.state/custom-languages.json`。

浏览器半部注册在 `main`（key 为 `language-environments`）、`sidebar.panellist` 和 `conversation.session.header.utilities` 三个槽位中，不修改宿主页面或其他插件的 DOM。标题栏按钮通过 `ctx.layout.selectPanel('language-environments')` 打开同一页面。

## 自定义语言（用户可以自己新增）

在环境页面点击 **新增语言**：

1. **语言名称**（必填）：例如 `Rust`、`Ruby`、`C/C++` 等；名称会被规范化为单个空格分隔，最长 60 个字符。不能与内置语言（包括 `Go`、`JavaScript`、`.NET`、`C#` 等别名）或已有自定义语言重名，也不能使用已有自定义语言的 id。
2. **版本**（可选）：例如 `1.80.0`；留空时显示为“自定义版本”。
3. **可执行文件**（必填）：可以直接填写 PATH 中的命令名（例如 `rustc`），也可以填写可执行文件的绝对路径（可以带引号）。插件只检查该文件是否存在，不会运行它，也不会执行 shell。相对路径和目录都会被拒绝。

点击 **添加** 后，Host 会把这条登记写入 `<envDir>/.state/custom-languages.json`，名称和可执行文件路径会被持久化；随后 `prepare_language` 的中文选择会多出这个自定义选项（例如 `Rust`），选中后返回它的绝对可执行文件路径、PATH 目录和 `custom: true`。同一个会话之后继续使用该可执行文件；不再需要时可以在环境页面 **移除登记** 并确认。

自定义语言不是下载配方：插件不会下载、校验、更新或卸载这个运行时，只需要它的可执行文件继续存在。删除登记不会删除可执行文件或目录。之后如果再次运行门禁且当前会话还没有其它可用选择，会重新用中文询问。登记信息损坏（不是合法 JSON）时，查询和新增都会返回明确错误，不会悄悄覆盖原文件。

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
- 自定义语言登记在本地 `<envDir>/.state/custom-languages.json`，其中只有名称、版本、可执行文件路径和添加时间；鉴权的 `POST` / `DELETE` 环境路由会修改这份登记，但不会修改或删除可执行文件，也不会触碰内置运行时。插件不运行自定义可执行文件。
- 下载器在本机运行，使用系统 `tar.exe` 解压已校验的官方 ZIP；它会把运行时文件写入固定环境目录。这是插件被安装后的预期行为。
- 禁用它后，提示词规则、`prepare_language` 工具、自动门禁、标题栏按钮、侧边栏“语言环境”入口和环境页面都会移除；已下载的运行时、自定义语言登记与选择状态仍留在固定目录。

## 测试

```powershell
cd D:/DSH_Tools/dsh-language-gate
npm.cmd test               # 离线单元/集成测试（不需要联网）
npm.cmd run test:network   # 真正联网下载并执行各运行时（较大，默认测试全部语言）
```

在 Windows PowerShell 里若 `npm` 被脚本执行策略拦截，使用 `npm.cmd`（上面的写法）；其它终端可用 `npm`。`npm.cmd run test:network` 可用环境变量 `DSH_LANGUAGE_NETWORK_LANGS=node,python` 限定语言。网络测试会创建临时环境目录并在结束后清理，不会写入上面配置的固定环境目录。

离线测试覆盖语言答案归一化、中文问题文本、每个选项的优缺点、写源码/只读命令的分类、HTTP 流式下载与摘要拒绝、ZIP 解压与根目录定位、五种语言元数据解析、会话状态与父会话继承、安装器校验与复用、环境清单与 HTTP 路由、自定义语言的 PATH/绝对路径解析、校验、持久化、选择、移除登记与损坏状态处理，以及用假的 DSH 上下文验证工具注册、提问、安装结果、门禁行为，以及浏览器半部的样式、字典、标题栏按钮、侧边栏注册和主页面初始渲染。

### 本次交付的验证记录（2026-12-28，Windows x64，DSH 0.3.0-rc.5）

- 离线测试：75 项通过，0 失败（包含新增的优缺点说明、自定义语言、.NET 隔离环境、环境路由与浏览器半部测试）。
- 真实联网测试：Node.js 26.15.1、Python 3.15.3、Java 25.0.5.1、Go 1.27.5、.NET SDK 10.0.405 均成功下载、校验、解压到临时环境目录，并执行了各自的版本命令（`node --version` / `npm --version`、`python --version` / `pip --version`、`java -version` / `javac -version`、`go version`、`dotnet --version`）。再次调用安装器时均复用了已安装版本。
- 本机安装：已通过 DSH 插件管理器装入 `desktop` profile，安装返回 `application: applied`；`include:language-gate` 行的 fiber 为 `active`，`prepare_language` 出现在当前工具表中，提示词段也已生效。插件包以目录链接方式装入，后续编辑该目录会在重新启用时生效。
- 真实会话门禁：开发本插件期间，写源码文件时弹出了中文语言选择；用户选择 Go 后，插件把 Go 1.27.5 下载并校验到固定目录 `D:\DSH_Tools\language-runtimes\go\1.27.5`，该会话之后的代码文件修改被放行，环境清单读取也能看到这个运行时。
- 浏览器半部：DSH 客户端热重载后，`sidebar.panellist` 中出现 `language-gate` 的 `language-environments` 入口，`main` 中出现同 key 的页面，`conversation.session.header.utilities` 中出现 `language-gate.environments`，三者均为 active；真实 DSH 窗口截图中，会话标题栏右侧已经能看到独立的立方体图标按钮。
- 尚未自动点击该按钮（避免打断用户正在使用的窗口），因此环境页面的真实点击、认证 fetch 和视觉布局还需要在页面上点开确认；插件管理页面的显示效果也未做真实点击检查。

## 开发与文件

```text
package.json / cordis.patch.yml   包清单和 DSH 插件行
lib/index.js                      插件激活、提示词、工具、pre-execute 门禁、环境清单路由注册
lib/client.js                     浏览器半部：标题栏独立按钮、侧边栏入口、环境页面与新增/移除表单
lib/environments.js               环境清单读取与登记/移除的认证 HTTP 资源
lib/custom.js                     自定义语言登记、可执行文件解析与自定义选择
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

`dsh-language-gate` is a DSH plugin with Host and Web Client halves. Before code is written, it asks the user in Chinese to choose a language and installs that runtime in one fixed environment directory. It adds the `prepare_language` tool, a system-prompt rule, and a `tools/pre-execute` backstop for source-file writes and language/build shell commands. A separate icon button in the session header and a global “Environments” (“语言环境”) sidebar entry open a management panel fed by an authenticated same-origin route. Users can add custom languages there by entering a display name, an optional version, and an executable name on PATH or an absolute executable path; these entries appear in the picker and are selected without any download. Custom entries can also be removed from the panel (only the registration is removed; no files are deleted). Built-in runtime downloads support **Windows x64** for Python 3.15.3, latest Node.js LTS, Microsoft Build of OpenJDK 25 LTS, latest stable Go, and latest .NET LTS SDK. Downloads are HTTPS-only and checksum-verified. Delegated subagents inherit the lead session's choice and never ask the user. Configure the folder with the plugin row's `envDir`; this installation uses `D:/DSH_Tools/language-runtimes`. See the Chinese sections above for sources, layout, limitations, and tests.
