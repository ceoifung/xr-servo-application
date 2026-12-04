import fs from "node:fs";
import path from "node:path";
import i18next from "i18next";

const dir = path.resolve(import.meta.dirname, "../src/locales/app");
import ts from "typescript";
const config = fs.readFileSync(path.resolve(import.meta.dirname, "../src/i18n/config.ts"), "utf8");
const langs = JSON.parse(config.match(/locales = (\[[^;]+?\]) as const/)[1]);
const resources = Object.fromEntries(langs.map((lang) => [lang, { app: JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), "utf8")) }]));

function leaves(tree, prefix = "", acc = []) {
  for (const [key, value] of Object.entries(tree)) {
    const next = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") leaves(value, next, acc);
    else acc.push(next);
  }
  return acc;
}
const reference = leaves(resources.en.app).sort();
for (const lang of langs) {
  const keys = leaves(resources[lang].app).sort();
  if (keys.join("\n") !== reference.join("\n")) {
    const missing = reference.filter((key) => !keys.includes(key));
    const extra = keys.filter((key) => !reference.includes(key));
    console.error(lang, "missing", missing, "extra", extra);
    process.exit(1);
  }
}

const i18n = i18next.createInstance();
await i18n.init({
  resources: structuredClone(resources),
  lng: "en",
  fallbackLng: "zh-CN",
  ns: ["app"],
  defaultNS: "app",
  interpolation: { escapeValue: false },
  returnNull: false,
});

const countKey = reference.find((key) => key.endsWith("resourceCount"));
const one = i18n.t(countKey, { count: 1 });
const many = i18n.t(countKey, { count: 5 });
if (one === many) throw new Error(`English plural did not change: ${one}`);
if (!one.includes("1") || !many.includes("5")) throw new Error(`count missing ${one} / ${many}`);

await i18n.changeLanguage("ru");
const ru1 = i18n.t(countKey, { count: 1 });
const ru3 = i18n.t(countKey, { count: 3 });
const ru5 = i18n.t(countKey, { count: 5 });
if (new Set([ru1, ru3, ru5]).size < 3) throw new Error(`Russian plural collapsed: ${ru1} | ${ru3} | ${ru5}`);

await i18n.changeLanguage("zh-CN");
const zh = i18n.t(countKey, { count: 2 });
if (!zh.includes("份")) throw new Error(`Chinese catalog miss: ${zh}`);

await i18n.changeLanguage("ja");
const ja = i18n.t(countKey, { count: 2 });
if (!ja.includes("件")) throw new Error(`Japanese catalog miss: ${ja}`);

const versionKey = reference.find((key) => key.endsWith("versionRange"));
await i18n.changeLanguage("en");
const version = i18n.t(versionKey, { from: "1.0", to: "2.0" });
if (version !== "1.0 → 2.0") throw new Error(`version interpolation: ${version}`);

// Verify actual fallback rather than accepting an untranslated key.
await i18n.changeLanguage("es");
i18n.removeResourceBundle("es", "app");
if (i18n.t("app.genericFailure") !== resources["zh-CN"].app.app.genericFailure) throw new Error("Chinese fallback failed");

function flatten(tree, prefix = "", result = {}) {
  for (const [key, value] of Object.entries(tree)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string" && value.trim()) result[full] = value;
    else if (value && typeof value === "object" && !Array.isArray(value)) flatten(value, full, result);
    else throw new Error(`Invalid translation: ${full}`);
  }
  return result;
}
const tokens = text => [...text.matchAll(/{{-?\s*([^},\s]+)(?:,[^}]*)?\s*}}/g)].map(match => match[1]).sort().join(",");
const base = flatten(resources["zh-CN"].app);
for (const lang of langs) {
  for (const [key, value] of Object.entries(flatten(resources[lang].app))) {
    if (tokens(value) !== tokens(base[key])) throw new Error(`${lang}:${key}: interpolation mismatch`);
  }
}
// Parse TS/TSX, so comments and unrelated strings do not masquerade as calls.
function checkSource(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== "locales") checkSource(file);
    else if (entry.isFile() && /\.tsx?$/.test(file)) {
      const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ["t", "AppError"].includes(node.expression.text)
          || ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "AppError") {
          const key = node.arguments?.[0];
          if (key && ts.isStringLiteral(key) && !base[key.text]) throw new Error(`${file}: unknown key ${key.text}`);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
}
checkSource(path.resolve(dir, "../.."));
// Every Rust error code must exist in the app catalog, including non-throw results.
for (const name of fs.readdirSync(path.resolve(dir, "../../../src-tauri/src"))) {
  if (!name.endsWith(".rs")) continue;
  const source = fs.readFileSync(path.resolve(dir, "../../../src-tauri/src", name), "utf8");
  for (const match of source.matchAll(/"((?:errors|project|package)\.[a-zA-Z][a-zA-Z0-9]*)"/g)) {
    if (!base[match[1]]) throw new Error(`${name}: unknown Rust message ${match[1]}`);
  }
}
console.log(`i18n: ${reference.length} keys × ${langs.length} locales; placeholders, source keys, plurals and fallback passed`);
