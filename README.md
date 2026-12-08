# 小R总线舵机调试终端

基于 Tauri 2、React 和 TypeScript 的桌面舵机调试工具，支持串口连接、设备扫描、运动控制、参数读写、实时曲线和扩展开发。

舵机型号及驱动由官方扩展仓库 [servo_sdk](https://github.com/ceoifung/servo_sdk) 提供，应用通过订阅获取更新。

按 [PolyForm Noncommercial 1.0.0](LICENSE) 授权。可以查看和修改源码，不能用于商业用途。

## 功能

- 串口连接与设备扫描，支持单播和广播控制。
- 按扩展定义显示寄存器、控制动作、实时曲线和配套资料。
- 管理官方订阅、自定义订阅及本地扩展包。
- 扩展工作台支持协议配置、离线报文测试、草稿保存和扩展包导入导出。
- 支持简体中文、英语、西班牙语、俄语和日语。语言在首页设置，子页面沿用所选语言，窗口标题栏不提供语言选择框。

## 开发

准备 Node.js 22、Rust 工具链及对应平台的 Tauri 2 构建依赖。Windows 还需要 MSVC C++ 构建工具和 WebView2。

```shell
npm ci
npm run dev
```

开发命令同时启动 Tauri 桌面程序和本地扩展静态服务。前端地址为 `http://127.0.0.1:5173`，本地扩展服务端口为 `8787`。

仅调试前端时可执行 `npm run vite:dev`；串口操作需要桌面程序。启动本地扩展服务不会自动替换官方订阅。

## 检查与构建

```shell
npm run i18n:check
npm run typecheck
npm test
cargo test --manifest-path src-tauri/Cargo.toml --lib
npm run vite:build
```

`vite:build` 会先执行词表校验和 TypeScript 检查，再生成前端产物。构建桌面安装包：

```shell
npm run tauri build
```

前端测试会更新供 Rust 协议回归使用的生成扩展测试夹具，因此完整验证时先运行 `npm test`，再运行 Rust 测试。

## 国际化

应用使用 i18next 和 react-i18next，区分应用文案与 SDK 领域词条：

| 内容 | 维护位置 |
| --- | --- |
| 应用界面、编辑器及错误提示 | `src/locales/app/<locale>.json` |
| 官方寄存器、按钮、资料和型号说明 | SDK 的 `extensions/i18n/` |
| 应用离线使用的 SDK 译文副本 | `src/locales/sdk/`，由 `extensions/i18n/` 生成，不提交 |

用户选择的语言会保存在本机；首次启动按支持的系统语言匹配，无匹配时回退简体中文。内置词表支持离线使用，联网时可更新 SDK 词条。用户输入的名称、文件名和协议数据保持原值。

Rust IPC、Worker 和扩展运行时使用结构化消息 `{ code, params, detail? }`，由前端按当前语言显示。旧第三方扩展返回任意文本错误时，显示本地化摘要并保留原始诊断信息。

从本机 SDK 同步生成的外语词表：

```shell
npm run i18n:sync-sdk -- D:/XiaoRPro/servo_sdk
```

此命令只同步 SDK 词表，不发布驱动，也不替换本仓库的协议实现。详细约定见 [国际化方案](docs/i18n.md)，桌面验收范围与验证边界见 [验收记录](docs/i18n-verification.md)。

## 舵机驱动与新型号

**正式驱动源是 [servo_sdk](https://github.com/ceoifung/servo_sdk)**，以子模块放在 `servo_sdk/`。软件加载的是其中的 `extensions/`，不是本仓库另存的一份。

添加新型号时，安装 [servo-dev-skill](https://github.com/ceoifung/servo-dev-skill)，然后让 AI 生成扩展。克隆后在 Windows 运行 `scripts/install.ps1`，macOS 和 Linux 运行 `scripts/install.sh`，技能会挂到 Cursor、Claude Code、Codex 等 agent 上。对话里说「帮我加一个舵机型号」，AI 会询问必要信息、生成扩展，并检查能否加载。再说「帮我提起 Pull Request」，AI 会向 [servo_sdk](https://github.com/ceoifung/servo_sdk) 打开 Pull Request，而不是改技能里的那份子模块。自定义帧的 `extension.js` 在本软件用「导入扩展包」打开。

官方订阅地址：

```text
https://ceoifung.github.io/servo_sdk/extensions/catalog.json
```

维护驱动时：

1. 在子模块 `servo_sdk` 里修改型号目录下的 `spec.js`。`extension.js` 不提交；`npm run dev:test` 和 GitHub Pages 会用 `spec.js` 与共用组帧生成它。发布驱动更新时递增扩展版本号。
2. 为寄存器保留稳定 `id`，为按钮和资料保留稳定 `key`，并在 `extensions/i18n/` 中维护五种语言的词表。
3. 提交到 SDK 的 `main` 分支。`catalog.json`、`extensions/locales/` 和 `extension.js` 不提交，GitHub Pages 会生成并发布。
4. 在软件中检查扩展更新。软件构建和 `npm run dev:test` 会把译文生成到 `src/locales/sdk/`，这份副本也不提交。

新型号请向 SDK 仓库提交 Pull Request，合并并发布后才会出现在官方订阅中。驱动更新与软件更新相互独立；修改 Rust 或应用界面需要发布新版软件。

## 软件发布

```shell
node scripts/release.mjs patch     # 更新版本号、提交、打标签并推送
```

推送 `v*` 标签后，GitHub Actions 会构建 Windows、Linux、macOS arm64 和 macOS x64 安装包，并发布到 [Releases](https://github.com/ceoifung/xr-servo-application/releases)。型号协议页由 [servo_sdk](https://github.com/ceoifung/servo_sdk) 自己的 GitHub Pages 发布。

版本号同时存在于 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 及两个 lock 文件，发布脚本会同步修改并校验。手动发布的约定见 [发布说明](docs/release.md)。

软件检查更新使用 `tauri-plugin-updater`，清单固定在 `releases/download/updater/update.json`，不经过 GitHub API。签名密钥和首次发布步骤见 [更新器配置](docs/updater-setup.md)。
