import { useRef, useState, type InputHTMLAttributes } from "react";
import { t, useI18n } from "./i18n";

export function FileInput({ onChange, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState<string[]>([]);
  return <span className="file-input">
    <input {...props} ref={input} type="file" hidden onChange={event => {
      setNames(Array.from(event.target.files ?? [], file => file.name));
      onChange?.(event);
    }} />
    <button type="button" className="secondary" disabled={props.disabled} onClick={() => input.current?.click()}>{t("editor.chooseFile")}</button>
    <span>{names.length ? names.join(", ") : t("editor.noFileSelected")}</span>
  </span>;
}
