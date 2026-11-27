import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { api } from "./api";
import type { Catalog, CatalogEntry, ExtensionInfo } from "./types";

export const OFFICIAL_CATALOG = "https://ceoifung.github.io/servo_sdk/extensions/catalog.json";
const APP_RELEASES = "https://api.github.com/repos/ceoifung/xr-servo-application/releases/latest";

export interface AppRelease {
  version: string;
  url: string;
}

export function newerVersion(remote: string, local: string) {
  const parse = (value: string) => value.replace(/^v/, "").split(".").map((part) => Number.parseInt(part, 10) || 0);
  const left = parse(remote);
  const right = parse(local);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const next = left[index] || 0;
    const current = right[index] || 0;
    if (next !== current) return next > current;
  }
  return false;
}

function matchesTarget(name: string, target: string) {
  const file = name.toLowerCase();
  if (target.startsWith("windows")) return file.endsWith(".msi") || file.endsWith(".exe");
  if (target.startsWith("linux")) return file.endsWith(".deb") || file.endsWith(".appimage");
  if (target === "macos-aarch64") return file.endsWith(".dmg") && (file.includes("aarch64") || file.includes("arm64"));
  if (target === "macos-x86_64") return file.endsWith(".dmg") && !file.includes("aarch64") && (file.includes("x64") || file.includes("x86_64"));
  return false;
}

