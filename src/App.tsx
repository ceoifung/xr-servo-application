import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { OFFICIAL_CATALOG, deletePackages, diffCatalog, downloadSubscription, exportLocalPackage, fetchAppRelease, importLocalPackage, listSubscription, loadLibrary, readPackage, saveLocal, saveOfficial, savePackage, saveUsers, withLocalCovers, type AppRelease, type DownloadProgress, type UpdateChange, type UserSubscription } from "./library";
import type { CatalogEntry, ExtensionInfo, RegisterValue, Sample } from "./types";

type Page = "shelf" | "subscribe";

function summarize(changes: UpdateChange[]) {
  const text = changes.map((item) => item.kind === "added" ? `新增 ${item.name}` : item.kind === "removed" ? `移除 ${item.name}` : `${item.name} ${item.detail}`).join("、");
  return text.length > 72 ? `${changes.length} 项变化` : text;
}

function savedText(entries: CatalogEntry[]) {
  if (entries.length === 1) return entries[0].version ? `${entries[0].name} ${entries[0].version}` : entries[0].name;
  return `${entries.length} 个型号`;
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

function TaskLine({ task }: { task: { label: string; done: number; total: number } | null }) {
  if (!task?.label.startsWith("正在查看")) return null;
  return (
    <div className="task" role="status">
      <p>{task.label}</p>
    </div>
  );
}

function DownloadDialog({ task }: { task: { label: string; done: number; total: number } }) {
  if (task.label.startsWith("正在查看")) return null;
  const ratio = task.total > 0 ? Math.min(100, Math.round((task.done / task.total) * 100)) : 0;
  const title = task.label.startsWith("正在读取扩展") ? "正在读取" : "正在下载";
  return (
    <div className="scrim">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="progress-title">
        <h2 id="progress-title">{title}</h2>
        <p>{task.label.replace(/。$/, "")}</p>
        {task.total > 0 && <div className="meter" aria-hidden="true"><span style={{ width: `${task.done === 0 ? 8 : ratio}%` }} /></div>}
      </div>
    </div>
  );
}

export function App() {
  const [page, setPage] = useState<Page>("shelf");
  const [official, setOfficial] = useState<CatalogEntry[]>([]);
  const [users, setUsers] = useState<UserSubscription[]>([]);
  const [local, setLocal] = useState<CatalogEntry[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [draftUrl, setDraftUrl] = useState("");
  const [active, setActive] = useState<{ entry: CatalogEntry; info: ExtensionInfo } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; tone: "ok" | "bad" | "neutral" } | null>(null);
  const [task, setTask] = useState<{ label: string; done: number; total: number } | null>(null);
  const [working, setWorking] = useState(false);
  const [officialUpdates, setOfficialUpdates] = useState<UpdateChange[]>([]);
  const [userUpdates, setUserUpdates] = useState<Record<string, UpdateChange[]>>({});
  const [appUpdate, setAppUpdate] = useState<AppRelease | null>(null);
  const toastSeq = useRef(0);
  const busy = useRef(false);

  function showToast(text: string, tone?: "ok" | "bad" | "neutral") {
    setToast({ id: ++toastSeq.current, text, tone: tone ?? (text.startsWith("已") ? "ok" : "bad") });
  }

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
      ? "正在读取订阅。"
      : event.done >= event.total
        ? `已下载到本程序：${event.name}（${event.total}/${event.total}）`
        : `正在下载到本程序：${event.name}（${event.done + 1}/${event.total}）`;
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
      return [...changes, { name: listed.entries[0]?.name || "这个型号", kind: "updated" as const, detail: "内容有变化" }];
    }
    return changes;
  }

  async function checkUpdates(announce: boolean) {
    await run(async () => {
      if (announce) setTask({ label: "正在查看有没有新版本。", done: 0, total: 0 });
      const saved = await loadLibrary();
      let officialDiff: UpdateChange[] = [];
      let catalogFailed = false;
      try {
        officialDiff = await changesFor(OFFICIAL_CATALOG, saved.official);
      } catch (error) {
        catalogFailed = true;
        if (announce) showToast(explain(error));
      }
      const nextUser: Record<string, UpdateChange[]> = {};
      let failed = false;
      if (!catalogFailed) {
        for (const subscription of saved.users) {
          try {
            nextUser[subscription.url] = await changesFor(subscription.url, subscription.entries);
          } catch {
            failed = true;
            nextUser[subscription.url] = [];
          }
        }
      }
      let nextApp: AppRelease | null = null;
      let appFailed = false;
      try {
        nextApp = await fetchAppRelease(await api.appTarget());
      } catch {
        appFailed = true;
      }
      if (!catalogFailed) {
        setOfficialUpdates(officialDiff);
        setUserUpdates(nextUser);
      }
      setAppUpdate(nextApp);
      if (!announce || catalogFailed) {
        if (announce && appFailed && !catalogFailed) showToast("软件版本没有查到。检查网络后再试。");
        return;
      }
      const count = officialDiff.length + Object.values(nextUser).reduce((sum, item) => sum + item.length, 0);
      if (failed) showToast("有的订阅没有查看成功，仍使用保存在本地的型号。");
      else if (appFailed && count === 0) showToast("软件版本没有查到。舵机扩展已经是最新。");
      else if (count === 0 && !nextApp) showToast("已经是最新。", "ok");
      else if (count > 0 && nextApp) showToast(`软件可以更新到 ${nextApp.version}，舵机扩展也可以更新。`, "neutral");
      else if (nextApp) showToast(`软件可以更新到 ${nextApp.version}。`, "neutral");
      else showToast("舵机扩展可以更新。", "neutral");
    });
  }

  async function downloadApp() {
    if (!appUpdate?.url) {
      showToast("还没有可下载的安装包。");
      return;
    }
    try {
      await api.openExternal(appUpdate.url);
      showToast("已打开软件下载页面。", "ok");
    } catch (error) {
      showToast(explain(error));
    }
  }

  async function updateOfficial() {
    await run(async () => {
      try {
        await pullSubscription(OFFICIAL_CATALOG, "official");
        showToast("已更新舵机扩展。", "ok");
      } catch (error) {
        showToast(explain(error));
      }
    });
  }

  async function updateUser(url: string) {
    await run(async () => {
      try {
        await pullSubscription(url, "user");
        showToast("已更新舵机扩展。", "ok");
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
        showToast("已更新舵机扩展。", "ok");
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
      } else {
        await checkUpdates(false);
      }
    })();
  }, []);

  async function openEntry(entry: CatalogEntry) {
    try {
      const cached = await readPackage(entry.url);
      const source = cached?.source || await api.fetchText(entry.url);
      if (!cached) await savePackage(entry.url, { source, cover: "" });
      const info = await api.installExtension(source, entry.url);
      setActive({ entry, info });
    } catch (error) {
      showToast(explain(error));
    }
  }

  async function subscribe() {
    const url = draftUrl.trim();
    if (!/^https?:\/\/\S+$/.test(url)) {
      showToast("这不是一个有效地址。检查后再订阅。");
      return;
    }
    if (url === OFFICIAL_CATALOG) {
      showToast("这是官方订阅，不能重复添加。");
      return;
    }
    if (users.some((item) => item.url === url)) {
      showToast("这个订阅已经添加过了。");
      return;
    }
    await run(async () => {
      try {
        const entries = await pullSubscription(url, "user");
        setDraftUrl("");
        showToast(`已下载 ${entries.length} 个型号。`, "ok");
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
    showToast(removed.length > 0 ? "已取消订阅，并删除了只属于它的扩展。" : "已取消订阅。这些型号仍被其他订阅使用，所以保留在本程序里。", "ok");
  }

  async function importPackage(file: File) {
    await run(async () => {
      setTask({ label: "正在读取扩展包。", done: 0, total: 0 });
      try {
        await importLocalPackage(file);
        const library = await loadLibrary();
        applyLibrary(library.official, library.users, library.covers, library.local);
        showToast("已从本地加载。回到舵机页可以打开它。", "ok");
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
    showToast("已移除本地扩展。", "ok");
  }

  async function exportPackage(entry: CatalogEntry) {
    try {
      await exportLocalPackage(entry);
      showToast("已导出扩展包。", "ok");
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

  return (
    <div className="shell">
      {toast && <div className={`toast ${toast.tone}`} role="status" key={toast.id}>{toast.text}</div>}
      {task && <DownloadDialog task={task} />}
      {!active && (
        <header className="topbar">
          <div className="brand"><div className="brand-mark">R</div><strong>小R总线舵机调试终端</strong><span className={appUpdate ? "version warn" : "version"}>{appUpdate ? `${__APP_VERSION__} → ${appUpdate.version}` : __APP_VERSION__}</span></div>
          <nav className="tabs" role="radiogroup" aria-label="页面">
            <button type="button" role="radio" aria-checked={page === "shelf"} className={page === "shelf" ? "tab on" : "tab"} onClick={() => setPage("shelf")}>舵机</button>
            <button type="button" role="radio" aria-checked={page === "subscribe"} className={page === "subscribe" ? "tab on" : "tab"} onClick={() => setPage("subscribe")}>
              订阅
              {hasUpdates && <i className="update-dot" />}
            </button>
          </nav>
          <div className="head-actions">
            {hasUpdates && <span className="update-flag">扩展有更新</span>}
            {appUpdate && <span className="update-flag">软件有更新</span>}
            <button className="text" disabled={working} onClick={() => void checkUpdates(true)}>检查更新</button>
            {hasUpdates && <button className="primary" disabled={working} onClick={() => void applyAllUpdates()}>更新扩展</button>}
            {appUpdate && <button className="primary" disabled={working} onClick={() => void downloadApp()}>下载软件</button>}
          </div>
        </header>
      )}
      <section className="main">
        {active ? (
          <Workbench info={active.info} onBack={() => setActive(null)} onMessage={showToast} />
        ) : page === "subscribe" ? (
          <div className="stage">
            <TaskLine task={task} />
            <section className="panel">
              <h2>官方订阅</h2>
              <p className="locked-url">{OFFICIAL_CATALOG}</p>
              {official.length > 0 && <p className="note">{official.length} 个型号</p>}
              {officialUpdates.length > 0 && <p className="note warn">有更新：{summarize(officialUpdates)}</p>}
              {officialUpdates.length > 0 && <div className="row"><button className="primary" disabled={working} onClick={() => void updateOfficial()}>更新</button></div>}
            </section>
            <section className="panel">
              <h2>我的订阅</h2>
              <input aria-label="订阅地址" placeholder="粘贴订阅地址" value={draftUrl} onChange={(event) => setDraftUrl(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void subscribe(); }} />
              <div className="row"><button className="primary" disabled={working} onClick={() => void subscribe()}>订阅</button></div>
              <ul className="subs">
                {users.length === 0 && <li className="empty-inline">还没有自己的订阅。</li>}
                {users.map((item) => {
                  const changes = userUpdates[item.url] || [];
                  return (
                    <li key={item.url}>
                      <span className="sub-copy">
                        <span>{item.url}</span>
                        <small>{savedText(item.entries)}</small>
                        {changes.length > 0 && <small className="warn">有更新：{summarize(changes)}</small>}
                      </span>
                      <span className="sub-actions">
                        {changes.length > 0 && <button type="button" className="text" disabled={working} onClick={() => void updateUser(item.url)}>更新</button>}
                        <button type="button" className="text" disabled={working} onClick={() => void unsubscribe(item.url)}>取消订阅</button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section className="panel">
              <h2>本地调试</h2>
              <div className="row">
                <label className="secondary file-btn">
                  选择扩展包
                  <input
                    type="file"
                    accept=".xrpkg,.zip,.js,application/zip,text/javascript"
                    disabled={working}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void importPackage(file);
                    }}
                  />
                </label>
              </div>
              <ul className="subs">
                {local.length === 0 && <li className="empty-inline">还没有本地扩展包。</li>}
                {local.map((item) => (
                  <li key={item.url}>
                    <span>{item.name}</span>
                    <span className="sub-actions">
                      <button type="button" className="text" onClick={() => void exportPackage(item)}>导出</button>
                      <button type="button" className="text" onClick={() => void removeLocal(item.url)}>移除</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : (
          <div className="stage">
            <p className="page-meta">{shelf.length} 个型号</p>
            <TaskLine task={task} />
            {shelf.length === 0 ? (
              <div className="empty">
                <strong>还没有型号</strong>
              </div>
            ) : (
              <div className="grid">
                {shelf.map((entry) => (
                  <button className="card" key={entry.url} onClick={() => void openEntry(entry)}>
                    <span className="cover">{entry.cover ? <img src={entry.cover} alt="" /> : <span className="cover-fallback" />}</span>
                    <span className="body">
                      <h2>{entry.name}</h2>
                      <p>{entry.description}</p>
                      <span className="chips">{entry.capabilities.map((item) => <i key={item}>{item}</i>)}</span>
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
  const [servos, setServos] = useState<number[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [broadcast, setBroadcast] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [tab, setTab] = useState<"control" | "params" | "docs">("control");
  const [position, setPosition] = useState(info.motion.center);
  const [speed, setSpeed] = useState(info.motion.speed ?? 0);
  const [accel, setAccel] = useState(info.motion.accel ?? 0);
  const [newId, setNewId] = useState(1);
  const [nextBaud, setNextBaud] = useState(info.defaultBaud);
  const [rows, setRows] = useState<RegisterValue[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [history, setHistory] = useState<Record<number, number[]>>({});
  const [visible, setVisible] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {};
    info.registers.filter((item) => item.chart).forEach((item) => { initial[item.address] = item.chartDefault; });
    return initial;
  });
  const scanFlag = useRef(0);
  const targetId = broadcast ? info.broadcastId : selected;

  useEffect(() => {
    void api.listPorts().then((items) => {
      setPorts(items);
      setPort(items[0] || "");
    }).catch((error) => onMessage(explain(error)));
    return () => { scanFlag.current += 1; void api.disconnect(); };
  }, [info.id]);

  useEffect(() => {
    if (!connected || tab !== "control" || selected === null) return;
    let stop = false;
    const timer = window.setInterval(() => {
      void api.poll(selected).then((samples) => {
        if (stop) return;
        setHistory((prev) => appendHistory(prev, samples));
      }).catch(() => undefined);
    }, 200);
    return () => { stop = true; window.clearInterval(timer); };
  }, [connected, tab, selected, info.id]);

  useEffect(() => {
    if (!connected || tab !== "params" || selected === null) return;
    let stop = false;
    if (info.operations.unlockEprom) {
      void act("unlockEprom");
    }
    const pull = () => {
      void api.readAll(selected).then((values) => { if (!stop) setRows(values); }).catch((error) => onMessage(explain(error)));
    };
    pull();
    const timer = window.setInterval(pull, 1000);
    return () => {
      stop = true;
      window.clearInterval(timer);
      if (info.operations.lockEprom) void act("lockEprom");
    };
  }, [connected, tab, selected]);

  async function act(action: string, extra?: { baud?: number; newId?: number; position?: number }) {
    if (targetId === null) {
      onMessage("先在列表里选择一个舵机，或改成广播");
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
      onMessage(result.message);
      if (result.switchedBaud) setBaud(result.switchedBaud);
    } catch (error) {
      onMessage(explain(error));
    }
  }

  async function scan() {
    if (!connected) return;
    const token = ++scanFlag.current;
    setScanning(true);
    setServos([]);
    const found: number[] = [];
    for (let id = info.scan.from; id <= info.scan.to; id += 1) {
      if (scanFlag.current !== token) return;
      try {
        if (await api.ping(id)) {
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
  const reads = info.registers.filter((item) => item.chart || item.gauge);
  const latest = lastValues(history);
  const moveFields = info.operations.move?.fields.map((field) => field.field) || [];

  const paramRows = useMemo(() => {
    const byAddress = new Map(rows.map((row) => [row.address, row]));
    return info.registers.map((register) => ({ register, value: byAddress.get(register.address) }));
  }, [info.registers, rows]);

  const buttons = commandButtons(info);
  const moveLabel = buttons.find((item) => item.id === "move")?.label || "转到";
  const motionButtons = buttons.filter((item) => item.group === "motion" && item.id !== "move" && !item.input);
  const configButtons = buttons.filter((item) => item.group !== "motion" && !item.input);
  const inputButtons = buttons.filter((item) => item.input);
  const hasConfig = configButtons.length > 0 || inputButtons.length > 0;

  function writeRow(address: number) {
    if (selected === null) {
      onMessage("先在列表里选择一个舵机");
      return;
    }
    const text = drafts[address] ?? "";
    const number = Number(text);
    if (text.trim() === "" || Number.isNaN(number)) {
      onMessage("请输入数值");
      return;
    }
    void api.writeRegister(selected, address, number).then(() => {
      onMessage("参数已写入");
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[address];
        return next;
      });
    }).catch((error) => onMessage(explain(error)));
  }

  function submitId() {
    if (!Number.isInteger(newId) || newId < 0 || newId > 253) {
      onMessage("ID 需要在 0 到 253 之间");
      return;
    }
    void act("setId");
  }

  return (
    <div className="bench">
      <header className="toolbar">
        <div className="leading">
          <button type="button" className="back" onClick={onBack}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            返回
          </button>
        </div>
        <h1>{info.name}</h1>
        <div className="trailing">
          <select aria-label="端口" value={port} onChange={(event) => setPort(event.target.value)} disabled={connected}>
            {ports.length === 0 && <option value="">未发现串口</option>}
            {ports.map((item) => <option key={item}>{item}</option>)}
          </select>
          <select aria-label="端口波特率" value={baud} onChange={(event) => setBaud(Number(event.target.value))} disabled={connected}>
            {info.baudrates.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <button type="button" className="text" onClick={() => void api.listPorts().then((items) => { setPorts(items); setPort((current) => items.includes(current) ? current : items[0] || ""); }).catch((error) => onMessage(explain(error)))}>刷新</button>
          <button type="button" className="text" disabled={!connected || scanning} onClick={() => void scan()}>{scanning ? "正在扫描" : "扫描"}</button>
          {scanning && <button type="button" className="text" onClick={() => { scanFlag.current += 1; setScanning(false); }}>停止</button>}
          <button type="button" className={connected ? "text danger" : "primary"} onClick={() => void toggleConnect()}>{connected ? "断开" : "连接"}</button>
          <b className={connected ? "live-dot" : "live-dot off"} aria-label={connected ? "已连接" : "未连接"} />
        </div>
      </header>
      <div className="bench-body">
        <div className="seg" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "control"} className={tab === "control" ? "on" : ""} onClick={() => setTab("control")}>控制</button>
          <button type="button" role="tab" aria-selected={tab === "params"} className={tab === "params" ? "on" : ""} onClick={() => setTab("params")}>参数</button>
          <button type="button" role="tab" aria-selected={tab === "docs"} className={tab === "docs" ? "on" : ""} onClick={() => setTab("docs")}>资料</button>
        </div>
        <aside className="id-col">
          <p className="side-label">设备</p>
          <ul className="source">
            <li><button type="button" className={broadcast ? "on" : ""} onClick={() => setBroadcast(true)}>所有舵机</button></li>
            {servos.map((id) => (
              <li key={id}>
                <button type="button" className={!broadcast && selected === id ? "on" : ""} onClick={() => { setBroadcast(false); setSelected(id); }}>ID {id}</button>
              </li>
            ))}
          </ul>
          {servos.length === 0 && <div className="empty-inline">连接后点扫描，找到的 ID 会列在这里。</div>}
        </aside>
        <div className="work-main">
          {tab === "control" && (
            <div className="pane-run">
              <div className="pane-upper">
              {charts.length > 0 && (
                <section className="chart-block">
                  <div className="chart-head">
                    <span>实时</span>
                    <div className="legend">
                      {charts.map((item, index) => (
                        <button
                          type="button"
                          key={item.address}
                          className={visible[item.address] !== false ? "chip on" : "chip"}
                          style={{ ["--c" as string]: COLORS[index % COLORS.length] }}
                          onClick={() => setVisible({ ...visible, [item.address]: visible[item.address] === false })}
                        >
                          <i /><span>{item.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <Chart history={history} registers={charts} visible={visible} />
                </section>
              )}
              <section className={reads.length > 0 ? "lower" : "lower solo"}>
                <div className="form">
                  {info.operations.move && (
                    <div className="field">
                      <label htmlFor="move-position">位置</label>
                      <div className="ctl slide">
                        <input id="move-position" className="slider" type="range" min={info.motion.min} max={info.motion.max} value={position}
                          onChange={(event) => setPosition(Number(event.target.value))} />
                        <output>{position}</output>
                        <button type="button" className="secondary" onClick={() => setPosition(info.motion.center)}>居中</button>
                      </div>
                    </div>
                  )}
                  {moveFields.includes("speed") && (
                    <div className="field">
                      <label htmlFor="move-speed">速度</label>
                      <div className="ctl"><input id="move-speed" className="num" value={speed} inputMode="numeric" onChange={(event) => setSpeed(Number(event.target.value))} /></div>
                    </div>
                  )}
                  {moveFields.some((field) => field === "accel" || field === "time") && (
                    <div className="field">
                      <label htmlFor="move-accel">{moveFields.includes("time") ? "时间" : "加速度"}</label>
                      <div className="ctl"><input id="move-accel" className="num" value={accel} inputMode="numeric" onChange={(event) => setAccel(Number(event.target.value))} /></div>
                    </div>
                  )}
                  {(info.operations.move || motionButtons.length > 0) && (
                    <div className="field plain">
                      <div className="ctl actions">
                        {info.operations.move && <button type="button" className="primary" onClick={() => void act("move")}>{moveLabel}</button>}
                        {motionButtons.map((item) => (
                          <button type="button" key={item.id} className="secondary" onClick={() => void act(item.id)}>{item.label}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  {broadcast && <p className="bench-note">接下来的写入会发给总线上的全部舵机。</p>}
                </div>
                {reads.length > 0 && (
                  <ul className="inspector">
                    {reads.map((item) => (
                      <li key={item.address}>
                        <span>{item.name}</span>
                        <b>{latest[item.address] === undefined ? "--" : formatNumber(latest[item.address])}{item.unit ? <small> {item.unit}</small> : null}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              </div>
              {hasConfig && (
                <section className="config-panel">
                  <h2>配置</h2>
                  <div className="config-row">
                    {inputButtons.map((item) => (
                      <label key={item.id} className="pair">
                        <span>{item.input === "id" ? "新 ID" : "波特率"}</span>
                        {item.input === "id" ? (
                          <input className="id-input" inputMode="numeric" aria-label="新 ID" value={Number.isNaN(newId) ? "" : newId} onChange={(event) => setNewId(event.target.value === "" ? Number.NaN : Number(event.target.value))} />
                        ) : (
                          <select className="baud-input" aria-label="波特率" value={nextBaud} onChange={(event) => setNextBaud(Number(event.target.value))}>
                            {info.baudrates.map((baudRate) => <option key={baudRate} value={baudRate}>{baudRate}</option>)}
                          </select>
                        )}
                        <button type="button" className="secondary" onClick={() => item.input === "id" ? submitId() : void act(item.id)}>{item.label}</button>
                      </label>
                    ))}
                  </div>
                  {configButtons.length > 0 && (
                    <div className="config-actions">
                      {configButtons.map((item) => (
                        <button type="button" key={item.id} className="secondary" onClick={() => void act(item.id)}>{item.label}</button>
                      ))}
                    </div>
                  )}
                  {info.operations.setBaud?.apply === "reboot" && <p className="bench-note">修改波特率后需要重新上电。</p>}
                </section>
              )}
            </div>
          )}
          {tab === "params" && (
            <div className="pane-scroll">
              <table className="param-table">
                <thead>
                  <tr><th>地址</th><th>名称</th><th>区域</th><th>权限</th><th>长度</th><th>数值</th><th>写入</th></tr>
                </thead>
                <tbody>
                  {paramRows.map(({ register, value }) => {
                    const shown = value?.value === null || value?.value === undefined ? "" : formatNumber(value.value);
                    const writable = register.access === "rw";
                    return (
                      <tr key={register.address}>
                        <td>{register.address}</td>
                        <td>{register.name}</td>
                        <td>{register.area}</td>
                        <td>{writable ? "读写" : "只读"}</td>
                        <td>{register.size}</td>
                        <td className="value">{shown === "" ? "--" : shown}</td>
                        <td className="write">
                          {writable ? (
                            <div className="write-pair">
                              <input aria-label={`写入${register.name}`} value={drafts[register.address] ?? ""} onChange={(event) => setDrafts({ ...drafts, [register.address]: event.target.value })} />
                              <button type="button" className="secondary" onClick={() => writeRow(register.address)}>写入</button>
                            </div>
                          ) : "只读"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {tab === "docs" && (
            <div className="pane-scroll">
              {info.description && <p className="note">{info.description}</p>}
              {(info.resources ?? []).length === 0 && <div className="empty-inline">这个扩展没有附带资料。</div>}
              <ul className="docs">
                {(info.resources ?? []).map((item) => (
                  <li key={item.url}><span>{item.name}</span><button type="button" className="text" onClick={() => void api.openExternal(item.url)}>下载</button></li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  async function toggleConnect() {
    try {
      if (connected) {
        await api.disconnect();
        setConnected(false);
        setScanning(false);
        scanFlag.current += 1;
      } else {
        await api.connect(port, baud);
        setConnected(true);
        onMessage(`已连接 ${port}`);
      }
    } catch (error) {
      onMessage(explain(error));
    }
  }
}

function appendHistory(prev: Record<number, number[]>, samples: Sample[]) {
  const next = { ...prev };
  for (const sample of samples) {
    const series = [...(next[sample.address] || []), sample.value].slice(-180);
    next[sample.address] = series;
  }
  return next;
}

function lastValues(history: Record<number, number[]>) {
  const values: Record<number, number> = {};
  for (const [address, series] of Object.entries(history)) {
    if (series.length) values[Number(address)] = series[series.length - 1];
  }
  return values;
}

function commandButtons(info: ExtensionInfo) {
  if (info.buttons && info.buttons.length > 0) return info.buttons;
  const buttons: { id: string; group: string; label: string; input?: string }[] = [];
  if (info.operations.torqueOn) buttons.push({ id: "torqueOn", group: "motion", label: "使能扭矩" });
  if (info.operations.torqueOff) buttons.push({ id: "torqueOff", group: "motion", label: "释放扭矩" });
  if (info.operations.setCenter) buttons.push({ id: "setCenter", group: "config", label: "设置中值" });
  if (info.operations.setId) buttons.push({ id: "setId", group: "config", label: "修改 ID", input: "id" });
  if (info.operations.setBaud) buttons.push({ id: "setBaud", group: "config", label: "修改波特率", input: "baud" });
  if (info.operations.factoryReset) buttons.push({ id: "factoryReset", group: "config", label: "恢复出厂" });
  for (const item of info.extraActions ?? []) buttons.push({ id: `extra:${item.id}`, group: "config", label: item.label });
  return buttons;
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

function explain(error: unknown) {
  const text = String(error).replace(/^Error:\s*/, "");
  if (text.includes("串口功能需要在桌面应用")) return "串口只能在桌面应用里使用。请打开安装好的程序再连接。";
  if (text.includes("目录请求失败") || text.includes("订阅请求失败") || text.includes("Failed to fetch") || text.includes("NetworkError") || text.includes("Load failed")) return "订阅没有加载出来。检查网络后点检查更新。";
  if (text.includes("扩展请求失败")) return "这个型号没有打开。检查地址后再试。";
  if (text.includes("HTTP")) return "没有连上。检查网络或串口后再试。";
  if (text.length > 120) return "没有完成。检查连接后再试。";
  return text;
}

const COLORS = ["#0A59F7", "#41BA41", "#ED6F21", "#5C5C5C", "#E84026", "#5B9BFF"];

function Chart({ history, registers, visible }: { history: Record<number, number[]>; registers: ExtensionInfo["registers"]; visible: Record<number, boolean> }) {
  const wrap = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const parent = wrap.current;
    if (!canvas || !parent) return;
    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const width = canvas.width = Math.max(parent.clientWidth, 1) * devicePixelRatio;
      const height = canvas.height = Math.max(parent.clientHeight, 1) * devicePixelRatio;
      ctx.clearRect(0, 0, width, height);
      ctx.strokeStyle = "rgba(60,60,67,0.16)";
      ctx.lineWidth = devicePixelRatio;
      for (let i = 1; i <= 3; i += 1) {
        const y = (height / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      const seriesShown = registers.filter((item) => visible[item.address] !== false);
      const points = seriesShown.flatMap((item) => history[item.address] || []);
      if (!points.length) return;
      const low = Math.min(...points);
      const high = Math.max(...points);
      const span = high - low || 1;
      seriesShown.forEach((item) => {
        const series = history[item.address] || [];
        const index = registers.findIndex((register) => register.address === item.address);
        ctx.beginPath();
        ctx.strokeStyle = COLORS[index % COLORS.length];
        ctx.lineWidth = 1.75 * devicePixelRatio;
        series.forEach((value, point) => {
          const x = (point / Math.max(series.length - 1, 1)) * width;
          const y = height - ((value - low) / span) * (height - 8) - 4;
          if (point === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      });
    };
    const observer = new ResizeObserver(draw);
    observer.observe(parent);
    draw();
    return () => observer.disconnect();
  }, [history, registers, visible]);
  return <div className="plot" ref={wrap}><canvas ref={ref} /></div>;
}
