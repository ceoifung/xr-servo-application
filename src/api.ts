import { invoke } from "@tauri-apps/api/core";
import { t, AppError } from "./i18n";
import { extensionError, type ErrorMessage } from "./errors";
import type { ActionResult, Catalog, ExtensionInfo, RegisterValue, Sample } from "./types";

function desktopApp() {
  return "__TAURI_INTERNALS__" in window;
}

async function inApp<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (desktopApp()) return invoke<T>(command, args);
  if (command === "fetch_catalog" && typeof args?.url === "string") {
    const response = await fetch(args.url, { cache: "no-store" });
    if (!response.ok) throw new AppError("api.catalogRequestFailedHttp", { status: response.status });
    return response.json() as Promise<T>;
  }
  if (command === "load_extension" && typeof args?.url === "string") {
    const response = await fetch(args.url, { cache: "no-store" });
    if (!response.ok) throw new AppError("api.extensionRequestFailedHttp", { status: response.status });
    return await installSource(await response.text(), args.url) as T;
  }
  if (command === "install_extension" && typeof args?.source === "string" && typeof args.url === "string") {
    return await inspectSource(args.source) as T;
  }
  if (command === "inspect_extension" && typeof args?.source === "string") {
    return await inspectSource(args.source) as T;
  }
  if (command === "preview_extension" && typeof args?.source === "string") {
    return await workerCall({source:args.source,request:args.request,chunks:args.chunks}) as T;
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
  throw new AppError("api.serialPortWorksInDesktopApp");
}

function workerCall(args: Record<string, unknown>): Promise<unknown> {
  return new Promise((resolve,reject) => {
    const worker=new Worker(new URL('./extension-worker.ts',import.meta.url),{type:'module'});
    const timer=setTimeout(()=>{worker.terminate();reject(new AppError("api.extensionScriptTimedOut"));},3000);
    const finish=()=>{clearTimeout(timer);worker.terminate();};
    worker.onmessage=event=>{finish();if(event.data.error)reject(event.data.error);else resolve(event.data.info ?? event.data.result);};
    worker.onerror=event=>{finish();reject(extensionError(event.message));};worker.postMessage(args);
  });
}
async function inspectSource(source: string): Promise<ExtensionInfo> {
  const info=await workerCall({source}) as ExtensionInfo;
  info.operations ??= {};info.extraActions ??=[];info.resources ??=[];return info;
}
export interface PreviewResult {encoded:{tx:number[];expectResponse:boolean;timeoutMs:number;context:unknown};plan:unknown;steps?:{kind:string;encoded?:{tx:number[]};ms?:number;baud?:number}[];results:{status:string;consumed:number;value?:unknown;error?:ErrorMessage;matched?:boolean}[];remaining:number[]}
const packageResources=new Map<string,{name:string;bytes:Uint8Array}>();
export function resolvePackageResources(info: ExtensionInfo, assets: Record<string,Uint8Array> = {}): ExtensionInfo {
  packageResources.clear();
  return {...info,resources:(info.resources||[]).map((resource,i)=>{
    const path=resource.url.replace(/^\.\//,'');const bytes=assets[path];if(!bytes)return resource;
    const token=`package-resource:${i}/${encodeURIComponent(path.split('/').pop()||'resource')}`;packageResources.set(token,{name:path.split('/').pop()||'resource',bytes});return {...resource,url:token};
  })};
}
async function openResource(url:string) {
  const resource=packageResources.get(url);
  if(!resource)return inApp<void>('open_external',{url});
  if(desktopApp() && /\.(pdf|txt|md|csv|png|jpe?g|webp)$/i.test(resource.name))return inApp<void>('open_package_resource',{name:resource.name,bytes:Array.from(resource.bytes)});
  const href=URL.createObjectURL(new Blob([Uint8Array.from(resource.bytes)]));const a=document.createElement('a');a.href=href;a.download=resource.name;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
}

async function installSource(source: string, url: string): Promise<ExtensionInfo> {
  const info=await inspectSource(source);
  if(info.cover && !/^(https?:|data:)/.test(info.cover)) { const slash=url.lastIndexOf('/');if(slash>=0)info.cover=`${url.slice(0,slash)}/${info.cover.replace(/^\//,'')}`; }
  return info;
}

export const api = {
  fetchCatalog: (url: string) => inApp<Catalog>("fetch_catalog", { url }),
  fetchText: async (url: string) => {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new AppError("api.subscriptionRequestFailedHttp", { status: response.status });
    return response.text();
  },
  loadExtension: (url: string) => inApp<ExtensionInfo>("load_extension", { url }),
  installExtension: (source: string, url: string) => inApp<ExtensionInfo>("install_extension", { source, url }),
  inspectExtension: (source: string) => inApp<ExtensionInfo>("inspect_extension", { source }),
  previewExtension: (source: string, request: unknown, chunks: number[][]) => inApp<PreviewResult>("preview_extension", { source, request, chunks }),
  listPorts: () => inApp<string[]>("list_ports"),
  connect: (port: string, baud: number) => inApp<void>("connect", { port, baud }),
  disconnect: () => inApp<void>("disconnect"),
  setPortBaud: (baud: number) => inApp<void>("set_port_baud", { baud }),
  ping: (id: number) => inApp<boolean>("ping", { id }),
  readAll: (id: number) => inApp<RegisterValue[]>("read_all", { id }),
  readParameters: (id: number) => inApp<import("./types").ParameterRow[]>("read_parameters", { id }),
  writeParameter: (id: number, row: string, value: number | string) =>
    inApp<void>("write_parameter", { id, row, value }),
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
  openExternal: openResource,
};
