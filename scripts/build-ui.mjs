import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { rows } from "./ui-dict.mjs";

const locales = ["en", "es", "ru", "ja"];
const ui = Object.fromEntries(locales.map((locale) => [locale, {}]));
const problems = [];

// 复数后缀。i18next 按语言选 _one/_few/_many/_other，基础键（不带后缀）作为兜底。
const PLURAL = /(_one|_few|_many|_other)$/;

// 哪些后缀是必需的：向 i18next 要各语言的复数类别，别把规则写死在脚本里。
// 俄语有 one/few/many/other，日语只有 other——写死就会误报或漏报。
function pluralCategories() {
  const suffixes = new Set();
  for (const locale of locales) {
    try {
      const rule = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
      // Intl 的类别名与 i18next 后缀一致（one/few/many/other），zero 也补齐。
      for (const category of rule) suffixes.add(`_${category === "zero" ? "other" : category}`);
    } catch {
      suffixes.add("_other");
    }
  }
  return [...suffixes];
}

for (const [key, values] of Object.entries(rows)) {
  if (values.length !== 4) throw new Error(`bad row: ${key}`);
  const placeholders = [...key.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
  for (const value of values) {
    // 每种语言的译文必须带齐原文的占位符，否则运行时会出现 {count} 原样露出。
    for (const name of placeholders) {
      if (!value.includes(`{${name}}`)) problems.push(`占位符 {${name}} 缺失：${key} → ${value}`);
    }
    // 译文里不该冒出原文没有的占位符。
    const extra = [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((name) => !placeholders.includes(name));
    if (extra.length) problems.push(`多出占位符 {${extra[0]}}：${key} → ${value}`);
  }
  // 带 count 的键必须补齐复数变体，否则换语言后单复数会错。
  // 各语言的复数类别不同：英语/西语/日语用 one/other，俄语还要 few/many。
  // 少一个变体不会报错，但会静默回落到 _other——所以这里逐个语言核对。
  if (key.includes("{count}") && !PLURAL.test(key)) {
    const needed = pluralCategories();
    for (const suffix of needed) {
      if (!rows[`${key}${suffix}`]) problems.push(`缺少复数变体：${key}${suffix}（俄语等语言要用）`);
    }
  }
  values.forEach((value, index) => { ui[locales[index]][key] = value; });
}

const keys = (await readFile(new URL("./keys.txt", import.meta.url), "utf8"))
  .split(/\r?\n/)
  .filter((line) => line && !line.startsWith("---"));
const missing = keys.filter((key) => !ui.en[key]);
if (missing.length) problems.push(...missing.map((key) => `keys.txt 里的键没有译文：${key}`));

// 孤儿译文：代码里没人引用的键。复数变体由 i18next 按后缀索引，不算孤儿。
const sourceFiles = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "locales") await walk(next);
    } else if (/\.(ts|tsx)$/.test(entry.name)) sourceFiles.push(next);
  }
}
await walk(new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
let allSources = "";
for (const file of sourceFiles) allSources += await readFile(file, "utf8");
// 源码里的多行字符串是以 \n 转义存的，比对前把两种写法拉平，否则会误判成孤儿。
const flattened = allSources.replace(/\\n/g, "\n");
const orphans = Object.keys(ui.en).filter((key) => !PLURAL.test(key) && !flattened.includes(key));
for (const key of orphans) problems.push(`孤儿译文（没有任何代码在用）：${key.split("\n")[0]}`);

if (problems.length) {
  console.error(problems.map((line) => `✗ ${line}`).join("\n"));
  console.error(`\n共 ${problems.length} 个问题，未写出 ui.json。`);
  process.exit(1);
}

await writeFile(new URL("../src/locales/ui.json", import.meta.url), `${JSON.stringify(ui, null, 2)}\n`);
const pluralCount = Object.keys(ui.en).filter((key) => PLURAL.test(key)).length;
console.log(`ui.json ${Object.keys(ui.en).length} 个键（其中复数变体 ${pluralCount} 个），缺译文 0，孤儿键 0`);
