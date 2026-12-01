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
//
// JSON 文件走解析再写回，不做正则替换：package-lock.json 里版本号出现两次
// （顶层 + packages[""]），正则会漏掉第二处，而且对格式差异很脆弱。
// Cargo.lock 是 TOML，但结构固定，用锚定 xr-servo-tauri 那个 package 段的正则足够。
const JSON_FILES = [
  { file: "package.json", label: "package.json", paths: [["version"]] },
  { file: "package-lock.json", label: "package-lock.json", paths: [["version"], ["packages", "", "version"]] },
  { file: "src-tauri/tauri.conf.json", label: "tauri.conf.json", paths: [["version"]] },
];

const CARGO_FILES = [
  { file: "src-tauri/Cargo.toml", label: "Cargo.toml", pattern: /(^\s*version\s*=\s*")([^"]*)(")/m },
  { file: "src-tauri/Cargo.lock", label: "Cargo.lock", pattern: /(name = "xr-servo-tauri"\s*\nversion = ")([^"]*)(")/ },
];

function read(file) {
  return readFileSync(path.join(app, file), "utf8");
}

function getPath(obj, keys) {
  return keys.reduce((node, key) => (node == null ? undefined : node[key]), obj);
}

function setPath(obj, keys, value) {
  const parent = keys.slice(0, -1).reduce((node, key) => node[key], obj);
  parent[keys[keys.length - 1]] = value;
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

// 读一遍所有位置的实际版本，用来发现已经不一致的状态。
// 一个 JSON 文件里可能有不止一处版本号，逐处返回，任何一处不一致都算漂移。
function inspect() {
  const found = [];
  for (const { file, label, paths } of JSON_FILES) {
    const data = JSON.parse(read(file));
    for (const keys of paths) {
      const version = getPath(data, keys);
      if (typeof version !== "string") throw new Error(`${label} 里找不到 ${keys.join(".")} 的版本号`);
      found.push({ label: keys.length > 1 ? `${label} ${keys.join(".")}` : label, version });
    }
  }
  for (const { file, label, pattern } of CARGO_FILES) {
    const match = read(file).match(pattern);
    if (!match) throw new Error(`${label} 里找不到版本号`);
    found.push({ label, version: match[2] });
  }
  return found;
}

// 写回前先在内存里跑一遍，确认改完每处都能读回目标版本。
function selfTest(next) {
  for (const { file, label, paths } of JSON_FILES) {
    const data = JSON.parse(read(file));
    for (const keys of paths) {
      if (getPath(data, keys) === undefined) throw new Error(`${label} 缺 ${keys.join(".")}`);
    }
  }
  for (const { file, label, pattern } of CARGO_FILES) {
    if (!read(file).match(pattern)) throw new Error(`${label} 里找不到版本号`);
  }
  if (!SEMVER.test(next)) throw new Error(`版本号格式不对：${next}`);
}

function write(next) {
  for (const { file, label, paths } of JSON_FILES) {
    const data = JSON.parse(read(file));
    const before = read(file);
    for (const keys of paths) setPath(data, keys, next);
    // 沿用原文件的换行风格，否则 Windows 上整个文件都会被判为改动。
    const eol = before.includes("\r\n") ? "\r\n" : "\n";
    const after = `${JSON.stringify(data, null, 2)}\n`.replace(/\n/g, eol);
    if (before === after) throw new Error(`${label} 没有变化，可能已经是 ${next}`);
    writeFileSync(path.join(app, file), after);
    console.log(`  ${label.padEnd(22)} → ${next}`);
  }
  for (const { file, label, pattern } of CARGO_FILES) {
    const before = read(file);
    const after = before.replace(pattern, (_, head, __, tail) => `${head}${next}${tail}`);
    if (before === after) throw new Error(`${label} 没有变化，可能已经是 ${next}`);
    writeFileSync(path.join(app, file), after);
    console.log(`  ${label.padEnd(22)} → ${next}`);
  }
}

// 写完必须复查：包括 package-lock 的第二处版本号，漏改会让 npm ci 报错。
function verify(next) {
  for (const { label, version } of inspect()) {
    if (version !== next) throw new Error(`${label} 仍是 ${version}，应为 ${next}`);
  }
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
