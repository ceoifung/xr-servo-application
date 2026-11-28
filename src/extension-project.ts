import runtimeSource from "./extension-runtime.js?raw";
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
  return text.trim().split(/[\s,]+/).map(item => { if (!/^(?:0x)?[\da-f]{1,2}$/i.test(item)) throw new Error(`十六进制字节无效：${item}`); return Number.parseInt(item.replace(/^0x/i, ""), 16); });
}
export const formatHex = (bytes: number[]) => bytes.map(n => n.toString(16).padStart(2,"0").toUpperCase()).join(" ");
export function newRegister(address = 0): ProjectRegister { return {address,name:"新参数",area:"RAM",access:"rw",size:2,signed:false,type:"uint",scale:1,offset:0,unit:"",role:"",chart:false,chartDefault:true}; }
export function newProject(): ExtensionProject {
  const fields: FrameField[] = [{kind:"id",size:1},{kind:"length",size:2},{kind:"command",size:1},{kind:"address",size:2},{kind:"size",size:1},{kind:"data",size:0},{kind:"checksum",size:1}];
  return {schema:1,id:"my-servo",name:"我的舵机",description:"自定义串口协议",version:"1.0.0",cover:"",baudrates:[115200,1000000],defaultBaud:115200,serial:{dataBits:8,stopBits:1,parity:"none"},scan:{from:1,to:20},broadcastId:255,endian:"little",timeoutMs:100,motion:{min:0,max:4095,center:2048,speed:1000,accel:0},tx:{header:"AA 55",footer:"0D 0A",fields:structuredClone(fields),lengthAdjust:0},rx:{header:"55 AA",footer:"0D 0A",fields:structuredClone(fields),lengthAdjust:0,matchCommand:true,matchAddress:true,fixedLength:0},escape:{enabled:false,byte:125,xor:32,reserved:[125,170,85]},checksum:{kind:"xor",width:8,poly:7,init:0,refin:false,refout:false,xorout:0,endian:"little",start:2,end:"checksum",customSize:1},registers:[{...newRegister(0),name:"当前位置",role:"position",unit:"步",chart:true}],actions:[{id:"ping",label:"查询",command:1,expectResponse:true,steps:[]},{id:"readRegister",label:"读取参数",command:2,expectResponse:true,steps:[]},{id:"writeRegister",label:"写入参数",command:3,expectResponse:true,steps:[]},{id:"move",label:"移动",command:3,address:0,valueFrom:"position",expectResponse:true,steps:[]}],resources:[],hooks:{calculateCheck:"",encode:"",decode:"",plan:""},tests:[]};
}
export function validateProject(p: ExtensionProject): void {
  if (p.schema !== 1) throw new Error("不支持这个项目配置版本");
  if (!/^[a-zA-Z0-9][\w.-]{0,79}$/.test(p.id)) throw new Error("扩展 ID 使用字母、数字、点、下划线或短横线，最长 80 字符");
  if (!p.name.trim() || !p.version.trim()) throw new Error("请填写名称和版本");
  const uint = (n: number, name: string, max = 0xffffffff) => { if (!Number.isInteger(n) || n<0 || n>max) throw new Error(`${name} 超出范围`); };
  uint(p.broadcastId,"广播 ID");uint(p.scan.from,"扫描起点");uint(p.scan.to,"扫描终点");
  if(p.scan.from>p.scan.to || p.scan.to-p.scan.from>65535) throw new Error("扫描范围必须递增，且不超过 65536 个 ID");
  if(!p.baudrates.length || !p.baudrates.includes(p.defaultBaud) || p.baudrates.some(n=>!Number.isInteger(n)||n<1||n>0xffffffff)) throw new Error("波特率列表与默认值无效");
  if(p.timeoutMs<1 || p.timeoutMs>10000 || !Number.isInteger(p.timeoutMs)) throw new Error("超时为 1–10000 ms");
  if(![5,6,7,8].includes(p.serial.dataBits) || ![1,2].includes(p.serial.stopBits) || !["none","odd","even"].includes(p.serial.parity)) throw new Error("串口格式无效");
  if(!["little","big"].includes(p.endian)) throw new Error("字节序无效");
  if(Object.values(p.motion).some(n=>!Number.isFinite(n)) || p.motion.min>=p.motion.max || p.motion.center<p.motion.min || p.motion.center>p.motion.max)throw new Error("运动范围和中间位置无效");
  if(!["none","sum","complement","xor","crc","custom"].includes(p.checksum.kind)) throw new Error("校验方式无效");
  if(![8,16,32].includes(p.checksum.width)) throw new Error("校验宽度仅支持 8、16、32 位；其他宽度使用自定义脚本");
  if(p.checksum.kind==='custom' && !p.hooks.calculateCheck.trim()) throw new Error("请提供自定义校验函数");
  for(const key of ['poly','init','xorout'] as const) uint(p.checksum[key],`CRC ${key}`,2**p.checksum.width-1);
  uint(p.checksum.customSize,"自定义校验长度",256);
  if(!Number.isInteger(p.checksum.start) || (p.checksum.end!=='checksum' && !Number.isInteger(p.checksum.end)))throw new Error("校验覆盖偏移必须为整数");
  if(p.checksum.kind!=='custom' && p.hooks.calculateCheck.trim())throw new Error("自定义校验函数需要选择自定义 JavaScript 方式");
  if(p.checksum.kind==='custom' && !p.checksum.customSize)throw new Error("自定义校验至少返回一个字节");
  for(const [name,frame] of [["发送",p.tx],["接收",p.rx]] as const) {
    if(!parseHex(frame.header).length && !(name==='发送'?p.hooks.encode:p.hooks.decode).trim())throw new Error(`${name}帧头不能为空；无帧头协议可使用高级脚本`);
    parseHex(frame.footer);
    const kinds=frame.fields.map(f=>f.kind);
    if(new Set(kinds.filter(k=>k!=='constant')).size!==kinds.filter(k=>k!=='constant').length) throw new Error(`${name}字段重复`);
    for(const f of frame.fields) { if(!['id','length','command','address','size','data','checksum','constant','status'].includes(f.kind))throw new Error(`未知字段 ${f.kind}`);if(f.kind==='constant')parseHex(f.value||'');else if(!['data','checksum'].includes(f.kind) && (![1,2,3,4].includes(f.size)))throw new Error(`${name}字段宽度为 1–4 字节`); }
    if(name==='接收' && !p.hooks.decode.trim() && !kinds.includes('length') && !frame.fixedLength)throw new Error("接收帧需要长度字段或固定帧长");
    if(kinds.includes('length') && kinds.includes('data') && kinds.indexOf('length')>kinds.indexOf('data')) throw new Error(`${name}长度字段必须在动态数据之前`);
    if(!Number.isInteger(frame.lengthAdjust))throw new Error(`${name}长度偏移必须为整数`);
    if(p.checksum.kind!=='none' && !kinds.includes('checksum') && !(name==='发送'?p.hooks.encode:p.hooks.decode).trim())throw new Error(`${name}帧缺少校验字段`);
    if(p.checksum.end==='checksum' && kinds.includes('data') && kinds.indexOf('checksum')<kinds.indexOf('data'))throw new Error("校验字段在数据之前时需使用高级编解码脚本");
  }
  const addresses=new Set<number>();
  for(const r of p.registers) {
    uint(r.address,"寄存器地址");if(addresses.has(r.address))throw new Error(`重复地址 ${r.address}`);addresses.add(r.address);
    if(!r.name || ![1,2,3,4,6,8].includes(r.size) || !Number.isFinite(r.scale) || r.scale===0 || !Number.isFinite(r.offset))throw new Error(`参数 ${r.name} 的名称、宽度、比例或偏移无效`);
    if((r.type==='float32' && r.size!==4)||(r.type==='float64' && r.size!==8)||(['uint','int'].includes(r.type)&&r.size>6))throw new Error(`参数 ${r.name} 的类型与宽度不符；整数最多 6 字节`);
    if(!['uint','int','float32','float64'].includes(r.type) || !['r','rw'].includes(r.access) || (r.min!==undefined&&!Number.isFinite(r.min)) || (r.max!==undefined&&!Number.isFinite(r.max)) || (r.min!==undefined&&r.max!==undefined&&r.min>r.max))throw new Error(`参数 ${r.name} 的类型、权限或量程无效`);
  }
  const ids=new Set<string>();for(const a of p.actions) { if(!a.id || ids.has(a.id))throw new Error("指令标识不能为空或重复");ids.add(a.id);uint(a.command,"指令码");parseHex(a.data||'');if(a.steps.length>64)throw new Error("动作步骤最多 64 项"); }
  if(!ids.has('ping') || !ids.has('readRegister') || !ids.has('writeRegister'))throw new Error("请保留 ping、readRegister、writeRegister 指令");
  uint(p.escape.byte,"转义字节",255);uint(p.escape.xor,"转义异或值",255);p.escape.reserved.forEach(n=>uint(n,"转义保留字节",255));
}
export function compileProject(p: ExtensionProject): string {
  validateProject(p);
  const parameters = {calculateCheck:"bytes, context",encode:"request",decode:"input",plan:"request"};
  const hooks=Object.entries(p.hooks).filter(([,body])=>body.trim()).map(([name,body])=>`${name}: function(${parameters[name as keyof typeof parameters]}) {\n${body}\n}`).join(",\n");
  return `${runtimeSource}\n// Editable configuration is also stored in project.json.\nglobalThis.Extension = createXrExtension(${JSON.stringify(p)}, {${hooks}});\n`;
}
