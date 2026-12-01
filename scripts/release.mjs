// 一处改版本号，三个文件加上两个锁文件一起同步。
//
//   node scripts/release.mjs 0.2.3            改版本、改锁文件、打 tag、推送
//   node scripts/release.mjs 0.2.3 --dry-run  只看会改什么，不动文件
//   node scripts/release.mjs patch            在当前版本上 +1 补丁号
//
// 不带参数则只打印当前版本和三处是否一致。
//
// 语义化版本里带连字符（0.3.0-beta.1）自动走预览版：CI 不上传 updater 清单，
// 正式版用户收不到。不带连字符才推正式版，用户会收到更新提醒。
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const noPush = args.includes("--no-push");
const wanted = args.find((a) => !a.startsWith("--"));

// 三处必须一致，锁文件跟着同步，少改一处 npm ci / cargo build 就会报错。
const FILES = [
  { file: "package.json", pattern: /("version"\s*:\s*")([^"]*)(")/, label: "package.json" },
  { file: "package-lock.json", pattern: /("version"\s*:\s*")([^"]*)(")/, label: "package-lock.json 顶层", first: true },
  { file: "src-tauri/tauri.conf.json", pattern: /("version"\s*:\s*")([^"]*)(")/, label: "tauri.conf.json" },
  { file: "src-tauri/Cargo.toml", pattern: /(^\s*version\s*=\s*")([^"]*)(")/m, label: "Cargo.toml" },
  { file: "src-tauri/Cargo.lock", pattern: /(name = "xr-servo-tauri"\s*\nversion = ")([^"]*)(")/, label: "Cargo.lock" },
];

function read(file) {
  return readFileSync(path.join(app, file), "utf8");
}

// 读当前版本以 package.json 为准。
function currentVersion() {
  return JSON.parse(read("package.json")).version;
}

function bump(version, kind) {
  const [core, pre] = version.split("-");
  let [major, minor, patch] = core.split(".").map(Number);
  if (kind === "major") { major += 1; minor = 0; patch = 0; return `${major}.${minor}.${patch}`; }
  if (kind === "minor") { minor += 1; patch = 0; return `${major}.${minor}.${patch}`; }
  if (kind === "patch") { patch += 1; return `${major}.${minor}.${patch}`; }
  throw new Error(`不认识的版本位：${kind}`);
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// 读一遍五个位置的实际版本，用来发现已经不一致的状态。
function inspect() {
  return FILES.map(({ file, pattern, label, first }) => {
    const text = read(file);
    const match = first ? text.match(pattern) : text.match(pattern);
    if (!match) throw new Error(`${label} 里找不到版本号`);
    return { label, version: match[2], file };
  });
}

function selfTest(next) {
  for (const { file, pattern, label } of FILES) {
    const text = read(file).replace(pattern, (_, head, __, tail) => `${head}${next}${tail}`);
    const check = text.match(pattern);
    if (!check || check[2] !== next) throw new Error(`${label} 替换后版本号不对`);
  }
}

function write(next) {
  for (const { file, pattern, label } of FILES) {
    const before = read(file);
    const after = before.replace(pattern, (_, head, __, tail) => `${head}${next}${tail}`);
    if (before === after) throw new Error(`${label} 没有变化，可能已经被改成 ${next}`);
    // 写回时保留原有换行符，避免整文件 diff。
    writeFileSync(path.join(app, file), after);
    console.log(`  ${label.padEnd(22)} → ${next}`);
  }
}

// 只要改版本，就必须确认锁文件里的依赖没被顺手改坏。
function verify(next) {
  for (const { label, version } of inspect()) {
    if (version !== next) throw new Error(`${label} 仍是 ${version}，应为 ${next}`);
  }
  const pkg = JSON.parse(read("package.json"));
  if (pkg.version !== next) throw new Error("package.json 解析后版本对不上");
  const lock = JSON.parse(read("package-lock.json"));
  if (lock.packages?.[""]?.version && lock.packages[""].version !== next) {
    throw new Error(`package-lock.json 的 packages[""] 仍是 ${lock.packages[""].version}`);
  }
  const cargo = read("src-tauri/Cargo.toml").match(/^\s*version\s*=\s*"([^"]*)"/m);
  if (!cargo || cargo[1] !== next) throw new Error("Cargo.toml 版本对不上");
}

function git(...argv) {
  return execFileSync("git", argv, { cwd: app, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function run(...argv) {
  return execFileSync(argv[0], argv.slice(1), { cwd: app, encoding: "utf8", stdio: "inherit" });
}

const current = currentVersion();
const actual = inspect();
const drifted = actual.filter((entry) => entry.version !== current);

if (!wanted) {
  console.log(`当前版本 ${current}`);
  for (const { label, version } of actual) {
    console.log(`  ${version === current ? "✓" : "✗"} ${label.padEnd(22)} ${version}`);
  }
  if (drifted.length) {
    console.error(`\n有 ${drifted.length} 处和 package.json 不一致，先执行 node scripts/release.mjs ${current} 对齐。`);
    process.exit(1);
  }
  console.log("\n用法：node scripts/release.mjs 0.2.3 [--dry-run] [--no-push]");
  process.exit(0);
}

const next = ["major", "minor", "patch"].includes(wanted) ? bump(current, wanted) : wanted;

if (!SEMVER.test(next)) {
  console.error(`版本号格式不对：${next}。要形如 0.2.3 或 0.3.0-beta.1`);
  process.exit(1);
}
if (next === current) {
  console.error(`版本号没变，还是 ${current}。updater 清单要求版本递增，否则用户收不到更新。`);
  process.exit(1);
}

// 版本必须单调递增：0.2.2 → 0.2.1 会让 updater 永远判定"已是最新"。
const rank = (v) => {
  const [core] = v.split("-");
  const [a, b, c] = core.split(".").map(Number);
  return a * 1e6 + b * 1e3 + c;
};
if (rank(next) < rank(current)) {
  console.error(`不能降版本：${current} → ${next}`);
  process.exit(1);
}

const prerelease = next.includes("-");
console.log(`\n${current} → ${next}${prerelease ? "（预览版，不发布更新清单）" : ""}\n`);

if (dryRun) {
  selfTest(next);
  for (const { label } of FILES) console.log(`  会改 ${label}`);
  console.log("\n--dry-run，没有写入任何文件。");
  process.exit(0);
}

// 打 tag 前工作区必须干净，否则会把没提交的改动漏在发布外。
const dirty = git("status", "--porcelain");
if (dirty) {
  console.error("工作区有未提交的改动，先提交或 stash 再发版：\n" + dirty);
  process.exit(1);
}
if (git("tag", "-l", `v${next}`)) {
  console.error(`标签 v${next} 已存在，换一个版本号。`);
  process.exit(1);
}

write(next);
verify(next);

console.log("\n提交并打标签");
run("git", "add", "package.json", "package-lock.json", "src-tauri/tauri.conf.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock");
run("git", "commit", "-m", `chore(release): ${next}`);
run("git", "tag", "-a", `v${next}`, "-m", `v${next}`);

if (noPush) {
  console.log(`\n已提交并打标签 v${next}，按 --no-push 没有推送。\n手动推送：git push origin main --follow-tags`);
  process.exit(0);
}

console.log("\n推送");
run("git", "push", "origin", "main", "--follow-tags");
console.log(`\n已发布 v${next}。CI 会在 https://github.com/ceoifung/xr-servo-application/actions 构建四个平台。`);
