import { createInstance } from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";
import { locales, localeNames, matchLocale, detectLocale, readStorage, writeStorage, type Locale } from "./i18n/config";
import { isGlossary, sdkBundle, type Glossary } from "./i18n/glossary";
import { isErrorMessage } from "./errors";
export { locales, localeNames, type Locale } from "./i18n/config";
import zhCN from "./locales/app/zh-CN.json";
import en from "./locales/app/en.json";
import es from "./locales/app/es.json";
import ru from "./locales/app/ru.json";
import ja from "./locales/app/ja.json";
import zhSdk from "./locales/sdk/zh-CN.json";
import enSdk from "./locales/sdk/en.json";
import esSdk from "./locales/sdk/es.json";
import ruSdk from "./locales/sdk/ru.json";
import jaSdk from "./locales/sdk/ja.json";

export const i18n = createInstance();

// UI copy uses stable keys in locales/app/<BCP 47>.json.
// Product glossary (registers, buttons, capabilities, model descriptions) uses locales/sdk.
// Names a person typed are shown as stored and are not passed to t().

type Catalog = typeof zhCN;
type Leaves<T, Prefix extends string = ""> = T extends string
  ? never
  : {
      [K in keyof T & string]: T[K] extends Record<string, unknown>
        ? Leaves<T[K], `${Prefix}${K}.`>
        : `${Prefix}${K}`;
    }[keyof T & string];
type PluralSuffix = "_zero" | "_one" | "_two" | "_few" | "_many" | "_other";
type AppLeaf = Leaves<Catalog>;
export type AppKey = AppLeaf extends infer Key
  ? Key extends `${infer Base}${PluralSuffix}`
    ? Key | Base
    : Key extends string
      ? Key
      : never
  : never;

export type Vars = Record<string, string | number>;

const bundledSdk: Record<Locale, Glossary> = {
  "zh-CN": zhSdk,
  en: enSdk,
  es: esSdk,
  ru: ruSdk,
  ja: jaSdk,
};

function normalize(language: string | undefined): Locale {
  return matchLocale(language) ?? "zh-CN";
}

function storedLocale(): Locale {
  return detectLocale(readStorage("xr-locale"), typeof navigator === "undefined" ? [] : navigator.languages);
}

