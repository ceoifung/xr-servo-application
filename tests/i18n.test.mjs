import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
after(() => server.close());
const config = await server.ssrLoadModule("/src/i18n/config.ts");
const glossary = await server.ssrLoadModule("/src/i18n/glossary.ts");

test("saved language takes priority; regional system locales match supported languages", () => {
  assert.equal(config.detectLocale("ja", ["en-US"]), "ja");
  assert.equal(config.detectLocale(null, ["de-DE", "es-MX"]), "es");
  assert.equal(config.detectLocale("invalid", ["en-US"]), "en");
  assert.equal(config.detectLocale(null, ["zh-Hans-CN"]), "zh-CN");
  assert.equal(config.detectLocale(null, []), "zh-CN");
});

test("glossary boundary rejects malformed and dangerous keys; dotted IDs stay literal", () => {
  for (const value of [null, [], { strings: [] }, { strings: { x: 2 } }, { strings: { x: "" } },
    { strings: { "__proto__.x": "bad" } }, { strings: {}, models: { x: {} } }]) {
    assert.equal(glossary.isGlossary(value), false);
  }
  const valid = { strings: { "reg.vendor.position": "Position" }, models: { "vendor.model": { description: "Servo" } } };
  assert.equal(glossary.isGlossary(valid), true);
  assert.equal(glossary.sdkBundle(valid)["model.vendor.model"], "Servo");
});

test("remote glossary updates deduplicate requests, notify subscribers and survive invalid updates", async () => {
  const runtime = await server.ssrLoadModule("/src/i18n.ts");
  const { i18n } = runtime;
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let added = 0;
  const listener = () => added++;
  i18n.store.on("added", listener);
  globalThis.fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ strings: { "reg.vendor.position": "Remote position" } }) };
  };
  try {
    await Promise.all([runtime.refreshGlossary("en"), runtime.refreshGlossary("en")]);
    assert.equal(calls, 1);
    assert.ok(added > 0);
    runtime.setLocale("en");
    assert.equal(runtime.lexicon({ id: "vendor.position" }, "Original"), "Remote position");
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ strings: [] }) });
    await runtime.refreshGlossary("en");
    assert.equal(runtime.lexicon({ id: "vendor.position" }, "Original"), "Remote position");
    assert.equal(runtime.lexicon({ key: "custom.unknown" }, "User name"), "User name");
  } finally {
    globalThis.fetch = originalFetch;
    i18n.store.off("added", listener);
    runtime.setLocale("zh-CN");
  }
});

test("IPC and third-party messages translate at display time in all five languages", async () => {
  const runtime = await server.ssrLoadModule("/src/i18n.ts");
  const message = { code: "project.deviceReturnedError", params: { status: 7 } };
  const translations = new Set();
  for (const locale of config.locales) {
    await runtime.i18n.changeLanguage(locale);
    const translated = runtime.errorText(message);
    assert.ok(translated.includes("7"));
    assert.ok(!translated.includes("{{"));
    translations.add(translated);
    assert.equal(runtime.errorText({ code: message.code, params: { status: 7, lng: "zh-CN", ns: "sdk", defaultValue: "wrong" } }), translated);
    assert.notEqual(runtime.errorText({ code: "errors.readOnly", params: {} }), "errors.readOnly");
    for (const invalid of [{ code: "unknown.thirdParty", params: {} }, { code: "sdk:reg.id", params: {} },
      { code: "project.deviceReturnedError", params: {} }, { code: "editor", params: {} }]) {
      assert.equal(runtime.errorText(invalid), runtime.t("errors.extensionReported"));
    }
    assert.equal(runtime.errorText(new Error("任意第三方异常")), runtime.t("errors.internal"));
  }
  assert.equal(translations.size, 5);
  await runtime.i18n.changeLanguage("zh-CN");
});

test("Worker forwards structured throws and converts legacy decoder errors", async () => {
  const originalSelf = globalThis.self;
  const messages = [];
  globalThis.self = { postMessage: message => messages.push(message) };
  try {
    await server.ssrLoadModule("/src/extension-worker.ts");
    const source = `globalThis.Extension = class {
      getInfo(){return {apiVersion:2};}
      encode(){return {tx:[1],expectResponse:true,timeoutMs:100};}
      decode(){return {status:'frame', consumed:1,error:'旧扩展错误'};}
    }`;
    self.onmessage({ data: { source, request: {}, chunks: [[1]] } });
    assert.equal(messages.pop().result.results[0].error.code, "errors.extensionReported");
    self.onmessage({ data: { source: `throw {code:'project.deviceReturnedError',params:{status:9}}` } });
    assert.deepEqual(messages.pop().error, { code: "project.deviceReturnedError", params: { status: 9 } });
    delete globalThis.Extension;
  } finally { globalThis.self = originalSelf; }
});
