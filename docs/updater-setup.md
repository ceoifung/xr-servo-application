# 软件自动更新

软件更新走 `tauri-plugin-updater`。清单是 GitHub Release 里 `updater` 固定标签下的 `update.json`，与 `api.github.com` 无关，不受接口限流影响。

## 一次性配置

### 1. 导入签名私钥

仓库根目录 `.tauri-keys/` 下是刚生成的密钥对，已被 `.gitignore` 排除。私钥要加到 GitHub 仓库的 Secrets：

- `TAURI_SIGNING_PRIVATE_KEY`：填 `.tauri-keys/key-oneline.txt` 的整行内容
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`：留空（生成时没有设密码）

公钥已经写进 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`，不要改动；改了就必须换密钥。

**私钥丢了就无法再发布更新**，请另外备份一份到安全位置。

### 2. 首次发布

推送 `v0.2.2` 这类不带连字符的标签，CI 会：

1. 四个平台各自构建，`createUpdaterArtifacts` 让每个安装包多出一个 `.sig`；
2. `tauri-action` 的 `uploadUpdaterJson` 把各平台产物聚合成 `latest.json`，挂在该版本的 Release 下；
3. `publish_updater_manifest` 作业把 `latest.json` 复制成 `update.json`，连同镜像版 `update-proxy.json` 一起上传到 `updater` 标签。

带连字符的标签（如 `v0.3.0-beta.1`）走 `prerelease`，不上传 `updater` 清单，正式版用户不会收到预览版。

### 3. 用户侧

装一次 `v0.2.2` 及以上版本后，之后点「检查更新」会直接下载、验签、安装并自动重启，不再跳浏览器。

## 清单地址

```
https://github.com/ceoifung/xr-servo-application/releases/download/updater/update.json
```

`tauri.conf.json` 里还并列了两个镜像（`gh-proxy.org`、`ghfast.top`），插件按顺序逐个尝试。

## 排查

- 提示「版本清单没有取到」：先直接用浏览器打开上面的地址，确认 `updater` 标签和 `update.json` 存在。
- `latest.json` 没生成：检查两个签名 Secret 是否填对，以及 `tauri.conf.json` 的 `createUpdaterArtifacts` 是否为 `true`。
- 下载完成但安装失败：签名与 `pubkey` 不匹配，通常是私钥换过而公钥没跟着换。
- 清单里的版本号必须大于客户端版本，否则插件判定为没有更新。
