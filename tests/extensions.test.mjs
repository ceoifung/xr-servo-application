import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { strToU8, zipSync } from 'fflate';
const server=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom'});
after(()=>server.close());
const project=await server.ssrLoadModule('/src/extension-project.ts');
const packages=await server.ssrLoadModule('/src/extension-package.ts');
const load=p=>{const context=vm.createContext({});vm.runInContext(project.compileProject(p),context,{timeout:1000});return context.Extension;};
const plain=v=>JSON.parse(JSON.stringify(v));
function response(p,ext,operation,args,data=[]){const q=structuredClone(p);q.tx=structuredClone(q.rx);const reg=q.registers.find(r=>r.address===args.address);if(operation==='readRegister'){q.actions.find(a=>a.id===operation).data=project.formatHex(data);}const frame=load(q).encode({operation,args}).tx;return plain(frame);}

test('default frames, partial input, noise, wrong ID, bad check, coalesced frames',()=>{
 const p=project.newProject(),ext=load(p),request={operation:'readRegister',args:{id:1,address:0}},encoded=ext.encode(request);
 assert.equal(project.formatHex(plain(encoded.tx)),'AA 55 01 0C 00 02 00 00 02 0D 0D 0A');
 const reply=response(p,ext,'readRegister',{id:1,address:0},[0x34,0x12]);
 assert.equal(ext.decode({buffer:reply.slice(0,5),context:encoded.context}).status,'needMore');
 const result=ext.decode({buffer:reply.concat(reply),context:encoded.context});assert.equal(result.consumed,reply.length);assert.equal(result.value,0x1234);
 assert.equal(ext.decode({buffer:[99,...reply],context:encoded.context}).consumed,1);
 const wrong=response(p,ext,'readRegister',{id:2,address:0},[0,0]);assert.equal(ext.decode({buffer:wrong,context:encoded.context}).matched,false);
 const bad=reply.slice();bad[bad.length-3]^=1;assert.equal(ext.decode({buffer:bad,context:encoded.context}).error.code,'project.checksumMismatch');
});
test('known CRC check vectors independent of frame families',()=>{
 const p=project.newProject();p.checksum={...p.checksum,kind:'crc',width:16,poly:0x8005,init:0xffff,refin:true,refout:true,xorout:0};
 assert.deepEqual(plain(load(p).calculateCheck({bytes:Array.from(Buffer.from('123456789')),context:{}})),[0x37,0x4b]);
 p.checksum={...p.checksum,width:32,poly:0x04c11db7,init:0xffffffff,xorout:0xffffffff};assert.deepEqual(plain(load(p).calculateCheck({bytes:Array.from(Buffer.from('123456789')),context:{}})),[0x26,0x39,0xf4,0xcb]);
 p.checksum={...p.checksum,width:8,poly:7,init:0,refin:false,refout:false,xorout:0};assert.deepEqual(plain(load(p).calculateCheck({bytes:Array.from(Buffer.from('123456789')),context:{}})),[0xf4]);
});
test('custom two-byte algorithm, wide IDs/addresses, escaping and float offset',()=>{
 const p=project.newProject();p.tx.header='E1 09';p.rx.header='E2 0A';p.tx.footer=p.rx.footer='FE';p.scan={from:1000,to:1001};p.broadcastId=65535;
 for(const f of [...p.tx.fields,...p.rx.fields]){if(f.kind==='id')f.size=2;if(f.kind==='address')f.size=4;}
 p.checksum.kind='custom';p.checksum.customSize=2;p.hooks.calculateCheck='let a=17,b=29; for(const byte of bytes){a=(a+byte)&255;b=(b^a)&255;} return [a,b];';
 p.registers[0]={...p.registers[0],address:70000,type:'float32',size:4,scale:2,offset:10};p.escape={enabled:true,byte:125,xor:32,reserved:[125,225,226,254]};
 const ext=load(p),args={id:1000,address:70000},encoded=ext.encode({operation:'readRegister',args});
 const data=Array.from(new Uint8Array(new Float32Array([12.5]).buffer));const reply=response(p,ext,'readRegister',args,data);
 assert.equal(ext.decode({buffer:reply,context:encoded.context}).value,35);
 const write=ext.encode({operation:'writeRegister',args:{...args,value:35}});assert.ok(write.tx.length>0);
});
test('package round trip preserves project, custom hooks, tests, resources, unknown assets',()=>{
 const p=project.newProject();p.hooks.calculateCheck='return [bytes.length & 255];';p.checksum.kind='custom';p.tests=[{name:'ping',request:{operation:'ping',args:{id:1}},chunks:[]}];
 const source=project.compileProject(p),assets={'resources/manual.txt':strToU8('文档'),'cover.png':new Uint8Array([1,2,3]),'vendor/note.bin':new Uint8Array([9])};
 const pack=packages.projectPackage(p,source,assets),back=packages.decodePackage(packages.encodePackage(pack),'0.2.0');
 assert.deepEqual(back.project,p);assert.equal(back.source,source);assert.deepEqual(back.tests,p.tests);assert.deepEqual(back.assets['vendor/note.bin'],assets['vendor/note.bin']);
 const twice=packages.decodePackage(packages.encodePackage(back),'0.2.0');assert.deepEqual(twice.assets['resources/manual.txt'],assets['resources/manual.txt']);
});
test('escaped reserved data and an escape split across input chunks',()=>{
 const p=project.newProject();p.escape={enabled:true,byte:125,xor:32,reserved:[125,254]};
 const ext=load(p),args={id:1,address:0},encoded=ext.encode({operation:'readRegister',args});
 const reply=response(p,ext,'readRegister',args,[125,254]);
 assert.ok(reply.includes(125));assert.ok(reply.length>14);
 const cut=reply.indexOf(125)+1;assert.equal(ext.decode({buffer:reply.slice(0,cut),context:encoded.context}).status,'needMore');
 const result=ext.decode({buffer:reply,context:encoded.context});assert.equal(result.value,0xfe7d);assert.equal(result.consumed,reply.length);
 const tx=plain(ext.encode({operation:'writeRegister',args:{...args,value:0xfe7d}}).tx);assert.ok(tx.includes(125));
});
test('reject incompatible versions, traversal and invalid form data; legacy packages remain valid',()=>{
 const p=project.newProject(),source=project.compileProject(p),pack=packages.projectPackage(p,source);
 assert.throws(()=>packages.decodePackage(packages.encodePackage(pack),'0.1.0'),error=>error.messageKey==='package.thisExtensionNeedsAppOrNewer' && error.vars.version==='0.2.0');
 const newer={...pack,manifest:{...pack.manifest,apiVersion:99}};assert.throws(()=>packages.decodePackage(packages.encodePackage(newer),'0.2.0'),error=>error.messageKey==='package.thisPackageOrApiVersionIs');
 assert.throws(()=>packages.decodePackage(zipSync({'../evil':strToU8('x'),'extension.js':strToU8(source)}),'0.2.0'),error=>error.messageKey==='package.packagePathFileCountOrUnpacked');
 assert.equal(packages.decodePackage(zipSync({'old/extension.js':strToU8('globalThis.Extension = class {getInfo(){}}')}),'0.2.0').manifest,undefined);
 p.registers.push(structuredClone(p.registers[0]));assert.throws(()=>project.compileProject(p),error=>error.messageKey==='project.duplicateAddress');
});
test('generate foreign protocol fixture for Boa and serial transport regression',async()=>{
 const p=project.newProject();p.id='custom-wire-demo';p.name='开放协议示例';p.checksum.kind='custom';p.checksum.customSize=2;p.hooks.calculateCheck='let a=17,b=29;for(const v of bytes){a=(a+v)&255;b=(b^a)&255;}return [a,b];';
 p.tx.header='E1 09';p.rx.header='E2 0A';p.tx.footer=p.rx.footer='FE';
 const source=project.compileProject(p),ext=load(p),request={operation:'readRegister',args:{id:1,address:0}};
 const tx=plain(ext.encode(request).tx),rx=response(p,ext,'readRegister',request.args,[0x34,0x12]);
 p.tests=[{name:'读取自定义校验帧',request,chunks:[project.formatHex(rx.slice(0,4)),project.formatHex(rx.slice(4))],expectedTx:project.formatHex(tx),expectedValue:4660}];
 await mkdir('tests/fixtures',{recursive:true});await writeFile('tests/fixtures/custom-extension.js',project.compileProject(p));await writeFile('tests/fixtures/custom-wire.json',JSON.stringify({request,tx,rx,value:4660},null,2));
 await writeFile('tests/fixtures/custom-project.json',JSON.stringify(p,null,2));
});
