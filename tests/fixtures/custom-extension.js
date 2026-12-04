/* Shared generated extension runtime: no browser APIs, serial access or host CRC. */
// Generated packages carry message codes, never the author's current UI language.
const message = (code, params = {}) => ({ code, params });
const failure = (code, params = {}) => Object.assign(new Error(code), message(code, params));
function createXrExtension(project, hooks) {
  const p = project;
  const bytes = (value) => {
    if (!Array.isArray(value) || value.some(n => !Number.isInteger(n) || n < 0 || n > 255)) throw failure("project.bytesMustBeArrayOfIntegers");
    return value;
  };
  const hex = s => bytes(s.trim() ? s.trim().split(/[\s,]+/).map(n => { if (!/^(?:0x)?[a-f\d]{1,2}$/i.test(n)) throw failure("project.invalidHexByte", {value:n}); return parseInt(n.replace(/^0x/i, ''), 16); }) : []);
  function pack(n, width, endian) {
    if (!Number.isSafeInteger(n) || width < 1 || width > 6 || n < 0 || n >= Math.pow(256, width)) throw failure("project.valueExceedsByteRange", {width,value:n});
    const a = []; for (let i = 0; i < width; i++) { a.push(n % 256); n = Math.floor(n / 256); }
    return endian === 'big' ? a.reverse() : a;
  }
  const unpack = (a, endian) => (endian === 'big' ? a : a.slice().reverse()).reduce((n,b) => n*256+b, 0);
  const reflect = (v, width) => { let n = 0; for (let i=0;i<width;i++) { n=n*2+v%2;v=Math.floor(v/2); } return n; };
  function check(input, context) {
    const c = p.checksum;
    if (hooks.calculateCheck) return bytes(hooks.calculateCheck(input.slice(), context));
    if (c.kind === 'none') return [];
    const width = c.width;
    const mask = Math.pow(2,width)-1;
    let value = 0;
    if (c.kind === 'crc') {
      value = c.init;
      for (let b of input) {
        if (c.refin) b = reflect(b,8);
        value = (value ^ (b * Math.pow(2,width-8))) >>> 0;
        for (let i=0;i<8;i++) { const high = value >= Math.pow(2,width-1); value = (value*2) % Math.pow(2,width); if (high) value=(value ^ c.poly) >>> 0; }
      }
      if (c.refout) value=reflect(value,width);
      value=(value ^ c.xorout) >>> 0;
    } else {
      for (const b of input) value = c.kind === 'xor' ? (value ^ b) >>> 0 : (value+b) % Math.pow(2,width);
      if (c.kind === 'complement') value=mask-value;
    }
    return pack(value, width/8,c.endian);
  }
  function checksumSpan(frame, checkOffset) {
    const start=p.checksum.start < 0 ? frame.length+p.checksum.start : p.checksum.start;
    const end=p.checksum.end === 'checksum' ? checkOffset : p.checksum.end < 0 ? frame.length+p.checksum.end : p.checksum.end;
    if (start<0 || end<start || end>frame.length) throw failure("errors.invalidFrame");
    const size=hooks.calculateCheck ? p.checksum.customSize : p.checksum.kind==='none' ? 0 : p.checksum.width/8;
    if(size && start<checkOffset+size && end>checkOffset)throw failure("errors.invalidFrame");
    return frame.slice(start,end);
  }
  function numeric(value, r, encode) {
    const size=r.size, type=r.type || (r.signed ? 'int':'uint'), endian=r.endian || p.endian;
    if (encode) {
      if (!Number.isFinite(value) || (r.min !== undefined && value<r.min) || (r.max !== undefined && value>r.max)) throw failure("errors.invalidValue");
      let raw=(value-(r.offset || 0))/r.scale;
      if (type === 'float32' || type === 'float64') {
        const view=new DataView(new ArrayBuffer(size));
        if (type==='float32') view.setFloat32(0,raw,endian==='little'); else view.setFloat64(0,raw,endian==='little');
        return Array.from(new Uint8Array(view.buffer));
      }
      raw=Math.round(raw);
      const signed=type==='int';
      if (signed && (raw < -Math.pow(2,size*8-1) || raw>=Math.pow(2,size*8-1))) throw failure("errors.invalidValue");
      if (raw<0 && signed) raw+=Math.pow(256,size);
      return pack(raw,size,endian);
    }
    if (value.length !== size) throw failure("errors.invalidFrame");
    let raw;
    if (type === 'float32' || type === 'float64') { const view=new DataView(Uint8Array.from(value).buffer); raw=type==='float32' ? view.getFloat32(0,endian==='little') : view.getFloat64(0,endian==='little'); }
    else { raw=unpack(value,endian); if (type==='int' && raw>=Math.pow(2,size*8-1)) raw-=Math.pow(256,size); }
    const display=raw*r.scale+(r.offset || 0); if (!Number.isFinite(display)) throw failure("errors.invalidValue"); return display;
  }
  function escapeBody(body) {
    if (!p.escape.enabled) return body;
    const out=[]; for(const b of body) { if (b===p.escape.byte || p.escape.reserved.includes(b)) out.push(p.escape.byte,b ^ p.escape.xor); else out.push(b); } return out;
  }
  function unescapeBody(body) {
    if (!p.escape.enabled) return {body, ends:body.map((_,i)=>i+1)};
    const out=[],ends=[];
    for(let i=0;i<body.length;i++) { let b=body[i]; if (b===p.escape.byte) { if (i+1===body.length) break; b=body[++i] ^ p.escape.xor; } out.push(b);ends.push(i+1); }
    return {body:out,ends};
  }
  const register = address => { const r=p.registers.find(r=>r.address===address); if(!r) throw failure("project.noRegister", {address}); return r; };
  const action = operation => p.actions.find(a=>a.id===operation.replace(/^extra:/,''));
  function encode(request) {
    if (hooks.encode) return hooks.encode(request);
    const {operation,args}=request;
    const a=action(operation); if(!a) throw failure("project.noCommand", {name:operation});
    let data=hex(a.data || '');
    let r;
    if (operation==='readRegister' || operation==='writeRegister') r=register(args.address);
    if (operation==='writeRegister') data=numeric(args.value,r,true);
    if (a.valueFrom) { r=register(a.address); data=numeric(args[a.valueFrom],r,true); }
    const header=hex(p.tx.header),footer=hex(p.tx.footer),out=header.slice();
    let checkOffset=-1,lengthOffset=-1;
    for(const f of p.tx.fields) {
      const size=f.kind==='checksum' ? (hooks.calculateCheck ? p.checksum.customSize : p.checksum.kind==='none' ? 0 : p.checksum.width/8) : f.size;
      if(f.kind==='constant') out.push(...hex(f.value || ''));
      else if(f.kind==='data') out.push(...data);
      else if(f.kind==='checksum') {checkOffset=out.length;out.push(...Array(size).fill(0));}
      else { let value=0;
        if(f.kind==='id') value=args.id;
        if(f.kind==='command') value=a.command;
        if(f.kind==='address') value=args.address === undefined ? a.address || 0 : args.address;
        if(f.kind==='size') value=r ? r.size : data.length;
        if(f.kind==='length') {lengthOffset=out.length;}
        out.push(...pack(value,size,f.endian || p.endian));
      }
    }
    out.push(...footer);
    if(lengthOffset>=0) { const f=p.tx.fields.find(f=>f.kind==='length');out.splice(lengthOffset,f.size,...pack(out.length+p.tx.lengthAdjust,f.size,f.endian || p.endian)); }
    const context={id:args.id,operation,command:a.responseCommand === undefined ? a.command : a.responseCommand,address:args.address === undefined ? a.address || 0 : args.address,register:r || null};
    if(checkOffset>=0) { const sum=check(checksumSpan(out,checkOffset),context);const expected=hooks.calculateCheck ? p.checksum.customSize : p.checksum.kind==='none' ? 0 : p.checksum.width/8;if(sum.length!==expected) throw failure("errors.invalidFrame");out.splice(checkOffset,sum.length,...sum); }
    const body=out.slice(header.length,out.length-footer.length);
    return {tx:header.concat(escapeBody(body),footer),expectResponse:a.expectResponse && args.id!==p.broadcastId,timeoutMs:a.timeoutMs || p.timeoutMs,context};
  }
  function decode(input) {
    if(hooks.decode) return hooks.decode(input);
    const {buffer,context}=input,header=hex(p.rx.header),footer=hex(p.rx.footer);
    const more={status:'needMore',consumed:0};
    for(let i=0;i<header.length;i++) { if(i>=buffer.length)return more;if(buffer[i]!==header[i]) return {status:'discard',consumed:1}; }
    const unescaped=unescapeBody(buffer.slice(header.length));
    const body=unescaped.body;
    let offset=0,total=p.rx.fixedLength || 0;
    for(const f of p.rx.fields) {
      if(f.kind==='data') break;
      const size=f.kind==='checksum' ? (hooks.calculateCheck ? p.checksum.customSize : p.checksum.kind==='none' ? 0 : p.checksum.width/8) : f.kind==='constant' ? hex(f.value||'').length : f.size;
      if(body.length<offset+size) return more;
      if(f.kind==='length') { total=unpack(body.slice(offset,offset+size),f.endian || p.endian)-p.rx.lengthAdjust;break; }
      offset+=size;
    }
    if(!total) throw failure("errors.invalidFrame");
    if(total<header.length+footer.length || total>16384) return {status:'discard',consumed:1,error:message("errors.invalidFrame")};
    const bodyLength=total-header.length-footer.length;
    if(body.length<bodyLength) return more;
    const bodyWireLength=bodyLength ? unescaped.ends[bodyLength-1] : 0;
    const consumed=header.length+bodyWireLength+footer.length;
    if(buffer.length<consumed) return more;
    if(footer.some((b,i)=>b!==buffer[header.length+bodyWireLength+i])) return {status:'discard',consumed:1,error:message("errors.invalidFrame")};
    const frame=header.concat(body.slice(0,bodyLength),footer), fields={};
    offset=header.length; let checkOffset=-1,expected=[];
    for(let i=0;i<p.rx.fields.length;i++) {
      const f=p.rx.fields[i];
      let size=f.kind==='checksum' ? (hooks.calculateCheck ? p.checksum.customSize : p.checksum.kind==='none' ? 0 : p.checksum.width/8) : f.kind==='constant' ? hex(f.value||'').length : f.size;
      if(f.kind==='data') { const tail=p.rx.fields.slice(i+1).reduce((s,f)=>s+(f.kind==='checksum' ? (hooks.calculateCheck?p.checksum.customSize:p.checksum.kind==='none'?0:p.checksum.width/8):f.kind==='constant'?hex(f.value||'').length:f.size),0);size=total-footer.length-offset-tail; }
      if(size<0 || offset+size>total-footer.length) return {status:'discard',consumed,error:message("errors.invalidFrame")};
      const part=frame.slice(offset,offset+size);
      if(f.kind==='checksum') {checkOffset=offset;expected=part;}
      else if(f.kind==='constant') {if(part.some((b,j)=>b!==hex(f.value||'')[j])) return {status:'discard',consumed,error:message("errors.invalidFrame")};}
      else fields[f.kind]=f.kind==='data' ? part : unpack(part,f.endian || p.endian);
      offset+=size;
    }
    if(checkOffset>=0) { const actual=check(checksumSpan(frame,checkOffset),context);if(actual.length!==expected.length || actual.some((b,i)=>b!==expected[i])) return {status:'discard',consumed,error:message("project.checksumMismatch")}; }
    const matched=(fields.id===undefined || fields.id===context.id) && (!p.rx.matchCommand || fields.command===undefined || fields.command===context.command) && (!p.rx.matchAddress || fields.address===undefined || fields.address===context.address);
    if(!matched) return {status:'frame',consumed,matched:false,value:null};
    if(fields.status) return {status:'frame',consumed,error:message("project.deviceReturnedError", {status:fields.status})};
    const value=context.operation==='readRegister' ? numeric(fields.data || [],context.register,false) : context.operation==='ping' ? true : null;
    return {status:'frame',consumed,matched:true,value};
  }
  function plan(request) {
    if(hooks.plan) return hooks.plan(request);
    const a=action(request.operation);
    if(!a || !a.steps || !a.steps.length) return null;
    return a.steps.map(s=> {
      if(s.kind==='delay') return {kind:'delay',ms:s.ms};
      if(s.kind==='baud') return {kind:'baud',baud:s.from ? request.args[s.from] : s.baud};
      const args=Object.assign({},request.args,{address:s.address,value:s.from ? request.args[s.from] : s.value});
      if(s.target==='broadcast')args.id=p.broadcastId;else if(s.target==='new')args.id=request.args.newId;
      return {kind:'request',request:{operation:s.operation || 'writeRegister',args}};
    });
  }
  function getInfo() {
    const ops={};
    for(const a of p.actions) {
      if(a.id==='move') ops.move={address:a.address || 0,fields:(a.inputs || ['position']).filter(f=>['position','speed','accel','time'].includes(f)).map(field=>({field,size:2,signed:false,const:[]}))};
      else if(!['ping','readRegister','writeRegister'].includes(a.id)) ops[a.id]={address:a.address || 0,size:1,data:[],encode:'raw',apply:''};
    }
    return {apiVersion:2,id:p.id,name:p.name,description:p.description,version:p.version,cover:p.cover || '',baudrates:p.baudrates,defaultBaud:p.defaultBaud,scan:p.scan,broadcastId:p.broadcastId,serial:p.serial,protocol:{family:'script',txHeader:hex(p.tx.header),rxHeader:hex(p.rx.header),endian:p.endian},motion:p.motion,registers:p.registers,operations:ops,resources:p.resources || [],extraActions:p.actions.filter(a=>!['ping','readRegister','writeRegister','move','torqueOn','torqueOff','setCenter','unlockEprom','lockEprom','setId','setBaud','factoryReset'].includes(a.id)).map(a=>({id:a.id,label:a.label})),buttons:p.actions.filter(a=>!['ping','readRegister','writeRegister'].includes(a.id)).map(a=>({id:a.id,group:a.id==='move'?'motion':'config',label:a.label,input:a.id==='setId'?'id':a.id==='setBaud'?'baud':''}))};
  }
  return {getInfo,encode,decode,plan,calculateCheck: ({bytes,context})=>check(bytes,context)};
}

