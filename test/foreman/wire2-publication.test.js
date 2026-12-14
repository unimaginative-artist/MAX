import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPrivateKey,sign} from 'node:crypto';
import {hash,sha} from '../../core/foreman/contract.js';
import {wire,tagged,digest} from './wire2/codec.js';
import {domains} from './wire2/schema.js';
import {mac,review,simulateStopProof} from './wire2/evidence.js';
import {setup,packet} from './wire2/step3-data.js';
import {T} from './wire2/step2-data.js';

const raw=readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_WIRE_2_STEP_3.json',import.meta.url));
const {records}=JSON.parse(raw);
const count=(j,table)=>j.db.prepare('SELECT count(*) AS n FROM '+table).get().n;
function scenario(t,name){
    const s=setup(name);
    t.after(()=>s.tmp.close());
    return s;
}
const stored=s=>JSON.parse(s.j.db.prepare('SELECT data FROM w2_inbox').get().data);
function resign(kind,env){
    // Adversarial public-key fixtures only. Never import the supervisor implementation.
    const seed=sha('FOREMAN/P2.1/step3/offline-only/'+env.keyId);
    const key=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+seed,'hex'),format:'der',type:'pkcs8'});
    env.signature=sign(null,tagged(domains[kind],{keyId:env.keyId,payload:env.payload}),key).toString('base64url');
}
test('Step 3 checkpoint regenerates exactly',()=>assert.deepEqual(wire(packet()),raw));
for(const [name,state,position,slots] of [
    ['positive','completed',7,0],['denied','denied',2,0],['prefix','outcome_unknown',3,1],
    ['timeout','failed',7,0],['failed','failed',7,0],['policy','failed',7,0],
    ['cancelled','cancelled',7,0],['interrupted','outcome_unknown',6,1]
])test('sealed and reopened '+name,t=>{
    const s=scenario(t,name);
    const saved=s.store.publish(s.mode,s.o);
    assert.equal(saved.status,state);
    assert.equal(saved.position,position);
    assert.equal(count(s.j,'w2_slot'),slots);
    assert.equal(count(s.j,'w3_intent'),1);
    assert.equal(!!saved.bundle.detail.receipt,state==='completed');
    assert.deepEqual(saved.bundle,records[name].bundle);
    assert.throws(()=>s.store.publish(s.mode,s.o),{code:'INTENT_SPENT'});
    const next=s.reopen();
    assert.deepEqual(next.reopen(),saved);
    assert.throws(()=>next.publish('prefix'),{code:'INTENT_SPENT'});
    assert.equal(count(next,'w3_visible'),1);
});
for(const fault of ['intent','signed','orphan','inside'])test('N46 competing seal forbidden after '+fault,t=>{
    const s=scenario(t);
    if(fault==='inside')assert.throws(()=>s.store.publish(s.mode,s.o,fault),/transaction abort/);
    else assert.equal(s.store.publish(s.mode,s.o,fault),null);
    assert.equal(count(s.j,'w3_visible'),0);
    assert.equal(count(s.j,'w3_objects'),Number(['orphan','inside'].includes(fault)));
    const next=s.reopen();
    assert.throws(()=>next.reopen(),{code:'PUBLICATION_UNKNOWN'});
    assert.throws(()=>next.publish('prefix'),{code:'INTENT_SPENT'});
    assert.equal(count(next,'w3_audit'),1);
    assert.equal(count(next,'w2_slot'),1);
    assert.equal(next.j.events(s.task).at(-1).state,'launch_marked');
});
for(const [id,sql,code] of [
    ['N33.01','UPDATE w3_visible SET position=6','ROLLBACK'],
    ['N33.02','UPDATE w3_head SET position=6','ROLLBACK'],
    ['N33.03',"UPDATE w2_events SET data=json_set(data,'$.utcMs',0) WHERE position=3",'ROLLBACK'],
    ['N33.04',"UPDATE w3_visible SET digest='other'",'ROLLBACK'],
    ['N46.04','DELETE FROM w3_objects','INCONSISTENT'],
    ['missing visibility','DELETE FROM w3_visible','INCONSISTENT']
])test(id+' blocks corrupted durable bundle',t=>{
    const s=scenario(t);
    s.store.publish(s.mode,s.o);
    s.j.db.exec(sql);
    const next=s.reopen();
    assert.throws(()=>next.reopen(),{code});
    assert.equal(count(next,'w3_quarantine'),1);
    assert.throws(()=>next.reopen(),{code});
});
test('N34 truncated event journal',t=>{
    const s=scenario(t);
    s.j.db.exec('DELETE FROM w2_events WHERE position=2');
    assert.throws(()=>s.store.publish(s.mode,s.o),{code:'STORAGE_ERROR'});
    assert.equal(count(s.j,'w2_slot'),1);
});
test('N47 cannot infer marker absence from a lost journal',t=>{
    const s=scenario(t);
    s.j.db.exec("DELETE FROM w2_marker; DELETE FROM w2_events WHERE position>1; UPDATE w2_inbox SET data=json_set(data,'$.state','reserved','$.position',1)");
    assert.throws(()=>s.store.publish('denied'),{code:'LAUNCH_UNKNOWN'});
    assert.equal(count(s.j,'w2_slot'),1);
});
test('N47 new clock cannot attest denial',t=>{
    const s=scenario(t,'denied');
    s.observer.originId='reboot';
    assert.throws(()=>s.store.publish(s.mode,s.o),{code:'CLOCK'});
    assert.equal(count(s.j,'w3_intent'),0);
});
test('N52.02 release with independent later proof preserves prefix',t=>{
    const s=scenario(t,'prefix');
    const saved=s.store.publish(s.mode,s.o);
    const proof=simulateStopProof(saved.bundle);
    assert.throws(()=>s.store.releaseAfterStop(null));
    assert.equal(count(s.j,'w2_slot'),1);
    const falseStop=structuredClone(proof);
    falseStop.payload.remainingDescendants=1;
    resign('Witness',falseStop);
    assert.throws(()=>s.store.releaseAfterStop(falseStop),{code:'STOP_UNPROVEN'});
    assert.equal(count(s.j,'w2_slot'),1);
    const audit=s.store.releaseAfterStop(proof);
    assert.equal(audit.payload.proofHash,hash(proof));
    assert.equal(count(s.j,'w2_slot'),0);
    assert.deepEqual(s.reopen().reopen(),saved);
});
function duration(b,replace){
    const d=b.detail,r=d.receipt,e=r.result.foremanEvidence;
    r.result.stdout=r.result.stdout.replace('1.750','1.751');
    const buf=Buffer.from(r.result.stdout);
    const a=e.artifacts.stdout;
    a.sha256=sha(buf);
    a.data=buf.toString('base64');
    if(replace){
        const process={};
        for(const k of 'environment cwd runner argv baseCommit beforeHash afterHash scopeClean noChange executions exitCode signal timedOut stdoutTruncated stderrTruncated'.split(' '))process[k]=e[k];
        const refs=Object.fromEntries(Object.entries(e.artifacts).map(([k,{byteCount,sha256}])=>[k,{byteCount,sha256}]));
        d.witness.payload.observationHash=digest('FOREMAN-observation-v1',{bindingHash:hash(d.history.binding),...process,artifacts:refs});
        resign('Witness',d.witness);
        e.witnessHash=hash(d.witness);
    }
    r.resultHash=hash(r.result);
    r.signature=mac(r);
}
for(const [id,mutate,code] of [
    ['N24 wrong principal',b=>b.detail.witness.keyId='child','WITNESS'],
    ['N24 forged signature',b=>b.detail.witness.signature='A'.repeat(86),'WITNESS'],
    ['N29 gap',b=>b.detail.history.events.splice(2,1),'HISTORY'],
    ['N29 repeated',b=>b.detail.history.events[1].sourceSequence=1,'HISTORY'],
    ['N29 reverse',b=>b.detail.history.events.reverse(),'HISTORY'],
    ['N29 drift',b=>b.detail.history.binding.taskId='other','BINDING'],
    ['N29 impossible transition',b=>b.detail.history.events[3].state='reserved','SHAPE'],
    ['N30 domain',b=>{const v=b.detail.receipt.result.foremanEvidence.workerSeal;v.payload.historyHash=hash(b.detail.history);resign('SuccessSeal',v);},'HISTORY'],
    ['N31 count',b=>{const v=b.detail.receipt.result.foremanEvidence.workerSeal;v.payload.count--;resign('SuccessSeal',v);},'SEAL'],
    ['N32 no receipt',b=>delete b.detail.receipt,'DISPOSITION'],
    ['N35 altered core',b=>{const r=b.detail.receipt;r.result.foremanEvidence.resources.cpuMicros++;r.resultHash=hash(r.result);r.signature=mac(r);},'RESULT_BINDING'],
    ['N45.01 changed TAP and new MAC',b=>duration(b,false),'OBSERVATION'],
    ['N45.02 new witness with retained seal',b=>duration(b,true),'SEAL']
])test(id,t=>{
    const s=scenario(t);
    const b=structuredClone(records.positive.bundle);
    mutate(b);
    assert.throws(()=>review(stored(s),b),{code});
});
for(const [name,change,expected] of [
    ['nonzero tokens',o=>o.tokens++,'POLICY_VIOLATION'],
    ['unknown cost',o=>o.paidCostMicrousd=null,'POLICY_VIOLATION'],
    ['lost isolation',o=>o.isolation.networkDenied=false,'POLICY_VIOLATION'],
    ['RAM exceeded',o=>o.resources.peakRamBytes=1073741825,'POLICY_VIOLATION'],
    ['duration mismatch',o=>o.resources.elapsedMs++,'POLICY_VIOLATION'],
    ['changed input',o=>o.input='changed','POLICY_VIOLATION'],
    ['scope write',o=>o.after='changed','POLICY_VIOLATION'],
    ['missing exit',o=>o.exitCode=null,'CHECK_FAILED'],
    ['signal',o=>o.signal='SIGTERM','CHECK_FAILED'],
    ['stderr',o=>o.stderr='warning','CHECK_FAILED'],
    ['truncated',o=>o.stdoutTruncated=true,'CHECK_FAILED'],
    ['extra plan',o=>o.stdout+='1..1\n','CHECK_FAILED'],
    ['overflow',o=>o.stdout='x'.repeat(40001),'CHECK_FAILED'],
    ['late stop',o=>o.stoppedMs=o.exitedMs+3001,'STOP_UNPROVEN']
])test('no receipt on '+name,t=>{
    const s=scenario(t);
    change(s.o);
    const {bundle}=s.store.publish(s.mode,s.o);
    assert.equal(bundle.detail.failureSeal.payload.reason,expected);
    assert.equal(bundle.detail.receipt,undefined);
});
test('no publication at cutoff',t=>{
    const s=scenario(t);
    s.o.exitedMs=T+28000;s.o.stoppedMs=T+28900;
    assert.throws(()=>s.store.publish(s.mode,s.o),{code:'CUTOFF'});
});
test('adverse hash must resolve to exact retained observation',t=>{
    const s=scenario(t,'failed');
    const b=structuredClone(records.failed.bundle);
    b.retainedObservation=null;
    assert.throws(()=>review(stored(s),b),{code:'OBSERVATION'});
});
test('N33 retained test head detects rollback of the entire primary journal',t=>{
    const s=scenario(t);
    const initial=JSON.stringify(stored(s));
    s.store.publish(s.mode,s.o);
    s.j.db.exec('DELETE FROM w3_head; DELETE FROM w3_objects; DELETE FROM w3_visible; DELETE FROM w3_intent; DELETE FROM w2_events WHERE position>3');
    s.j.db.prepare('UPDATE w2_inbox SET data=?').run(initial);
    const next=s.reopen();
    assert.throws(()=>next.reopen(),{code:'ROLLBACK'});
    assert.throws(()=>next.publish('prefix'),{code:'PUBLICATION_UNKNOWN'});
});
test('N52.01 terminal failure cannot become a partial seal',t=>{
    const s=scenario(t,'failed');
    const b=structuredClone(records.failed.bundle);
    const f=b.detail.failureSeal;
    Object.assign(f.payload,{terminalStatus:null,disposition:'outcome_unknown',reason:'RESTART_UNKNOWN'});
    resign('FailureSeal',f);
    assert.throws(()=>review(stored(s),b),{code:'DISPOSITION'});
});
test('later proof rejects an untrusted continuity origin',t=>{
    const s=scenario(t,'prefix');
    const saved=s.store.publish('prefix');
    const proof=simulateStopProof(saved.bundle);
    s.observer.originId='discontinuous';
    assert.throws(()=>s.store.releaseAfterStop(proof),{code:'CLOCK'});
    assert.equal(count(s.j,'w2_slot'),1);
});
for(const [field,value,code] of [
    ['termId','other','AUTHORITY_LOST'],['authority',false,'AUTHORITY_LOST'],['errorMs',1001,'CLOCK'],
    ['R',3999,'RESERVE'],['publicationMs',T+5501,'RESERVE'],['publicationMs',T+29000,'CUTOFF']
])test('recheck at seal and publication '+field+' '+code,t=>{
    const s=scenario(t);
    s.observer[field]=value;
    assert.throws(()=>s.store.publish(s.mode,s.o),{code});
    assert.equal(count(s.j,'w3_visible'),0);
});
for(const name of ['policy','interrupted'])test('N52 contradictory signed measurements '+name,t=>{
    const s=scenario(t,name);
    const b=structuredClone(records[name].bundle);
    const {witness,failureSeal}=b.detail;
    if(name==='policy')witness.payload.providerCalls=0;
    else Object.assign(witness.payload,{stoppedMs:T+1500,remainingDescendants:0});
    resign('Witness',witness);
    failureSeal.payload.witnessHash=hash(witness);
    resign('FailureSeal',failureSeal);
    assert.throws(()=>review(stored(s),b),{code:name==='policy'?'MEASUREMENT':'STOP_UNPROVEN'});
});
