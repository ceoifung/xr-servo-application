import { capabilityLabel, lexicon, localeNames, locales, modelText, t, useI18n } from "./i18n";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { api, resolvePackageResources } from "./api";
import { Select } from "./Select";
import { ExtensionWorkbench } from "./ExtensionWorkbench";
import { newProject } from "./extension-project";
import { readEditorDraft, type EditorDraft } from "./library";
import { WindowChrome } from "./WindowChrome";
import { BackButton } from "./BackButton";
import { APP_REPO, OFFICIAL_CATALOG, SERVO_SDK_REPO, checkAppUpdate, deletePackages, diffCatalog, downloadSubscription, exportLocalPackage, importLocalPackage, listSubscription, loadLibrary, readPackage, releasePage, restartApp, saveLocal, saveOfficial, savePackage, saveUsers, withLocalCovers, type DownloadProgress, type UpdateChange, type UpdateSource, type UserSubscription } from "./library";
import type { CatalogEntry, ExtensionInfo, RegisterValue, Sample } from "./types";

type Page = "shelf" | "subscribe";
type HistoryPoint = { time: number; value: number };
type TelemetryHistory = Record<number, HistoryPoint[]>;
type WriteStatus = { tone: "pending" | "ok" | "bad"; text: string };

function GithubMark() {
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82A7.68 7.68 0 0 1 8 4.77c.68.003 1.36.092 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>;
}

function summarize(changes: UpdateChange[]) {
  const text = changes.map((item) => {
    if (item.kind === "added") return t("新增 {name}", { name: item.name });
    if (item.kind === "removed") return t("移除 {name}", { name: item.name });
    // detail 里的版本号是用户数据：占位传进去，只翻中文骨架，版本号原样填回。
    const detail = item.version ? t(item.detail, { version: item.version }) : t(item.detail);
    return `${item.name} ${detail}`;
  }).join(t("、"));
  return text.length > 72 ? t("{count} 项变化", { count: changes.length }) : text;
}

