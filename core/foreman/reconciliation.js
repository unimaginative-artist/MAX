// Offline mirror of SOMA's decision. No signer, dispatch path or operational adapter.
import {createHmac} from 'node:crypto';
import {binding,ForemanRecords} from './records.js';
import {canonical,hash,sha,same,verifyEnvelope,requireThat as check,timestamp} from './contract.js';

const sourceHash='6eff3156903934578fc435c3b68d8ebe1a9e3c92582f85a2650dd6fce3414050';
const grantHash='5ac309cef15687983ed77e4493e37e9df01664bd47f6de1f49a1bde8ab6584fd';
const origin=Date.parse('2026-01-01T00:00:00Z');
const soma={role:'decision',keyId:'test-only.soma.decision.01',revoked:false,testOnly:true,
    publicKeyHex:'29acbae141bccaf0b22e1a94d34d0bc7361e526d0bfe12c89794bc9322966dd7',
    from:origin,until:origin+60000};

function validateReceipt(receipt,positive){
    const expected=structuredClone(positive);
    const calls=receipt.result.foremanEvidence.providerCalls;
    check(calls===0 || calls===1,'COUNTER');
    expected.result.foremanEvidence.providerCalls=calls;
    expected.resultHash=hash(expected.result);
    const {taskId,workerId,kind,resultHash,verifiedAt,promotionBundle}=expected;
    const key=Buffer.from(sha('FOREMAN/v0.2/offline-only/machine_b/phase4/vector-1'),'hex');
    expected.signature=createHmac('sha256',key)
        .update(canonical({taskId,workerId,kind,resultHash,verifiedAt,promotionBundle})).digest('hex');
    check(same(receipt,expected),'ORIGINAL');
    return calls===0;
}

function reviewHistory(source,grant,{events,receipt}){
    check(hash(source)===sourceHash && hash(grant)===grantHash,'CHECKPOINT');
    check(Array.isArray(events) && events.length===source.events.length &&
        events.every((e,i)=>e.sourceSequence===i+1) && hash(events)===source.eventsHash,'RECONCILE');
    return validateReceipt(receipt,source.receipt);
}
export function reviewDecision(source,grant,{events,receipt,envelope}){
    const positive=reviewHistory(source,grant,{events,receipt});
    const e=receipt.result.foremanEvidence;
    const d=verifyEnvelope('decision',envelope,soma,origin+2000,{offline:true});
    const {missionId,stepId,attemptId,requestHash,leaseEpoch,taskId,sourceSequence}=e;
    check(e.grantHash===grantHash && sourceSequence===events.at(-1).sourceSequence &&
        same(d,{missionId,stepId,attemptId,requestHash,leaseEpoch,taskId,sourceSequence,
            receiptHash:hash(receipt),evidenceHash:hash(e),verifierId:grant.grant.expectedVerifierId,
            verifierBuild:'soma-offline-0.2.1',decidedAt:'2026-01-01T00:00:02.000Z',
            verdict:positive?'accepted':'rejected',
            reason:positive?'SYNTHETIC_EVIDENCE_VERIFIED':'INFERENCE_POLICY_VIOLATION',
            nextStep:positive?'keep_disabled':'review_violation'}),'DECISION_BINDING');
    return {simulation:true,delivery:'acknowledged',worker:'completed',acceptance:d.verdict,
        completions:Number(positive),controlsEnabled:false,deploymentAllowed:false};
}

