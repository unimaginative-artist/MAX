// Public test material. Each scenario starts with its own disposable S4 universe.
import {createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {hash,sha,requireThat as check} from '../../../core/foreman/contract.js';
import {domains} from './schema.js';
import {wire,tagged} from './codec.js';
import {T} from './step2-data.js';
import {published,example} from './step4-data.js';
import {mirror} from './mirror.js';

const previous=JSON.parse(readFileSync(new URL('../../../docs/FOREMAN_MACHINE_B_WIRE_2_STEP_4_R2.json',import.meta.url)));
export function scenario(reject=false){
    const s=published();
    let store=s.store;
    const x=example(store,{reject});
    const r=previous.records[reject?'rejected':'accepted'];
    check(hash(x.delivery)===hash(r.delivery),'BINDING');
    const {bindingHash,decisionEnvelopeHash,commitProofHash}=r.initial;
    const links={bindingHash,decisionEnvelopeHash,commitProofHash};
    const keyId='test-only.step5.Ack';
    const seed=sha('FOREMAN/P2.1/step5/offline-only/'+keyId);
    const key=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+seed,'hex'),format:'der',type:'pkcs8'});
    const pair=x.delivery.binding.stagedPairHash;
    const pin={type:'Ack',worker:'machine_b',purpose:'mirror',keyId,pair,from:T,until:T+40000,revoked:false,
        publicKeyHex:createPublicKey(key).export({type:'spki',format:'der'}).subarray(-32).toString('hex')};
    const auth={authenticated:true,pair,worker:'machine_b',peer:'max-prime',purpose:'mirror',cache:'no-store',
        query:null,executionGrant:null,from:T,until:T+60000};
    const ctx={original:{authenticated:true,pair,links},history:new Map([[keyId,pin]]),active:keyId,auth,calls:0,
        observeStore:now=>now+100,
        sign(id,payload){
            check(id===keyId&&++this.calls===1,'SECOND_SIGNATURE');
            const unsigned={keyId,payload};
            return wire({...unsigned,signature:sign(null,tagged(domains.Ack,unsigned),key).toString('base64url')});
        }};
    return {ctx,pin,x,get db(){return store.db;},close:()=>s.tmp.close(),
        reopen(){store=s.reopen();x.reply.head=10;},
        deliver(ms=2600,fault,delivery=x.delivery){
            return mirror(store,wire(delivery),x.trust,x.reader,ctx,T+ms,fault);
        },
        counts(){
            const db=store.db;
            const exists=db.prepare("SELECT name FROM sqlite_master WHERE name='w5_mirror'").get();
            const counts=exists?db.prepare('SELECT count(*) mirrors,count(ack) acknowledgements FROM w5_mirror').get():
                {mirrors:0,acknowledgements:0};
            return {...counts,signatures:ctx.calls,events:store.j.events(s.task).length,
                conflicts:exists?db.prepare('SELECT COUNT(*) n FROM w5_conflicts').get().n:0};
        }};
}
export function packet5(){
    const records={};
    for(const verdict of ['accepted','rejected']){
        const f=scenario(verdict==='rejected');
        try{
            const before=f.counts();
            const lost=f.deliver(2600,'lostReply');
            const stored=f.counts();
            check(f.ctx.retained.storedMs===T+2700,'CLOCK');
            const retained=f.db.prepare('SELECT ack FROM w5_mirror').get().ack;
            f.reopen();
            f.ctx.active='test-only.step5.rotated';
            const replay=f.deliver(31000);
            check(retained.equals(replay.bytes),'CONFLICT');
            records[verdict]={delivery:f.x.delivery,links:f.ctx.original.links,pin:f.pin,
                ackBase64url:retained.toString('base64url'),ackHash:sha(retained),
                before,stored,after:f.counts(),initial:lost.status,replay:replay.status};
        }finally{f.close();}
    }
    return {build:'B-P21-W2-S5-01',documentType:'offline-only-never-submit',executionAllowed:false,
        dispatchAllowed:false,step4Hash:hash(previous),extensionHash:previous.extensionHash,originMs:T,
        mirroredMs:T+2600,simulatedAckStoredMs:T+2700,replayMs:T+31000,records};
}
