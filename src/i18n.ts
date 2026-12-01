import i18n from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";
import { OFFICIAL_CATALOG } from "./library";
import enSdk from "./locales/sdk/en.json";
import esSdk from "./locales/sdk/es.json";
import ruSdk from "./locales/sdk/ru.json";
import jaSdk from "./locales/sdk/ja.json";
import ui from "./locales/ui.json";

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

// 界面文案的键全集，从 ui.json 的 en 段推出来。
// t() 只收这里的键，写错或漏翻在 tsc 阶段就报错，不用靠扫描源码去猜。
// en 是基准语言：新增文案先补 en，其余语种按同一套键补齐。
export type UiKey = keyof typeof ui.en;

// models 里一个型号说明现在是直接给字符串（旧格式是 { description }），两种都认。
type Glossary = { strings?: Record<string, string>; models?: Record<string, string | { description?: string }> };
type Vars = Record<string, string | number>;

const bundled: Record<Exclude<Locale, "zh">, Glossary> = {
  en: enSdk,
  es: esSdk,
  ru: ruSdk,
  ja: jaSdk,
};
const uiText = ui as Record<Exclude<Locale, "zh">, Record<string, string>>;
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
  // 查不到译文时静默返回键本身，正是界面上中俄混排的来源：用户看到一片中文，
  // 却不知道是缺译还是本来就这么写。开发环境直接抛错，逼着当场补；
  // 打包版本仍然降级成可读的标记，不让整个界面因为缺一条文案就打不开。
  parseMissingKeyHandler: (key) => {
    if (import.meta.env.DEV) throw new Error(`缺译文：${key}（${currentLocale()}）`);
    return key;
  },
  returnNull: false,
});

const patterns: { re: RegExp; key: string; names: string[] }[] = [
  { re: /^已下载 (\d+) 个型号。$/, key: "已下载 {count} 个型号。", names: ["count"] },
  { re: /^已连接 (.+)$/, key: "已连接 {name}", names: ["name"] },
  { re: /^软件可以更新到 (.+)，舵机扩展也可以更新。$/, key: "软件可以更新到 {version}，舵机扩展也可以更新。", names: ["version"] },
  { re: /^软件可以更新到 (.+)。$/, key: "软件可以更新到 {version}。", names: ["version"] },
  { re: /^新增 (.+)$/, key: "新增 {name}", names: ["name"] },
  { re: /^移除 (.+)$/, key: "移除 {name}", names: ["name"] },
  { re: /^有更新：(.+)$/, key: "有更新：{detail}", names: ["detail"] },
  { re: /^(.+) → (.+)$/, key: "{from} → {to}", names: ["from", "to"] },
  { re: /^正在下载到本程序：(.+)（(\d+)\/(\d+)）$/, key: "正在下载到本程序：{name}（{done}/{total}）", names: ["name", "done", "total"] },
  { re: /^已下载到本程序：(.+)（(\d+)\/(\d+)）$/, key: "已下载到本程序：{name}（{done}/{total}）", names: ["name", "done", "total"] },
  { re: /^范围：(.+)$/, key: "范围：{detail}", names: ["detail"] },
  { re: /^请输入 (.+)$/, key: "请输入 {detail}", names: ["detail"] },
  { re: /^位置需要是 (-?\d+) 到 (-?\d+) 之间的整数。$/, key: "位置需要是 {min} 到 {max} 之间的整数。", names: ["min", "max"] },
  { re: /^(\d+) 到 (-?\d+) 之间的整数$/, key: "{min} 到 {max} 之间的整数", names: ["min", "max"] },
  { re: /^ID 需要在 0 到 (\d+) 之间$/, key: "ID 需要在 0 到 {max} 之间", names: ["max"] },
  { re: /^参数读取失败：(.+)$/, key: "参数读取失败：{detail}", names: ["detail"] },
  { re: /^无法打开(.+)。(.+)$/, key: "无法打开{name}。{detail}", names: ["name", "detail"] },
  { re: /^无法访问 (.+)：(.+)$/, key: "无法访问 {url}：{detail}", names: ["url", "detail"] },
  { re: /^下载失败 (.+)：HTTP (\d+)$/, key: "下载失败 {url}：HTTP {status}", names: ["url", "status"] },
  { re: /^打开 (.+) 失败：(.+)$/, key: "打开 {name} 失败：{detail}", names: ["name", "detail"] },
  { re: /^切换波特率失败：(.+)$/, key: "切换波特率失败：{detail}", names: ["detail"] },
  { re: /^地址 (\d+) 读取失败$/, key: "地址 {address} 读取失败", names: ["address"] },
  { re: /^地址 (\d+) 回读长度不足$/, key: "地址 {address} 回读长度不足", names: ["address"] },
  { re: /^地址 (\d+) 写入失败$/, key: "地址 {address} 写入失败", names: ["address"] },
  { re: /^(.+) 是只读参数$/, key: "{name} 是只读参数", names: ["name"] },
  { re: /^没有动作 (.+)$/, key: "没有动作 {name}", names: ["name"] },
  { re: /^已执行(.+)$/, key: "已执行{name}", names: ["name"] },
  { re: /^这个型号没有(.+)$/, key: "这个型号没有{name}", names: ["name"] },
  { re: /^未知波特率编码 (.+)$/, key: "未知波特率编码 {name}", names: ["name"] },
  { re: /^扩展没有实现 (.+)$/, key: "扩展没有实现 {name}", names: ["name"] },
  { re: /^发送失败：(.+)$/, key: "发送失败：{detail}", names: ["detail"] },
  { re: /^接收失败：(.+)$/, key: "接收失败：{detail}", names: ["detail"] },
  { re: /^不支持的字节长度 (\d+)$/, key: "不支持的字节长度 {size}", names: ["size"] },
  { re: /^协议族 (.+) 由扩展函数处理$/, key: "协议族 {name} 由扩展函数处理", names: ["name"] },
  { re: /^未知运动字段 (.+)$/, key: "未知运动字段 {name}", names: ["name"] },
  { re: /^扩展里没有地址 (\d+)$/, key: "扩展里没有地址 {address}", names: ["address"] },
  { re: /^扩展 getInfo\(\) 无法解析：(.+)$/, key: "扩展 getInfo() 无法解析：{detail}", names: ["detail"] },
  { re: /^扩展 (.+) 返回值无法解析：(.+)$/, key: "扩展 {name} 返回值无法解析：{detail}", names: ["name", "detail"] },
  { re: /^扩展脚本执行失败：(.+)$/, key: "扩展脚本执行失败：{detail}", names: ["detail"] },
  { re: /^扩展调用失败：(.+)$/, key: "扩展调用失败：{detail}", names: ["detail"] },
  { re: /^扩展结果无法读取：(.+)$/, key: "扩展结果无法读取：{detail}", names: ["detail"] },
  { re: /^不支持扩展 API (.+)，请升级软件$/, key: "不支持扩展 API {version}，请升级软件", names: ["version"] },
  { re: /^寄存器 (.+) 的地址、宽度或比例无效$/, key: "寄存器 {name} 的地址、宽度或比例无效", names: ["name"] },
  { re: /^扩展初始化失败：(.+)$/, key: "扩展初始化失败：{detail}", names: ["detail"] },
  { re: /^扩展 (.+) 失败：(.+)$/, key: "扩展 {name} 失败：{detail}", names: ["name", "detail"] },
  { re: /^扩展返回值无效：(.+)$/, key: "扩展返回值无效：{detail}", names: ["detail"] },
  { re: /^encode 返回值无效：(.+)$/, key: "encode 返回值无效：{detail}", names: ["detail"] },
  { re: /^decode 返回值无效：(.+)$/, key: "decode 返回值无效：{detail}", names: ["detail"] },
  { re: /^目录不是合法的 JSON：(.+)$/, key: "目录不是合法的 JSON：{detail}", names: ["detail"] },
  { re: /^目录请求失败：HTTP (\d+)$/, key: "目录请求失败：HTTP {status}", names: ["status"] },
  { re: /^订阅请求失败：HTTP (\d+)$/, key: "订阅请求失败：HTTP {status}", names: ["status"] },
  { re: /^扩展请求失败：HTTP (\d+)$/, key: "扩展请求失败：HTTP {status}", names: ["status"] },
  { re: /^([A-Z0-9]+) 压缩包$/, key: "{ext} 压缩包", names: ["ext"] },
  { re: /^([A-Z0-9]+) 文件$/, key: "{ext} 文件", names: ["ext"] },
  { re: /^(.+) 个型号$/, key: "{count} 个型号", names: ["count"] },
  { re: /^(.+) 项变化$/, key: "{count} 项变化", names: ["count"] },
  { re: /^草稿保存于 (.+)$/, key: "草稿保存于 {time}", names: ["time"] },
  { re: /^失败 · (.+) · (.+)$/, key: "失败 · {name} · {detail}", names: ["name", "detail"] },
  { re: /^通过 · (.+)$/, key: "通过 · {name}", names: ["name"] },
  { re: /^运行全部测试（(\d+)）$/, key: "运行全部测试（{count}）", names: ["count"] },
  { re: /^(\d+) 字节 · 等待响应 (\d+) ms$/, key: "{count} 字节 · 等待响应 {ms} ms", names: ["count", "ms"] },
  { re: /^(\d+) 字节 · 发送后不等待响应$/, key: "{count} 字节 · 发送后不等待响应", names: ["count"] },
];

