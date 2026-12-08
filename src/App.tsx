import { LanguageSelect } from "./LanguageSelect";
import { capabilityLabel, errorText, lexicon, listFormat, modelText, t, useI18n } from "./i18n";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { api, resolvePackageResources } from "./api";
import { Select } from "./Select";
import { ExtensionWorkbench } from "./ExtensionWorkbench";
import { newProject } from "./extension-project";
import { readEditorDraft, type EditorDraft } from "./library";
import { WindowChrome } from "./WindowChrome";
import { BackButton } from "./BackButton";
import { APP_REPO, OFFICIAL_CATALOG, SERVO_SDK_REPO, checkAppUpdate, deletePackages, diffCatalog, downloadSubscription, exportLocalPackage, importLocalPackage, listSubscription, loadLibrary, readPackage, releasePage, restartApp, saveLocal, saveOfficial, savePackage, saveUsers, withLocalCovers, type DownloadProgress, type UpdateChange, type UpdateSource, type UserSubscription } from "./library";
import type { CatalogEntry, ExtensionInfo, ParameterRow, RegisterValue, Sample } from "./types";

type Page = "shelf" | "subscribe";
type HistoryPoint = { time: number; value: number };
type TelemetryHistory = Record<string, HistoryPoint[]>;
type SeriesItem = { key: string; id?: string; name: string; unit: string; role: string; chart: boolean; chartDefault?: boolean; gauge?: { min: number; max: number } | null };

function liveItems(info: ExtensionInfo): SeriesItem[] {
  const fromRows = (info.rows || []).filter((item) => item.chart || item.gauge);
  if (fromRows.length) {
    return fromRows.map((item) => ({
      key: item.id,
      id: item.id,
      name: item.name,
      unit: item.unit || "",
      role: item.role || "",
      chart: !!item.chart,
      chartDefault: item.chartDefault,
      gauge: item.gauge,
    }));
  }
  return info.registers.filter((item) => item.chart || item.gauge).map((item) => ({
    key: String(item.address),
    id: item.id,
    name: item.name,
    unit: item.unit || "",
    role: item.role || "",
    chart: !!item.chart,
    chartDefault: item.chartDefault,
    gauge: item.gauge,
  }));
}
type WriteStatus = { tone: "pending" | "ok" | "bad"; text: unknown };

function GithubMark() {
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82A7.68 7.68 0 0 1 8 4.77c.68.003 1.36.092 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>;
}

function summarize(changes: UpdateChange[]) {
  const text = changes.map((item) => {
    if (item.kind === "added") return t("app.added", { name: item.name });
    if (item.kind === "removed") return t("app.removed", { name: item.name });
    if (item.content) return `${item.name} ${t("app.contentsChanged")}`;
    if (item.from && item.to) return `${item.name} ${t("app.versionRange", { from: item.from, to: item.to })}`;
    if (item.from) return `${item.name} ${t("app.versionToCurrent", { version: item.from })}`;
    return `${item.name} ${t("app.previous", { version: item.to || "" })}`;
  });
  const summary = listFormat(text);
  return summary.length > 72 ? t("app.changes", { count: changes.length }) : summary;
}

function savedText(entries: CatalogEntry[]) {
  if (entries.length === 1) return entries[0].version ? `${entries[0].name} ${entries[0].version}` : entries[0].name;
  return t("app.models", { count: entries.length });
}

function hostedByOfficial(entries: CatalogEntry[]) {
  const origin = new URL(OFFICIAL_CATALOG).origin;
  return entries.length > 0 && entries.every((item) => {
    try {
      return new URL(item.url).origin === origin;
    } catch {
      return false;
    }
  });
}

function DownloadDialog({ task }: { task: { label: string; done: number; total: number; kind: "read" | "download" } }) {
  const ratio = task.total > 0 ? Math.min(100, Math.round((task.done / task.total) * 100)) : 0;
  const title = task.kind === "read" ? t("app.reading") : t("app.downloading");
  return (
    <div className="scrim">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="progress-title">
        <h2 id="progress-title">{title}</h2>
        <p>{task.label}</p>
        {task.total > 0 && <div className="meter" aria-hidden="true"><span style={{ width: `${task.done === 0 ? 8 : ratio}%` }} /></div>}
      </div>
    </div>
  );
}

