import i18n from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";
import { OFFICIAL_CATALOG } from "./library";
import enSdk from "./locales/sdk/en.json";
import esSdk from "./locales/sdk/es.json";
import ruSdk from "./locales/sdk/ru.json";
import jaSdk from "./locales/sdk/ja.json";
import enUi from "./locales/ui/en.json";

export const locales = ["zh", "en", "es", "ru", "ja"] as const;
export type Locale = (typeof locales)[number];

export const localeNames: Record<Locale, string> = {
  zh: "中文",
  en: "English",
  es: "Español",
  ru: "Русский",
  ja: "日本語",
};

const htmlLang: Record<Locale, string> = { zh: "zh-CN", en: "en", es: "es", ru: "ru", ja: "ja" };

// models 里一个型号说明现在是直接给字符串（旧格式是 { description }），两种都认。
type Glossary = { strings?: Record<string, string>; models?: Record<string, string | { description?: string }> };
type Vars = Record<string, string | number>;

// locales/ui/ 下的文件自动收集，加一门语言只要往里放个 <代码>.json，
// 不用再改这个文件里的 import 清单——少一处会忘记同步的地方。
// 桌面应用要能离线用，所以仍然是打包进去的静态资源，不是运行时去网上取。
const uiFiles = import.meta.glob<Record<string, string>>("./locales/ui/*.json", { eager: true, import: "default" });
const uiText = Object.fromEntries(
  Object.entries(uiFiles).map(([file, content]) => [file.replace(/^.*\/(\w+)\.json$/, "$1"), content]),
) as Record<Exclude<Locale, "zh">, Record<string, string>>;

const bundled: Record<Exclude<Locale, "zh">, Glossary> = {
  en: enSdk,
  es: esSdk,
  ru: ruSdk,
  ja: jaSdk,
};
const storage = typeof localStorage === "undefined" ? null : localStorage;

function storedLocale(): Locale {
  const value = storage?.getItem("xr-locale");
  return locales.includes(value as Locale) ? value as Locale : "zh";
}