function savedText(entries: CatalogEntry[]) {
  if (entries.length === 1) return entries[0].version ? `${entries[0].name} ${entries[0].version}` : entries[0].name;
  return t("{count} 个型号", { count: entries.length });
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

function DownloadDialog({ task }: { task: { label: string; done: number; total: number } }) {
  const ratio = task.total > 0 ? Math.min(100, Math.round((task.done / task.total) * 100)) : 0;
  // label 已经是译文，前缀比较也要用译文，否则换语言后判断失效。
  const title = task.label.startsWith(t("正在读取扩展")) ? t("正在读取") : t("正在下载");
  return (
    <div className="scrim">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="progress-title">
        <h2 id="progress-title">{title}</h2>
        <p>{t(task.label)}</p>
        {task.total > 0 && <div className="meter" aria-hidden="true"><span style={{ width: `${task.done === 0 ? 8 : ratio}%` }} /></div>}
      </div>
    </div>
  );
}

export function App() {
  const { locale, setLocale } = useI18n();
  const [editor, setEditor] = useState<EditorDraft | null | undefined>(undefined);
  const [page, setPage] = useState<Page>("shelf");
  const [official, setOfficial] = useState<CatalogEntry[]>([]);
  const [users, setUsers] = useState<UserSubscription[]>([]);
  const [local, setLocal] = useState<CatalogEntry[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [draftUrl, setDraftUrl] = useState("");
  const [modelQuery, setModelQuery] = useState("");
  const [active, setActive] = useState<{ entry: CatalogEntry; info: ExtensionInfo } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; tone: "ok" | "bad" | "neutral" } | null>(null);
  const [task, setTask] = useState<{ label: string; done: number; total: number } | null>(null);
  const [working, setWorking] = useState(false);
  const [officialUpdates, setOfficialUpdates] = useState<UpdateChange[]>([]);
  const [userUpdates, setUserUpdates] = useState<Record<string, UpdateChange[]>>({});
  const [appUpdate, setAppUpdate] = useState<UpdateSource | null>(null);
  const toastSeq = useRef(0);
  const busy = useRef(false);
  const packageInput = useRef<HTMLInputElement>(null);

  function showToast(text: string, tone?: "ok" | "bad" | "neutral") {
    // 以前靠中文字面量 "已" 猜语气，换语言后就失效了。默认给中性，让调用方显式指定。
    setToast({ id: ++toastSeq.current, text, tone: tone ?? "neutral" });
  }

  useEffect(() => {
    document.title = t("小R总线舵机调试终端");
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
    const label = !event.total || !event.name
      ? t("正在读取订阅。")
      : event.done >= event.total
        ? t("已下载到本程序：{name}（{done}/{total}）", { name: event.name, done: event.total, total: event.total })
        : t("正在下载到本程序：{name}（{done}/{total}）", { name: event.name, done: event.done + 1, total: event.total });
    setTask({ label, done: event.done, total: event.total });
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
      return [...changes, { name: listed.entries[0]?.name || t("这个型号"), kind: "updated" as const, detail: "内容有变化" }];
    }
    return changes;
  }

  async function checkAppUpdates(announce: boolean) {
    const work = async () => {
      if (announce) showToast(t("正在查看有没有新版本。"), "neutral");
      const result = await checkAppUpdate();
      setAppUpdate(result.source);
      if (!announce) return;
      showToast(result.message, result.source ? "neutral" : result.message === t("已经是最新。") ? "ok" : "bad");
    };
    if (announce) await run(work);
    else await work();
  }

  async function checkExtensionUpdates(announce: boolean) {
    const work = async () => {
      if (announce) showToast(t("正在查看有没有新版本。"), "neutral");
      const saved = await loadLibrary();
      let officialDiff: UpdateChange[] = [];
      try {
        officialDiff = await changesFor(OFFICIAL_CATALOG, saved.official);
      } catch (error) {
        if (announce) showToast(explain(error));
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
      if (failed) showToast(t("有的订阅没有查看成功，仍使用保存在本地的型号。"));
      else showToast(count === 0 ? t("已经是最新。") : t("舵机扩展可以更新。"), count === 0 ? "ok" : "neutral");
    };
    if (announce) await run(work);
    else await work();
  }

  async function downloadApp() {
    if (!appUpdate) {
      showToast(t("还没有可下载的安装包。"));
      return;
    }
    await run(async () => {
      try {
        showToast(t("正在下载安装包，请不要关闭软件。"), "neutral");
        await appUpdate.install((percent) => setTask({ label: t("软件下载进度"), done: percent, total: 100 }));
        setTask({ label: t("正在安装新版本"), done: 100, total: 100 });
        setAppUpdate(null);
        showToast(t("新版本已安装，正在重新启动。"), "ok");
        await restartApp();
      } catch (error) {
        showToast(explain(error));
      } finally {
        setTask(null);
      }
    });
  }

  async function openReleaseNote() {
    if (!appUpdate) return;
    try {
      await api.openExternal(releasePage(appUpdate.version));
      showToast(t("已打开更新说明。"), "ok");
    } catch (error) {
      showToast(explain(error));
    }
  }

  async function updateOfficial() {
    await run(async () => {
      try {
        await pullSubscription(OFFICIAL_CATALOG, "official");
        showToast(t("已更新舵机扩展。"), "ok");
      } catch (error) {
        showToast(explain(error));
      }
    });
  }

  async function updateUser(url: string) {
    await run(async () => {
      try {
        await pullSubscription(url, "user");
        showToast(t("已更新舵机扩展。"), "ok");
      } catch (error) {
        showToast(explain(error));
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
        showToast(t("已更新舵机扩展。"), "ok");
      } catch (error) {
        showToast(explain(error));
      }
    });
  }

  useEffect(() => {
    void (async () => {
      const saved = await loadLibrary();
      applyLibrary(saved.official, saved.users, saved.covers, saved.local);
      if (!hostedByOfficial(saved.official)) {
        await run(async () => {
          try {
            await pullSubscription(OFFICIAL_CATALOG, "official");
          } catch (error) {
            showToast(explain(error));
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
      showToast(explain(error));
    }
  }

  async function subscribe() {
    const url = draftUrl.trim();
    if (!/^https?:\/\/\S+$/.test(url)) {
      showToast(t("这不是一个有效地址。检查后再订阅。"));
      return;
    }
    if (url === OFFICIAL_CATALOG) {
      showToast(t("这是官方订阅，不能重复添加。"));
      return;
    }
    if (users.some((item) => item.url === url)) {
      showToast(t("这个订阅已经添加过了。"));
      return;
    }
    await run(async () => {
      try {
        const entries = await pullSubscription(url, "user");
        setDraftUrl("");
        showToast(t("已下载 {count} 个型号。", { count: entries.length }), "ok");
      } catch (error) {
        showToast(explain(error));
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
    showToast(removed.length > 0 ? t("已取消订阅，并删除了只属于它的扩展。") : t("已取消订阅。这些型号仍被其他订阅使用，所以保留在本程序里。"), "ok");
  }

  async function importPackage(file: File) {
    await run(async () => {
      setTask({ label: t("正在读取扩展包。"), done: 0, total: 0 });
      try {
        await importLocalPackage(file);
        const library = await loadLibrary();
        applyLibrary(library.official, library.users, library.covers, library.local);
        showToast(t("已从本地加载。回到舵机页可以打开它。"), "ok");
      } catch (error) {
        showToast(explain(error));
      }
    });
  }

  async function removeLocal(url: string) {
    const next = local.filter((item) => item.url !== url);
    await deletePackages([url]);
    await saveLocal(next);
    const library = await loadLibrary();
    applyLibrary(official, users, library.covers, next);
    showToast(t("已移除本地扩展。"), "ok");
  }

  async function exportPackage(entry: CatalogEntry) {
    try {
      await exportLocalPackage(entry);
      showToast(t("已导出扩展包。"), "ok");
    } catch (error) {
      showToast(explain(error));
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
      {toast && <div className={`toast ${toast.tone}`} role="status" key={toast.id}>{t(toast.text)}</div>}
      {task && (task.label !== t("软件下载进度")
        ? <DownloadDialog task={task} />
        : (
          <div className="scrim">
            <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="app-update-title">
              <h2 id="app-update-title">{t("正在下载新版本")}</h2>
              <p>{task.done >= 100 ? t("正在安装，软件会自动重新启动。") : `${t("安装包下载到")} ${task.done}%`}</p>
              <div className="meter" aria-hidden="true"><span style={{ width: `${Math.max(8, task.done)}%` }} /></div>
            </div>
          </div>
        ))}
      {!active && editor === undefined && (
        <header className="topbar">
          <nav className="tabs" role="radiogroup" aria-label={t("页面")}>
            <button type="button" role="radio" aria-checked={page === "shelf"} className={page === "shelf" ? "tab on" : "tab"} onClick={() => setPage("shelf")}>{t("舵机")}</button>
            <button type="button" role="radio" aria-checked={page === "subscribe"} className={page === "subscribe" ? "tab on" : "tab"} onClick={() => setPage("subscribe")}>
              {t("订阅")}{hasUpdates && <i className="update-dot" />}
            </button>
          </nav>
          <div className="head-actions">
            {appUpdate && <span className="update-flag">{t("软件有更新")} {appUpdate.version}</span>}
            <label className="locale-switch">
              <span className="sr-only">{t("语言")}</span>
              <select aria-label={t("语言")} value={locale} onChange={(event) => setLocale(event.target.value as typeof locale)}>
                {locales.map((item) => <option key={item} value={item}>{localeNames[item]}</option>)}
              </select>
            </label>
            {appUpdate && <button type="button" className="text" onClick={() => void openReleaseNote()}>{t("更新说明")}</button>}
            <button className={appUpdate ? "primary" : "text"} disabled={working} onClick={() => void (appUpdate ? downloadApp() : checkAppUpdates(true))}>{t(appUpdate ? "立即更新" : "检查更新")}</button>
            <button type="button" className="text repo-mark" aria-label={t("软件源码")} onClick={() => void api.openExternal(APP_REPO)}><GithubMark /></button>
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
            <div className="library-head subscription-heading"><div><h1>{t("订阅与扩展")}</h1><p>{t("管理型号来源与本地扩展包")}</p></div><div className="row"><button type="button" className="secondary" onClick={()=>setEditor({project:newProject(),assets:{},updatedAt:""})}>{t("新建扩展")}</button><button type="button" className="secondary" disabled={working} onClick={() => void checkExtensionUpdates(true)}>{t("检查更新")}</button>{hasUpdates && <button type="button" className="primary" disabled={working} onClick={() => void applyAllUpdates()}>{t("更新扩展")}</button>}<button type="button" className="primary" onClick={()=>void readEditorDraft().then(setEditor).catch(e=>showToast(explain(e)))}>{t("编写扩展")}</button></div></div>
            <section className="panel">
              <div className="panel-head">
                <h2>{t("官方订阅")}</h2>
                <button type="button" className="text repo-link" onClick={() => void api.openExternal(SERVO_SDK_REPO)}><GithubMark />{t("贡献驱动")}</button>
              </div>
              <p className="locked-url">{OFFICIAL_CATALOG}</p>
              {official.length > 0 && <p className="note">{t("{count} 个型号", { count: official.length })}</p>}
              {officialUpdates.length > 0 && <p className="note warn">{t("有更新：")}{summarize(officialUpdates)}</p>}
              {officialUpdates.length > 0 && <div className="row"><button className="primary" disabled={working} onClick={() => void updateOfficial()}>{t("更新")}</button></div>}
            </section>
            <section className="panel">
              <h2>{t("我的订阅")}</h2>
              <input aria-label={t("订阅地址")} placeholder={t("粘贴订阅地址")} value={draftUrl} onChange={(event) => setDraftUrl(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void subscribe(); }} />
              <div className="row"><button className="primary" disabled={working} onClick={() => void subscribe()}>{t("订阅")}</button></div>
              <ul className="subs">
                {users.length === 0 && <li className="empty-inline">{t("还没有自己的订阅。")}</li>}
                {users.map((item) => {
                  const changes = userUpdates[item.url] || [];
                  return (
                    <li key={item.url}>
                      <span className="sub-copy">
                        <span>{item.url}</span>
                        <small>{savedText(item.entries)}</small>
                        {changes.length > 0 && <small className="warn">{t("有更新：")}{summarize(changes)}</small>}
                      </span>
                      <span className="sub-actions">
                        {changes.length > 0 && <button type="button" className="text" disabled={working} onClick={() => void updateUser(item.url)}>{t("更新")}</button>}
                        <button type="button" className="text" disabled={working} onClick={() => void unsubscribe(item.url)}>{t("取消订阅")}</button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section className="panel">
              <h2>{t("本地调试")}</h2>
              <div className="row">
                <button type="button" className="secondary" disabled={working} onClick={() => packageInput.current?.click()}>{t("导入扩展包")}</button>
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
                {local.length === 0 && <li className="empty-inline">{t("还没有本地扩展包。")}</li>}
                {local.map((item) => (
                  <li key={item.url}>
                    <span>{item.name}</span>
                    <span className="sub-actions">
                      <button type="button" className="text" onClick={() => void readPackage(item.url).then(saved=>{if(!saved?.project){showToast(t("这个手写扩展没有项目配置，仍可直接导入使用。"), "neutral");return;}setEditor({project:saved.project,assets:saved.assets||{},updatedAt:""});}).catch(e=>showToast(explain(e)))}>{t("编辑")}</button>
                      <button type="button" className="text" onClick={() => void exportPackage(item)}>{t("导出")}</button>
                      <button type="button" className="text" onClick={() => void removeLocal(item.url)}>{t("移除")}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : (
          <div className="stage">
            <div className="library-head"><div><h1>{t("舵机型号")}</h1><p>{t("选择型号进入调试工作台")}<span className="library-count">{t("{count} 个型号", { count: shelf.length })}</span></p></div><input type="search" aria-label={t("搜索舵机型号")} placeholder={t("搜索型号或功能")} value={modelQuery} onChange={(event) => setModelQuery(event.target.value)} /></div>
            {shelf.length === 0 ? (
              <div className="empty">
                <strong>{t("还没有型号")}</strong>
              </div>
            ) : shownModels.length === 0 ? (
              <div className="empty"><div><strong>{t("没有匹配的型号")}</strong><p>{t("试试其他型号名称或功能关键词。")}</p><button type="button" className="secondary" onClick={() => setModelQuery("")}>{t("清除搜索")}</button></div></div>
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

function Workbench({ info, onBack, onMessage }: { info: ExtensionInfo; onBack: () => void; onMessage: (text: string) => void }) {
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
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [paramQuery, setParamQuery] = useState("");
  const [onlyWritable, setOnlyWritable] = useState(false);
  const [writeStatus, setWriteStatus] = useState<Record<number, WriteStatus>>({});
  const [paramReadError, setParamReadError] = useState("");
  const [history, setHistory] = useState<TelemetryHistory>({});
  const [pausedHistory, setPausedHistory] = useState<TelemetryHistory | null>(null);
  const [visibleCharts, setVisibleCharts] = useState<Record<number, boolean>>(() => Object.fromEntries(
    info.registers.filter((item) => item.chart).map((item) => [item.address, item.chartDefault !== false]),
  ));
  const scanFlag = useRef(0);
  const connectionRequest = useRef(false);
  const feedbackVersion = useRef(0);
  const pendingWrites = useRef(new Set<number>());
  const moveToken = useRef(0);
  const movePending = useRef<number | null>(null);
  const moveFlight = useRef(false);
  const targetId = broadcast ? info.broadcastId : selected;
  const canAct = connected && !connectionBusy && targetId !== null;
  const canWrite = canAct && !broadcast && selected !== null;
  const positionValid = positionText.trim() !== "" && Number.isInteger(Number(positionText))
    && Number(positionText) >= info.motion.min && Number(positionText) <= info.motion.max;
  const positionHint = t("{min} 到 {max} 之间的整数", { min: info.motion.min, max: info.motion.max });
  function clearFeedback() {
    feedbackVersion.current += 1;
    pendingWrites.current.clear();
    setHistory({});
    setPausedHistory(null);
    setRows([]);
    setDrafts({});
    setWriteStatus({});
    setParamReadError("");
  }

  function stopLiveMove() {
    moveToken.current += 1;
    movePending.current = null;
  }

  function selectDevice(id: number) {
    if (!broadcast && selected === id) return;
    stopLiveMove();
    setBroadcast(false);
    setSelected(id);
    clearFeedback();
  }

  function setSendMode(nextBroadcast: boolean) {
    if (nextBroadcast === broadcast) return;
    if (!nextBroadcast && selected === null) {
      onMessage(t("先在左侧选择一个舵机，再使用单播。"));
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
            if (token === moveToken.current) onMessage(explain(error));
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
    }).catch((error) => onMessage(explain(error)));
    return () => { scanFlag.current += 1; feedbackVersion.current += 1; moveToken.current += 1; void api.disconnect(); };
  }, [info.id]);

  useEffect(() => {
    if (!connected || broadcast || tab !== "control" || selected === null) return;
    let stop = false;
    let polling = false;
    const timer = window.setInterval(() => {
      if (polling) return;
      polling = true;
      void api.poll(selected).then((samples) => {
        if (stop) return;
        setHistory((prev) => appendHistory(prev, samples));
      }).catch(() => undefined).finally(() => { polling = false; });
    }, 200);
    return () => { stop = true; window.clearInterval(timer); };
  }, [connected, broadcast, tab, selected, info.id]);

  useEffect(() => {
    if (!connected || broadcast || tab !== "params" || selected === null) return;
    let stop = false;
    let reading = false;
    if (info.operations.unlockEprom) {
      void act("unlockEprom");
    }
    const pull = () => {
      if (reading) return;
      reading = true;
      void api.readAll(selected).then((values) => {
        if (stop) return;
        setRows(values);
        setParamReadError("");
      }).catch((error) => { if (!stop) setParamReadError(t("参数读取失败：{detail}", { detail: explain(error) })); })
        .finally(() => { reading = false; });
    };
    pull();
    const timer = window.setInterval(pull, 1000);
    return () => {
      stop = true;
      window.clearInterval(timer);
      if (info.operations.lockEprom) void act("lockEprom");
    };
  }, [connected, broadcast, tab, selected]);

  async function act(action: string, extra?: { baud?: number; newId?: number; position?: number }) {
    if (!connected || connectionRequest.current) {
      onMessage(t("连接串口后再执行指令。"));
      return;
    }
    if (targetId === null) {
      onMessage(t("先在列表里选择一个舵机，或改成广播"));
      return;
    }
    if (action === "move" && !positionValid) {
      onMessage(t("位置需要是 {hint}。", { hint: positionHint }));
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
      onMessage(explain(error));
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
        onMessage(explain(error));
        break;
      }
    }
    if (scanFlag.current === token) setScanning(false);
  }

  const charts = info.registers.filter((item) => item.chart);
  const chartHistory = pausedHistory || history;
  const shownCharts = charts.filter((item) => visibleCharts[item.address] !== false);
  const hasChartData = shownCharts.some((item) => chartHistory[item.address]?.length);
  const reads = info.registers.filter((item) => item.chart || item.gauge);
  const latest = lastValues(history);
  const moveFields = info.operations.move?.fields.map((field) => field.field) || [];

  const paramRows = useMemo(() => {
    const byAddress = new Map(rows.map((row) => [row.address, row]));
    const query = paramQuery.trim().toLowerCase();
    return info.registers.filter((register) => (!onlyWritable || register.access === "rw")
      && (!query || register.name.toLowerCase().includes(query) || lexicon(register, register.name).toLowerCase().includes(query) || String(register.address).includes(query)
        || `0x${register.address.toString(16)}`.includes(query)))
      .map((register) => ({ register, value: byAddress.get(register.address) }));
  }, [info.registers, rows, paramQuery, onlyWritable]);

  const buttons = commandButtons(info);
  const moveLabel = buttons.find((item) => item.id === "move")?.label || t("转到");
  const motionButtons = buttons.filter((item) => item.group === "motion" && item.id !== "move" && !item.input);
  const configButtons = buttons.filter((item) => item.group !== "motion" && !item.input);
  const inputButtons = buttons.filter((item) => item.input);
  const hasConfig = configButtons.length > 0 || inputButtons.length > 0;

  async function writeRow(address: number) {
    if (!canWrite || connectionRequest.current) {
      onMessage(t("连接串口后选择一个舵机，再写入参数。"));
      return;
    }
    const text = drafts[address] ?? "";
    const number = Number(text);
    if (pendingWrites.current.has(address)) return;
    if (text.trim() === "" || !Number.isFinite(number)) {
      setWriteStatus((prev) => ({ ...prev, [address]: { tone: "bad", text: t("请输入有效数值。") } }));
      return;
    }
    const version = feedbackVersion.current;
    pendingWrites.current.add(address);
    setWriteStatus((prev) => ({ ...prev, [address]: { tone: "pending", text: t("写入中…") } }));
    try {
      await api.writeRegister(selected, address, number);
      if (version !== feedbackVersion.current) return;
      setWriteStatus((prev) => ({ ...prev, [address]: { tone: "ok", text: t("已写入") } }));
      setDrafts((prev) => {
        if (prev[address] !== text) return prev;
        const next = { ...prev };
        delete next[address];
        return next;
      });
    } catch (error) {
      if (version === feedbackVersion.current) setWriteStatus((prev) => ({ ...prev, [address]: { tone: "bad", text: explain(error) } }));
    } finally {
      if (version === feedbackVersion.current) pendingWrites.current.delete(address);
    }
  }

  function submitId() {
    if (!Number.isInteger(newId) || newId < 0 || newId > (info.apiVersion === 2 ? 4294967295 : 253)) {
      onMessage(t("ID 需要在 0 到 {max} 之间", { max: info.apiVersion === 2 ? 4294967295 : 253 }));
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
          <button type="button" role="tab" aria-selected={tab === "control"} className={tab === "control" ? "tab on" : "tab"} onClick={() => setTab("control")}>{t("控制")}</button>
          <button type="button" role="tab" aria-selected={tab === "params"} className={tab === "params" ? "tab on" : "tab"} onClick={() => setTab("params")}>{t("参数")}</button>
          <button type="button" role="tab" aria-selected={tab === "docs"} className={tab === "docs" ? "tab on" : "tab"} onClick={() => setTab("docs")}>{t("资料")}</button>
        </div>
        <aside className="id-col">
          <h2>{t("设备")}</h2>
          <div className="side-connect">
            <Select className="side-select" label={t("端口")} value={port} options={ports.length ? ports.map((item) => ({ value: item, label: item })) : [{ value: "", label: t("未发现串口") }]}
              onChange={setPort} disabled={connected || connectionBusy || ports.length === 0} />
            <Select className="side-select" label={t("端口波特率")} value={baud} options={info.baudrates.map((item) => ({ value: item, label: String(item) }))}
              onChange={(value) => void changePortBaud(Number(value))} disabled={connectionBusy} />
            <div className="side-actions">
              <button type="button" className="secondary" disabled={connected || connectionBusy} onClick={() => void api.listPorts().then((items) => { setPorts(items); setPort((current) => items.includes(current) ? current : items[0] || ""); }).catch((error) => onMessage(explain(error)))}>{t("刷新")}</button>
              <button type="button" className={connected ? "danger" : "primary"} disabled={connectionBusy || (!connected && !port)} onClick={() => void toggleConnect()}>{connectionBusy ? (connected ? t("断开中…") : t("连接中…")) : connected ? t("断开") : t("连接")}</button>
            </div>
            <button type="button" className="secondary side-scan" disabled={connectionBusy || (!connected && !scanning)} onClick={() => { if (scanning) { scanFlag.current += 1; setScanning(false); } else void scan(); }}>{scanning ? t("停止") : t("扫描")}</button>
          </div>
          <div className="side-list">
            <ul className="source">
              {servos.map((id) => (
                <li key={id}>
                  <button type="button" className={!broadcast && selected === id ? "on" : ""} disabled={!connected || connectionBusy} aria-pressed={!broadcast && selected === id} onClick={() => selectDevice(id)}>ID {id}</button>
                </li>
              ))}
            </ul>
            {servos.length === 0 && <div className="empty-inline">{!connected ? t("连接后点扫描，找到的 ID 会列在这里。") : scanning ? t("正在查找舵机…") : scanAttempted ? t("未找到舵机。检查供电和波特率后重新扫描。") : t("点击扫描查找舵机。")}</div>}
          </div>
        </aside>
        <div className="work-main">
          {tab === "control" && (
            <div className="pane-run">
              <div className="pane-upper">
              {charts.length > 0 && (
                <section className="chart-block">
                  <div className="chart-head">
                    <div className="chart-title"><h2>{t("实时曲线")}</h2><span>{t("共用数值刻度，单位见图例")}</span></div>
                    <div className="chart-tools">
                      <button type="button" className="text" aria-pressed={pausedHistory !== null}
                        title={t("暂停曲线时，数字反馈仍实时更新")}
                        disabled={pausedHistory === null && (!canWrite || !hasChartData)}
                        onClick={() => setPausedHistory((current) => current === null ? history : null)}>{pausedHistory === null ? t("暂停曲线") : t("继续曲线")}</button>
                    </div>
                  </div>
                  <div className="chart-legend" role="group" aria-label={t("选择叠加曲线")}>
                    {charts.map((item, index) => {
                      const series = chartHistory[item.address] || [];
                      const on = visibleCharts[item.address] !== false;
                      return (
                        <button type="button" key={item.address} aria-label={registerLabel(item)} aria-pressed={on} aria-describedby={`chart-value-${item.address}`}
                          className={on ? "chart-channel on" : "chart-channel"} style={chartColor(index)}
                          onClick={() => setVisibleCharts((current) => ({ ...current, [item.address]: !on }))}>
                          <i aria-hidden="true" /><span>{metricLabel(item)}</span>
                          <span id={`chart-value-${item.address}`} className="channel-value">{series.length ? formatNumber(series[series.length - 1].value) : "—"}{item.unit ? ` ${item.unit}` : ""}</span>
                        </button>
                      );
                    })}
                  </div>
                  {connected && selected !== null && !broadcast
                    ? <Chart history={chartHistory} registers={charts} visible={visibleCharts} />
                    : <div className="plot plot-empty">{broadcast ? t("广播模式不读取单个设备反馈。") : connected ? t("选择一个舵机后显示实时曲线。") : t("连接串口并选择舵机后显示实时曲线。")}</div>}
                </section>
              )}
              <section className={reads.length > 0 ? "lower" : "lower solo"}>
                <div className="form">
                  <div className="inspector-head"><h2>{t("操作")}</h2></div>
                  <div className="field">
                    <label id="send-mode-label">{t("对象")}</label>
                    <div className="ctl">
                      <div className="mode-switch" role="group" aria-labelledby="send-mode-label">
                        <button type="button" className={broadcast ? "" : "on"} aria-pressed={!broadcast} disabled={!connected || connectionBusy} onClick={() => setSendMode(false)}>{t("单播")}</button>
                        <button type="button" className={broadcast ? "on" : ""} aria-pressed={broadcast} disabled={!connected || connectionBusy} onClick={() => setSendMode(true)}>{t("广播")}</button>
                      </div>
                    </div>
                  </div>
                  {info.operations.move && (
                    <div className="field">
                      <label htmlFor="move-position-value">{t("位置")}</label>
                      <div className="ctl slide">
                        <input aria-label={t("目标位置滑块")} className="slider" type="range" min={info.motion.min} max={info.motion.max} step={1} value={position}
                          style={{ "--range-progress": `${(position - info.motion.min) / (info.motion.max - info.motion.min || 1) * 100}%` } as CSSProperties}
                          onChange={(event) => {
                            const value = Number(event.target.value);
                            setTargetPosition(value);
                            dispatchPosition(value);
                          }} />
                        <input id="move-position-value" className="position-input" aria-label={t("目标位置数值")} type="number" min={info.motion.min} max={info.motion.max} step={1}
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
                        <button type="button" className="secondary" onClick={() => { setTargetPosition(info.motion.center); dispatchPosition(info.motion.center); }}>{t("填入中位")}</button>
                      </div>
                      <p id="position-hint" className={positionValid ? "field-help" : "field-help bad"}>{positionValid ? t("范围：{min} 到 {max} 之间的整数", { min: info.motion.min, max: info.motion.max }) : t("请输入 {min} 到 {max} 之间的整数", { min: info.motion.min, max: info.motion.max })}</p>
                    </div>
                  )}
                  {(moveFields.includes("speed") || moveFields.some((field) => field === "accel" || field === "time")) && (
                    <div className="field">
                      <label htmlFor={moveFields.includes("speed") ? "move-speed" : "move-accel"}>{t(moveFields.includes("speed") ? "速度" : (moveFields.includes("time") ? "时间" : "加速度"))}</label>
                      <div className="ctl inline">
                        {moveFields.includes("speed") && <input id="move-speed" className="num" value={speed} inputMode="numeric" onChange={(event) => setSpeed(Number(event.target.value))} />}
                        {moveFields.includes("speed") && moveFields.some((field) => field === "accel" || field === "time") && <label className="inline-label" htmlFor="move-accel">{t(moveFields.includes("time") ? "时间" : "加速度")}</label>}
                        {moveFields.some((field) => field === "accel" || field === "time") && <input id="move-accel" className="num" value={accel} inputMode="numeric" onChange={(event) => setAccel(Number(event.target.value))} />}
                      </div>
                    </div>
                  )}
                  {(info.operations.move || motionButtons.length > 0) && (
                    <div className="field plain">
                      <div className="ctl actions">
                        {info.operations.move && <button type="button" className="primary" disabled={!canAct || !positionValid} onClick={() => void act("move")}>{t(moveLabel)}</button>}
                        {motionButtons.map((item) => (
                          <button type="button" key={item.id} className="secondary" disabled={!canAct} onClick={() => void act(item.id)}>{lexicon(item, item.label)}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                {reads.length > 0 && (
                  <section className="inspector" aria-labelledby="feedback-title">
                    <div className="inspector-head"><h2 id="feedback-title">{t("实时反馈")}</h2><span>{canWrite ? t("实时更新") : t("等待设备")}</span></div>
                    <dl className="metrics">
                      {reads.map((item) => (
                        <div className="metric" key={item.address} data-role={item.role}>
                          <dt>{metricLabel(item)}</dt>
                          <dd><span className="metric-value">{latest[item.address] === undefined ? "—" : formatNumber(latest[item.address])}</span>{item.unit && <span className="metric-unit">{item.unit}</span>}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}
              </section>
              </div>
              {hasConfig && (
                <section className="config-panel">
                  <h2>{t("配置")}</h2>
                  <div className="config-row">
                    {inputButtons.map((item) => (
                      <label key={item.id} className="pair">
                        <span>{item.input === "id" ? t("新 ID") : t("波特率")}</span>
                        {item.input === "id" ? (
                          <input className="id-input" inputMode="numeric" aria-label={t("新 ID")} value={Number.isNaN(newId) ? "" : newId} onChange={(event) => setNewId(event.target.value === "" ? Number.NaN : Number(event.target.value))} />
                        ) : (
                          <Select className="baud-input" label={t("波特率")} value={nextBaud} options={info.baudrates.map((item) => ({ value: item, label: String(item) }))} onChange={(value) => setNextBaud(Number(value))} />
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
                  {info.operations.setBaud?.apply === "reboot" && <p className="bench-note">{t("修改波特率后需要重新上电。")}</p>}
                </section>
              )}
            </div>
          )}
          {tab === "params" && (
            <div className="pane-scroll params-pane">
              <div className="param-tools">
                <input type="search" aria-label={t("搜索参数名称或地址")} placeholder={t("搜索参数名称或地址")} value={paramQuery} onChange={(event) => setParamQuery(event.target.value)} />
                <label className="param-filter"><input type="checkbox" checked={onlyWritable} onChange={(event) => setOnlyWritable(event.target.checked)} />{t("只看可写")}</label>
                {(paramQuery || onlyWritable) && <button type="button" className="text" onClick={() => { setParamQuery(""); setOnlyWritable(false); }}>{t("清除筛选")}</button>}
                <span className="param-count" role="status">{paramRows.length} / {info.registers.length} {t("项")}</span>
              </div>
              {paramReadError && <p className="param-read-error" role="status">{paramReadError} {t("恢复连接后会自动重试。")}</p>}
              <div className="param-scroll">
              <table className="param-table">
                <thead>
                  <tr><th scope="col">{t("地址")}</th><th scope="col">{t("名称")}</th><th scope="col">{t("区域")}</th><th scope="col">{t("权限")}</th><th scope="col">{t("长度")}</th><th scope="col">{t("当前值")}</th><th scope="col">{t("目标值 / 操作")}</th></tr>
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
                    const feedback = status?.text || (invalid ? t("请输入有效数值。") : edited ? t("待写入") : "");
                    return (
                      <tr key={register.address} className={edited ? "param-row edited" : "param-row"}>
                        <td>{register.address}</td>
                        <td>{lexicon(register, register.name)}</td>
                        <td>{register.area}</td>
                        <td>{writable ? t("读写") : t("只读")}</td>
                        <td>{register.size}</td>
                        <td className={value?.error ? "value read-error" : "value"} title={value?.error ? t(explain(value.error)) : undefined}>{value?.error ? t("读取失败") : shown === "" ? "--" : <>{shown}{register.unit && <small> {register.unit}</small>}</>}</td>
                        <td className="write">
                          {writable ? (
                            <div className="write-cell">
                              <div className="write-pair">
                                <input aria-label={t("写入{name}", { name: lexicon(register, register.name) })} inputMode="decimal" placeholder={shown || t("目标值")} disabled={writing}
                                  aria-invalid={invalid} aria-describedby={feedback ? `write-status-${register.address}` : undefined}
                                  value={text} onChange={(event) => {
                                    setDrafts((prev) => ({ ...prev, [register.address]: event.target.value }));
                                    setWriteStatus((prev) => { const next = { ...prev }; delete next[register.address]; return next; });
                                  }} />
                                <button type="button" className="secondary" disabled={!canWrite || writing || text.trim() === "" || invalid} onClick={() => void writeRow(register.address)}>{writing ? t("写入中…") : t("写入")}</button>
                              </div>
                              {feedback && <span id={`write-status-${register.address}`} className={`write-status ${status?.tone || (invalid ? "bad" : "draft")}`} role="status">{t(feedback)}</span>}
                            </div>
                          ) : <span aria-label={t("只读参数")}>—</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {paramRows.length === 0 && <tr><td colSpan={7} className="param-empty">{t("没有匹配的参数。修改搜索内容或清除筛选。")}</td></tr>}
                </tbody>
              </table>
              </div>
            </div>
          )}
          {tab === "docs" && (
            <div className="docs-pane">
              <section className="docs-overview" aria-labelledby="docs-model-title">
                <div className="docs-heading"><h2 id="docs-model-title">{info.name} {t("型号资料")}</h2>{info.version && <span className="docs-version">{t("扩展 {version}", { version: info.version })}</span>}</div>
                {info.description && <p className="docs-description">{modelText(info.id, info.description)}</p>}
                <dl className="docs-meta">
                  <div><dt>{t("默认波特率")}</dt><dd>{info.defaultBaud.toLocaleString()} bps</dd></div>
                  <div><dt>{t("附带资源")}</dt><dd>{(info.resources ?? []).length} {t("份")}</dd></div>
                </dl>
              </section>
              <section className="docs-resources" aria-labelledby="docs-resources-title">
                <h2 id="docs-resources-title">{t("文档与开发工具")}</h2>
                {(info.resources ?? []).length > 0 ? (
                  <ul className="resource-list">
                    {info.resources.map((item) => {
                      const details = resourceDetails(item.url);
                      return (
                        <li key={item.url}>
                          <button type="button" className="resource-link" onClick={() => void api.openExternal(item.url).catch((error) => onMessage(t("无法打开{name}。{detail}", { name: item.name, detail: explain(error) })))}>
                            <span className="resource-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M14 3H6v18h12V7Zm0 0v4h4M9 12h6M9 16h6" /></svg></span>
                            <span className="resource-copy"><strong>{lexicon(item, item.name)}</strong><small><span className="resource-kind">{t(details.kind)}</span><span className="resource-filename" title={item.url}>{details.filename}</span></small></span>
                            <span className="resource-action">{details.download ? t("下载") : t("打开")}<svg viewBox="0 0 20 20" aria-hidden="true">{details.download ? <path d="M10 3v10m-4-4 4 4 4-4M4 15v2h12v-2" /> : <path d="M11 4h5v5M16 4l-8 8M8 4H4v12h12v-4" />}</svg></span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="docs-empty"><h3>{t("暂无附带资料")}</h3><p>{t("此型号的扩展尚未提供文档或开发工具。可在订阅页检查是否有扩展更新。")}</p></div>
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
      onMessage(explain(error));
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
        onMessage(t("已连接 {port}", { port }));
      }
    } catch (error) {
      onMessage(explain(error));
    } finally {
      connectionRequest.current = false;
      setConnectionBusy(false);
    }
  }
}

function appendHistory(prev: TelemetryHistory, samples: Sample[]) {
  const next = { ...prev };
  const time = Date.now();
  for (const sample of samples) {
    if (!Number.isFinite(sample.value)) continue;
    const series = [...(next[sample.address] || []), { time, value: sample.value }].slice(-180);
    next[sample.address] = series;
  }
  return next;
}

function lastValues(history: TelemetryHistory) {
  const values: Record<number, number> = {};
  for (const [address, series] of Object.entries(history)) {
    if (series.length) values[Number(address)] = series[series.length - 1].value;
  }
  return values;
}

function commandButtons(info: ExtensionInfo) {
  if (info.buttons && info.buttons.length > 0) return info.buttons;
  const buttons: { id: string; group: string; label: string; key?: string; input?: string }[] = [];
  if (info.operations.torqueOn) buttons.push({ id: "torqueOn", group: "motion", label: t("使能扭矩"), key: "btn.torqueOn" });
  if (info.operations.torqueOff) buttons.push({ id: "torqueOff", group: "motion", label: t("释放扭矩"), key: "btn.torqueOff" });
  if (info.operations.setCenter) buttons.push({ id: "setCenter", group: "config", label: t("设置中值"), key: "btn.setCenter" });
  if (info.operations.setId) buttons.push({ id: "setId", group: "config", label: t("修改 ID"), key: "btn.setId", input: "id" });
  if (info.operations.setBaud) buttons.push({ id: "setBaud", group: "config", label: t("修改波特率"), key: "btn.setBaud", input: "baud" });
  if (info.operations.factoryReset) buttons.push({ id: "factoryReset", group: "config", label: t("恢复出厂"), key: "btn.factoryReset" });
  for (const item of info.extraActions ?? []) buttons.push({ id: `extra:${item.id}`, group: "config", label: item.label });
  return buttons;
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

function registerLabel(register: ExtensionInfo["registers"][number]) {
  const name = register.unit ? register.name.replace(/\s*[（(][^()（）]*[)）]\s*$/, "") : register.name;
  return register.unit ? `${t(name)} (${register.unit})` : t(name);
}

function metricLabel(register: ExtensionInfo["registers"][number]) {
  const name = register.name.replace(/^当前/, "");
  return t(register.unit ? name.replace(/\s*[（(][^()（）]*[)）]\s*$/, "") : name);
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
    const kind = download ? t("{ext} 压缩包", { ext: extension.toUpperCase() }) : extension === "pdf" ? t("PDF 文档") : extension && extension !== "html" ? t("{ext} 文件", { ext: extension.toUpperCase() }) : t("在线资源");
    return { filename: extension ? filename : parsed.hostname, kind, download };
  } catch {
    return { filename: url, kind: t("在线资源"), download: false };
  }
}

function explain(error: unknown) {
  const text = String(error).replace(/^Error:\s*/, "");
  // 这里的 includes 匹配的是 API 层抛出的固定中文标识，不能翻；只翻返回给用户的那句话。
  if (text.includes("串口功能需要在桌面应用")) return t("串口只能在桌面应用里使用。请打开安装好的程序再连接。");
  if (text.includes("目录请求失败") || text.includes("订阅请求失败") || text.includes("Failed to fetch") || text.includes("NetworkError") || text.includes("Load failed")) return t("订阅没有加载出来。检查网络后点检查更新。");
  if (text.includes("扩展请求失败")) return t("这个型号没有打开。检查地址后再试。");
  if (text.includes("HTTP")) return t("没有连上。检查网络或串口后再试。");
  if (text.length > 120) return t("没有完成。检查连接后再试。");
  return text;
}

function Chart({ history, registers, visible }: { history: TelemetryHistory; registers: ExtensionInfo["registers"]; visible: Record<number, boolean> }) {
  const channels = registers.map((register, index) => ({ register, index, series: history[register.address] || [] }))
    .filter(({ register }) => visible[register.address] !== false);
  if (channels.length === 0) return <div className="plot plot-empty" role="status">{t("选择至少一个通道查看曲线。")}</div>;
  const points = channels.flatMap(({ series }) => series);
  if (points.length === 0) return <div className="plot plot-empty" role="status">{t("尚未收到所选通道的数据，请检查设备连接。")}</div>;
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
  const units = new Set(channels.map(({ register }) => register.unit || t("数值")));
  const axisUnit = units.size === 1 ? [...units][0] : t("数值，单位见图例");
  const axisNumber = (value: number) => String(Number(value.toPrecision(4)));
  const seconds = (time: number) => t("{value} 秒", { value: formatNumber(time / 1000) });
  return (
    <div className="plot chart-graph" role="img" aria-label={t("叠加曲线：{names}，最近 {time}，共用数值刻度，单位见图例", { names: channels.map(({ register }) => registerLabel(register)).join(t("、")), time: seconds(duration) })}>
      <div className="chart-y" aria-label={t("纵轴：{unit}", { unit: axisUnit })}>
        <span>{axisNumber(high)}</span><span>{axisNumber((high + low) / 2)}</span><span>{axisNumber(low)}</span>
      </div>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        {[0, 50, 100].map((y) => <line key={y} className="chart-grid" x1="0" x2="1000" y1={y} y2={y} vectorEffect="non-scaling-stroke" />)}
        {channels.filter(({ series }) => series.length > 0).map(({ register, series, index }) => {
          const coordinates = series.map(coordinate);
          return (
            <g key={register.address} style={chartColor(index)}>
              <title>{registerLabel(register)}</title>
              <polyline className="chart-line" data-address={register.address} points={coordinates.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" vectorEffect="non-scaling-stroke" />
              {series.length === 1 && <circle className="chart-point" cx={coordinates[0].x} cy={coordinates[0].y} r="2" />}
            </g>
          );
        })}
      </svg>
      <div className="chart-x" aria-label={t("距最新采样的时间")}>
        <span>{duration > 0 ? `−${seconds(duration)}` : ""}</span>
        <span>{duration > 0 ? `−${seconds(duration / 2)}` : ""}</span>
        <span>{t("0 秒")}</span>
      </div>
    </div>
  );
}
