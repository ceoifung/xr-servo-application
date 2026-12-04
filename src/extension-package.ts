import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { validateProject, type ExtensionProject, type TestVector } from "./extension-project";
import { t, AppError } from "./i18n";

export interface PackageManifest { formatVersion: 1; apiVersion: 2; minAppVersion: string; id: string; version: string; entry: string; project?: string; tests?: string }
export interface ExtensionPackage { source: string; assets: Record<string, Uint8Array>; manifest?: PackageManifest; project?: ExtensionProject; tests?: TestVector[] }
const MAX_SIZE = 16 * 1024 * 1024;
export function safePackagePath(path: string): boolean { return !!path && !path.startsWith("/") && !path.includes("\\") && !path.includes(":") && !path.split("/").some(p => p===".." || p==="." || !p); }
function checkAssets(assets: Record<string, Uint8Array>) {
  let total=0; if(Object.keys(assets).length>128)throw new AppError("package.packageCanHoldAtMost128");
  for(const [name,data] of Object.entries(assets)) { if(!safePackagePath(name))throw new AppError("package.invalidPackagePath", { path: name });total+=data.length;if(data.length>MAX_SIZE || total>MAX_SIZE)throw new AppError("package.unpackedPackageMustStayUnder16"); }
}
function versionParts(v: string) { if(!/^\d+\.\d+\.\d+$/.test(v))throw new AppError("package.minimumAppVersionHasBadFormat");return v.split('.').map(Number); }
export function decodePackage(data: Uint8Array, appVersion: string): ExtensionPackage {
  if(data.length>MAX_SIZE)throw new AppError("package.packageCannotExceed16Mb");
  let size=0,count=0;
  const files=unzipSync(data,{filter(file) { if(file.name.endsWith('/'))return false;size+=file.originalSize;count++;if(size>MAX_SIZE || count>128 || !safePackagePath(file.name))throw new AppError("package.packagePathFileCountOrUnpacked");return true; }});
  checkAssets(files);
  let manifest: PackageManifest | undefined;
  if(files['manifest.json']) {
    manifest=JSON.parse(strFromU8(files['manifest.json'])) as PackageManifest;
    if(manifest.formatVersion!==1 || manifest.apiVersion!==2)throw new AppError("package.thisPackageOrApiVersionIs");
    const min=versionParts(manifest.minAppVersion),current=versionParts(appVersion);
    for(let i=0;i<3;i++){if(min[i]>current[i])throw new AppError("package.thisExtensionNeedsAppOrNewer", { version: manifest.minAppVersion });if(min[i]<current[i])break;}
    for(const path of [manifest.entry,manifest.project,manifest.tests].filter((s):s is string=>typeof s==='string'))if(!safePackagePath(path)||!files[path])throw new AppError("package.packageIsMissingFile", { path });
    if(!manifest.entry)throw new AppError("package.packageDoesNotDeclareEntryPoint");
  }
  const entry=manifest?.entry || Object.keys(files).find(path=>path.split('/').pop()?.toLowerCase()==='extension.js');
  if(!entry || !files[entry])throw new AppError("package.packageIsMissingExtensionJs");
  const source=strFromU8(files[entry]);
  if(files[entry].length>2_000_000)throw new AppError("package.extensionScriptExceeds2Mb");
  const project=manifest?.project ? JSON.parse(strFromU8(files[manifest.project])) as ExtensionProject : undefined;
  if(project) { validateProject(project);if(project.id!==manifest!.id || project.version!==manifest!.version)throw new AppError("package.projectIdOrVersionDoesNot"); }
  const tests=manifest?.tests ? JSON.parse(strFromU8(files[manifest.tests])) as TestVector[] : undefined;
  if(tests && !Array.isArray(tests))throw new AppError("package.testsJsonMustBeArrayOf");
  return {source,assets:files,manifest,project,tests};
}
export function encodePackage(pkg: ExtensionPackage): Uint8Array {
  const assets={...pkg.assets};
  assets[pkg.manifest?.entry || 'extension.js']=strToU8(pkg.source);
  if(pkg.manifest)assets['manifest.json']=strToU8(JSON.stringify(pkg.manifest,null,2));
  if(pkg.project && pkg.manifest?.project)assets[pkg.manifest.project]=strToU8(JSON.stringify(pkg.project,null,2));
  if(pkg.tests && pkg.manifest?.tests)assets[pkg.manifest.tests]=strToU8(JSON.stringify(pkg.tests,null,2));
  checkAssets(assets);return zipSync(assets);
}
export function projectPackage(project: ExtensionProject, source: string, assets: Record<string,Uint8Array>={}): ExtensionPackage {
  return {source,assets,project,tests:project.tests,manifest:{formatVersion:1,apiVersion:2,minAppVersion:'0.2.0',id:project.id,version:project.version,entry:'extension.js',project:'project.json',tests:'tests.json'}};
}
export function downloadPackage(pkg: ExtensionPackage, name: string) {
  const zipped=encodePackage(pkg),url=URL.createObjectURL(new Blob([Uint8Array.from(zipped)],{type:'application/octet-stream'}));
  const link=document.createElement('a');link.href=url;link.download=`${name.replace(/[<>:"/\\|?*]/g,'_') || 'extension'}.xrpkg`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
