import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { profile, body, origin, pin, vector } from './data.js';
import { hash, sha, windowAt } from '../../core/foreman/contract.js';
import { binding, ForemanRecords } from '../../core/foreman/records.js';
import { assess, OfflineWorker } from '../../core/foreman/authority.js';
import { ClusterControlPlane } from '../../core/ClusterControlPlane.js';
import { ClusterTaskRuntime } from '../../core/ClusterTaskRuntime.js';
import { RemoteSwarmWorker } from '../../core/RemoteSwarmWorker.js';

const raw=fs.readFileSync(new URL('./machine-a-phase3.json',import.meta.url));
const a=JSON.parse(raw);
function sample(){
    return structuredClone({
        body, template:structuredClone(body), profile, snapshot:a.snapshot, manifest:vector.manifest,
        peer:{nodeId:'max-prime',authenticated:true,role:'coordinator',trusted:true,
            localId:'machine_b',localRole:'worker'},
        headers:{'X-Foreman-Authority':vector.authority.headerValue,
            'X-Max-Node-Id':'max-prime','Idempotency-Key':body.idempotencyKey},
        nowMs:0,pin:pin('grant')
    });
}
function fixture(t){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'foreman-p3-'));
    const dbPath=path.join(root,'disposable.db');
    let plane;
    function reopen(restartMs=0){
        plane?.close();
        plane=new ClusterControlPlane({dbPath,nodeId:'machine_b'});
        return new OfflineWorker(new ForemanRecords(plane.db),restartMs);
    }
    t.after(()=>{plane.close();fs.rmSync(root,{recursive:true,force:true});});
    return {worker:reopen(),reopen,dbPath};
}

test('A packet and B derivations agree',()=>{
    assert.equal(sha(raw),'643a226232abd53c4834b16dad00d69d102846bf4a5650b8f3f1e696ac6e470a');
    assert.equal(hash(a),'d0858944df21d7f8ec9ddb71e4966316c9a206ead31125041558f274a49e0008');
    const r=assess(sample());
    assert.equal(r.review.snapshotHash,a.admissionHash);
    assert.equal(r.review.grantHash,a.grantHash);
    assert.equal(r.body.foreman.requestHash,a.requestHash);
    assert.equal(new Date(r.leaseExpiresAt).toISOString(),a.effectiveExpiry);
    assert.equal(r.executionAllowed,false);
    assert.equal(r.dispatchAllowed,false);
});
for(const row of a.windows)test('A window '+row.ms,()=>{
    const r=windowAt({...vector.timing.defaults,start:row.ms});
    assert.equal(r.windowSufficient,row.sufficient);
    assert.equal(r.safeCutoff,29000);
    assert.equal(row.dispatchAllowed,false);
    if(row.ms){
        const x=sample();
        x.snapshot.offer.nowMs=x.nowMs=row.ms;
        assert.throws(()=>assess(x));
    }
});