export function App() {
  const { locale } = useI18n();
  const [editor, setEditor] = useState<EditorDraft | null | undefined>(undefined);
  const [page, setPage] = useState<Page>("shelf");
  const [official, setOfficial] = useState<CatalogEntry[]>([]);
  const [users, setUsers] = useState<UserSubscription[]>([]);
  const [local, setLocal] = useState<CatalogEntry[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [draftUrl, setDraftUrl] = useState("");
  const [modelQuery, setModelQuery] = useState("");
  const [active, setActive] = useState<{ entry: CatalogEntry; info: ExtensionInfo } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: unknown; tone: "ok" | "bad" | "neutral" } | null>(null);
  const [task, setTask] = useState<{ label: string; done: number; total: number; kind: "read" | "download" } | null>(null);
  const [working, setWorking] = useState(false);
  const [officialUpdates, setOfficialUpdates] = useState<UpdateChange[]>([]);
  const [userUpdates, setUserUpdates] = useState<Record<string, UpdateChange[]>>({});
  const [appUpdate, setAppUpdate] = useState<UpdateSource | null>(null);
  const toastSeq = useRef(0);
  const busy = useRef(false);
  const packageInput = useRef<HTMLInputElement>(null);

  function showToast(text: unknown, tone?: "ok" | "bad" | "neutral") {
    // 以前靠中文字面量 "已" 猜语气，换语言后就失效了。默认给中性，让调用方显式指定。
    setToast({ id: ++toastSeq.current, text, tone: tone ?? "neutral" });
  }

  useEffect(() => {
    document.title = t("app.xiaorBusServoTerminal");
  }, [locale]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function applyLibrary(nextOfficial: CatalogEntry[], nextUsers: UserSubscription[], nextCovers: Record<string, string>, nextLocal: CatalogEntry[] = local) {
    setOfficial(nextOfficial);
    setUsers(nextUsers);
    setCovers(nextCovers);
    setLocal(nextLocal);
  }

  async function run(work: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      await work();
    } finally {
      busy.current = false;
      setWorking(false);
      setTask(null);
    }
  }

  function reportDownload(event: DownloadProgress) {
    const reading = !event.total || !event.name;
    const label = reading
      ? t("app.readingSubscription")
      : event.done >= event.total
        ? t("app.savedInThisApp", { name: event.name, done: event.total, total: event.total })
        : t("app.savingInThisApp", { name: event.name, done: event.done + 1, total: event.total });
    setTask({ label, done: event.done, total: event.total, kind: reading ? "read" : "download" });
  }

  async function dropUnused(previous: string[]) {
    const library = await loadLibrary();
    const keep = new Set([
      ...library.official.map((item) => item.url),
      ...library.users.flatMap((item) => item.entries.map((entry) => entry.url)),
      ...library.local.map((item) => item.url),
    ]);
    await deletePackages(previous.filter((item) => !keep.has(item)));
  }

  async function pullSubscription(url: string, target: "official" | "user") {
    const entries = await downloadSubscription(url, reportDownload);
    if (target === "official") {
      const previous = (await loadLibrary()).official.map((item) => item.url);
      await saveOfficial(entries);
      await dropUnused(previous);
      setOfficialUpdates([]);
    } else {
      const saved = await loadLibrary();
      const previous = saved.users.find((item) => item.url === url)?.entries.map((item) => item.url) || [];
      const next = saved.users.some((item) => item.url === url)
        ? saved.users.map((item) => (item.url === url ? { url, entries } : item))
        : [{ url, entries }, ...saved.users];
      await saveUsers(next);
      await dropUnused(previous);
      setUserUpdates((current) => ({ ...current, [url]: [] }));
    }
    const library = await loadLibrary();
    applyLibrary(library.official, library.users, library.covers, library.local);
    return entries;
  }

  async function changesFor(url: string, current: CatalogEntry[]) {
    const listed = await listSubscription(url);
    const changes = diffCatalog(current, listed.entries);
    if (!listed.script) return changes;
    const saved = await readPackage(url);
    if (saved && saved.source !== listed.script && !changes.some((item) => item.kind !== "removed")) {
      return [...changes, { name: listed.entries[0]?.name || t("app.thisModel"), kind: "updated" as const, content: true }];
    }
    return changes;
  }

  async function checkAppUpdates(announce: boolean) {
    const work = async () => {
      if (announce) showToast(t("app.checkingForNewVersion"), "neutral");
      const result = await checkAppUpdate();
      setAppUpdate(result.source);
      if (!announce) return;
      showToast(result.message, result.tone);
    };
    if (announce) await run(work);
    else await work();
  }

  async function checkExtensionUpdates(announce: boolean) {
    const work = async () => {
      if (announce) showToast(t("app.checkingForNewVersion"), "neutral");
      const saved = await loadLibrary();
      let officialDiff: UpdateChange[] = [];
      try {
        officialDiff = await changesFor(OFFICIAL_CATALOG, saved.official);
      } catch (error) {
        if (announce) showToast(error);
        return;
      }
      const nextUser: Record<string, UpdateChange[]> = {};
      let failed = false;
      for (const subscription of saved.users) {
        try {
          nextUser[subscription.url] = await changesFor(subscription.url, subscription.entries);
        } catch {
          failed = true;
          nextUser[subscription.url] = [];
        }
      }
      setOfficialUpdates(officialDiff);
      setUserUpdates(nextUser);
      if (!announce) return;
      const count = officialDiff.length + Object.values(nextUser).reduce((sum, item) => sum + item.length, 0);
      if (failed) showToast(t("app.someSubscriptionsCouldNotBeChecked"));
      else showToast(count === 0 ? t("common.alreadyUpToDate") : t("app.servoExtensionsCanBeUpdated"), count === 0 ? "ok" : "neutral");
    };
    if (announce) await run(work);
    else await work();
  }

  async function downloadApp() {
    if (!appUpdate) {
      showToast(t("app.thereIsNoInstallerToDownload"));
      return;
    }
    await run(async () => {
      try {
        showToast(t("app.downloadingInstallerDoNotCloseApp"), "neutral");
        await appUpdate.install((percent) => setTask({ label: t("app.appDownloadProgress"), done: percent, total: 100, kind: "download" }));
        setTask({ label: t("app.installingNewVersion"), done: 100, total: 100, kind: "download" });
        setAppUpdate(null);
        showToast(t("app.newVersionIsInstalledRestarting"), "ok");
        await restartApp();
      } catch (error) {
        showToast(error);
      } finally {
        setTask(null);
      }
    });
  }

  async function openReleaseNote() {
    if (!appUpdate) return;
    try {
      await api.openExternal(releasePage(appUpdate.version));
      showToast(t("app.openedReleaseNotes"), "ok");
    } catch (error) {
      showToast(error);
    }
  }

  async function updateOfficial() {
    await run(async () => {
      try {
        await pullSubscription(OFFICIAL_CATALOG, "official");
        showToast(t("app.servoExtensionsUpdated"), "ok");
      } catch (error) {
        showToast(error);
      }
    });
  }

  async function updateUser(url: string) {
    await run(async () => {
      try {
        await pullSubscription(url, "user");
        showToast(t("app.servoExtensionsUpdated"), "ok");
      } catch (error) {
        showToast(error);
      }
    });
  }

  async function applyAllUpdates() {
    await run(async () => {
      try {
        if (officialUpdates.length > 0) await pullSubscription(OFFICIAL_CATALOG, "official");
        for (const subscription of users) {
          if ((userUpdates[subscription.url] || []).length > 0) await pullSubscription(subscription.url, "user");
        }
        showToast(t("app.servoExtensionsUpdated"), "ok");
      } catch (error) {
        showToast(error);
      }
    });
  }

  useEffect(() => {
    void (async () => {
      const saved = await loadLibrary();
      applyLibrary(saved.official, saved.users, saved.covers, saved.local);
      if (import.meta.env.VITE_OFFICIAL_CATALOG || !hostedByOfficial(saved.official)) {
        await run(async () => {
          try {
            await pullSubscription(OFFICIAL_CATALOG, "official");
          } catch (error) {
            showToast(error);
          }
        });
      }
      void checkExtensionUpdates(false);
      void checkAppUpdates(false);
    })();
  }, []);

  async function openEntry(entry: CatalogEntry) {
    try {
      const cached = await readPackage(entry.url);
      const source = cached?.source || await api.fetchText(entry.url);
      if (!cached) await savePackage(entry.url, { source, cover: "", assets:{} });
      const info = await api.installExtension(source, entry.url);
      setActive({ entry, info:resolvePackageResources(info,cached?.assets) });
    } catch (error) {
      showToast(error);
    }
  }

  async function subscribe() {
    const url = draftUrl.trim();
    if (!/^https?:\/\/\S+$/.test(url)) {
      showToast(t("app.thatAddressIsNotValidCheck"));
      return;
    }
    if (url === OFFICIAL_CATALOG) {
      showToast(t("app.thatIsOfficialSubscriptionItCannot"));
      return;
    }
    if (users.some((item) => item.url === url)) {
      showToast(t("app.thisSubscriptionIsAlreadyAdded"));
      return;
    }
    await run(async () => {
      try {
        const entries = await pullSubscription(url, "user");
        setDraftUrl("");
        showToast(t("app.downloadedModels", { count: entries.length }), "ok");
      } catch (error) {
        showToast(error);
      }
    });
  }

  async function unsubscribe(url: string) {
    const next = users.filter((item) => item.url !== url);
    const kept = new Set<string>([...official, ...next.flatMap((item) => item.entries)].map((item) => item.url));
    const removed = users.find((item) => item.url === url)?.entries.map((item) => item.url).filter((item) => !kept.has(item)) || [];
    await deletePackages(removed);
    await saveUsers(next);
    const library = await loadLibrary();
    applyLibrary(official, next, library.covers, library.local);
    showToast(removed.length > 0 ? t("app.unsubscribedAndRemovedExtensionsThatBelonged") : t("app.unsubscribedTheseModelsRemainBecauseOther"), "ok");
  }

  async function importPackage(file: File) {
    await run(async () => {
      setTask({ label: t("app.readingExtensionPackage"), done: 0, total: 0, kind: "read" });
      try {
        await importLocalPackage(file);
        const library = await loadLibrary();
        applyLibrary(library.official, library.users, library.covers, library.local);
        showToast(t("app.loadedLocallyOpenItFromServos"), "ok");
      } catch (error) {
        showToast(error);
      }
    });
  }

  async function removeLocal(url: string) {
    const next = local.filter((item) => item.url !== url);
    await deletePackages([url]);
    await saveLocal(next);
    const library = await loadLibrary();
    applyLibrary(official, users, library.covers, next);
    showToast(t("app.removedLocalExtension"), "ok");
  }

  async function exportPackage(entry: CatalogEntry) {
    try {
      await exportLocalPackage(entry);
      showToast(t("app.exportedExtensionPackage"), "ok");
    } catch (error) {
      showToast(error);
    }
  }

  const hasUpdates = officialUpdates.length > 0 || Object.values(userUpdates).some((item) => item.length > 0);
  const remote = [...official, ...users.flatMap((item) => item.entries.filter((entry) => !official.some((model) => model.url === entry.url)))];
  const shelf = withLocalCovers(
    [...remote, ...local.filter((entry) => !remote.some((model) => model.url === entry.url))],
    covers,
  );
  // capabilities 可能缺失（老数据、或订阅目录里没带），这里一律按空数组算，
  // 否则展开 undefined 会让整个页面白屏。
  const capabilitiesOf = (entry: CatalogEntry) => (Array.isArray(entry.capabilities) ? entry.capabilities : []);
  const shownModels = shelf.filter((entry) => [entry.name, entry.description, modelText(entry.id, entry.description), ...capabilitiesOf(entry), ...capabilitiesOf(entry).map((item) => capabilityLabel(item))].join(" ").toLowerCase().includes(modelQuery.trim().toLowerCase()));

  return (
    <div className="shell">
      <WindowChrome onError={showToast} />
      {toast && <div className={`toast ${toast.tone}`} role="status" key={toast.id}>{typeof toast.text === "string" ? toast.text : errorText(toast.text)}</div>}
      {task && (task.label !== t("app.appDownloadProgress")
        ? <DownloadDialog task={task} />
        : (
          <div className="scrim">
            <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="app-update-title">
              <h2 id="app-update-title">{t("app.downloadingNewVersion")}</h2>
              <p>{task.done >= 100 ? t("app.installingAppRestartsByItself") : `${t("app.installerDownloadedTo")} ${task.done}%`}</p>
              <div className="meter" aria-hidden="true"><span style={{ width: `${Math.max(8, task.done)}%` }} /></div>
            </div>
          </div>
        ))}
      {!active && editor === undefined && (
        <header className="topbar">
          <nav className="tabs" role="radiogroup" aria-label={t("app.pages")}>
            <button type="button" role="radio" aria-checked={page === "shelf"} className={page === "shelf" ? "tab on" : "tab"} onClick={() => setPage("shelf")}>{t("app.servos")}</button>
            <button type="button" role="radio" aria-checked={page === "subscribe"} className={page === "subscribe" ? "tab on" : "tab"} onClick={() => setPage("subscribe")}>
              {t("app.subscriptions")}{hasUpdates && <i className="update-dot" />}
            </button>
          </nav>
          <div className="head-actions">
            {appUpdate && <span className="update-flag">{t("app.appUpdate")} {appUpdate.version}</span>}
            <LanguageSelect className="locale-switch" />
            {appUpdate && <button type="button" className="text" onClick={() => void openReleaseNote()}>{t("app.releaseNotes")}</button>}
            <button className={appUpdate ? "primary" : "text"} disabled={working} onClick={() => void (appUpdate ? downloadApp() : checkAppUpdates(true))}>{t(appUpdate ? "app.updateNow" : "app.checkForUpdates")}</button>
            <button type="button" className="text repo-mark" aria-label={t("app.sourceCode")} onClick={() => void api.openExternal(APP_REPO)}><GithubMark /></button>
          </div>
        </header>
      )}
      <section className="main">
        {editor !== undefined ? (
          <ExtensionWorkbench initial={editor} onBack={() => {setEditor(undefined);setPage("subscribe");}} onInstalled={async()=>{const library=await loadLibrary();applyLibrary(library.official,library.users,library.covers,library.local);}} onMessage={showToast} />
        ) : active ? (
          <Workbench info={active.info} onBack={() => setActive(null)} onMessage={showToast} />
        ) : page === "subscribe" ? (
          <div className="stage subscription-stage">
            <div className="library-head subscription-heading"><div><h1>{t("app.subscriptionsAndExtensions")}</h1><p>{t("app.manageModelSourcesAndLocalPackages")}</p></div><div className="row"><button type="button" className="secondary" onClick={()=>setEditor({project:newProject(),assets:{},updatedAt:""})}>{t("app.newExtension")}</button><button type="button" className="secondary" disabled={working} onClick={() => void checkExtensionUpdates(true)}>{t("app.checkForUpdates")}</button>{hasUpdates && <button type="button" className="primary" disabled={working} onClick={() => void applyAllUpdates()}>{t("app.updateExtensions")}</button>}<button type="button" className="primary" onClick={()=>void readEditorDraft().then(setEditor).catch(e=>showToast(explain(e)))}>{t("app.editExtension")}</button></div></div>
            <section className="panel">
              <div className="panel-head">
                <h2>{t("app.officialSubscription")}</h2>
                <button type="button" className="text repo-link" onClick={() => void api.openExternal(SERVO_SDK_REPO)}><GithubMark />{t("app.contributeDriver")}</button>
              </div>
              <p className="locked-url">{OFFICIAL_CATALOG}</p>
              {official.length > 0 && <p className="note">{t("app.models", { count: official.length })}</p>}
              {officialUpdates.length > 0 && <p className="note warn">{t("app.updates")}{summarize(officialUpdates)}</p>}
              {officialUpdates.length > 0 && <div className="row"><button className="primary" disabled={working} onClick={() => void updateOfficial()}>{t("app.update")}</button></div>}
            </section>
            <section className="panel">
              <h2>{t("app.mySubscriptions")}</h2>
              <input aria-label={t("app.subscriptionUrl")} placeholder={t("app.pasteSubscriptionUrl")} value={draftUrl} onChange={(event) => setDraftUrl(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void subscribe(); }} />
              <div className="row"><button className="primary" disabled={working} onClick={() => void subscribe()}>{t("app.subscribeAction")}</button></div>
              <ul className="subs">
                {users.length === 0 && <li className="empty-inline">{t("app.youHaveNoSubscriptionsOfYour")}</li>}
                {users.map((item) => {
                  const changes = userUpdates[item.url] || [];
                  return (
                    <li key={item.url}>
                      <span className="sub-copy">
                        <span>{item.url}</span>
                        <small>{savedText(item.entries)}</small>
                        {changes.length > 0 && <small className="warn">{t("app.updates")}{summarize(changes)}</small>}
                      </span>
                      <span className="sub-actions">
                        {changes.length > 0 && <button type="button" className="text" disabled={working} onClick={() => void updateUser(item.url)}>{t("app.update")}</button>}
                        <button type="button" className="text" disabled={working} onClick={() => void unsubscribe(item.url)}>{t("app.unsubscribe")}</button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section className="panel">
              <h2>{t("app.localPackages")}</h2>
              <div className="row">
                <button type="button" className="secondary" disabled={working} onClick={() => packageInput.current?.click()}>{t("app.importPackage")}</button>
                  <input
                    ref={packageInput}
                    hidden
                    type="file"
                    accept=".xrpkg,.zip,.js,application/zip,text/javascript"
                    disabled={working}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void importPackage(file);
                    }}
                  />
              </div>
              <ul className="subs">
                {local.length === 0 && <li className="empty-inline">{t("app.thereAreNoLocalPackagesYet")}</li>}
                {local.map((item) => (
                  <li key={item.url}>
                    <span>{item.name}</span>
                    <span className="sub-actions">
                      <button type="button" className="text" onClick={() => void readPackage(item.url).then(saved=>{if(!saved?.project){showToast(t("app.thisHandWrittenExtensionHasNo"), "neutral");return;}setEditor({project:saved.project,assets:saved.assets||{},updatedAt:""});}).catch(e=>showToast(explain(e)))}>{t("app.edit")}</button>
                      <button type="button" className="text" onClick={() => void exportPackage(item)}>{t("app.export")}</button>
                      <button type="button" className="text" onClick={() => void removeLocal(item.url)}>{t("common.remove")}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : (
          <div className="stage">
            <div className="library-head"><div><h1>{t("app.servoModels")}</h1><p>{t("app.chooseModelToOpenWorkbench")}<span className="library-count">{t("app.models", { count: shelf.length })}</span></p></div><input type="search" aria-label={t("app.searchServoModels")} placeholder={t("app.searchModelOrFeature")} value={modelQuery} onChange={(event) => setModelQuery(event.target.value)} /></div>
            {shelf.length === 0 ? (
              <div className="empty">
                <strong>{t("app.noModelsYet")}</strong>
              </div>
            ) : shownModels.length === 0 ? (
              <div className="empty"><div><strong>{t("app.noMatchingModels")}</strong><p>{t("app.tryAnotherModelNameOrFeature")}</p><button type="button" className="secondary" onClick={() => setModelQuery("")}>{t("app.clearSearch")}</button></div></div>
            ) : (
              <div className="grid">
                {shownModels.map((entry) => (
                  <button className="card" key={entry.url} onClick={() => void openEntry(entry)}>
                    <span className="cover">{entry.cover ? <img src={entry.cover} alt="" /> : <span className="cover-fallback" />}</span>
                    <span className="body">
                      <h2>{entry.name}</h2>
                      <p>{modelText(entry.id, entry.description)}</p>
                      <span className="chips">{capabilitiesOf(entry).map((item) => <i key={item}>{capabilityLabel(item)}</i>)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Workbench({ info, onBack, onMessage }: { info: ExtensionInfo; onBack: () => void; onMessage: (text: unknown) => void }) {
  const { locale } = useI18n();
  const [ports, setPorts] = useState<string[]>([]);
  const [port, setPort] = useState("");
  const [baud, setBaud] = useState(info.defaultBaud);
  const [connected, setConnected] = useState(false);
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [servos, setServos] = useState<number[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [broadcast, setBroadcast] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanAttempted, setScanAttempted] = useState(false);
  const [tab, setTab] = useState<"control" | "params" | "docs">("control");
  const [position, setPosition] = useState(info.motion.center);
  const [positionText, setPositionText] = useState(String(info.motion.center));
  const [speed, setSpeed] = useState(info.motion.speed ?? 0);
  const [accel, setAccel] = useState(info.motion.accel ?? 0);
  const [newId, setNewId] = useState(1);
  const [nextBaud, setNextBaud] = useState(info.defaultBaud);
  const [rows, setRows] = useState<RegisterValue[]>([]);
  const [viewRows, setViewRows] = useState<ParameterRow[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [viewDrafts, setViewDrafts] = useState<Record<string, string>>({});
  const [paramQuery, setParamQuery] = useState("");
  const [onlyWritable, setOnlyWritable] = useState(false);
  const [writeStatus, setWriteStatus] = useState<Record<number, WriteStatus>>({});
  const [viewWriteStatus, setViewWriteStatus] = useState<Record<string, WriteStatus>>({});
  const usesRows = (info.rows?.length ?? 0) > 0;
  const [paramReadError, setParamReadError] = useState<unknown>(null);
  const [history, setHistory] = useState<TelemetryHistory>({});
  const [pausedHistory, setPausedHistory] = useState<TelemetryHistory | null>(null);
  const [visibleCharts, setVisibleCharts] = useState<Record<string, boolean>>(() => Object.fromEntries(
    liveItems(info).filter((item) => item.chart).map((item) => [item.key, item.chartDefault !== false]),
  ));
  const scanFlag = useRef(0);
  const connectionRequest = useRef(false);
  const feedbackVersion = useRef(0);
  const pendingWrites = useRef(new Set<number>());
  const pendingViewWrites = useRef(new Set<string>());
  const moveToken = useRef(0);
  const movePending = useRef<number | null>(null);
  const moveFlight = useRef(false);
  const pollFlight = useRef(false);
  const targetId = broadcast ? info.broadcastId : selected;
  const canAct = connected && !connectionBusy && targetId !== null;
  const canWrite = canAct && !broadcast && selected !== null;
  const positionValid = positionText.trim() !== "" && Number.isInteger(Number(positionText))
    && Number(positionText) >= info.motion.min && Number(positionText) <= info.motion.max;
  const positionHint = t("app.integerFromTo", { min: info.motion.min, max: info.motion.max });
  function clearFeedback() {
    feedbackVersion.current += 1;
    pendingWrites.current.clear();
    pendingViewWrites.current.clear();
    setHistory({});
    setPausedHistory(null);
    setRows([]);
    setViewRows([]);
    setDrafts({});
    setViewDrafts({});
    setWriteStatus({});
    setViewWriteStatus({});
    setParamReadError("");
  }

  function stopLiveMove() {
    moveToken.current += 1;
    movePending.current = null;
  }

  function selectDevice(id: number) {
    if (!broadcast && selected === id) return;
    scanFlag.current += 1;
    setScanning(false);
    stopLiveMove();
    setBroadcast(false);
    setSelected(id);
    clearFeedback();
  }

  function setSendMode(nextBroadcast: boolean) {
    if (nextBroadcast === broadcast) return;
    if (!nextBroadcast && selected === null) {
      onMessage(t("app.chooseServoOnLeftBeforeUsing"));
      return;
    }
    stopLiveMove();
    setBroadcast(nextBroadcast);
    clearFeedback();
  }

  function setTargetPosition(value: number) {
    setPosition(value);
    setPositionText(String(value));
  }

  const liveMove = {
    connected,
    targetId,
    speed,
    accel,
    nextBaud,
    newId,
  };
  const liveMoveRef = useRef(liveMove);
  liveMoveRef.current = liveMove;

  function dispatchPosition(value: number) {
    const current = liveMoveRef.current;
    if (!current.connected || current.targetId === null || connectionRequest.current) return;
    movePending.current = value;
    if (moveFlight.current) return;
    moveFlight.current = true;
    const token = moveToken.current;
    void (async () => {
      try {
        while (token === moveToken.current && movePending.current !== null) {
          const position = movePending.current;
          movePending.current = null;
          const snap = liveMoveRef.current;
          if (!snap.connected || snap.targetId === null) break;
          try {
            await api.runAction({
              id: snap.targetId,
              action: "move",
              position,
              speed: snap.speed,
              accel: snap.accel,
              baud: snap.nextBaud,
              newId: snap.newId,
            });
          } catch (error) {
            movePending.current = null;
            if (token === moveToken.current) onMessage(error);
            break;
          }
        }
      } finally {
        moveFlight.current = false;
        if (token === moveToken.current && movePending.current !== null) dispatchPosition(movePending.current);
      }
    })();
  }

  useEffect(() => {
    void api.listPorts().then((items) => {
      setPorts(items);
      setPort(items[0] || "");
    }).catch((error) => onMessage(error));
    return () => { scanFlag.current += 1; feedbackVersion.current += 1; moveToken.current += 1; void api.disconnect(); };
  }, [info.id]);

  useEffect(() => {
    if (!connected || broadcast || tab !== "control" || selected === null) return;
    let stop = false;
    let polling = false;
    const timer = window.setInterval(() => {
      if (polling || pollFlight.current) return;
      polling = true;
      pollFlight.current = true;
      void api.poll(selected).then((samples) => {
        if (stop) return;
        setHistory((prev) => appendHistory(prev, samples));
      }).catch(() => undefined).finally(() => {
        polling = false;
        pollFlight.current = false;
      });
    }, 200);
    return () => { stop = true; window.clearInterval(timer); };
  }, [connected, broadcast, tab, selected, info.id]);

  useEffect(() => {
    if (!connected || broadcast || tab !== "params" || selected === null) return;
    let stop = false;
    let reading = false;
    const waitForPoll = async () => {
      while (!stop && pollFlight.current) await new Promise((resolve) => window.setTimeout(resolve, 20));
    };
    const pull = async () => {
      if (reading || stop) return;
      reading = true;
      try {
        await waitForPoll();
        if (stop) return;
        const values = usesRows ? await api.readParameters(selected) : await api.readAll(selected);
        if (stop) return;
        if (usesRows) setViewRows(values as ParameterRow[]);
        else setRows(values as RegisterValue[]);
        setParamReadError("");
      } catch (error) {
        if (!stop) setParamReadError(error);
      } finally {
        reading = false;
      }
    };
    void (async () => {
      await waitForPoll();
      if (!stop) await pull();
    })();
    const timer = window.setInterval(pull, 1000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [connected, broadcast, tab, selected, usesRows]);

  async function act(action: string, extra?: { baud?: number; newId?: number; position?: number }) {
    if (!connected || connectionRequest.current) {
      onMessage(t("app.connectSerialPortBeforeRunningCommand"));
      return;
    }
    if (targetId === null) {
      onMessage(t("app.chooseServoInListOrSwitch"));
      return;
    }
    if (action === "move" && !positionValid) {
      onMessage(t("app.positionMustBe", { hint: positionHint }));
      return;
    }
    try {
      const result = await api.runAction({
        id: targetId,
        action,
        position: extra?.position ?? position,
        speed,
        accel,
        baud: extra?.baud ?? nextBaud,
        newId: extra?.newId ?? newId,
      });
      if (action !== "unlockEprom" && action !== "lockEprom") onMessage(result.message);
      if (result.switchedBaud) setBaud(result.switchedBaud);
    } catch (error) {
      onMessage(error);
    }
  }

  async function scan() {
    if (!connected || connectionRequest.current || scanning) return;
    const token = ++scanFlag.current;
    setScanning(true);
    setScanAttempted(true);
    setServos([]);
    setSelected(null);
    setBroadcast(false);
    stopLiveMove();
    clearFeedback();
    const found: number[] = [];
    for (let id = info.scan.from; id <= info.scan.to; id += 1) {
      // 253 是查询用的超级 ID，总线上的舵机会应答，但它不是一台设备。
      if (id === info.broadcastId || id === 253) continue;
      if (scanFlag.current !== token) return;
      try {
        const responds = await api.ping(id);
        if (scanFlag.current !== token) return;
        if (responds) {
          found.push(id);
          setServos([...found]);
        }
      } catch (error) {
        onMessage(error);
        break;
      }
    }
    if (scanFlag.current === token) setScanning(false);
  }

  const live = liveItems(info);
  const charts = live.filter((item) => item.chart);
  const chartHistory = pausedHistory || history;
  const shownCharts = charts.filter((item) => visibleCharts[item.key] !== false);
  const hasChartData = shownCharts.some((item) => chartHistory[item.key]?.length);
  const reads = live;
  const latest = lastValues(history);
  const moveFields = info.operations.move?.fields.map((field) => field.field) || [];

  const paramRows = useMemo(() => {
    const byAddress = new Map(rows.map((row) => [row.address, row]));
    const query = paramQuery.trim().toLowerCase();
    return info.registers.filter((register) => (!onlyWritable || register.access === "rw")
      && (!query || register.name.toLowerCase().includes(query) || lexicon(register, register.name).toLowerCase().includes(query) || String(register.address).includes(query)
        || `0x${register.address.toString(16)}`.includes(query)))
      .map((register) => ({ register, value: byAddress.get(register.address) }));
  }, [info.registers, rows, paramQuery, onlyWritable, locale]);

  const viewParamRows = useMemo(() => {
    const byId = new Map(viewRows.map((row) => [row.id, row]));
    const query = paramQuery.trim().toLowerCase();
    return (info.rows || []).filter((row) => (!onlyWritable || row.access === "rw")
      && (!query || row.name.toLowerCase().includes(query) || lexicon({ id: row.id }, row.name).toLowerCase().includes(query) || row.id.toLowerCase().includes(query)
        || (row.address != null && (String(row.address).includes(query) || `0x${row.address.toString(16)}`.includes(query)))))
      .map((row) => ({ row, value: byId.get(row.id) }));
  }, [info.rows, viewRows, paramQuery, onlyWritable, locale]);

  const buttons = commandButtons(info);
  const moveButton = buttons.find((item) => item.id === "move");
  const moveLabel = moveButton ? lexicon(moveButton, moveButton.label) : t("app.moveTo");
  const motionButtons = buttons.filter((item) => item.group === "motion" && item.id !== "move" && !item.input);
  const configButtons = buttons.filter((item) => item.group !== "motion" && !item.input);
  const inputButtons = buttons.filter((item) => item.input);
  const hasConfig = configButtons.length > 0 || inputButtons.length > 0;

  async function writeRow(address: number) {
    if (!canWrite || connectionRequest.current) {
      onMessage(t("app.connectPortChooseServoThenWrite"));
      return;
    }
    const text = drafts[address] ?? "";
    const number = Number(text);
    if (pendingWrites.current.has(address)) return;
    if (text.trim() === "" || !Number.isFinite(number)) {
      setWriteStatus((prev) => ({ ...prev, [address]: { tone: "bad", text: {code:"app.enterValidNumber",params:{}} } }));
      return;
    }
    const version = feedbackVersion.current;
    pendingWrites.current.add(address);
    setWriteStatus((prev) => ({ ...prev, [address]: { tone: "pending", text: {code:"app.writing",params:{}} } }));
    try {
      await api.writeRegister(selected, address, number);
      if (version !== feedbackVersion.current) return;
      setWriteStatus((prev) => ({ ...prev, [address]: { tone: "ok", text: {code:"app.written",params:{}} } }));
      setDrafts((prev) => {
        if (prev[address] !== text) return prev;
        const next = { ...prev };
        delete next[address];
        return next;
      });
    } catch (error) {
      if (version === feedbackVersion.current) setWriteStatus((prev) => ({ ...prev, [address]: { tone: "bad", text: error } }));
    } finally {
      if (version === feedbackVersion.current)       pendingWrites.current.delete(address);
    }
  }

  async function writeView(rowId: string) {
    if (!canWrite || connectionRequest.current || selected === null) {
      onMessage(t("app.connectPortChooseServoThenWrite"));
      return;
    }
    const text = viewDrafts[rowId] ?? "";
    const number = Number(text);
    const baudRow = (info.rows || []).find((item) => item.id === rowId);
    const listedBaud = baudRow?.id === "baud" && baudRow.unit === "bps";
    if (pendingViewWrites.current.has(rowId)) return;
    if (listedBaud && !info.baudrates.includes(number)) {
      setViewWriteStatus((prev) => ({ ...prev, [rowId]: { tone: "bad", text: { code: "errors.invalidBaud", params: {} } } }));
      return;
    }
    if (text.trim() === "" || !Number.isFinite(number)) {
      setViewWriteStatus((prev) => ({ ...prev, [rowId]: { tone: "bad", text: { code: "app.enterValidNumber", params: {} } } }));
      return;
    }
    const version = feedbackVersion.current;
    pendingViewWrites.current.add(rowId);
    setViewWriteStatus((prev) => ({ ...prev, [rowId]: { tone: "pending", text: { code: "app.writing", params: {} } } }));
    try {
      await api.writeParameter(selected, rowId, number);
      if (version !== feedbackVersion.current) return;
      setViewWriteStatus((prev) => ({ ...prev, [rowId]: { tone: "ok", text: { code: "app.written", params: {} } } }));
      setViewDrafts((prev) => {
        if (prev[rowId] !== text) return prev;
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
    } catch (error) {
      if (version !== feedbackVersion.current) return;
      setViewWriteStatus((prev) => ({ ...prev, [rowId]: { tone: "bad", text: error } }));
    } finally {
      if (version === feedbackVersion.current) pendingViewWrites.current.delete(rowId);
    }
  }

  function submitId() {
    if (!Number.isInteger(newId) || newId < 0 || newId > (info.apiVersion === 2 ? 4294967295 : 253)) {
      onMessage(t("app.idMustBeFrom0To", { max: info.apiVersion === 2 ? 4294967295 : 253 }));
      return;
    }
    void act("setId");
  }

  return (
    <div className="bench">
      <header className="toolbar">
        <div className="leading">
          <BackButton disabled={connectionBusy} onClick={onBack} />
        </div>
        <h1>{info.name}</h1>
      </header>
      <div className="bench-body">
        <div className="tabs seg" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "control"} className={tab === "control" ? "tab on" : "tab"} onClick={() => setTab("control")}>{t("app.control")}</button>
          <button type="button" role="tab" aria-selected={tab === "params"} className={tab === "params" ? "tab on" : "tab"} onClick={() => { stopLiveMove(); setTab("params"); }}>{t("app.parameters")}</button>
          <button type="button" role="tab" aria-selected={tab === "docs"} className={tab === "docs" ? "tab on" : "tab"} onClick={() => { stopLiveMove(); setTab("docs"); }}>{t("app.documents")}</button>
        </div>
        <aside className="id-col">
          <h2>{t("app.device")}</h2>
          <div className="side-connect">
            <Select className="side-select" label={t("app.port")} value={port} options={ports.length ? ports.map((item) => ({ value: item, label: item })) : [{ value: "", label: t("app.noSerialPorts") }]}
              onChange={setPort} disabled={connected || connectionBusy || ports.length === 0} />
            <Select className="side-select" label={t("app.portBaudRate")} value={baud} options={info.baudrates.map((item) => ({ value: item, label: String(item) }))}
              onChange={(value) => void changePortBaud(Number(value))} disabled={connectionBusy} />
            <div className="side-actions">
              <button type="button" className="secondary" disabled={connected || connectionBusy} onClick={() => void api.listPorts().then((items) => { setPorts(items); setPort((current) => items.includes(current) ? current : items[0] || ""); }).catch((error) => onMessage(error))}>{t("app.refresh")}</button>
              <button type="button" className={connected ? "danger" : "primary"} disabled={connectionBusy || (!connected && !port)} onClick={() => void toggleConnect()}>{connectionBusy ? (connected ? t("app.disconnecting") : t("app.connecting")) : connected ? t("app.disconnect") : t("app.connect")}</button>
            </div>
            <button type="button" className="secondary side-scan" disabled={connectionBusy || (!connected && !scanning)} onClick={() => { if (scanning) { scanFlag.current += 1; setScanning(false); } else void scan(); }}>{scanning ? t("app.stop") : t("app.scan")}</button>
          </div>
          <div className="side-list">
            <ul className="source">
              {servos.map((id) => (
                <li key={id}>
                  <button type="button" className={!broadcast && selected === id ? "on" : ""} disabled={!connected || connectionBusy} aria-pressed={!broadcast && selected === id} onClick={() => selectDevice(id)}>ID {id}</button>
                </li>
              ))}
            </ul>
            {servos.length === 0 && <div className="empty-inline">{!connected ? t("app.afterConnectingScanFoundIdsAre") : scanning ? t("app.lookingForServos") : scanAttempted ? t("app.noServosFoundCheckPowerAnd") : t("app.scanToFindServos")}</div>}
          </div>
        </aside>
        <div className="work-main">
          {tab === "control" && (
            <div className="pane-run">
              <div className="pane-upper">
              {charts.length > 0 && (
                <section className="chart-block">
                  <div className="chart-head">
                    <div className="chart-title"><h2>{t("app.liveChart")}</h2><span>{t("app.sharedScaleUnitsAreInLegend")}</span></div>
                    <div className="chart-tools">
                      <button type="button" className="text" aria-pressed={pausedHistory !== null}
                        title={t("app.pausingChartKeepsNumbersLive")}
                        disabled={pausedHistory === null && (!canWrite || !hasChartData)}
                        onClick={() => setPausedHistory((current) => current === null ? history : null)}>{pausedHistory === null ? t("app.pauseChart") : t("app.resumeChart")}</button>
                    </div>
                  </div>
                  <div className="chart-legend" role="group" aria-label={t("app.chartSeries")}>
                    {charts.map((item, index) => {
                      const series = chartHistory[item.key] || [];
                      const on = visibleCharts[item.key] !== false;
                      return (
                        <button type="button" key={item.key} aria-label={registerLabel(item)} aria-pressed={on} aria-describedby={`chart-value-${item.key}`}
                          className={on ? "chart-channel on" : "chart-channel"} style={chartColor(index)}
                          onClick={() => setVisibleCharts((current) => ({ ...current, [item.key]: !on }))}>
                          <i aria-hidden="true" /><span>{metricLabel(item)}</span>
                          <span id={`chart-value-${item.key}`} className="channel-value">{series.length ? formatNumber(series[series.length - 1].value) : "—"}{item.unit ? ` ${item.unit}` : ""}</span>
                        </button>
                      );
                    })}
                  </div>
                  {connected && selected !== null && !broadcast
                    ? <Chart history={chartHistory} registers={charts} visible={visibleCharts} />
                    : <div className="plot plot-empty">{broadcast ? t("app.broadcastDoesNotReadOneDevice") : connected ? t("app.chooseServoToShowLiveChart") : t("app.connectPortAndChooseServoTo")}</div>}
                </section>
              )}
              <section className={reads.length > 0 ? "lower" : "lower solo"}>
                <div className="form">
                  <div className="inspector-head"><h2>{t("app.actions")}</h2></div>
                  <div className="field">
                    <label id="send-mode-label">{t("app.targetDevice")}</label>
                    <div className="ctl">
                      <div className="mode-switch" role="group" aria-labelledby="send-mode-label">
                        <button type="button" className={broadcast ? "" : "on"} aria-pressed={!broadcast} disabled={!connected || connectionBusy} onClick={() => setSendMode(false)}>{t("app.unicast")}</button>
                        <button type="button" className={broadcast ? "on" : ""} aria-pressed={broadcast} disabled={!connected || connectionBusy} onClick={() => setSendMode(true)}>{t("app.broadcast")}</button>
                      </div>
                    </div>
                  </div>
                  {info.operations.move && (
                    <div className="field">
                      <label htmlFor="move-position-value">{t("common.position")}</label>
                      <div className="ctl slide">
                        <input aria-label={t("app.targetPositionSlider")} className="slider" type="range" min={info.motion.min} max={info.motion.max} step={1} value={position}
                          style={{ "--range-progress": `${(position - info.motion.min) / (info.motion.max - info.motion.min || 1) * 100}%` } as CSSProperties}
                          onChange={(event) => {
                            const value = Number(event.target.value);
                            setTargetPosition(value);
                            dispatchPosition(value);
                          }} />
                        <input id="move-position-value" className="position-input" aria-label={t("app.targetPosition")} type="number" min={info.motion.min} max={info.motion.max} step={1}
                          aria-invalid={!positionValid} aria-describedby="position-hint" value={positionText}
                          onChange={(event) => {
                            const text = event.target.value;
                            setPositionText(text);
                            const value = Number(text);
                            if (text.trim() !== "" && Number.isInteger(value) && value >= info.motion.min && value <= info.motion.max) setPosition(value);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" && positionValid) dispatchPosition(Number(positionText));
                          }} />
                        <button type="button" className="secondary" onClick={() => { setTargetPosition(info.motion.center); dispatchPosition(info.motion.center); }}>{t("app.useCenter")}</button>
                      </div>
                      <p id="position-hint" className={positionValid ? "field-help" : "field-help bad"}>{positionValid ? t("app.rangeIntegerFromTo", { min: info.motion.min, max: info.motion.max }) : t("app.enterIntegerFromTo", { min: info.motion.min, max: info.motion.max })}</p>
                    </div>
                  )}
                  {(moveFields.includes("speed") || moveFields.some((field) => field === "accel" || field === "time")) && (
                    <div className="field">
                      <label htmlFor={moveFields.includes("speed") ? "move-speed" : "move-accel"}>{t(moveFields.includes("speed") ? "common.speed" : (moveFields.includes("time") ? "app.time" : "common.acceleration"))}</label>
                      <div className="ctl inline">
                        {moveFields.includes("speed") && <input id="move-speed" className="num" value={speed} inputMode="numeric" onChange={(event) => setSpeed(Number(event.target.value))} />}
                        {moveFields.includes("speed") && moveFields.some((field) => field === "accel" || field === "time") && <label className="inline-label" htmlFor="move-accel">{t(moveFields.includes("time") ? "app.time" : "common.acceleration")}</label>}
                        {moveFields.some((field) => field === "accel" || field === "time") && <input id="move-accel" className="num" value={accel} inputMode="numeric" onChange={(event) => setAccel(Number(event.target.value))} />}
                      </div>
                    </div>
                  )}
                  {(info.operations.move || motionButtons.length > 0) && (
                    <div className="field plain">
                      <div className="ctl actions">
                        {info.operations.move && <button type="button" className="primary" disabled={!canAct || !positionValid} onClick={() => void act("move")}>{moveLabel}</button>}
                        {motionButtons.map((item) => (
                          <button type="button" key={item.id} className="secondary" disabled={!canAct} onClick={() => void act(item.id)}>{lexicon(item, item.label)}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                {reads.length > 0 && (
                  <section className="inspector" aria-labelledby="feedback-title">
                    <div className="inspector-head"><h2 id="feedback-title">{t("app.liveFeedback")}</h2><span>{canWrite ? t("app.live") : t("app.waitingForDevice")}</span></div>
                    <dl className="metrics">
                      {reads.map((item) => (
                        <div className="metric" key={item.key} data-role={item.role}>
                          <dt>{metricLabel(item)}</dt>
                          <dd><span className="metric-value">{latest[item.key] === undefined ? "—" : formatNumber(latest[item.key])}</span>{item.unit && <span className="metric-unit">{item.unit}</span>}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}
              </section>
              </div>
              {hasConfig && (
                <section className="config-panel">
                  <h2>{t("app.settings")}</h2>
                  <div className="config-row">
                    {inputButtons.map((item) => (
                      <label key={item.id} className="pair">
                        <span>{item.input === "id" ? t("common.newId") : t("common.baudRate")}</span>
                        {item.input === "id" ? (
                          <input className="id-input" inputMode="numeric" aria-label={t("common.newId")} value={Number.isNaN(newId) ? "" : newId} onChange={(event) => setNewId(event.target.value === "" ? Number.NaN : Number(event.target.value))} />
                        ) : (
                          <Select className="baud-input" label={t("common.baudRate")} value={nextBaud} options={info.baudrates.map((item) => ({ value: item, label: String(item) }))} onChange={(value) => setNextBaud(Number(value))} />
                        )}
                        <button type="button" className="secondary" disabled={!canAct} onClick={() => item.input === "id" ? submitId() : void act(item.id)}>{lexicon(item, item.label)}</button>
                      </label>
                    ))}
                  </div>
                  {configButtons.length > 0 && (
                    <div className="config-actions">
                      {configButtons.map((item) => (
                        <button type="button" key={item.id} className="secondary" disabled={!canAct} onClick={() => void act(item.id)}>{lexicon(item, item.label)}</button>
                      ))}
                    </div>
                  )}
                  {info.operations.setBaud?.apply === "reboot" && <p className="bench-note">{t("app.powerCycleServoAfterChangingBaud")}</p>}
                </section>
              )}
            </div>
          )}
          {tab === "params" && (
            <div className="pane-scroll params-pane">
              <div className="param-tools">
                <input type="search" aria-label={t("app.searchParameterNameOrAddress")} placeholder={t("app.searchParameterNameOrAddress")} value={paramQuery} onChange={(event) => setParamQuery(event.target.value)} />
                <label className="param-filter"><input type="checkbox" checked={onlyWritable} onChange={(event) => setOnlyWritable(event.target.checked)} />{t("app.writableOnly")}</label>
                {(paramQuery || onlyWritable) && <button type="button" className="text" onClick={() => { setParamQuery(""); setOnlyWritable(false); }}>{t("app.clearFilter")}</button>}
                <span className="param-count" role="status">{t("app.parameterCount", { shown: usesRows ? viewParamRows.length : paramRows.length, total: usesRows ? (info.rows || []).length : info.registers.length })}</span>
              </div>
              {paramReadError != null && paramReadError !== "" && <p className="param-read-error" role="status">{t("app.couldNotReadParameters", { detail: errorText(paramReadError) })} {t("app.itRetriesAfterConnectionReturns")}</p>}
              <div className="param-scroll">
              {usesRows ? (
              <table className="param-table">
                <thead>
                  <tr><th scope="col">{t("common.address")}</th><th scope="col">{t("common.name")}</th><th scope="col">{t("common.access")}</th><th scope="col">{t("app.currentValue")}</th><th scope="col">{t("app.targetAction")}</th></tr>
                </thead>
                <tbody>
                  {viewParamRows.map(({ row, value }) => {
                    const shown = value?.text ? value.text : value?.value === null || value?.value === undefined ? "" : formatNumber(value.value);
                    const writable = row.access === "rw";
                    const text = viewDrafts[row.id] ?? "";
                    const baudChoices = row.id === "baud" && row.unit === "bps" ? info.baudrates : null;
                    const edited = text !== "";
                    const invalid = baudChoices
                      ? edited && !baudChoices.includes(Number(text))
                      : edited && (text.trim() === "" || !Number.isFinite(Number(text)));
                    const status = viewWriteStatus[row.id];
                    const writing = status?.tone === "pending";
                    const feedback = (status?.text ? errorText(status.text) : "") || (invalid ? t("app.enterValidNumber") : edited ? t("app.readyToWrite") : "");
                    const label = lexicon(row, row.name);
                    return (
                      <tr key={row.id} className={edited ? "param-row edited" : "param-row"}>
                        <td className="addr">{formatAddress(row.address)}</td>
                        <td>{label}</td>
                        <td>{writable ? t("common.readWrite") : t("common.readOnly")}</td>
                        <td className={value?.error ? "value read-error" : "value"}>{value?.error ? t("app.readFailed") : shown === "" ? "--" : <>{shown}{row.unit && <small> {row.unit}</small>}</>}</td>
                        <td className="write">
                          {writable ? (
                            <div className="write-cell">
                              <div className="write-pair">
                                {baudChoices ? (
                                  <Select className="baud-input" label={t("app.writeNamed", { name: label })} disabled={writing || !canWrite}
                                    value={text || (value?.value ?? "")}
                                    options={baudChoices.map((item) => ({ value: item, label: String(item) }))}
                                    onChange={(next) => {
                                      setViewDrafts((prev) => ({ ...prev, [row.id]: next }));
                                      setViewWriteStatus((prev) => { const nextStatus = { ...prev }; delete nextStatus[row.id]; return nextStatus; });
                                    }} />
                                ) : (
                                  <input aria-label={t("app.writeNamed", { name: label })} inputMode="decimal" placeholder={shown || t("app.targetValue")} disabled={writing}
                                    aria-invalid={invalid} value={text} onChange={(event) => {
                                      setViewDrafts((prev) => ({ ...prev, [row.id]: event.target.value }));
                                      setViewWriteStatus((prev) => { const next = { ...prev }; delete next[row.id]; return next; });
                                    }} />
                                )}
                                <button type="button" className="secondary" disabled={!canWrite || writing || text.trim() === "" || invalid} onClick={() => void writeView(row.id)}>{writing ? t("app.writing") : t("app.write")}</button>
                              </div>
                              {feedback && <span className={`write-status ${status?.tone || (invalid ? "bad" : "draft")}`} role="status">{feedback}</span>}
                            </div>
                          ) : <span aria-label={t("app.readOnlyParameter")}>—</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {viewParamRows.length === 0 && <tr><td colSpan={5} className="param-empty">{t("app.noMatchingParametersChangeSearchOr")}</td></tr>}
                </tbody>
              </table>
              ) : (
              <table className="param-table">
                <thead>
                  <tr><th scope="col">{t("common.address")}</th><th scope="col">{t("common.name")}</th><th scope="col">{t("app.area")}</th><th scope="col">{t("common.access")}</th><th scope="col">{t("common.length")}</th><th scope="col">{t("app.currentValue")}</th><th scope="col">{t("app.targetAction")}</th></tr>
                </thead>
                <tbody>
                  {paramRows.map(({ register, value }) => {
                    const shown = value?.value === null || value?.value === undefined ? "" : formatNumber(value.value);
                    const writable = register.access === "rw";
                    const text = drafts[register.address] ?? "";
                    const edited = text !== "";
                    const invalid = edited && (text.trim() === "" || !Number.isFinite(Number(text)));
                    const status = writeStatus[register.address];
                    const writing = status?.tone === "pending";
                    const feedback = (status?.text ? errorText(status.text) : "") || (invalid ? t("app.enterValidNumber") : edited ? t("app.readyToWrite") : "");
                    return (
                      <tr key={register.address} className={edited ? "param-row edited" : "param-row"}>
                        <td className="addr">{formatAddress(register.address)}</td>
                        <td>{lexicon(register, register.name)}</td>
                        <td>{register.area}</td>
                        <td>{writable ? t("common.readWrite") : t("common.readOnly")}</td>
                        <td>{register.size}</td>
                        <td className={value?.error ? "value read-error" : "value"} title={value?.error ? explain(value.error) : undefined}>{value?.error ? t("app.readFailed") : shown === "" ? "--" : <>{shown}{register.unit && <small> {register.unit}</small>}</>}</td>
                        <td className="write">
                          {writable ? (
                            <div className="write-cell">
                              <div className="write-pair">
                                <input aria-label={t("app.writeNamed", { name: lexicon(register, register.name) })} inputMode="decimal" placeholder={shown || t("app.targetValue")} disabled={writing}
                                  aria-invalid={invalid} aria-describedby={feedback ? `write-status-${register.address}` : undefined}
                                  value={text} onChange={(event) => {
                                    setDrafts((prev) => ({ ...prev, [register.address]: event.target.value }));
                                    setWriteStatus((prev) => { const next = { ...prev }; delete next[register.address]; return next; });
                                  }} />
                                <button type="button" className="secondary" disabled={!canWrite || writing || text.trim() === "" || invalid} onClick={() => void writeRow(register.address)}>{writing ? t("app.writing") : t("app.write")}</button>
                              </div>
                              {feedback && <span id={`write-status-${register.address}`} className={`write-status ${status?.tone || (invalid ? "bad" : "draft")}`} role="status">{feedback}</span>}
                            </div>
                          ) : <span aria-label={t("app.readOnlyParameter")}>—</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {paramRows.length === 0 && <tr><td colSpan={7} className="param-empty">{t("app.noMatchingParametersChangeSearchOr")}</td></tr>}
                </tbody>
              </table>
              )}
              </div>
            </div>
          )}
          {tab === "docs" && (
            <div className="docs-pane">
              <section className="docs-overview" aria-labelledby="docs-model-title">
                <div className="docs-heading"><h2 id="docs-model-title">{info.name} {t("app.modelDocuments")}</h2>{info.version && <span className="docs-version">{t("app.extension", { version: info.version })}</span>}</div>
                {info.description && <p className="docs-description">{modelText(info.id, info.description)}</p>}
                <dl className="docs-meta">
                  <div><dt>{t("common.defaultBaudRate")}</dt><dd>{info.defaultBaud.toLocaleString(locale)} bps</dd></div>
                  <div><dt>{t("app.includedResources")}</dt><dd>{t("app.resourceCount", { count: (info.resources ?? []).length })}</dd></div>
                </dl>
              </section>
              <section className="docs-resources" aria-labelledby="docs-resources-title">
                <h2 id="docs-resources-title">{t("app.documentsAndTools")}</h2>
                {(info.resources ?? []).length > 0 ? (
                  <ul className="resource-list">
                    {info.resources.map((item) => {
                      const details = resourceDetails(item.url);
                      return (
                        <li key={item.url}>
                          <button type="button" className="resource-link" onClick={() => void api.openExternal(item.url).catch((error) => onMessage(t("app.couldNotOpen", { name: item.name, detail: explain(error) })))}>
                            <span className="resource-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M14 3H6v18h12V7Zm0 0v4h4M9 12h6M9 16h6" /></svg></span>
                            <span className="resource-copy"><strong>{lexicon(item, item.name)}</strong><small><span className="resource-kind">{details.kind}</span><span className="resource-filename" title={item.url}>{details.filename}</span></small></span>
                            <span className="resource-action">{details.download ? t("app.download") : t("app.open")}<svg viewBox="0 0 20 20" aria-hidden="true">{details.download ? <path d="M10 3v10m-4-4 4 4 4-4M4 15v2h12v-2" /> : <path d="M11 4h5v5M16 4l-8 8M8 4H4v12h12v-4" />}</svg></span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="docs-empty"><h3>{t("app.noIncludedDocuments")}</h3><p>{t("app.thisExtensionHasNoDocumentsOr")}</p></div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  async function changePortBaud(value: number) {
    if (!Number.isInteger(value) || value === baud) return;
    const previous = baud;
    setBaud(value);
    if (!connected || connectionRequest.current) return;
    scanFlag.current += 1;
    setScanning(false);
    stopLiveMove();
    try {
      await api.setPortBaud(value);
    } catch (error) {
      setBaud(previous);
      onMessage(error);
    }
  }

  async function toggleConnect() {
    if (connectionRequest.current || (!connected && !port)) return;
    connectionRequest.current = true;
    setConnectionBusy(true);
    try {
      if (connected) {
        scanFlag.current += 1;
        setScanning(false);
        stopLiveMove();
        await api.disconnect();
        setConnected(false);
        setServos([]);
        setSelected(null);
        setBroadcast(false);
        setScanAttempted(false);
        clearFeedback();
      } else {
        await api.connect(port, baud);
        setConnected(true);
        onMessage(t("app.connectedTo", { port }));
      }
    } catch (error) {
      onMessage(error);
    } finally {
      connectionRequest.current = false;
      setConnectionBusy(false);
    }
  }
}

function sampleKey(sample: Sample) {
  return sample.id || String(sample.address);
}

function appendHistory(prev: TelemetryHistory, samples: Sample[]) {
  const next = { ...prev };
  const time = Date.now();
  for (const sample of samples) {
    if (!Number.isFinite(sample.value)) continue;
    const key = sampleKey(sample);
    const series = [...(next[key] || []), { time, value: sample.value }].slice(-180);
    next[key] = series;
  }
  return next;
}

function lastValues(history: TelemetryHistory) {
  const values: Record<string, number> = {};
  for (const [key, series] of Object.entries(history)) {
    if (series.length) values[key] = series[series.length - 1].value;
  }
  return values;
}

function commandButtons(info: ExtensionInfo) {
  if (info.buttons && info.buttons.length > 0) return info.buttons;
  const buttons: { id: string; group: string; label: string; key?: string; input?: string }[] = [];
  if (info.operations.torqueOn) buttons.push({ id: "torqueOn", group: "motion", label: t("app.enableTorque"), key: "btn.torqueOn" });
  if (info.operations.torqueOff) buttons.push({ id: "torqueOff", group: "motion", label: t("app.releaseTorque"), key: "btn.torqueOff" });
  if (info.operations.setCenter) buttons.push({ id: "setCenter", group: "config", label: t("app.setCenter"), key: "btn.setCenter" });
  if (info.operations.setId) buttons.push({ id: "setId", group: "config", label: t("app.changeId"), key: "btn.setId", input: "id" });
  if (info.operations.setBaud) buttons.push({ id: "setBaud", group: "config", label: t("app.changeBaudRate"), key: "btn.setBaud", input: "baud" });
  if (info.operations.factoryReset) buttons.push({ id: "factoryReset", group: "config", label: t("app.factoryReset"), key: "btn.factoryReset" });
  for (const item of info.extraActions ?? []) buttons.push({ id: `extra:${item.id}`, group: "config", label: item.label });
  return buttons;
}

function formatAddress(address: number | undefined) {
  if (address == null || !Number.isFinite(address)) return "—";
  return `${address} (0x${address.toString(16).toUpperCase().padStart(2, "0")})`;
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

function registerSource(register: { name: string; unit?: string }) {
  return register.unit ? register.name.replace(/\s*[（(][^()（）]*[)）]\s*$/, "") : register.name;
}

function registerLabel(register: SeriesItem) {
  const name = lexicon(register, registerSource(register));
  return register.unit ? `${name} (${register.unit})` : name;
}

function metricLabel(register: SeriesItem) {
  return lexicon(register, registerSource(register));
}

function chartColor(index: number): CSSProperties {
  return { "--series-color": `var(--chart-color-${index % 6 + 1})` } as CSSProperties;
}

function resourceDetails(url: string) {
  try {
    const parsed = new URL(url);
    const basename = parsed.pathname.split("/").pop() || parsed.hostname;
    let filename = basename;
    try { filename = decodeURIComponent(basename); } catch { /* Keep the original filename if it is not URI encoded. */ }
    const extension = filename.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() || "";
    const download = ["zip", "7z", "rar", "gz", "tar", "xrpkg"].includes(extension);
    const kind = download ? t("app.archive", { ext: extension.toUpperCase() }) : extension === "pdf" ? t("app.pdfDocument") : extension && extension !== "html" ? t("app.fileKind", { ext: extension.toUpperCase() }) : t("app.onlineResource");
    return { filename: extension ? filename : parsed.hostname, kind, download };
  } catch {
    return { filename: url, kind: t("app.onlineResource"), download: false };
  }
}

function explain(error: unknown) {
  return errorText(error);
}

function Chart({ history, registers, visible }: { history: TelemetryHistory; registers: SeriesItem[]; visible: Record<string, boolean> }) {
  const channels = registers.map((register, index) => ({ register, index, series: history[register.key] || [] }))
    .filter(({ register }) => visible[register.key] !== false);
  if (channels.length === 0) return <div className="plot plot-empty" role="status">{t("app.selectAtLeastOneChannel")}</div>;
  const points = channels.flatMap(({ series }) => series);
  if (points.length === 0) return <div className="plot plot-empty" role="status">{t("app.noDataYetForSelectedChannels")}</div>;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = (max - min) * 0.05 || Math.max(Math.abs(max) * 0.05, 1);
  const low = min - padding;
  const high = max + padding;
  const firstTime = Math.min(...points.map((point) => point.time));
  const duration = Math.max(...points.map((point) => point.time)) - firstTime;
  const coordinate = (point: HistoryPoint) => ({
    x: duration > 0 ? ((point.time - firstTime) / duration) * 1000 : 1000,
    y: 100 - ((point.value - low) / (high - low)) * 100,
  });
  const units = new Set(channels.map(({ register }) => register.unit || t("app.value")));
  const axisUnit = units.size === 1 ? [...units][0] : t("app.valueUnitsAreInLegend");
  const axisNumber = (value: number) => String(Number(value.toPrecision(4)));
  const seconds = (time: number) => t("app.elapsedSeconds", { value: formatNumber(time / 1000) });
  return (
    <div className="plot chart-graph" role="img" aria-label={t("app.overlaidSeriesLastSharedScaleUnits", { names: listFormat(channels.map(({ register }) => registerLabel(register))), time: seconds(duration) })}>
      <div className="chart-y" aria-label={t("app.verticalAxis", { unit: axisUnit })}>
        <span>{axisNumber(high)}</span><span>{axisNumber((high + low) / 2)}</span><span>{axisNumber(low)}</span>
      </div>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        {[0, 50, 100].map((y) => <line key={y} className="chart-grid" x1="0" x2="1000" y1={y} y2={y} vectorEffect="non-scaling-stroke" />)}
        {channels.filter(({ series }) => series.length > 0).map(({ register, series, index }) => {
          const coordinates = series.map(coordinate);
          return (
            <g key={register.key} style={chartColor(index)}>
              <title>{registerLabel(register)}</title>
              <polyline className="chart-line" data-address={register.key} points={coordinates.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" vectorEffect="non-scaling-stroke" />
              {series.length === 1 && <circle className="chart-point" cx={coordinates[0].x} cy={coordinates[0].y} r="2" />}
            </g>
          );
        })}
      </svg>
      <div className="chart-x" aria-label={t("app.timeFromLatestSample")}>
        <span>{duration > 0 ? `−${seconds(duration)}` : ""}</span>
        <span>{duration > 0 ? `−${seconds(duration / 2)}` : ""}</span>
        <span>{t("app.zeroSeconds")}</span>
      </div>
    </div>
  );
}