export async function fetchAppRelease(target: string): Promise<AppRelease | null> {
  const response = await fetch(APP_RELEASES, { headers: { Accept: "application/vnd.github+json" } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("软件版本没有查到。");
  const data = await response.json() as {
    tag_name?: string;
    html_url?: string;
    assets?: { name: string; browser_download_url: string }[];
  };
  const version = (data.tag_name || "").replace(/^v/, "");
  if (!version || !newerVersion(version, __APP_VERSION__)) return null;
  const assets = data.assets || [];
  const matched = assets.filter((item) => matchesTarget(item.name, target));
  const asset = matched.find((item) => item.name.toLowerCase().endsWith(".msi"))
    || matched.find((item) => item.name.toLowerCase().includes("setup"))
    || matched[0];
  return { version, url: asset?.browser_download_url || data.html_url || "" };
}

export interface UserSubscription {
  url: string;
  entries: CatalogEntry[];
}

export interface SavedPackage {
  source: string;
  cover: string;
}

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

async function readKv<T>(key: string, fallback: T): Promise<T> {
  const db = await openDb();
  const value = await requestToPromise(db.transaction("kv").objectStore("kv").get(key));
  return (value as T | undefined) ?? fallback;
}

async function writeKv(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  await requestToPromise(db.transaction("kv", "readwrite").objectStore("kv").put(value, key));
}

export async function loadLibrary(): Promise<LibraryState> {
  const db = await openDb();
  const official = await readKv<CatalogEntry[]>("official", []);
  const users = await readKv<UserSubscription[]>("users", []);
  const local = await readKv<CatalogEntry[]>("local", []);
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
  const db = await openDb();
  await requestToPromise(db.transaction("packages", "readwrite").objectStore("packages").put(file, url));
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
    const response = await fetch(url);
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
  await savePackage(entry.url, { source, cover });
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
  detail: string;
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
    if (!previous) changes.push({ name: item.name, kind: "added", detail: "新型号" });
    else if (previous.version !== item.version) changes.push({ name: item.name, kind: "updated", detail: `${previous.version || "旧版本"} → ${item.version || "新版本"}` });
  }
  for (const item of local) {
    if (!remoteIds.has(item.id)) changes.push({ name: item.name, kind: "removed", detail: "将从列表移除" });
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
  if (!text.includes("getInfo")) throw new Error("这不是一个订阅地址。");
  const info = await api.installExtension(text, url);
  return {
    script: text,
    entries: [{
      id: info.id || url,
      name: info.name || "自定义型号",
      version: info.version || "",
      description: info.description || "自己订阅的型号",
      url,
      cover: info.cover || "",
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
      const entry = { ...raw, url: resolveAgainst(url, raw.url), cover: resolveAgainst(url, raw.cover) };
      onProgress?.({ done: index, total, name: entry.name || entry.id });
      const source = await api.fetchText(entry.url);
      await cacheEntry(entry, source);
      onProgress?.({ done: index + 1, total, name: entry.name || entry.id });
      entries.push(entry);
    }
    return entries;
  }
  if (!text.includes("getInfo")) throw new Error("这不是一个订阅地址。");
  onProgress?.({ done: 0, total: 1, name: "扩展" });
  const info = await api.installExtension(text, url);
  const entry: CatalogEntry = {
    id: info.id || url,
    name: info.name || "自定义型号",
    version: info.version || "",
    description: info.description || "自己订阅的型号",
    url,
    cover: info.cover || "",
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

const ROLE_LABEL: Record<string, string> = {
  position: "位置",
  speed: "速度",
  torque: "扭矩",
  voltage: "电压",
  temperature: "温度",
  current: "电流",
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

function findPacked(files: Record<string, Uint8Array>, names: string[]) {
  const wanted = new Set(names);
  const key = Object.keys(files).find((item) => wanted.has(item.replace(/\\/g, "/").split("/").pop()?.toLowerCase() || ""));
  return key ? files[key] : undefined;
}

function entryFromInfo(info: ExtensionInfo, url: string, cover: string): CatalogEntry {
  const capabilities = info.registers.map((item) => ROLE_LABEL[item.role]).filter((item, index, list): item is string => Boolean(item) && list.indexOf(item) === index);
  if (info.operations.setCenter) capabilities.push("中值");
  return {
    id: info.id || url,
    name: info.name || "本地型号",
    version: info.version || "",
    description: info.description || "从本地扩展包加载，用于调试。",
    url,
    cover,
    capabilities,
  };
}

export async function importLocalPackage(file: File): Promise<CatalogEntry> {
  const lower = file.name.toLowerCase();
  let source = "";
  let cover = "";
  if (lower.endsWith(".js")) {
    source = await file.text();
  } else {
    let packed: Record<string, Uint8Array>;
    try {
      packed = unzipSync(new Uint8Array(await file.arrayBuffer()));
    } catch {
      throw new Error("这个扩展包打不开。请使用 .xrpkg、.zip，或单个 extension.js。");
    }
    const script = findPacked(packed, ["extension.js"]);
    if (!script) throw new Error("扩展包里没有 extension.js。");
    source = strFromU8(script);
    const image = findPacked(packed, ["cover.png", "cover.jpg", "cover.jpeg", "cover.webp"]);
    if (image) {
      const imageName = Object.keys(packed).find((item) => image === packed[item]) || "";
      const mime = imageName.endsWith(".png") ? "image/png" : imageName.endsWith(".webp") ? "image/webp" : "image/jpeg";
      cover = bytesToDataUrl(image, mime);
    }
  }
  if (!source.includes("getInfo")) throw new Error("这不是舵机扩展。包内需要有 getInfo()。");
  const info = await api.installExtension(source, "local://package");
  const url = `local://${info.id || file.name.replace(/\.[^.]+$/, "") || "model"}`;
  await savePackage(url, { source, cover });
  const entry = entryFromInfo(info, url, "");
  const local = await readKv<CatalogEntry[]>("local", []);
  await saveLocal([entry, ...local.filter((item) => item.url !== url)]);
  return entry;
}

export async function exportLocalPackage(entry: CatalogEntry): Promise<void> {
  const saved = await readPackage(entry.url);
  if (!saved) throw new Error("本地没有这个扩展包。");
  const files: Record<string, Uint8Array> = { "extension.js": strToU8(saved.source) };
  if (saved.cover.startsWith("data:")) {
    const imageName = saved.cover.startsWith("data:image/webp") ? "cover.webp" : saved.cover.startsWith("data:image/jpeg") ? "cover.jpg" : "cover.png";
    files[imageName] = dataUrlToBytes(saved.cover);
  }
  const zipped = zipSync(files);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([Uint8Array.from(zipped)], { type: "application/octet-stream" }));
  link.download = `${entry.name || "extension"}.xrpkg`;
  link.click();
  URL.revokeObjectURL(link.href);
}
