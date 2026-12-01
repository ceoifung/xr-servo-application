// Browser-only preview fallback. Desktop always uses the same Boa runtime as serial I/O.
import { t } from "./i18n";

self.onmessage = (event: MessageEvent<{source:string;request?:unknown;chunks?:number[][]}>) => {
  try {
    const extension = new Function(`${event.data.source}\nreturn typeof globalThis.Extension==='function' ? new globalThis.Extension() : globalThis.Extension;`)();
    const info=extension.getInfo();
    if(![1,2].includes(info.apiVersion ?? 1))throw Error(t("不支持这个扩展 API 版本"));
    if(!event.data.request) {self.postMessage({info});return;}
    const plan=extension.plan?.(event.data.request) ?? null;
    const planSteps=plan ?? [{kind:'request',request:event.data.request}];
    if(!Array.isArray(planSteps)||!planSteps.length||planSteps.length>64)throw Error(t("动作步骤必须为 1–64 项"));
    let delay=0;
    const steps=planSteps.map(s=>{if(s.kind==='request'){const encoded=extension.encode(s.request);if(!Array.isArray(encoded.tx)||!encoded.tx.length||encoded.tx.length>16384||encoded.tx.some((n:number)=>!Number.isInteger(n)||n<0||n>255)||!Number.isInteger(encoded.timeoutMs)||encoded.timeoutMs<1||encoded.timeoutMs>10000||typeof encoded.expectResponse!=='boolean')throw Error(t("encode 返回值无效"));return {kind:'request',encoded};}if(s.kind==='delay'){if(!Number.isInteger(s.ms)||s.ms<0||(delay+=s.ms)>10000)throw Error(t("动作延时总计超过 10 秒"));return s;}if(s.kind==='baud'&&Number.isInteger(s.baud)&&s.baud>0&&s.baud<=0xffffffff)return s;throw Error(t("动作步骤格式无效"));});
    const encoded=steps.find(s=>s.kind==='request')?.encoded;if(!encoded)throw Error(t("预览动作至少需要一个发送步骤"));
    const buffer:number[]=[],results:unknown[]=[];
    for(const chunk of event.data.chunks || []) { buffer.push(...chunk);if(buffer.length>16384)throw Error(t("测试报文过大"));while(buffer.length) {const d=extension.decode({buffer:buffer.slice(),context:encoded.context});if(!['needMore','frame','discard'].includes(d.status) || !Number.isInteger(d.consumed) || (d.status==='needMore' ? d.consumed!==0 : d.consumed<1 || d.consumed>buffer.length))throw Error(t("decode 状态或 consumed 无效"));results.push(d);buffer.splice(0,d.consumed);if(d.status==='needMore')break;}}
    self.postMessage({result:{encoded,plan,steps,results,remaining:buffer}});
  } catch(error) {self.postMessage({error:String(error)});}
};
