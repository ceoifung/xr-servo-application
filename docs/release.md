# 发版

一条命令改版本号、提交、打标签、推送，剩下的交给 CI。

```bash
node scripts/release.mjs patch     # 0.2.3 → 0.2.4
```

标签推上去后 GitHub Actions 自动跑四个平台的构建，约 11 分钟出包，同时把更新清单发到 `updater` 标签。带连字符的预览版不上传这份清单。型号协议页不在这里发布，由 servo_sdk 推到 main 后自己的 GitHub Pages 发布。更新机制的原理见 [updater-setup.md](updater-setup.md)。

## 为什么是三个文件

版本号在仓库里其实落在 **5 个文件的 6 个位置**：

| 文件 | 位置 | 谁在读 |
| --- | --- | --- |
| `package.json` | `version` | Node 工具链的惯例 |
| `package-lock.json` | `version` 和 `packages[""].version` | npm 校验 lock 与 package 是否一致 |
| `src-tauri/tauri.conf.json` | `version` | 安装包元数据、**更新清单里的版本号** |
| `src-tauri/Cargo.toml` | `[package] version` | Cargo 要求必须声明 |
| `src-tauri/Cargo.lock` | `xr-servo-tauri` 段的 `version` | Cargo 校验 lock |

看着冗余，但它们是三个互不读对方文件的生态：npm 读 `package.json`，Cargo 读 `Cargo.toml`，Tauri 两边都要。Tauri 本身没有"从一处读出另两处"的机制。

只有一处可以省：`tauri.conf.json` 的 `version` 删掉会回落到 `Cargo.toml`。但 `package.json` 和 `Cargo.toml` 之间没法互读，所以**三个是下限，省不掉**。

> 真正的单一版本源要靠构建时生成 + 把源文件 gitignore，代价是每次新克隆都得先跑生成脚本。发版一个月才几次，省这一次编辑不值这个复杂度。

## 用法

```bash
node scripts/release.mjs            # 只看当前版本，不改任何东西
node scripts/release.mjs patch      # 0.2.3 → 0.2.4
node scripts/release.mjs minor      # 0.2.3 → 0.3.0
node scripts/release.mjs major      # 0.2.3 → 1.0.0
node scripts/release.mjs 0.3.0      # 指定版本
node scripts/release.mjs patch --dry-run   # 只打印会改成什么
node scripts/release.mjs patch --no-push   # 改完提交打标签，但不推
```

执行顺序：改 6 处版本号 → 逐处回读校验 → 提交 `chore(release): x.y.z` → 打标签 `vx.y.z` → 推 `main` 和标签。

## 脚本挡掉的几种情况

| 情况 | 表现 | 为什么必须挡 |
| --- | --- | --- |
| 版本没变 | `版本号没变` | 同名标签已存在，CI 不会重跑 |
| 版本变小 | `不能降版本：0.2.3 → 0.2.2` | 更新清单版本低于客户端，用户永远判定"已是最新" |
| 格式不对 | `版本号格式不对：abc` | 装进 `tauri.conf.json` 会让构建失败 |
| 工作区有改动 | 列出未提交文件后退出 | 否则发布内容混进无关改动 |
| 标签已存在 | `标签 v0.2.3 已存在` | 覆盖标签会让已发布的安装包和源码对不上 |

## 预览版

版本号带连字符就是预览版：

```bash
node scripts/release.mjs 0.3.0-beta.1
```

CI 会把它标成 `prerelease`，**不上传 `updater` 清单**，正式版用户收不到。这种版本可以用来试打包流程。

## 发完怎么验

```bash
gh release view v0.2.4                       # 看产物清单
gh run list --limit 3                        # 看构建状态
```

确认三件事：

1. **四个平台都有包**：`x64-setup.exe`、`x64_en-US.msi`、`aarch64.dmg`、`x64.dmg`、`amd64.deb`、`x86_64.rpm`、`amd64.AppImage`，每个都配一个 `.sig`；另有 `aarch64.app.tar.gz`、`x64.app.tar.gz` 两份 macOS 更新包（也带 `.sig`），这两个才是自动更新真正下载的东西。
2. **更新清单已更新**：把 `updater` 标签下的 `update.json` 下载下来看 `version` 字段是不是新版本，`platforms` 里的条目是否都带 `signature`。
3. **签名密钥没换过**：换过私钥就必须同步改 `tauri.conf.json` 里的 `pubkey`，否则所有下载都会验签失败。

## 手工发版（不推荐）

脚本不在手上时，等价操作是：改上表 6 处 → 提交 → `git tag v0.2.4` → `git push && git push --tags`。

注意几个坑：

- `package-lock.json` 的版本号有**两处**，只改第一处会让 `npm ci` 报 lock 不一致。
- 手工改 JSON 时别让编辑器把行尾从 CRLF 换成 LF，否则整个文件都会被算作改动。
- `Cargo.lock` 里 `version` 出现多次，要改的是 `name = "xr-servo-tauri"` 紧跟的那一行。
