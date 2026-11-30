import ts from "typescript";
import { readFile, writeFile } from "node:fs/promises";

const files = [
  "src/App.tsx",
  "src/ExtensionWorkbench.tsx",
  "src/BackButton.tsx",
  "src/WindowChrome.tsx",
  "src/Select.tsx",
];
const attributes = new Set(["aria-label", "placeholder", "title", "label"]);

function hasHan(text) {
  return /[\u4e00-\u9fff]/.test(text);
}

for (const file of files) {
  const source = await readFile(file, "utf8");
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits = [];
  function visit(node) {
    if (ts.isJsxText(node) && hasHan(node.text) && node.text.trim()) {
      const text = node.text.replace(/\s+/g, " ").trim();
      edits.push({ start: node.getStart(sf), end: node.end, text: `{t(${JSON.stringify(text)})}` });
    } else if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && attributes.has(node.name.text) && hasHan(node.initializer.text)) {
      const init = node.initializer;
      edits.push({ start: init.getStart(sf), end: init.end, text: `{t(${JSON.stringify(init.text)})}` });
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  edits.sort((a, b) => b.start - a.start);
  let next = source;
  for (const edit of edits) next = next.slice(0, edit.start) + edit.text + next.slice(edit.end);
  if (!next.includes('from "./i18n"') && edits.length) {
    next = `import { t } from "./i18n";\n${next}`;
  }
  await writeFile(file, next);
  console.log(`${file}: ${edits.length}`);
}
