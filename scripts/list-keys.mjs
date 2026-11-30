import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const root = "src";
const keys = new Set();
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(next);
    else if (/\.(ts|tsx)$/.test(entry.name) && !next.includes(`${path.sep}locales${path.sep}`)) {
      const text = await readFile(next, "utf8");
      for (const match of text.matchAll(/\bt\(\s*"((?:\\.|[^"\\])*)"/g)) keys.add(JSON.parse(`"${match[1]}"`));
      for (const match of text.matchAll(/key: "((?:\\.|[^"\\])*)"/g)) keys.add(JSON.parse(`"${match[1]}"`));
    }
  }
}
await walk(root);
console.log([...keys].sort().join("\n"));
console.log("---", keys.size);
