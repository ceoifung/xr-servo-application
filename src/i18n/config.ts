// Shared with build-time checks and SDK synchronization. No browser side effects.
export const locales = ["zh-CN", "en", "es", "ru", "ja"] as const;
export type Locale = (typeof locales)[number];
export const localeNames: Record<Locale, string> = {
  "zh-CN": "简体中文", en: "English", es: "Español", ru: "Русский", ja: "日本語",
};

export function matchLocale(language: string | undefined): Locale | undefined {
  if (!language) return undefined;
  const tag = language.replaceAll("_", "-").toLowerCase();
  // Traditional Chinese is not a supported translation; use the product fallback.
  if (/^zh(?:-|$)/.test(tag)) return "zh-CN";
  return locales.find(locale => locale.toLowerCase() === tag || locale === tag.split("-")[0]);
}

export function detectLocale(saved: string | null, languages: readonly string[]): Locale {
  return matchLocale(saved ?? undefined) ?? languages.map(matchLocale).find(Boolean) ?? "zh-CN";
}

// Accessing localStorage itself can throw in restricted WebViews.
export function readStorage(key: string): string | null {
  try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
}
export function writeStorage(key: string, value: string): void {
  try { globalThis.localStorage?.setItem(key, value); } catch { /* Session still works. */ }
}