// Editable configuration is also stored in project.json.
globalThis.Extension = createXrExtension({"schema":1,"id":"custom-wire-demo","name":"开放协议示例","description":"自定义串口协议","version":"1.0.0","cover":"","baudrates":[115200,1000000],"defaultBaud":115200,"serial":{"dataBits":8,"stopBits":1,"parity":"none"},"scan":{"from":1,"to":20},"broadcastId":255,"endian":"little","timeoutMs":100,"motion":{"min":0,"max":4095,"center":2048,"speed":1000,"accel":0},"tx":{"header":"E1 09","footer":"FE","fields":[{"kind":"id","size":1},{"kind":"length","size":2},{"kind":"command","size":1},{"kind":"address","size":2},{"kind":"size","size":1},{"kind":"data","size":0},{"kind":"checksum","size":1}],"lengthAdjust":0},"rx":{"header":"E2 0A","footer":"FE","fields":[{"kind":"id","size":1},{"kind":"length","size":2},{"kind":"command","size":1},{"kind":"address","size":2},{"kind":"size","size":1},{"kind":"data","size":0},{"kind":"checksum","size":1}],"lengthAdjust":0,"matchCommand":true,"matchAddress":true,"fixedLength":0},"escape":{"enabled":false,"byte":125,"xor":32,"reserved":[125,170,85]},"checksum":{"kind":"custom","width":8,"poly":7,"init":0,"refin":false,"refout":false,"xorout":0,"endian":"little","start":2,"end":"checksum","customSize":2},"registers":[{"address":0,"name":"当前位置","area":"RAM","access":"rw","size":2,"signed":false,"type":"uint","scale":1,"offset":0,"unit":"步","role":"position","chart":true,"chartDefault":true}],"actions":[{"id":"ping","label":"查询","command":1,"expectResponse":true,"steps":[]},{"id":"readRegister","label":"读取参数","command":2,"expectResponse":true,"steps":[]},{"id":"writeRegister","label":"写入参数","command":3,"expectResponse":true,"steps":[]},{"id":"move","label":"移动","command":3,"address":0,"valueFrom":"position","expectResponse":true,"steps":[]}],"resources":[],"hooks":{"calculateCheck":"let a=17,b=29;for(const v of bytes){a=(a+v)&255;b=(b^a)&255;}return [a,b];","encode":"","decode":"","plan":""},"tests":[{"name":"读取自定义校验帧","request":{"operation":"readRegister","args":{"id":1,"address":0}},"chunks":["E2 0A 01 0E","00 02 00 00 02 34 12 6A 3B FE"],"expectedTx":"E1 09 01 0C 00 02 00 00 02 22 0D FE","expectedValue":4660}]}, {calculateCheck: function(bytes, context) {
let a=17,b=29;for(const v of bytes){a=(a+v)&255;b=(b^a)&255;}return [a,b];
}});
