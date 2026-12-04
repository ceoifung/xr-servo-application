import runtimeSource from "./extension-runtime.js?raw";
import { AppError, t } from "./i18n";
import type { RegisterDef } from "./types";

export interface FrameField { kind: string; size: number; endian?: string; value?: string }
export interface FrameLayout { header: string; footer: string; fields: FrameField[]; lengthAdjust: number; fixedLength?: number; matchCommand?: boolean; matchAddress?: boolean }
export interface ProjectRegister extends RegisterDef { type: "uint" | "int" | "float32" | "float64"; offset: number; min?: number; max?: number; endian?: string }
export interface ActionStep { kind: "request" | "delay" | "baud"; operation?: string; address?: number; value?: number; from?: string; target?: string; ms?: number; baud?: number }
export interface ProjectAction { inputs?: string[]; id: string; label: string; command: number; responseCommand?: number; address?: number; data?: string; valueFrom?: string; expectResponse: boolean; timeoutMs?: number; steps: ActionStep[] }
export interface TestVector { name: string; request: { operation: string; args: Record<string, unknown> }; chunks: string[]; expectedTx?: string; expectedValue?: unknown; expectedError?: string }
export interface ExtensionProject {
  schema: 1; id: string; name: string; description: string; version: string; cover: string;
  baudrates: number[]; defaultBaud: number; serial: { dataBits: number; stopBits: number; parity: string };
  scan: { from: number; to: number }; broadcastId: number; endian: string; timeoutMs: number;
  motion: { min: number; max: number; center: number; speed: number; accel: number };
  tx: FrameLayout; rx: FrameLayout;
  escape: { enabled: boolean; byte: number; xor: number; reserved: number[] };
  checksum: { kind: string; width: number; poly: number; init: number; refin: boolean; refout: boolean; xorout: number; endian: string; start: number; end: number | "checksum"; customSize: number };
  registers: ProjectRegister[]; actions: ProjectAction[]; resources: { name: string; url: string }[];
  hooks: { calculateCheck: string; encode: string; decode: string; plan: string };
  tests: TestVector[];
}
export function parseHex(text: string): number[] {
  if (!text.trim()) return [];
  return text.trim().split(/[\s,]+/).map(item => { if (!/^(?:0x)?[\da-f]{1,2}$/i.test(item)) throw new AppError("project.invalidHexByte", { value: item }); return Number.parseInt(item.replace(/^0x/i, ""), 16); });
}
export const formatHex = (bytes: number[]) => bytes.map(n => n.toString(16).padStart(2,"0").toUpperCase()).join(" ");
export function newRegister(address = 0): ProjectRegister { return {address,name:t("project.newParameter"),area:"RAM",access:"rw",size:2,signed:false,type:"uint",scale:1,offset:0,unit:"",role:"",chart:false,chartDefault:true}; }
export function newProject(): ExtensionProject {
  const fields: FrameField[] = [{kind:"id",size:1},{kind:"length",size:2},{kind:"command",size:1},{kind:"address",size:2},{kind:"size",size:1},{kind:"data",size:0},{kind:"checksum",size:1}];
  return {schema:1,id:"my-servo",name:t("project.myServo"),description:t("project.customSerialProtocol"),version:"1.0.0",cover:"",baudrates:[115200,1000000],defaultBaud:115200,serial:{dataBits:8,stopBits:1,parity:"none"},scan:{from:1,to:20},broadcastId:255,endian:"little",timeoutMs:100,motion:{min:0,max:4095,center:2048,speed:1000,accel:0},tx:{header:"AA 55",footer:"0D 0A",fields:structuredClone(fields),lengthAdjust:0},rx:{header:"55 AA",footer:"0D 0A",fields:structuredClone(fields),lengthAdjust:0,matchCommand:true,matchAddress:true,fixedLength:0},escape:{enabled:false,byte:125,xor:32,reserved:[125,170,85]},checksum:{kind:"xor",width:8,poly:7,init:0,refin:false,refout:false,xorout:0,endian:"little",start:2,end:"checksum",customSize:1},registers:[{...newRegister(0),name:t("project.currentPosition"),role:"position",unit:t("project.step"),chart:true}],actions:[{id:"ping",label:t("project.query"),command:1,expectResponse:true,steps:[]},{id:"readRegister",label:t("project.readParameters"),command:2,expectResponse:true,steps:[]},{id:"writeRegister",label:t("project.writeParameters"),command:3,expectResponse:true,steps:[]},{id:"move",label:t("project.move"),command:3,address:0,valueFrom:"position",expectResponse:true,steps:[]}],resources:[],hooks:{calculateCheck:"",encode:"",decode:"",plan:""},tests:[]};
}
export function validateProject(p: ExtensionProject): void {
  if (p.schema !== 1) throw new AppError("project.thisProjectSchemaVersionIsNot");
  if (!/^[a-zA-Z0-9][\w.-]{0,79}$/.test(p.id)) throw new AppError("project.extensionIdUsesLettersDigitsDots");
  if (!p.name.trim() || !p.version.trim()) throw new AppError("project.enterNameAndVersion");
  // 字段名走 t()，用户自己起的名字（参数名等）原样带入 {name}。
  const uint = (n: number, name: string, max = 0xffffffff) => { if (!Number.isInteger(n) || n<0 || n>max) throw new AppError("project.isOutOfRange", { name }); };
  uint(p.broadcastId,t("common.broadcastId"));uint(p.scan.from,t("project.scanStart"));uint(p.scan.to,t("project.scanEnd"));
  if(p.scan.from>p.scan.to || p.scan.to-p.scan.from>65535) throw new AppError("project.scanRangeMustIncreaseAndCover");
  if(!p.baudrates.length || !p.baudrates.includes(p.defaultBaud) || p.baudrates.some(n=>!Number.isInteger(n)||n<1||n>0xffffffff)) throw new AppError("project.baudRateListOrDefaultIs");
  if(p.timeoutMs<1 || p.timeoutMs>10000 || !Number.isInteger(p.timeoutMs)) throw new AppError("project.timeoutRange");
  if(![5,6,7,8].includes(p.serial.dataBits) || ![1,2].includes(p.serial.stopBits) || !["none","odd","even"].includes(p.serial.parity)) throw new AppError("project.serialFormatIsInvalid");
  if(!["little","big"].includes(p.endian)) throw new AppError("project.byteOrderIsInvalid");
  if(Object.values(p.motion).some(n=>!Number.isFinite(n)) || p.motion.min>=p.motion.max || p.motion.center<p.motion.min || p.motion.center>p.motion.max)throw new AppError("project.motionRangeOrCenterPositionIs");
  if(!["none","sum","complement","xor","crc","custom"].includes(p.checksum.kind)) throw new AppError("project.checksumMethodIsInvalid");
  if(![8,16,32].includes(p.checksum.width)) throw new AppError("project.checksumWidths");
  if(p.checksum.kind==='custom' && !p.hooks.calculateCheck.trim()) throw new AppError("project.provideCustomChecksumFunction");
  for(const key of ['poly','init','xorout'] as const) uint(p.checksum[key],`CRC ${key}`,2**p.checksum.width-1);
  uint(p.checksum.customSize,t("project.customChecksumLength"),256);
  if(!Number.isInteger(p.checksum.start) || (p.checksum.end!=='checksum' && !Number.isInteger(p.checksum.end)))throw new AppError("project.checksumOffsetsMustBeIntegers");
  if(p.checksum.kind!=='custom' && p.hooks.calculateCheck.trim())throw new AppError("project.customChecksumFunctionRequiresCustomJavascript");
  if(p.checksum.kind==='custom' && !p.checksum.customSize)throw new AppError("project.customChecksumMustReturnAtLeast");
  for(const [name,frame] of [["project.transmit",p.tx],["project.receive",p.rx]] as const) {
    const frameName = t(name);
    if(!parseHex(frame.header).length && !(name==="project.transmit"?p.hooks.encode:p.hooks.decode).trim())throw new AppError("project.headerCannotBeEmptyHeaderlessProtocol", { frame: frameName });
    parseHex(frame.footer);
    const kinds=frame.fields.map(f=>f.kind);
    if(new Set(kinds.filter(k=>k!=='constant')).size!==kinds.filter(k=>k!=='constant').length) throw new AppError("project.duplicateFields", { frame: frameName });
    for(const f of frame.fields) { if(!['id','length','command','address','size','data','checksum','constant','status'].includes(f.kind))throw new AppError("project.unknownField", { kind: f.kind });if(f.kind==='constant')parseHex(f.value||'');else if(!['data','checksum'].includes(f.kind) && (![1,2,3,4].includes(f.size)))throw new AppError("project.fieldWidthRange", { frame: frameName }); }
    if(name==="project.receive" && !p.hooks.decode.trim() && !kinds.includes('length') && !frame.fixedLength)throw new AppError("project.receiveFrameNeedsLengthFieldOr");
    if(kinds.includes('length') && kinds.includes('data') && kinds.indexOf('length')>kinds.indexOf('data')) throw new AppError("project.lengthFieldMustComeBeforeVariable", { frame: frameName });
    if(!Number.isInteger(frame.lengthAdjust))throw new AppError("project.lengthOffsetMustBeInteger", { frame: frameName });
    if(p.checksum.kind!=='none' && !kinds.includes('checksum') && !(name==="project.transmit"?p.hooks.encode:p.hooks.decode).trim())throw new AppError("project.frameHasNoChecksumField", { frame: frameName });
    if(p.checksum.end==='checksum' && kinds.includes('data') && kinds.indexOf('checksum')<kinds.indexOf('data'))throw new AppError("project.checksumBeforeDataRequiresAdvancedEncode");
  }
  const addresses=new Set<number>();
  for(const r of p.registers) {
    uint(r.address,t("project.registerAddress"));if(addresses.has(r.address))throw new AppError("project.duplicateAddress", { address: r.address });addresses.add(r.address);
    // {name} 是用户起的参数名，保留原文，只翻外层句式。
    if(!r.name || ![1,2,3,4,6,8].includes(r.size) || !Number.isFinite(r.scale) || r.scale===0 || !Number.isFinite(r.offset))throw new AppError("project.parameterHasInvalidNameWidthScale", { name: r.name });
    if((r.type==='float32' && r.size!==4)||(r.type==='float64' && r.size!==8)||(['uint','int'].includes(r.type)&&r.size>6))throw new AppError("project.parameterHasTypeThatDoesNot", { name: r.name });
    if(!['uint','int','float32','float64'].includes(r.type) || !['r','rw'].includes(r.access) || (r.min!==undefined&&!Number.isFinite(r.min)) || (r.max!==undefined&&!Number.isFinite(r.max)) || (r.min!==undefined&&r.max!==undefined&&r.min>r.max))throw new AppError("project.parameterHasInvalidTypeAccessOr", { name: r.name });
  }
  const ids=new Set<string>();for(const a of p.actions) { if(!a.id || ids.has(a.id))throw new AppError("project.actionIdsCannotBeEmptyOr");ids.add(a.id);uint(a.command,t("common.commandCode"));parseHex(a.data||'');if(a.steps.length>64)throw new AppError("project.actionCanHaveAtMost64"); }
  if(!ids.has('ping') || !ids.has('readRegister') || !ids.has('writeRegister'))throw new AppError("project.keepPingReadregisterAndWriteregisterActions");
  uint(p.escape.byte,t("project.escapeByte"),255);uint(p.escape.xor,t("project.escapeXorValue"),255);p.escape.reserved.forEach(n=>uint(n,t("project.reservedEscapeByte"),255));
}
export function compileProject(p: ExtensionProject): string {
  validateProject(p);
  const parameters = {calculateCheck:"bytes, context",encode:"request",decode:"input",plan:"request"};
  const hooks=Object.entries(p.hooks).filter(([,body])=>body.trim()).map(([name,body])=>`${name}: function(${parameters[name as keyof typeof parameters]}) {\n${body}\n}`).join(",\n");
  return `${runtimeSource}\n// Editable configuration is also stored in project.json.\nglobalThis.Extension = createXrExtension(${JSON.stringify(p)}, {${hooks}});\n`;
}
