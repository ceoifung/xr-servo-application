# 小R总线舵机调试终端

桌面程序负责连接、扫描、控制、参数表和曲线。舵机型号来自官方扩展仓库 [servo_sdk](https://github.com/ceoifung/servo_sdk)。

按 [PolyForm Noncommercial 1.0.0](LICENSE) 授权。可以查看和修改源码，不能用于商业用途。

## 开发

```shell
npm install
npm run dev
```

官方订阅固定为 `https://ceoifung.github.io/servo_sdk/extensions/catalog.json`。

## 发布

软件版本写在 `package.json`。推送 `v*` 标签后，GitHub Actions 会构建 Windows、Linux、macOS arm64 和 macOS x64，并发布到 [Releases](https://github.com/ceoifung/xr-servo-application/releases)。

检查更新走 `tauri-plugin-updater`，清单固定在 `releases/download/updater/update.json`，不经过 GitHub API。签名密钥和首次发布步骤见 [docs/updater-setup.md](docs/updater-setup.md)。

## 新型号

官方型号提交到 [servo_sdk](https://github.com/ceoifung/servo_sdk)，由官方合并后才会出现在订阅里。本仓库的 `extensions/` 只用于本地查看扩展文件。