function storedGlossary(locale: Locale): Glossary | null {
  const raw = readStorage(`xr-glossary-${locale}`);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isGlossary(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const resources = Object.fromEntries(locales.map((locale) => [locale, {
  app: { "zh-CN": zhCN, en, es, ru, ja }[locale],
  sdk: sdkBundle(bundledSdk[locale]),
}])) as Record<Locale, { app: Catalog; sdk: ReturnType<typeof sdkBundle> }>;

void i18n.use(initReactI18next).init({
  resources,
  lng: storedLocale(),
  fallbackLng: "zh-CN",
  supportedLngs: [...locales],
  load: "currentOnly",
  initAsync: false,
  ns: ["app", "sdk"],
  defaultNS: "app",
  interpolation: { escapeValue: false },
  returnNull: false,
  returnEmptyString: false,
  react: { useSuspense: false, bindI18nStore: "added removed" },
});

for (const locale of locales) {
  if (locale === "zh-CN") continue;
  const stored = storedGlossary(locale);
  if (stored) i18n.addResourceBundle(locale, "sdk", sdkBundle(stored), true, true);
}

function currentLocale(): Locale {
  return normalize(i18n.resolvedLanguage || i18n.language);
}

export function t(key: AppKey, vars?: Vars): string {
  if (!key) return "";
  // Variables are interpolation data, never i18next configuration from an extension.
  const text = vars ? i18n.t(key, { replace: vars, ...(typeof vars.count === "number" ? { count: vars.count } : {}) }) : i18n.t(key);
  return typeof text === "string" ? text : key;
}

export class AppError extends Error {
  readonly messageKey: AppKey;
  readonly vars?: Vars;

  constructor(messageKey: AppKey, vars?: Vars) {
    super(messageKey);
    this.name = "AppError";
    this.messageKey = messageKey;
    this.vars = vars;
  }
}

export function errorText(error: unknown): string {
  if (error instanceof AppError) return t(error.messageKey, error.vars);
  if (isErrorMessage(error)) {
    // Third parties cannot inject namespaces, return objects, or display arbitrary keys.
    if (!error.code.includes(":") && i18n.exists(error.code, { ns: "app", lng: "zh-CN" })) {
      const template = i18n.getResource("zh-CN", "app", error.code);
      if (typeof template === "string" && [...template.matchAll(/{{-?\s*([^},\s]+)/g)].every(match => match[1] in error.params)) {
        return t(error.code as AppKey, error.params);
      }
    }
    return t("errors.extensionReported");
  }
  const text = error instanceof Error ? error.message : String(error);
  const cleaned = text.replace(/^Error:\s*/, "");
  if (/Failed to fetch|NetworkError|Load failed|ECONN|ENOTFOUND|timed out/i.test(cleaned)) return t("library.networkFailed");
  return t("errors.internal");
}

export function listFormat(items: Iterable<string>): string {
  const list = [...items].filter((item) => item !== "");
  if (list.length === 0) return "";
  return new Intl.ListFormat(currentLocale(), { type: "unit", style: "short" }).format(list);
}

export function labelText(value: string): string {
  if (!value || !i18n.exists(value)) return value;
  return i18n.t(value);
}

const capabilityAliases: Record<string, string> = {
  位置: "position",
  速度: "speed",
  扭矩: "torque",
  电压: "voltage",
  温度: "temperature",
  电流: "current",
  中值: "center",
  负载: "torque",
};
const capabilityRoles = new Set(["position", "speed", "torque", "voltage", "temperature", "current", "center"]);

export function lexicon(entry: { key?: string; id?: string }, source: string): string {
  const key = entry.key || (entry.id ? `reg.${entry.id}` : "");
  if (!key || !i18n.exists(key, { ns: "sdk", keySeparator: false })) return source;
  return i18n.t(key, { ns: "sdk", keySeparator: false });
}

export function capabilityLabel(text: string): string {
  const role = capabilityRoles.has(text) ? text : capabilityAliases[text];
  if (!role) return text;
  const key = `cap.${role}`;
  return i18n.exists(key, { ns: "sdk", keySeparator: false }) ? i18n.t(key, { ns: "sdk", keySeparator: false }) : text;
}

export function modelText(id: string, description: string): string {
  const key = `model.${id}`;
  if (!i18n.exists(key, { ns: "sdk", keySeparator: false })) return description;
  return i18n.t(key, { ns: "sdk", keySeparator: false });
}

export function setLocale(next: Locale) {
  writeStorage("xr-locale", next);
  if (typeof document !== "undefined") document.documentElement.lang = next;
  void i18n.changeLanguage(next);
  if (next !== "zh-CN") void refreshGlossary(next);
}

export function useI18n() {
  const { i18n: instance } = useTranslation(["app", "sdk"]);
  const locale = normalize(instance.resolvedLanguage || instance.language);
  return { locale, setLocale, t, modelText, lexicon };
}

const pendingGlossaries = new Map<Locale, Promise<void>>();

export function refreshGlossary(next: Locale = currentLocale()): Promise<void> {
  if (next === "zh-CN") return Promise.resolve();
  const pending = pendingGlossaries.get(next);
  if (pending) return pending;
  const request = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(`https://ceoifung.github.io/servo_sdk/extensions/locales/${next}.json`, {
        cache: "no-cache", signal: controller.signal,
      });
      if (!response.ok) return;
      const data: unknown = await response.json();
      if (!isGlossary(data)) return;
      // Rebuild from the offline baseline so removed remote keys cannot linger.
      i18n.removeResourceBundle(next, "sdk");
      i18n.addResourceBundle(next, "sdk", { ...sdkBundle(bundledSdk[next]), ...sdkBundle(data) });
      writeStorage(`xr-glossary-${next}`, JSON.stringify(data));
    } catch {
      // Offline and invalid updates leave the last usable glossary available.
    } finally {
      clearTimeout(timeout);
    }
  })().finally(() => pendingGlossaries.delete(next));
  pendingGlossaries.set(next, request);
  return request;
}

if (typeof document !== "undefined") {
  document.documentElement.lang = currentLocale();
  if (currentLocale() !== "zh-CN") void refreshGlossary(currentLocale());
}
