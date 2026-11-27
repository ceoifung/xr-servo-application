import { invoke } from "@tauri-apps/api/core";
import type { ActionResult, Catalog, ExtensionInfo, RegisterValue, Sample } from "./types";

function desktopApp() {
  return "__TAURI_INTERNALS__" in window;
}

async function inApp<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (desktopApp()) return invoke<T>(command, args);
  if (command === "fetch_catalog" && typeof args?.url === "string") {
    const response = await fetch(args.url);
    if (!response.ok) throw new Error(`目录请求失败：HTTP ${response.status}`);
    return response.json() as Promise<T>;
  }
  if (command === "load_extension" && typeof args?.url === "string") {
    const response = await fetch(args.url);
    if (!response.ok) throw new Error(`扩展请求失败：HTTP ${response.status}`);
    return installSource(await response.text(), args.url) as T;
  }
  if (command === "install_extension" && typeof args?.source === "string" && typeof args.url === "string") {
    return installSource(args.source, args.url) as T;
  }
  if (command === "open_external" && typeof args?.url === "string") {
    window.open(args.url, "_blank", "noopener");
    return undefined as T;
  }
  if (command === "app_target") {
    const agent = navigator.userAgent.toLowerCase();
    if (agent.includes("win")) return "windows-x86_64" as T;
    if (agent.includes("linux")) return "linux-x86_64" as T;
    if (agent.includes("mac")) return (agent.includes("arm") ? "macos-aarch64" : "macos-x86_64") as T;
    return "unknown" as T;
  }
  if (command === "list_ports") return [] as T;
  if (command === "disconnect") return undefined as T;
  throw new Error("串口功能需要在桌面应用里使用");
}

function installSource(source: string, url: string): ExtensionInfo {
  const info = new Function(`${source}\nreturn new globalThis.Extension().getInfo();`)() as ExtensionInfo;
  info.extraActions = info.extraActions ?? [];
  info.resources = info.resources ?? [];
  if (info.cover && !info.cover.startsWith("http") && !info.cover.startsWith("data:")) {
    const slash = url.lastIndexOf("/");
    info.cover = slash >= 0 ? `${url.slice(0, slash)}/${info.cover.replace(/^\//, "")}` : info.cover;
  }
  return info;
}

export const api = {
  fetchCatalog: (url: string) => inApp<Catalog>("fetch_catalog", { url }),
  fetchText: async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`订阅请求失败：HTTP ${response.status}`);
    return response.text();
  },
  loadExtension: (url: string) => inApp<ExtensionInfo>("load_extension", { url }),
  installExtension: (source: string, url: string) => inApp<ExtensionInfo>("install_extension", { source, url }),
  listPorts: () => inApp<string[]>("list_ports"),
  connect: (port: string, baud: number) => inApp<void>("connect", { port, baud }),
  disconnect: () => inApp<void>("disconnect"),
  ping: (id: number) => inApp<boolean>("ping", { id }),
  readAll: (id: number) => inApp<RegisterValue[]>("read_all", { id }),
  writeRegister: (id: number, address: number, value: number) =>
    inApp<void>("write_register", { id, address, value }),
  poll: (id: number) => inApp<Sample[]>("poll", { id }),
  runAction: (args: {
    id: number;
    action: string;
    position: number;
    speed: number;
    accel: number;
    baud: number;
    newId: number;
  }) => inApp<ActionResult>("run_action", args),
  appTarget: () => inApp<string>("app_target"),
  openExternal: (url: string) => inApp<void>("open_external", { url }),
};
