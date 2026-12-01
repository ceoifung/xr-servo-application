// 找出词表里没有任何代码引用的孤儿译文，输出中文键供清理。
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const root = "src";
const files = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "locales") await walk(next);
    } else if (/\.(ts|tsx)$/.test(entry.name)) files.push(next);
  }
}
await walk(root);

let all = "";
for (const file of files) all += await readFile(file, "utf8");

const ui = JSON.parse(await readFile("src/locales/ui.json", "utf8"));
const plural = /(_one|_few|_many|_other)$/;
const orphans = Object.keys(ui.en).filter((key) => {
  if (plural.test(key)) return false; // 复数变体由 i18next 按后缀索引，代码里不会直接出现
  return !all.includes(key);
});
console.log(JSON.stringify(orphans, null, 2));
console.log(`--- 共 ${orphans.length} 条孤儿译文`);