const negatives=[
    ['peer.authentication','peer.authenticated',false,'PEER_DENIED'],
    ['wrong role','peer.role','worker','PEER_DENIED'],
    ['wrong worker','peer.localId','other','PEER_DENIED'],
    ['wrong owner','peer.nodeId','other','PEER_DENIED'],
    ['untrusted peer','peer.trusted',false,'PEER_DENIED'],
    ['changed header','headers.X-Max-Node-Id','other','HEADER_BINDING'],
    ['changed key','headers.Idempotency-Key','other','HEADER_BINDING'],
    ['key revoked','pin.revoked',true,'UNTRUSTED_KEY'],
    ['wrong role pin','pin.role','decision','UNTRUSTED_KEY'],
    ['stale key','pin.until',origin,'UNTRUSTED_KEY'],
    ['wrong key material','pin.publicKeyHex',pin('decision').publicKeyHex,'SIGNATURE'],
    ['changed policy','body.foreman.policy.inferenceAllowed',true,'POLICY_HASH'],
    ['changed epoch','body.foreman.leaseEpoch',2,'REQUEST_HASH'],
    ['changed runner','manifest.runner','other','GRANT_BINDING'],
    ['registration mismatch','snapshot.registration.id','not-b','IDENTITY'],
    ['registration downgrade','snapshot.registration.protocol',1,'CAPABILITY'],
    ['missing advertised feature','snapshot.registration.features',[],'CAPABILITY'],
    ['missing live kind','snapshot.live.kinds',['reason'],'CAPABILITY'],
    ['missing live feature','snapshot.live.features',['localOnly'],'CAPABILITY'],
    ['live version','snapshot.live.schema',2,'CAPABILITY'],
    ['changed policy digest','snapshot.live.policyDigest','other','CAPABILITY'],
    ['stale readiness','snapshot.live.ready',false,'RUNNER_UNAVAILABLE'],
    ['missing isolation','snapshot.live.noInference',false,'RUNNER_UNAVAILABLE'],
    ['future registration','snapshot.registration.observedMs',1,'STALE_DISCOVERY'],
    ['consumed offer','snapshot.offer.offerConsumed',true,'OFFER'],
    ['slot exhausted','snapshot.offer.freeSlots',0,'CAPACITY'],
    ['authority replaced','snapshot.offer.leadershipOwner','other','LEADERSHIP'],
    ['network permitted','snapshot.offer.networkDenied',false,'ISOLATION'],
    ['clock uncertainty','snapshot.offer.uncertaintyMs',1001,'CLOCK'],
    ['paused','snapshot.paused',true,'PAUSED'],
    ['partition','snapshot.connected',false,'PARTITION'],
    ['live mode','snapshot.mode','live','OFFLINE_ONLY'],
    ['profile altered','profile.operational',true,'PROFILE']
];
for(const [name,field,value,code] of negatives)test(name,()=>{
    const x=sample(), parts=field.split('.'),key=parts.pop();
    parts.reduce((obj,k)=>obj[k],x)[key]=value;
    assert.throws(()=>assess(x),{code});
});
function later(ms){
    const x=sample();
    x.nowMs=x.snapshot.offer.nowMs=ms;
    return x;
}
test('the 5s offer is not rescued by lease sufficiency',()=>{
    const x=later(5000);
    x.snapshot.offer.observedMs=5000;
    assert.throws(()=>assess(x),{code:'OFFER'});
    const y=later(2001);
    y.snapshot.offer.observedMs=2001;
    assert.throws(()=>assess(y),{code:'STALE_DISCOVERY'});
});
test('expired and replaced terms block even with fresh readings',()=>{
    for(const ms of [1000,30000]){
        const x=later(ms),o=x.snapshot.offer;
        o.observedMs=o.clockObservedMs=o.offerIssuedMs=x.snapshot.live.observedMs=x.snapshot.registration.observedMs=ms;
        o.offerExpiresMs=ms+5000;
        if(ms===1000){o.leadershipStartMs=ms;o.leadershipExpiresMs=ms+30000;}
        assert.throws(()=>assess(x),{code:ms===1000?'TERM_CHANGED':'LEADERSHIP'});
    }
});
test('durable single identity, exact duplicate, no extension, no renewal, no launch',t=>{
    const {worker,reopen}=fixture(t);
    const receipt=worker.reserve(sample());
    assert.equal(receipt.duplicate,false);
    assert.equal(receipt.leaseExpiresAt,origin+29000);
    assert.equal(worker.recheck(receipt.taskId,later(1000)).executionAllowed,false);
    const again=worker.reserve(later(1500));
    assert.deepEqual(again,{...receipt,duplicate:true});
    assert.throws(()=>worker.renew(),{code:'RENEWAL_PROHIBITED'});
    assert.throws(()=>worker.records.transition(receipt.taskId,'running',origin+1001,'RUN'),{code:'OFFLINE_ONLY'});
    reopen(2000);
    const after=reopen(), r=after.records.read(receipt.taskId);
    assert.equal(r.status,'outcome_unknown');
    assert.equal(r.review.grantHash,a.grantHash);
    assert.equal(r.review.sequence,1);
    assert.equal(r.binding.leaseEpoch,1);
    assert.equal(r.leaseExpiresAt,origin+29000);
    assert.equal(after.records.lookup(binding(body.foreman)).taskId,receipt.taskId);
    assert.throws(()=>after.recheck(receipt.taskId,later(2000)),{code:'FENCED'});
    assert.deepEqual(after.records.events(receipt.taskId).map(e=>e.sourceSequence),[1,2,3]);
});
for(const reason of ['CANCELLED','SUPERSEDED','REVOKED','PARTITION','AUTHORITY_LOST'])
    test('fence is durable: '+reason,t=>{
        const {worker,reopen}=fixture(t);
        const {taskId}=worker.reserve(sample());
        worker.fence(taskId,1,reason);
        const next=reopen();
        assert.equal(next.records.read(taskId).reason,reason);
        assert.throws(()=>next.recheck(taskId,later(2)),{code:'FENCED'});
        assert.equal(next.reserve(later(2)).status,'outcome_unknown');
        assert.equal(next.records.events(taskId).length,2);
    });
