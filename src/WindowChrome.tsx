import { t, useI18n } from "./i18n";
import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import appIcon from "../src-tauri/icons/128x128.png";

export function WindowChrome({ onError }: { onError: (message: string) => void }) {
  const { locale } = useI18n();
  const desktop = "__TAURI_INTERNALS__" in window;
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (desktop) void getCurrentWindow().setTitle(t("app.xiaorBusServoTerminal")).catch(() => undefined);
  }, [desktop, locale]);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    const sync = () => void getCurrentWindow().isMaximized().then((value) => { if (active) setMaximized(value); }).catch(() => undefined);
    sync();
    window.addEventListener("resize", sync);
    return () => { active = false; window.removeEventListener("resize", sync); };
  }, [desktop]);

  function act(action: "minimize" | "toggleMaximize" | "close" | "startDragging") {
    if (!desktop) return;
    void getCurrentWindow()[action]().catch(() => onError(t("app.windowActionDidNotFinishTry")));
  }

  return <header className="window-bar" onPointerDown={(event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    act(event.detail === 2 ? "toggleMaximize" : "startDragging");
  }}>
    <div className="window-title"><img className="app-icon" src={appIcon} alt="" /><strong>{t("app.xiaorBusServoTerminal")}</strong><span className="version">{__APP_VERSION__}</span></div>
    <div className="window-controls" onPointerDown={(event) => event.stopPropagation()}>
      <button type="button" aria-label={t("app.minimizeWindow")} disabled={!desktop} onClick={() => act("minimize")}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" /></svg></button>
      <button type="button" aria-label={maximized ? t("app.restoreWindow") : t("app.maximizeWindow")} disabled={!desktop} onClick={() => act("toggleMaximize")}><svg viewBox="0 0 16 16" aria-hidden="true">{maximized ? <path d="M5 3h8v8M3 5h8v8H3Z" /> : <path d="M3.5 3.5h9v9h-9Z" />}</svg></button>
      <button type="button" className="window-close" aria-label={t("app.closeWindow")} disabled={!desktop} onClick={() => act("close")}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg></button>
    </div>
  </header>;
}
