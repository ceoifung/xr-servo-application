import { locales, localeNames, t, useI18n, type Locale } from "./i18n";
import { Select } from "./Select";

export function LanguageSelect({ className = "" }: { className?: string }) {
  const { locale, setLocale } = useI18n();
  return <Select label={t("app.language")} value={locale} className={className}
    options={locales.map(value => ({ value, label: localeNames[value] }))}
    onChange={value => setLocale(value as Locale)} />;
}
