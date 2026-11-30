import { readFile, writeFile } from "node:fs/promises";
import { rows } from "./ui-dict.mjs";

const locales = ["en", "es", "ru", "ja"];
const ui = Object.fromEntries(locales.map((locale) => [locale, {}]));
for (const [key, values] of Object.entries(rows)) {
  if (values.length !== 4) throw new Error(`bad row: ${key}`);
  const placeholders = [...key.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
  for (const value of values) {
    for (const name of placeholders) {
      if (!value.includes(`{${name}}`)) throw new Error(`missing {${name}} in ${key} → ${value}`);
    }
  }
  values.forEach((value, index) => { ui[locales[index]][key] = value; });
}
const keys = (await readFile(new URL("./keys.txt", import.meta.url), "utf8")).split(/\r?\n/).filter((line) => line && !line.startsWith("---"));
const missing = keys.filter((key) => !ui.en[key]);
if (missing.length) {
  console.error(missing.join("\n"));
  process.exitCode = 1;
}
await writeFile(new URL("../src/locales/ui.json", import.meta.url), `${JSON.stringify(ui, null, 2)}\n`);
console.log(`ui.json ${Object.keys(ui.en).length} keys, missing ${missing.length}`);
