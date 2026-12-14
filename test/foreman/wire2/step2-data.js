import {createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {hash,requestHash,sha} from '../../../core/foreman/contract.js';
import {extensionHash} from '../../../core/foreman/wire2/pin.js';
import {domains,features} from './schema.js';
import {tagged} from './codec.js';
import {ClusterControlPlane} from '../../../core/ClusterControlPlane.js';
import {ReviewJournal} from './journal.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ref=JSON.parse(readFileSync(new URL('../../../docs/foreman/wire2-step1/examples.json',import.meta.url))).records.positive;
export const T=Date.UTC(2031,0,1);
const iso=n=>new Date(T+n).toISOString();
const role=(kind,payload)=>kind+(kind==='Measurement'?payload.hostId:'');
const pins={};
export function signed(kind,payload){
    const name=role(kind,payload);
    const keyId='test-only.step2.'+name;
    const seed=sha('FOREMAN/P2.1/step2/offline-only/'+keyId);
    const privateKey=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+seed,'hex'),format:'der',type:'pkcs8'});
    pins[name]={type:kind,keyId,from:T-1,until:T+90000,revoked:false,
        publicKeyHex:createPublicKey(privateKey).export({type:'spki',format:'der'}).subarray(-32).toString('hex')};
    const message={keyId,payload};
    return {...message,signature:sign(null,tagged(domains[kind],message),privateKey).toString('base64url')};
}
export function sample({name='one',key=name,claim=100,launch=300,deadline=60000,reserve=4000}={}){
    const id=s=>'offline.s2.'+name+'.'+s;
    const profile={...ref.profile,reserveMs:reserve,worstMs:reserve-500,expiresMs:T+90000};
    const profileHash=hash(profile),pairHash=hash(ref.pair);
    const request=structuredClone(ref.request);
    const f=request.foreman;
    Object.assign(f,{missionId:id('mission'),attemptId:id('attempt'),somaGoalId:id('goal'),stepId:id('step'),
        authorizationId:id('auth'),termId:'offline.s2.term',offerId:id('offer'),idempotencyKey:'offline.s2.'+key+'.idem',
        expectedVerifierId:'offline.s2.soma',extensionHash,profileHash});
    request.idempotencyKey=f.idempotencyKey;
    f.scope.deadline=iso(deadline);
    f.scopeHash=hash(f.scope);
    const term=signed('Term',{...ref.term.payload,termId:f.termId,startsMs:T,expiresMs:T+30000});
    const approval=signed('Approval',{...ref.approval.payload,operatorId:'offline.s2.operator',
        authorizationId:f.authorizationId,scopeHash:f.scopeHash,expiresMs:T+90000});
    const offer=signed('Offer',{...ref.offer.payload,offerId:f.offerId,issuedMs:T,observedMs:T,expiresMs:T+5000,profileHash});
    f.termHash=hash(term);f.offerHash=hash(offer);f.authorizationHash=hash(approval);
    f.requestHash=requestHash(request);
    const {scope,policy,parentId,...common}=f;
    const grant=signed('Grant',{...common,taskId:null,grantSequence:1,issuedAt:iso(0),authorityExpiresAt:iso(30000),workerExpiresAt:iso(60000)});
    const origins={machine_b:'offline.s2.b', 'max-prime':'offline.s2.a'};
    const sources={machine_b:'simulated-b','max-prime':'simulated-a'};
    const first={originId:origins.machine_b,receiptMonotonicMs:50,firstReceiptMs:T+50,continuityProofHash:sha(id('continuity'))};
    function measurements(stage,ms){
        return ['machine_b','max-prime'].map(hostId=>{
            const b=hostId==='machine_b';
            const clock={originId:origins[hostId],sourceId:sources[hostId],sampledMs:T+ms,monotonicMs:ms,
                mappedMs:T+ms,ageMs:0,errorMs:400,driftMs:100,reliable:true};
            const capacity=b?{...offer.payload.capacity}:null;
            if(b&&stage==='launch')capacity.freeSlots=0;
            return signed('Measurement',{hostId,stage,requestHash:f.requestHash,offerId:f.offerId,termId:f.termId,
                slotOwned:b&&stage!=='issue',observedMs:T+ms,clock,capacity,
                continuityHash:b&&stage==='claim'?hash(first):sha(id(stage+hostId))});
        });
    }
    const x={request,approval,offer,term,grant,issue:measurements('issue',0),
        claim:measurements('claim',claim),launch:measurements('launch',launch)};
    function context(ms,slotCharges){
        const registration={observedMs:T+ms,features:[...features].reverse(),verify:true};
        return structuredClone({mode:'offline-only',peer:'max-prime',worker:'machine_b',authorized:true,authenticated:true,
            activeTerm:f.termId,reservedOffer:f.offerId,runnerHash:f.runnerManifestHash,pairHash,epoch:1,profile,
            operator:approval.payload.operatorId,verifier:f.expectedVerifierId,continuous:true,connected:true,cancelled:false,
            registration,live:{...registration,features},isolationProved:true,origins,sources,first,pins,now:T+ms,
            slotCharges,physicalMs:T+ms,approvedU:1000,U:1000,reserveApproved:true});
    }
    return {x,receive:context(50,0),claim:context(claim,0),launch:context(launch,1)};
}
export function temporary(){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'foreman-s2-'));
    const dbPath=path.join(root,'disposable.db');
    let plane;
    return {dbPath,reopen(){
        plane?.close();
        plane=new ClusterControlPlane({dbPath,nodeId:'machine_b'});
        plane.db.pragma('synchronous = FULL');
        return new ReviewJournal(plane.db);
    },close(){plane?.close();fs.rmSync(root,{recursive:true,force:true});}};
}
