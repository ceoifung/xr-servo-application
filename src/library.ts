import { decodePackage, downloadPackage, type ExtensionPackage } from "./extension-package";
import type { ExtensionProject } from "./extension-project";
import { api } from "./api";
import { t, AppError } from "./i18n";
import type { Catalog, CatalogEntry, ExtensionInfo } from "./types";

const PUBLISHED_CATALOG = "https://ceoifung.github.io/servo_sdk/extensions/catalog.json";
export const OFFICIAL_CATALOG = import.meta.env.VITE_OFFICIAL_CATALOG || PUBLISHED_CATALOG;
export const SERVO_SDK_REPO = "https://github.com/ceoifung/servo_sdk";
export const APP_REPO = "https://github.com/ceoifung/xr-servo-application";

export interface AppRelease {
  version: string;
  notes: string;
}

export function newerVersion(remote: string, local: string) {
  const split = (value: string) => {
    const [core, pre = ""] = value.replace(/^v/i, "").split("-", 2);
    return { parts: core.split(".").map((part) => Number.parseInt(part, 10) || 0), pre };
  };
  const left = split(remote);
  const right = split(local);
  const length = Math.max(left.parts.length, right.parts.length);
  for (let index = 0; index < length; index += 1) {
    const next = left.parts[index] || 0;
    const current = right.parts[index] || 0;
    if (next !== current) return next > current;
  }
  if (left.pre === right.pre) return false;
  if (!left.pre) return true;
  if (!right.pre) return false;
  return left.pre.localeCompare(right.pre, "en", { numeric: true }) > 0;
}

function matchesTarget(name: string, target: string) {
  const file = name.toLowerCase();
  if (target.startsWith("windows")) return file.endsWith(".msi") || file.endsWith(".exe");
  if (target.startsWith("linux")) return file.endsWith(".deb") || file.endsWith(".appimage");
  if (target === "macos-aarch64") return file.endsWith(".dmg") && (file.includes("aarch64") || file.includes("arm64"));
  if (target === "macos-x86_64") return file.endsWith(".dmg") && !file.includes("aarch64") && (file.includes("x64") || file.includes("x86_64"));
  return false;
}

const UPDATE_ENDPOINTS = [
  "https://github.com/ceoifung/xr-servo-application/releases/download/updater/update.json",
  "https://gh-proxy.org/https://github.com/ceoifung/xr-servo-application/releases/download/updater/update.json",
  "https://ghfast.top/https://github.com/ceoifung/xr-servo-application/releases/download/updater/update.json",
];

const UPDATE_TAG = "https://github.com/ceoifung/xr-servo-application/releases/tag";

export function releasePage(version: string) {
  return version ? `${UPDATE_TAG}/v${version.replace(/^v/, "")}` : APP_REPO;
}

function rustTarget() {
  if (navigator.userAgent.includes("Macintosh") || navigator.userAgent.includes("Mac OS")) {
    return /arm64|aarch64/i.test(navigator.userAgent) ? "macos-aarch64" : "macos-x86_64";
  }
  if (navigator.userAgent.includes("Linux")) return "linux-x86_64";
  return "windows-x86_64";
}

async function fetchUpdateManifest() {
  let lastError = t("library.couldNotGetAppVersionList");
  for (const endpoint of UPDATE_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      if (!response.ok) {
        lastError = t("library.versionListReturned", { status: response.status });
        continue;
      }
      return await response.json() as {
        version?: string;
        notes?: string;
        platforms?: Record<string, { url?: string }>;
      };
    } catch {
      lastError = t("library.versionListDidNotDownload");
    }
  }
  throw new AppError("library.versionListDidNotDownload");
}

export interface UpdateSource {
  version: string;
  notes: string;
  install: (onProgress: (percent: number) => void) => Promise<void>;
}

export interface UpdateCheck {
  source: UpdateSource | null;
  message: string;
  tone: "ok" | "bad" | "neutral";
}

export async function fetchAppRelease(target: string): Promise<AppRelease | null> {
  const manifest = await fetchUpdateManifest();
  const version = (manifest.version || "").replace(/^v/, "");
  if (!version) return null;
  const platforms = manifest.platforms || {};
  const platform = target || rustTarget();
  const matched = Object.keys(platforms).some((key) => key === platform && platforms[key]?.url);
  if (!matched) return null;
  return { version, notes: manifest.notes || "" };
}

