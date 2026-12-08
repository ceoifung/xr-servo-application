// 把 servo_sdk 生成的扩展译文同步到本仓库的 src/locales/sdk/。
//
// 软件离线时用这份内置副本，联网后再拉线上 locales/<locale>.json 覆盖。
// 用法：
//   node scripts/sync-sdk-locales.mjs                从子模块 servo_sdk 同步
//   node scripts/sync-sdk-locales.mjs <sdk 目录>      指定别的路径
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "..");
const sdk = path.resolve(process.argv[2] || path.join(app, "servo_sdk"));
const source = path.join(sdk, "extensions", "locales");
const target = path.join(app, "src", "locales", "sdk");
const config = await readFile(path.join(app, "src/i18n/config.ts"), "utf8");
const locales = JSON.parse(config.match(/locales = (\[[^;]+?\]) as const/)[1]).filter(locale => locale !== "zh-CN");
const pending = [];

await mkdir(target, { recursive: true });

let catalogVersion = "";
try {
  const catalog = JSON.parse(await readFile(path.join(sdk, "extensions", "catalog.json"), "utf8"));
  catalogVersion = `${catalog.extensions.length} 个扩展`;
} catch {
  console.error(`读不到 ${path.join(sdk, "extensions", "catalog.json")}，先在 SDK 里跑 node extensions/build-catalog.mjs`);
  process.exit(1);
}

for (const locale of locales) {
  const from = path.join(source, `${locale}.json`);
  const to = path.join(target, `${locale}.json`);
  let data;
  try {
    data = JSON.parse(await readFile(from, "utf8"));
  } catch {
    console.error(`缺 ${from}。先在 SDK 里跑 node extensions/build-catalog.mjs`);
    process.exit(1);
  }
  // 结构校验：软件只认 { strings, models }，格式变了要立刻发现，不能静默交错文件
  if (!data.strings || typeof data.strings !== "object" || Array.isArray(data.strings) || !Object.values(data.strings).every(text => typeof text === "string" && text.trim())) {
    console.error(`${from} 里没有 strings，SDK 的 build-catalog.mjs 可能改了输出格式`);
    process.exit(1);
  }
  pending.push([from, to]);
  const models = Object.keys(data.models || {}).length;
  console.log(`${locale}.json  ${Object.keys(data.strings).length} 条词条  ${models} 个型号说明`);
}

for (const [from, to] of pending) await copyFile(from, to);

const zh = JSON.parse(await readFile(path.join(sdk, "extensions", "i18n", "common", "zh.json"), "utf8"));
const caps = Object.fromEntries(Object.entries(zh).filter(([key, value]) => key.startsWith("cap.") && typeof value === "string" && value.trim()));
await writeFile(path.join(target, "zh-CN.json"), `${JSON.stringify({ strings: caps, models: {} }, null, 2)}\n`, "utf8");
console.log(`zh-CN.json  ${Object.keys(caps).length} 条能力词`);

console.log(`\n已从 ${source} 同步（${catalogVersion}）`);
