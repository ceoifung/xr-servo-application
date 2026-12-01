import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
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
  // 每条译文都得有东西。空串或纯空白会让 t() 返回空，界面上就少一块文字，
  // 比显示原文更难排查，所以直接拦在构建期。
  values.forEach((value, index) => {
    if (!String(value ?? "").trim()) problems.push(`译文为空：${key} → ${locales[index]}`);
  });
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

// 外语译文里残留中文，就是界面上中俄混排的直接来源。
// 之前只靠人工在界面上发现，现在在构建期拦住。
// 例外：日语里汉字是正文（位置、速度），不能算残留，所以 ja 不查。
// 另外有些译文刻意保留中文标识符（代码示例、协议字段名），用 {zh} 包住表示「这里就该是中文」。
const ZH = /[\u4e00-\u9fa5]/;
const CJK_EXEMPT = /"[^"]*[\u4e00-\u9fa5][^"]*"|\/\/[^\n]*[\u4e00-\u9fa5][^\n]*/g;
for (const [key, values] of Object.entries(rows)) {
  values.forEach((value, index) => {
    const locale = locales[index];
    if (locale === "ja") return;
    // 先把引号里的内容（代码示例、字段名）整体抹掉，再查剩余部分。
    const stripped = String(value).replace(CJK_EXEMPT, "");
    if (ZH.test(stripped)) problems.push(`译文残留中文：${locale} ${key} → ${value}`);
  });
}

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

// 每门语言写一个文件，和 sdk/ 保持一致：加一门语言就多一个文件，不用改任何代码，
// 译者拿到的也是单个可读的清单。
const outDir = new URL("../src/locales/ui/", import.meta.url);
await mkdir(outDir, { recursive: true });
for (const locale of locales) {
  const sorted = Object.fromEntries(Object.keys(ui[locale]).sort().map((key) => [key, ui[locale][key]]));
  await writeFile(new URL(`${locale}.json`, outDir), `${JSON.stringify(sorted, null, 2)}\n`);
}
// 上一版把所有语言塞在一个 ui.json 里，已经拆成 ui/ 下一语言一个文件。
// 那个合并文件没人读，留在仓库只会让人以为该改它，顺手清掉。
await rm(new URL("../src/locales/ui.json", import.meta.url), { force: true });

const pluralCount = Object.keys(ui.en).filter((key) => PLURAL.test(key)).length;
console.log(`ui/${locales.join(",")}.json 各 ${Object.keys(ui.en).length} 个键（其中复数变体 ${pluralCount} 个），缺译文 0，孤儿键 0`);
