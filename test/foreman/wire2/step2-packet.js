import {extensionHash} from '../../../core/foreman/wire2/pin.js';
import {sample,temporary,T} from './step2-data.js';
import {windowCheck} from './admission.js';

export const windows=[
    [0,1000,4000],[6999,1000,4000],[7000,1000,4000],[7001,1000,4000],
    [11000,1000,4000],[0,1000,11000],[0,1000,10999],[0,1001,4000],
    [0,1000,0],[0,1000,null],[7999,0,4000],[8000,0,4000]
].map(([start,U,R])=>({start,U,R}));
export function arithmetic(row){
    try{
        const cutoffMs=windowCheck({term:30000,authority:30000,worker:60000,firstReceipt:null,deadline:60000,...row});
        return {reason:'ARITHMETIC_ONLY',cutoffMs};
    }catch(e){return {reason:e.code};}
}
export function timeline(){
    const tmp=temporary();
    try{
        const s=sample(),j=tmp.reopen(),key=s.x.request.idempotencyKey;
        const missed=j.lookup(key);
        const received=j.receive(s.x,s.receive);
        const reserved=j.claim(s.x,s.claim);
        const lostReply=j.lookup(key);
        const duplicate=j.receive(s.x,{...s.receive,now:T+200});
        const marker=j.mark(s.x,s.launch);
        const k=tmp.reopen();
        k.restart();
        const afterRestart=k.lookup(key);
        const data=JSON.parse(k.db.prepare('SELECT data FROM w2_inbox').get().data);
        return {missed,received,reserved,lostReply,duplicate,marker,afterRestart,
            binding:data.claim.binding,first:data.first,events:k.events(reserved.taskId),
            slots:k.db.prepare('SELECT count(*) AS n FROM w2_slot').get().n,
            markers:k.db.prepare('SELECT count(*) AS n FROM w2_marker').get().n};
    }finally{tmp.close();}
}
export function packet(){
    const s=sample();
    return {build:'B-P21-W2-S2-01',documentType:'offline-only-never-submit',dispatchAllowed:false,
        executionAllowed:false,extensionHash,originMs:T,profile:s.claim.profile,publicPins:s.claim.pins,
        inputs:s.x,timeline:timeline(),windows:windows.map(w=>({...w,...arithmetic(w)})),
        claims:[100,2000,2001,4999,5000].map(claim=>{
            const tmp=temporary();
            try{
                const a=sample({claim}),h=tmp.reopen();
                h.receive(a.x,a.receive);
                return {claim,measurements:a.x.claim,reason:h.claim(a.x,a.claim).reason};
            }finally{tmp.close();}
        })};
}