export async function checkAppUpdate(): Promise<UpdateCheck> {
  const { check } = await import("@tauri-apps/plugin-updater");
  try {
    const update = await check();
    if (!update) return { source: null, message: t("common.alreadyUpToDate"), tone: "ok" };
    return {
      source: {
        version: update.version.replace(/^v/, ""),
        notes: update.body || "",
        install: async (onProgress) => {
          let total = 0;
          let done = 0;
          await update.downloadAndInstall((event) => {
            if (event.event === "Started") {
              total = event.data.contentLength || 0;
              onProgress(0);
            } else if (event.event === "Progress") {
              done += event.data.chunkLength;
              onProgress(total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0);
            } else if (event.event === "Finished") {
              onProgress(100);
            }
          });
        },
      },
      message: t("library.appCanUpdateTo", { version: update.version }),
      tone: "neutral",
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (/could not fetch|update endpoint|timed out|dns|connect/i.test(detail)) {
      return { source: null, message: t("library.couldNotReachVersionListCheck"), tone: "bad" };
    }
    return { source: null, message: t("library.appUpdateDidNotFinish", { detail }), tone: "bad" };
  }
}

export async function restartApp() {
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

export { rustTarget, matchesTarget };

export interface UserSubscription {
  url: string;
  entries: CatalogEntry[];
}

export interface SavedPackage extends ExtensionPackage { cover: string; }

interface LibraryState {
  official: CatalogEntry[];
  users: UserSubscription[];
  local: CatalogEntry[];
  covers: Record<string, string>;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("xr-servo-library", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      if (!db.objectStoreNames.contains("packages")) db.createObjectStore("packages");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readKv<T>(key: string, fallback: T): Promise<T> {
  const db = await openDb();
  const value = await requestToPromise(db.transaction("kv").objectStore("kv").get(key));
  return (value as T | undefined) ?? fallback;
}

export async function writeKv(key: string, value: unknown): Promise<void> {
  await writeStore("kv",key,value);
}

async function writeStore(store: string,key: string,value: unknown): Promise<void> {
  const db=await openDb();
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(store,"readwrite");
    tx.oncomplete=()=>{db.close();resolve();};
    tx.onerror=tx.onabort=()=>{db.close();reject(tx.error || new AppError("library.localStorageDidNotFinish"));};
    tx.objectStore(store).put(value,key);
  });
}

// 订阅目录（catalog.json）里没有 capabilities，它由扩展的寄存器 role 在软件侧现算。
// 少补这一步，首页展开 entry.capabilities 时就是 undefined，整棵树崩掉变白屏。
// 三样都兜成空值：老版本存下来的数据也可能缺字段，读的时候同样要过一遍。
function normalizeEntry(entry: Partial<CatalogEntry>): CatalogEntry {
  return {
    ...entry,
    id: entry.id || "",
    name: entry.name || "",
    version: entry.version || "",
    description: entry.description || "",
    url: entry.url || "",
    cover: entry.cover || "",
    capabilities: Array.isArray(entry.capabilities) ? entry.capabilities : [],
  } as CatalogEntry;
}

export async function loadLibrary(): Promise<LibraryState> {
  const db = await openDb();
  const official = (await readKv<CatalogEntry[]>("official", [])).map(normalizeEntry);
  const users = (await readKv<UserSubscription[]>("users", [])).map((user) => ({
    ...user,
    entries: (Array.isArray(user?.entries) ? user.entries : []).map(normalizeEntry),
  }));
  const local = (await readKv<CatalogEntry[]>("local", [])).map(normalizeEntry);
  const packages = await requestToPromise(db.transaction("packages").objectStore("packages").getAll());
  const keys = await requestToPromise(db.transaction("packages").objectStore("packages").getAllKeys());
  const covers: Record<string, string> = {};
  keys.forEach((key, index) => {
    const file = packages[index] as SavedPackage | undefined;
    if (typeof key === "string" && file?.cover) covers[key] = file.cover;
  });
  return { official, users, local, covers };
}

export async function saveLocal(entries: CatalogEntry[]): Promise<void> {
  await writeKv("local", entries);
}

export async function saveOfficial(entries: CatalogEntry[]): Promise<void> {
  await writeKv("official", entries);
}

export async function saveUsers(users: UserSubscription[]): Promise<void> {
  await writeKv("users", users);
}

export async function readPackage(url: string): Promise<SavedPackage | null> {
  const db = await openDb();
  const value = await requestToPromise(db.transaction("packages").objectStore("packages").get(url));
  return (value as SavedPackage | undefined) ?? null;
}

export async function savePackage(url: string, file: SavedPackage): Promise<void> {
  await writeStore("packages",url,file);
}

export async function deletePackages(urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  const db = await openDb();
  const store = db.transaction("packages", "readwrite").objectStore("packages");
  await Promise.all(urls.map((url) => requestToPromise(store.delete(url))));
}

function parseCatalog(text: string): Catalog | null {
  try {
    const value = JSON.parse(text) as Catalog;
    if (value && Array.isArray(value.extensions)) return value;
  } catch {
    return null;
  }
  return null;
}

async function fetchDataUrl(url: string): Promise<string> {
  if (!url) return "";
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return "";
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

async function cacheEntry(entry: CatalogEntry, source: string): Promise<string> {
  const cover = entry.cover.startsWith("data:") ? entry.cover : await fetchDataUrl(entry.cover);
  await savePackage(entry.url, { source, cover, assets:{} });
  return cover;
}

function resolveAgainst(base: string, target: string) {
  if (!target || /^(https?:|data:|local:)/.test(target)) return target;
  return new URL(target, base).href;
}

export interface DownloadProgress {
  done: number;
  total: number;
  name: string;
}

export interface UpdateChange {
  name: string;
  kind: "added" | "updated" | "removed";
  from?: string;
  to?: string;
  content?: boolean;
}

export interface SubscriptionListing {
  entries: CatalogEntry[];
  script: string;
}

export function diffCatalog(local: CatalogEntry[], remote: CatalogEntry[]): UpdateChange[] {
  const changes: UpdateChange[] = [];
  const localById = new Map(local.map((item) => [item.id, item]));
  const remoteIds = new Set(remote.map((item) => item.id));
  for (const item of remote) {
    const previous = localById.get(item.id);
    if (!previous) changes.push({ name: item.name, kind: "added" });
    else if (previous.version !== item.version) {
      changes.push({
        name: item.name,
        kind: "updated",
        from: previous.version || undefined,
        to: item.version || undefined,
      });
    }
  }
  for (const item of local) {
    if (!remoteIds.has(item.id)) changes.push({ name: item.name, kind: "removed" });
  }
  return changes;
}

export async function listSubscription(url: string): Promise<SubscriptionListing> {
  const text = await api.fetchText(url);
  const catalog = parseCatalog(text);
  if (catalog) {
    return {
      script: "",
      entries: catalog.extensions.map((raw) => ({ ...raw, url: resolveAgainst(url, raw.url), cover: resolveAgainst(url, raw.cover) })),
    };
  }
  if (!text.includes("getInfo")) throw new AppError("library.thisIsNotSubscriptionUrl");
  const info = await api.inspectExtension(text);
  return {
    script: text,
    entries: [{
      id: info.id || url,
      name: info.name || t("library.customModel"),
      version: info.version || "",
      description: info.description || t("library.modelFromYourOwnSubscription"),
      url,
      cover: resolveAgainst(url, info.cover || ""),
      capabilities: [],
    }],
  };
}

export async function downloadSubscription(url: string, onProgress?: (progress: DownloadProgress) => void): Promise<CatalogEntry[]> {
  const text = await api.fetchText(url);
  const catalog = parseCatalog(text);
  if (catalog) {
    const entries: CatalogEntry[] = [];
    const total = catalog.extensions.length;
    onProgress?.({ done: 0, total, name: "" });
    for (let index = 0; index < catalog.extensions.length; index += 1) {
      const raw = catalog.extensions[index];
      const entry = normalizeEntry({ ...raw, url: resolveAgainst(url, raw.url), cover: resolveAgainst(url, raw.cover) });
      onProgress?.({ done: index, total, name: entry.name || entry.id });
      const source = await api.fetchText(entry.url);
      await cacheEntry(entry, source);
      onProgress?.({ done: index + 1, total, name: entry.name || entry.id });
      entries.push(entry);
    }
    return entries;
  }
  if (!text.includes("getInfo")) throw new AppError("library.thisIsNotSubscriptionUrl");
  onProgress?.({ done: 0, total: 1, name: t("library.extensionWord") });
  const info = await api.inspectExtension(text);
  const entry: CatalogEntry = {
    id: info.id || url,
    name: info.name || t("library.customModel"),
    version: info.version || "",
    description: info.description || t("library.modelFromYourOwnSubscription"),
    url,
    cover: resolveAgainst(url, info.cover || ""),
    capabilities: [],
  };
  onProgress?.({ done: 0, total: 1, name: entry.name });
  const cover = await cacheEntry(entry, text);
  onProgress?.({ done: 1, total: 1, name: entry.name });
  return [{ ...entry, cover: cover.startsWith("data:") ? info.cover : entry.cover }];
}

export function withLocalCovers(entries: CatalogEntry[], covers: Record<string, string>): CatalogEntry[] {
  return entries.map((entry) => ({ ...entry, cover: covers[entry.url] || entry.cover }));
}

// 能力标签存的是 role 名（position/speed/…），显示时才由 capabilityLabel() 翻成当前语言。
// 以前这里映射成中文、App 再反查回去，多绕一层而且两边容易改漏。
const ROLE_LABEL: Record<string, string> = {
  position: "position",
  speed: "speed",
  torque: "torque",
  voltage: "voltage",
  temperature: "temperature",
  current: "current",
};

function bytesToDataUrl(bytes: Uint8Array, mime: string) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function dataUrlToBytes(dataUrl: string) {
  const binary = atob(dataUrl.split(",")[1] || "");
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function entryFromInfo(info: ExtensionInfo, url: string, cover: string): CatalogEntry {
  const capabilities = info.registers.map((item) => ROLE_LABEL[item.role]).filter((item, index, list): item is string => Boolean(item) && list.indexOf(item) === index);
  if (info.operations.setCenter) capabilities.push("center");
  return {
    id: info.id || url,
    name: info.name || t("library.localModel"),
    version: info.version || "",
    description: info.description || t("library.loadedFromLocalPackageForTesting"),
    url,
    cover,
    capabilities,
  };
}

export async function importLocalPackage(file: File): Promise<CatalogEntry> {
  const pkg: ExtensionPackage = file.name.toLowerCase().endsWith('.js')
    ? {source:await file.text(),assets:{}}
    : decodePackage(new Uint8Array(await file.arrayBuffer()), __APP_VERSION__);
  const info = await api.inspectExtension(pkg.source);
  if(pkg.manifest && (info.apiVersion !== pkg.manifest.apiVersion || info.id !== pkg.manifest.id || info.version !== pkg.manifest.version)) throw new AppError("library.scriptDoesNotMatchPackageManifest");
  let cover='';
  const imageName=Object.keys(pkg.assets).find(path=>/^cover\.(png|jpe?g|webp)$/i.test(path.split('/').pop() || ''));
  if(imageName) cover=bytesToDataUrl(pkg.assets[imageName], imageName.endsWith('.png')?'image/png':imageName.endsWith('.webp')?'image/webp':'image/jpeg');
  const url=`local://${info.id || file.name.replace(/\.[^.]+$/, '') || 'model'}`;
  await savePackage(url,{...pkg,cover});
  const entry=entryFromInfo(info,url,'');
  const local=await readKv<CatalogEntry[]>('local',[]);
  await saveLocal([entry,...local.filter(item=>item.url!==url)]);
  return entry;
}

export async function exportLocalPackage(entry: CatalogEntry): Promise<void> {
  const saved=await readPackage(entry.url);
  if(!saved)throw new AppError("library.thisExtensionPackageIsNotStored");
  const assets={...saved.assets};
  if(saved.cover.startsWith('data:') && !Object.keys(assets).some(path=>/^cover\./.test(path))) {
    const name=saved.cover.startsWith('data:image/webp')?'cover.webp':saved.cover.startsWith('data:image/jpeg')?'cover.jpg':'cover.png';
    assets[name]=dataUrlToBytes(saved.cover);
  }
  downloadPackage({...saved,assets},entry.name);
}

export interface EditorDraft { project: ExtensionProject; assets: Record<string, Uint8Array>; updatedAt: string }
export const readEditorDraft = () => readKv<EditorDraft | null>('extension-editor-draft',null);
export const saveEditorDraft = (draft: EditorDraft) => writeKv('extension-editor-draft',draft);