// Only constructed by tests with a fresh disposable ClusterControlPlane connection.
// Reuse the worker record and event tables. The signed observation is a single
// immutable field on the unique mission/step row, never a new worker event.
export class OfflineHistory {
    #source; #grant; #body;
    constructor(db,source,grant,body){
        check(hash(source)===sourceHash && hash(grant)===grantHash &&
            hash(body)==='be8442a4023f81c81945c032ef9316f25297f40f03031a9482240c928c81f1e7' &&
            body.foreman.requestHash===grant.grant.requestHash,'CHECKPOINT');
        this.#source=structuredClone(source);
        this.#grant=structuredClone(grant);
        this.#body=structuredClone(body);
        this.records=new ForemanRecords(db,()=>this.#source.receipt.taskId.slice(3));
    }
    #read(){
        const store=this.records;
        const {taskId}=this.#source.receipt;
        const row=store.read(taskId);
        if(!row){
            check(!store.db.prepare('SELECT 1 FROM foreman_events WHERE task_id=?').get(taskId) &&
                !store.db.prepare('SELECT 1 FROM foreman_execution WHERE idem=?').get(this.#body.idempotencyKey),'RECONCILE');
            return null;
        }
        const f=this.#body.foreman;
        check(store.db.prepare('SELECT 1 FROM foreman_execution WHERE task_id=? AND idem=? AND mission=? AND step=?')
            .get(taskId,f.idempotencyKey,f.missionId,f.stepId),'RECONCILE');
        const events=store.events(taskId);
        const {receipt,decision:envelope}=row;
        check(row.review?.offlineHistory===true && same(row.body,this.#body) &&
            same(row.envelope,this.#grant) && same(row.binding,binding(this.#body.foreman)) &&
            row.taskId===taskId && row.leaseExpiresAt===origin+29000 &&
            row.status==='completed' && row.sourceSequence===3 &&
            row.lastAt===events.at(-1)?.at,'RECONCILE');
        const positions=store.db.prepare('SELECT seq FROM foreman_events WHERE task_id=? ORDER BY seq').all(taskId);
        check(positions.every(({seq},i)=>seq===i+1),'RECONCILE');
        check(row.review.decisionStored===(envelope!==null),'RECONCILE');
        let projection;
        if(envelope===null){
            reviewHistory(this.#source,this.#grant,{events,receipt});
            projection={simulation:true,delivery:'unconfirmed',worker:'completed',acceptance:'pending',
                completions:0,controlsEnabled:false,deploymentAllowed:false};
        }else projection=reviewDecision(this.#source,this.#grant,{events,receipt,envelope});
        const conflict=store.db.prepare('SELECT 1 FROM foreman_conflict WHERE idem=?').get(row.binding.idempotencyKey);
        check(!conflict,'QUARANTINED');
        return {events,receipt,envelope,projection};
    }
    recover(){
        return this.records.db.transaction(()=>this.#read())();
    }
    stage({receipt,events}){
        return this.#save({receipt,events,envelope:null});
    }
    reconcile(observation){
        check(observation.envelope,'DECISION_REQUIRED');
        return this.#save(observation);
    }
    #save(observation){
        const store=this.records;
        return store.db.transaction(()=>{
            const original=this.#read();
            const {events,receipt,envelope}=observation;
            reviewHistory(this.#source,this.#grant,observation);
            const projection=envelope && reviewDecision(this.#source,this.#grant,observation);
            if(original){
                if(same(original.receipt,receipt)){
                    if(!envelope || same(original.envelope,envelope))return 'duplicate';
                    if(!original.envelope){
                        const row=store.read(receipt.taskId);
                        row.decision=envelope;
                        row.review.decisionStored=true;
                        store.db.prepare('UPDATE foreman_execution SET record=? WHERE task_id=?')
                            .run(JSON.stringify(row),receipt.taskId);
                        check(same(this.#read().projection,projection),'RECONCILE');
                        return 'stored';
                    }
                }
                store.db.prepare('INSERT OR IGNORE INTO foreman_conflict VALUES(?,?)')
                    .run(this.#body.idempotencyKey,hash(observation));
                return 'quarantined';
            }
            const saved=store.persist({body:this.#body,envelope:this.#grant,at:events[0].at,
                leaseExpiresAt:timestamp(receipt.result.foremanEvidence.effectiveExpiry),
                offerId:'simulated-offer-001',review:{offlineHistory:true,decisionStored:!!envelope}});
            check(!saved.duplicate && saved.taskId===receipt.taskId,'RECONCILE');
            const row=store.read(saved.taskId);
            for(const event of events.slice(1)){
                if(event.status==='completed')Object.assign(row,{receipt,decision:envelope});
                store.append(row,event.status,event.at,event.reason);
            }
            const savedProjection=this.#read().projection;
            check(projection?same(savedProjection,projection):savedProjection.acceptance==='pending','RECONCILE');
            return 'stored';
        }).immediate();
    }
    reply(b){return this.#reply(b,null);}
    detail(b,taskId){return this.#reply(b,taskId);}
    #reply(b,taskId){
        return this.records.db.transaction(()=>{
            const snapshot=this.#read();
            if(!snapshot || (taskId!==null && taskId!==snapshot.receipt.taskId))return {status:404};
            const reply=this.records.reply(b);
            if(reply.status!==200 || taskId===null)return reply;
            const {events,receipt,projection}=snapshot;
            return {status:200,body:{task:{...reply.body,receipt,events,
                receiptHash:hash(receipt),eventsHash:hash(events),projection}}};
        })();
    }
}
