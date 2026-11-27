# 小R舵机

桌面程序只提供连接、扫描、控制、参数表和曲线。舵机型号是远程扩展，从目录网址加载。

开发时可以用本地静态服务查看扩展文件。程序里的官方订阅始终从 GitHub Pages 获取：

```shell
npm install
npm run dev
```

官方订阅固定为 `https://ceoifung.github.io/servo_sdk/extensions/catalog.json`。软件版本写在 `package.json`。推送 `v*` 标签后，GitHub Actions 会构建 Windows、Linux、macOS arm64 和 macOS x64，并发布到 [Releases](https://github.com/ceoifung/xr-servo-application/releases)。检查更新从最新 Release 读取版本和对应安装包。

自己做一个型号时，复制 `extensions/xr-3230/extension.js`。`registers` 里 `access: "rw"` 的行可以在参数页修改，`chart: true` 的行进入曲线，`gauge` 进入仪表。文件和封面放到网址上，在软件里粘贴 `extension.js` 的地址。