for(const [name,ms,change,code] of [
    ['partition',1,x=>x.snapshot.connected=false,'PARTITION'],
    ['offer rebound',1,x=>x.snapshot.offer.offerId='second','REBOUND'],
    ['term replaced',1,x=>x.snapshot.offer.leadershipOwner='other','LEADERSHIP'],
    ['authority expires',29000,()=>{},'EXPIRED'],
    ['stale offer',11000,()=>{},'OFFER'],
    ['local capacity lost',100,x=>x.snapshot.offer.freeSlots=0,'CAPACITY']
])test('recheck rejects '+name,t=>{
    const {worker}=fixture(t),{taskId}=worker.reserve(sample()),x=later(ms);
    change(x);
    assert.throws(()=>worker.recheck(taskId,x),{code});
    assert.throws(()=>worker.recheck(taskId,sample()),{code:'FENCED'});
});
test('marked legacy input cannot reach normalization, payload runner or dispatch',async()=>{
    for(const payload of [{task:{foreman:null}},{FOREMAN:{}},{params:{exampleBody:body}},
        {idempotencyKey:'FOREMAN-reserved'},{command:body.command},{files:['foreman-fixture.cjs']}]){
        await assert.rejects(ClusterTaskRuntime.prototype.submit.call({},payload),{code:'FOREMAN_DISABLED'});
        await assert.rejects(ClusterTaskRuntime.prototype._runPayload.call({},payload),{code:'FOREMAN_DISABLED'});
        await assert.rejects(RemoteSwarmWorker.prototype.dispatchTaskToWorker.call({},'machine_b',payload),/dispatch disabled/);
    }
});
for(const sameIntent of [false,true])test('synchronized SQLite writers, same intent = '+sameIntent,async t=>{
    const {worker,dbPath}=fixture(t);
    const barrier=new SharedArrayBuffer(4);
    // Exercise the storage admission primitive separately. The second distinct
    // synthetic claim has no new signature and never goes to a runner.
    const claims=[assess(sample()),assess(sample())];
    if(!sameIntent){
        claims[1].offerId='other-offer';
        claims[1].body.foreman.missionId='other-mission';
        claims[1].body.foreman.idempotencyKey='other-key';
        claims[1].body.idempotencyKey='other-key';
    }
    const writers=claims.map(proposal=>new Worker(new URL('./race-worker.js',import.meta.url),{
        workerData:{dbPath,barrier,proposal}
    }));
    t.after(async()=>Promise.all(writers.map(w=>w.terminate())));
    const exits=writers.map(w=>once(w,'exit'));
    await Promise.all(writers.map(w=>once(w,'message').then(([ready])=>assert.equal(ready,'ready'))));
    const results=writers.map(w=>once(w,'message').then(([result])=>result));
    const gate=new Int32Array(barrier);
    Atomics.store(gate,0,1);
    Atomics.notify(gate,0,2);
    const replies=await Promise.all(results);
    assert.deepEqual(await Promise.all(exits),[[0],[0]]);
    assert.equal(replies.filter(x=>x.duplicate===false).length,1);
    if(sameIntent){
        assert.equal(replies[0].taskId,replies[1].taskId);
        assert.equal(replies.filter(x=>x.duplicate===true).length,1);
    }else{
        assert.equal(replies.filter(x=>x.code==='CAPACITY').length,1);
    }
    const db=worker.records.db;
    assert.equal(db.prepare('SELECT COUNT(*) n FROM foreman_execution').get().n,1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM foreman_events').get().n,1);
});

test('consumed offer remains spent after terminal expiry',t=>{
    const {worker,reopen}=fixture(t);
    const {taskId}=worker.reserve(sample());
    assert.throws(()=>worker.recheck(taskId,later(29000)),{code:'EXPIRED'});
    const claim=assess(sample());
    claim.body.foreman.missionId='different';
    claim.body.foreman.idempotencyKey='different';
    const other=reopen(30000);
    assert.throws(()=>other.records.persist(claim),{code:'CAPACITY'});
    assert.equal(other.records.read(taskId).status,'expired');
});
test('no later term or changed epoch can replace the original record',t=>{
    const {worker}=fixture(t);
    const {taskId}=worker.reserve(sample());
    const other=assess(sample());
    other.body.foreman.leaseEpoch++;
    assert.throws(()=>worker.records.persist(other),{code:'CONFLICT'});
    assert.equal(worker.records.read(taskId).binding.leaseEpoch,1);
    assert.equal(worker.records.events(taskId).length,1);
    assert.throws(()=>worker.recheck(taskId,later(1)),{code:'CONFLICT'});
    assert.equal(worker.records.read(taskId).status,'outcome_unknown');
});

test('publish only measured offline comparison values',t=>{
    const {worker,reopen}=fixture(t);
    const check=assess(sample());
    const {taskId}=worker.reserve(sample());
    const again=worker.reserve(sample());
    const restored=reopen(30000).records.read(taskId);
    const results={
        documentType:'offline-only-never-submit', protocolVersion:2,schemaVersion:1,
        coordinatorId:'max-prime',workerId:'machine_b',dispatchAllowed:false,executionAllowed:false,
        sourceReportHash:hash(a),admissionHash:check.review.snapshotHash,grantHash:check.review.grantHash,
        requestHash:check.body.foreman.requestHash,profileHash:hash(profile),
        effectiveExpiry:new Date(restored.leaseExpiresAt).toISOString(),
        replay:{sameIdentity:again.taskId===taskId,duplicate:again.duplicate,expiryUnchanged:again.leaseExpiresAt===restored.leaseExpiresAt},
        afterRestart:{status:restored.status,reason:restored.reason,sourceSequence:restored.sourceSequence},
        windows:a.windows.map(({ms})=>{
            const x=later(ms);
            const w=windowAt({...vector.timing.defaults,start:ms});
            let reason='ELIGIBLE_SIMULATION';
            try{assess(x);}catch(e){reason=e.code;}
            return {ms,safeCutoff:w.safeCutoff,sufficient:w.windowSufficient,originalSnapshotReason:reason,dispatchAllowed:false};
        }),
        negatives:negatives.map(([name,field,value,expected])=>{
            const x=sample(),parts=field.split('.'),k=parts.pop();
            parts.reduce((obj,key)=>obj[key],x)[k]=value;
            let reason;
            try{assess(x);}catch(err){reason=err.code;}
            assert.equal(reason,expected);
            return {name,field,value,reason};
        })
    };
    assert.ok(Object.values(results.replay).every(Boolean));
    assert.equal(restored.status,'outcome_unknown');
    const file=new URL('../../docs/FOREMAN_MACHINE_B_PHASE_3.json',import.meta.url);
    if(process.env.FOREMAN_EXPORT_PHASE3==='1') fs.writeFileSync(file,JSON.stringify(results,null,2)+'\n',{flag:'wx'});
    assert.deepEqual(JSON.parse(fs.readFileSync(file)),results);
});