function storedGlossary(locale: Exclude<Locale, "zh">): Glossary | null {
  const raw = storage?.getItem(`xr-glossary-${locale}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Glossary;
    return parsed?.strings ? parsed : null;
  } catch {
    return null;
  }
}

function sdkBundle(glossary: Glossary) {
  const resources: Record<string, string> = { ...(glossary.strings || {}) };
  for (const [id, model] of Object.entries(glossary.models || {})) {
    const description = typeof model === "string" ? model : model?.description;
    if (description) resources[`model.${id}`] = description;
  }
  return resources;
}

// 扩展里同一句中文可能既出现在公共词表（btn.move）又出现在寄存器词表（reg.move），
// 两处措辞不一定一样。所以遇到带 key/id 的条目时优先用它自己的键，原文只作兜底。
export function lexicon(entry: { key?: string; id?: string }, text: string) {
  const key = entry.key || (entry.id ? `reg.${entry.id}` : "");
  return key ? t(key) === key ? t(text) : t(key) : t(text);
}

// 首页能力标签存的是 role 名（position/center/…），可能来自扩展，也可能来自应用自己。
// 译文在 sdk 词表的 cap.* 里，四门语言都齐；键是运行时拼的，所以走 translate() 而不是受键名约束的 t()。
//
// 但 0.2.2 及更早存进 IndexedDB 的能力值是中文（当时 ROLE_LABEL 直接映射成中文），
// 这些老数据升级后还在，只认 role 名的话会在外语界面上原样显示中文。
// 所以先把中文反查回 role，认不出来的原样交给 translate()：能命中词表就翻，命中不了就显示原文。
const capabilityAliases: Record<string, string> = {
  位置: "position", 速度: "speed", 扭矩: "torque",
  电压: "voltage", 温度: "temperature", 电流: "current",
  中值: "center", 负载: "torque", // 目录里 d029 用「负载」，实际对应 torque
};
const capabilityRoles = new Set(["position", "speed", "torque", "voltage", "temperature", "current", "center"]);
export function capabilityLabel(text: string) {
  const role = capabilityRoles.has(text) ? text : capabilityAliases[text];
  return translate(role ? `cap.${role}` : text);
}

const resources = Object.fromEntries(locales.map((locale) => [locale, {
  app: locale === "zh" ? {} : uiText[locale],
  sdk: locale === "zh" ? {} : sdkBundle(storedGlossary(locale) || bundled[locale]),
}])) as Record<Locale, { app: Record<string, string>; sdk: Record<string, string> }>;

void i18n.use(initReactI18next).init({
  resources,
  lng: storedLocale(),
  fallbackLng: "zh",
  supportedLngs: [...locales],
  ns: ["app", "sdk"],
  defaultNS: "app",
  fallbackNS: "sdk",
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false, prefix: "{", suffix: "}" },
  // 查不到时不抛错、不静默，交给上层统一处理：界面文案缺译文由构建期拦，
  // 运行时看到的就是原文。抛错会误伤用户自己的数据（型号名、按钮名），
  // 那些本来就不该出现在词表里。
  parseMissingKeyHandler: (key) => key,
  returnNull: false,
});

function currentLocale(): Locale {
  const language = i18n.resolvedLanguage || i18n.language;
  return locales.includes(language as Locale) ? language as Locale : "zh";
}

// ── 三类字符串，混在一起是 i18n 出问题的根源 ──────────────────────────
//
// 1. 界面文案：源码里写死的，必须每门语言都有译文。
//    键是编译期字面量，用 t()；写错或漏加，tsc 直接报错。
//
// 2. 运行时文案：错误信息、扩展脚本回调里拼出来的句子。
//    静态列不出全集，不能要求进词表。用 t() 传 string 变量，查得到就翻，查不到原样返回。
//
// 3. 用户数据：型号名、按钮名、寄存器名。
//    这些是用户自己起的，任何语言下都该原样显示，绝不能翻。用 raw()，不要传进 t()。
//
// 第 3 类以前也走 t()，结果「我的舵机」这种名字被当成缺译去查词表，
// 查不到又原样显示，看着像翻译坏了，其实根本没有该翻的东西。
// en 是基准语言：新增文案先补 en，其余语言按同一套键补齐。
// 键全集从 en 的 json 推出来，加一条文案不用改任何类型定义。
export type UiKey = keyof typeof enUi;

// 写死的文案必须是词表里的键：写错或漏翻，tsc 直接报错，不用等界面上看见中文混排。
// 但同样叫 t() 的还有第 2 类——运行时拼出来的文本，静态无法枚举。
// 用条件类型区分：
//   K 是具体字面量  → 必须是 UiKey
//   K 是宽泛 string → 放行（确实来自运行时）
// 这样组件里那些 label:string 的 prop 不用一个个改类型，链条不会一路往下传。
type KeyArg<K extends string> = string extends K ? string : K extends UiKey ? K : never;

export function t<K extends string>(text: KeyArg<K>, vars?: Vars): string {
  return translate(text, vars);
}

// 用户数据专用：明确表示「不要翻译」。
// 调用点写成 raw(name) 一眼能看出意图，也不会被误加进词表检查。
export function raw(text: string): string {
  return text;
}

function translate(text: string, vars?: Vars): string {
  if (!text) return text;
  // 带 count 的键要交给 i18next 选复数形式（{key}_one / {key}_other / {key}_many …）。
  // 以前 count 只当普通插值变量传进去，所以英文永远显示 "1 models"。
  const plural = vars?.count !== undefined && numeric(vars.count) ? { count: Number(vars.count) } : {};
  const translated = i18n.t(text, { ...vars, ...plural, ns: ["app", "sdk"], defaultValue: text });
  return format(translated, vars);
}

function numeric(value: string | number) {
  return typeof value === "number" || /^-?\d+$/.test(String(value));
}

function format(template: string, vars?: Vars) {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (token, name) => (vars[name] === undefined ? token : String(vars[name])));
}

export function modelText(id: string, description: string) {
  if (currentLocale() === "zh") return description;
  return i18n.t(`model.${id}`, { ns: "sdk", defaultValue: description });
}

export function setLocale(next: Locale) {
  storage?.setItem("xr-locale", next);
  if (typeof document !== "undefined") document.documentElement.lang = htmlLang[next];
  void i18n.changeLanguage(next);
  if (next !== "zh") void refreshGlossary(next);
}

export function useI18n() {
  const { i18n: instance } = useTranslation();
  const language = instance.resolvedLanguage || instance.language;
  const locale = locales.includes(language as Locale) ? language as Locale : "zh";
  return { locale, setLocale, t, modelText, lexicon };
}

export async function refreshGlossary(next: Locale = currentLocale()) {
  if (next === "zh") return;
  try {
    const response = await fetch(OFFICIAL_CATALOG.replace(/catalog\.json(\?.*)?$/, `locales/${next}.json`), { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json() as Glossary;
    if (!data?.strings) return;
    storage?.setItem(`xr-glossary-${next}`, JSON.stringify(data));
    i18n.addResourceBundle(next, "sdk", sdkBundle(data), true, true);
  } catch {
    /* The bundled glossary remains available offline. */
  }
}

if (typeof document !== "undefined") {
  document.documentElement.lang = htmlLang[currentLocale()];
  if (currentLocale() !== "zh") void refreshGlossary(currentLocale());
}