function currentLocale(): Locale {
  const language = i18n.resolvedLanguage || i18n.language;
  return locales.includes(language as Locale) ? language as Locale : "zh";
}

// 写死的文案必须是词表里的键：写错或漏翻，tsc 直接报错，不用等界面上看见中文混排。
// 但同样叫 t() 的还有另一类调用——运行时拼出来的文本（错误信息、扩展里的动态文案），
// 它们静态无法枚举，也不能要求出现在词表里。用条件类型区分：
//   K 是具体字面量  → 必须是 UiKey
//   K 是宽泛 string → 放行（确实来自运行时）
// 这样组件里那些 label:string 的 prop 不用一个个改类型，链条不会一路往下传。
type KeyArg<K extends string> = string extends K ? string : K extends UiKey ? K : never;

export function t<K extends string>(text: KeyArg<K>, vars?: Vars): string {
  return translate(text, vars);
}

function translate(text: string, vars?: Vars): string {
  if (!text) return text;
  let key = text;
  // 调用方显式给了占位值就以它为准，不再回头用正则从中文骨架里抠变量——
  // 否则像 "1.2.0 → 2.0.0" 这种版本号会被当成分隔符拆开，再去翻译版本号本身。
  let values = vars;
  if (!vars) {
    for (const pattern of patterns) {
      const match = text.match(pattern.re);
      if (!match) continue;
      key = pattern.key;
      values = Object.fromEntries(pattern.names.map((name, index) => [name, match[index + 1]]));
      break;
    }
  } else {
    key = text;
  }
  // 带 count 的键要交给 i18next 选复数形式（{key}_one / {key}_other / {key}_many …）。
  // 以前 count 只当普通插值变量传进去，所以英文永远显示 "1 models"。
  const plural = values?.count !== undefined && numeric(values.count) ? { count: Number(values.count) } : {};
  const translated = i18n.t(key, { ...values, ...plural, ns: ["app", "sdk"], defaultValue: key });
  return format(translated, values);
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
