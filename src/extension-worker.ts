// Browser-only preview fallback. Desktop always uses the same Boa runtime as serial I/O.
import { extensionError } from "./errors";
const fail = (code: string) => ({ code, params: {} });

self.onmessage = (event: MessageEvent<{source:string;request?:unknown;chunks?:number[][]}>) => {
  try {
    const extension = new Function(`${event.data.source}\nreturn typeof globalThis.Extension==='function' ? new globalThis.Extension() : globalThis.Extension;`)();
    const info=extension.getInfo();
    if(![1,2].includes(info.apiVersion ?? 1))throw fail("project.thisExtensionApiVersionIsNot");
    if(!event.data.request) {self.postMessage({info});return;}
    const plan=extension.plan?.(event.data.request) ?? null;
    const planSteps=plan ?? [{kind:'request',request:event.data.request}];
    if(!Array.isArray(planSteps)||!planSteps.length||planSteps.length>64)throw fail("project.actionStepBounds");
    let delay=0;
    const steps=planSteps.map(s=>{if(s.kind==='request'){const encoded=extension.encode(s.request);if(!Array.isArray(encoded.tx)||!encoded.tx.length||encoded.tx.length>16384||encoded.tx.some((n:number)=>!Number.isInteger(n)||n<0||n>255)||!Number.isInteger(encoded.timeoutMs)||encoded.timeoutMs<1||encoded.timeoutMs>10000||typeof encoded.expectResponse!=='boolean')throw fail("project.encodeReturnedInvalidValue");return {kind:'request',encoded};}if(s.kind==='delay'){if(!Number.isInteger(s.ms)||s.ms<0||(delay+=s.ms)>10000)throw fail("project.totalActionDelayExceeds10Seconds");return s;}if(s.kind==='baud'&&Number.isInteger(s.baud)&&s.baud>0&&s.baud<=0xffffffff)return s;throw fail("project.actionStepHasInvalidFormat");});
    const encoded=steps.find(s=>s.kind==='request')?.encoded;if(!encoded)throw fail("project.previewActionNeedsAtLeastOne");
    const buffer:number[]=[],results:unknown[]=[];
    for(const chunk of event.data.chunks || []) { buffer.push(...chunk);if(buffer.length>16384)throw fail("project.testPayloadIsTooLarge");while(buffer.length) {const d=extension.decode({buffer:buffer.slice(),context:encoded.context});if(!['needMore','frame','discard'].includes(d.status) || !Number.isInteger(d.consumed) || (d.status==='needMore' ? d.consumed!==0 : d.consumed<1 || d.consumed>buffer.length))throw fail("project.decodeReturnedInvalidStatusOrConsumed");if (d.error) d.error = extensionError(d.error);results.push(d);buffer.splice(0,d.consumed);if(d.status==='needMore')break;}}
    self.postMessage({result:{encoded,plan,steps,results,remaining:buffer}});
  } catch(error) {self.postMessage({error:extensionError(error)});}
};
