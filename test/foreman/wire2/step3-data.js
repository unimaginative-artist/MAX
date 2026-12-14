import {sample,temporary,T} from './step2-data.js';
import {Publication} from './publication.js';
import {simulate,simulateStopProof} from './evidence.js';
import {extensionHash} from '../../../core/foreman/wire2/pin.js';
import {hash} from '../../../core/foreman/contract.js';

const outcomes={
    positive:{},denied:null,prefix:null,timeout:{timedOut:true},cancelled:{cancelled:true},
    interrupted:{remainingDescendants:1,stoppedMs:null},failed:{exitCode:1},policy:{providerCalls:1}
};
export function setup(name='positive'){
    const tmp=temporary();
    const scenario=sample({name:'s3.'+name});
    const {x,receive,claim,launch}=scenario;
    const j=tmp.reopen();
    j.receive(x,receive);
    const reserved=j.claim(x,claim);
    if(name!=='denied')j.mark(x,launch);
    const mode=outcomes[name]===null?name:'observed';
    const o=mode==='observed'?{...simulate(),...outcomes[name]}:null;
    const observer={continuous:true,termId:x.term.payload.termId,epoch:x.term.payload.leaseEpoch,
        U:claim.U,R:claim.profile.reserveMs,errorMs:1000,authority:true,publicationMs:null,
        originId:receive.first.originId,markerPresent:name!=='denied',
        bindingHash:hash(JSON.parse(j.db.prepare('SELECT data FROM w2_inbox').get().data).claim.binding),
        prefixHash:hash(j.events(reserved.taskId))};
    return {tmp,scenario,j,task:reserved.taskId,mode,o,observer,store:new Publication(j,scenario,observer),
        reopen:()=>new Publication(tmp.reopen(),scenario,observer)};
}
export function trial(name){
    const s=setup(name);
    try{
        const saved=s.store.publish(s.mode,s.o);
        const store=s.reopen();
        const reopened=store.reopen();
        if(hash(saved)!==hash(reopened))throw Error('reopen mismatch');
        const {x,receive}=s.scenario;
        const {request,approval,grant,term,offer}=x;
        const slots=()=>store.db.prepare('SELECT count(*) AS n FROM w2_slot').get().n;
        const record={request,approval,grant,term,offer,claimContinuity:receive.first,...reopened,slots:slots()};
        if(name==='prefix'){
            const proof=simulateStopProof(saved.bundle);
            const audit=store.releaseAfterStop(proof);
            record.later={proof,audit,slots:slots(),unchanged:store.reopen().digest===saved.digest};
        }
        return record;
    }finally{s.tmp.close();}
}
export function packet(){
    return {build:'B-P21-W2-S3-01',documentType:'offline-only-never-submit',dispatchAllowed:false,
        executionAllowed:false,extensionHash,originMs:T,profile:sample().claim.profile,
        records:Object.fromEntries(Object.keys(outcomes).map(k=>[k,trial(k)]))};
}
