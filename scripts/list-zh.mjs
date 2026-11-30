import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const files = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(next);
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) files.push(next);
  }
}
await walk(root);
const found = new Set();
for (const file of files) {
  const text = await readFile(file, "utf8");
  for (const match of text.matchAll(/["'`][^"'`\n]*[\u4e00-\u9fff][^"'`\n]*["'`]/g)) {
    found.add(match[0].slice(1, -1));
  }
  for (const match of text.matchAll(/>([^<>]*[\u4e00-\u9fff][^<>]*)</g)) {
    found.add(match[1].trim());
  }
}
console.log([...found].sort().join("\n"));
console.log("---", found.size);
