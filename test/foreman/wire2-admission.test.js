import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {extensionHash} from '../../core/foreman/wire2/pin.js';
import {hash} from '../../core/foreman/contract.js';
import {sample,temporary,T,signed} from './wire2/step2-data.js';
import {packet,arithmetic,windows} from './wire2/step2-packet.js';
import {windowCheck,authenticate} from './wire2/admission.js';
import {wire} from './wire2/codec.js';
import {manifest} from './wire2/schema.js';

function fixture(t){
    const tmp=temporary();
    t.after(()=>tmp.close());
    return {tmp,h:tmp.reopen()};
}
const count=(h,table)=>h.db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n;
const peerStep2=JSON.parse(readFileSync(new URL('./wire2/step2.a.json',import.meta.url)));
const take=(h,s)=>{h.receive(s.x,s.receive);return h.claim(s.x,s.claim);};
function change(s,stage,i,edit){
    const m=structuredClone(s.x[stage][i].payload);
    edit(m);
    s.x[stage][i]=signed('Measurement',m);
}
test('Step 2 exact packet and joint pin',()=>{
    assert.equal(extensionHash,hash(manifest));
    const p=packet();
    assert.equal(hash(peerStep2),'dfb6b979e63bee2d81f6cea65210a444472ad794dcbf5055683b461592484664');
    assert.deepEqual(p.timeline,peerStep2.worker);
    assert.deepEqual(p.windows,peerStep2.windows);
    assert.equal(hash(p),peerStep2.peerHash);
    assert.deepEqual(wire(p),readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_WIRE_2_STEP_2.json',import.meta.url)));
    assert.deepEqual(p.claims.map(c=>c.reason),['RESERVED','RESERVED','OFFER','OFFER','OFFER']);
    assert.equal(p.timeline.afterRestart.reason,'LAUNCH_UNKNOWN');
    assert.equal(p.timeline.marker.executionAllowed,false);
    assert.equal(p.timeline.marker.dispatchAllowed,false);
});
const reasons=['ARITHMETIC_ONLY','ARITHMETIC_ONLY','WINDOW','WINDOW','WINDOW','WINDOW',
    'ARITHMETIC_ONLY','CLOCK','RESERVE','RESERVE','ARITHMETIC_ONLY','WINDOW'];
for(const [i,w] of windows.entries())test('N09–11/N51 window '+JSON.stringify(w),()=>{
    assert.equal(arithmetic(w).reason,reasons[i]);
});
for(const [key,ms] of [['authority',26000],['deadline',27000],['worker',28000]])test('earlier '+key+' caps C',()=>{
    const inputs={term:30000,authority:30000,worker:60000,deadline:60000,firstReceipt:50,U:1000,R:4000,start:100};
    assert.equal(windowCheck({...inputs,[key]:ms}),ms-1000);
});
test('local timeout starts at first authenticated receipt',()=>{
    assert.equal(windowCheck({term:90000,authority:90000,worker:90000,deadline:90000,firstReceipt:50,U:1000,R:4000,start:100}),59050);
});
for(const [label,edit,code] of [
    ['peer',s=>s.receive.authenticated=false,'PEER'],
    ['N01 operator',s=>s.receive.operator='other','AUTHORIZATION'],
    ['N02 wire',s=>s.x.request.foreman.schemaVersion=1,'NEGOTIATION'],
    ['N03 manifest',s=>s.x.request.foreman.extensionHash='0'.repeat(64),'BINDING'],
    ['N03 term',s=>s.x.term=signed('Term',{...s.x.term.payload,termId:'other'}),'BINDING'],
    ['N03 offer',s=>s.x.offer=signed('Offer',{...s.x.offer.payload,offerId:'other'}),'BINDING'],
    ['N03 policy',s=>s.x.request.foreman.policy.inferenceAllowed=true,'BINDING'],
    ['N03 feature order',s=>s.x.request.foreman.requiredFeatures.reverse(),'BINDING'],
    ['N03 goal',s=>s.x.request.foreman.somaGoalId='different','BINDING'],
    ['N03 digest',s=>s.x.request.foreman.requestHash='a'.repeat(64),'BINDING'],
    ['N06 revoked',s=>s.receive.pins.Term.revoked=true,'TRUST'],
    ['N06 expiry equality',s=>s.receive.pins.Grant.until=T+50,'TRUST'],
    ['N08 epoch',s=>s.receive.epoch++,'TERM'],
    ['N08 discontinuity',s=>s.receive.continuous=false,'TERM'],
    ['N08 renewal',s=>s.x.grant.payload.grantSequence=2,'TERM'],
    ['N08 overlong term',s=>s.x.grant=signed('Grant',{...s.x.grant.payload,authorityExpiresAt:new Date(T+30001).toISOString()}),'TERM'],
    ['N08 replacement lease',s=>s.x.request.leaseMs=60001,'TERM'],
    ['nonreview mode',s=>s.receive.mode='live','PEER']
])test('inbox refuses '+label,t=>{
    const {h}=fixture(t),s=sample();
    edit(s);
    assert.throws(()=>h.receive(s.x,s.receive),{code});
    assert.equal(count(h,'w2_inbox'),0);
});
test('historical v1 deadline cannot be admitted',()=>{
    const s=sample({deadline:Date.UTC(2026,0,1,0,1)-T});
    assert.throws(()=>authenticate(s.x,s.receive),{code:'RESERVED'});
});
for(const [label,edit,reason] of [
    ['stale registration',s=>s.claim.registration.observedMs-=2001,'NEGOTIATION'],
    ['missing verify',s=>s.claim.live.verify=false,'NEGOTIATION'],
    ['duplicate feature',s=>s.claim.live.features[0]=s.claim.live.features[1],'NEGOTIATION'],
    ['unknown feature',s=>s.claim.live.features[0]='extra','NEGOTIATION'],
    ['N09 combined error 1001',s=>change(s,'claim',0,m=>m.clock.driftMs++),'CLOCK'],
    ['N09 stale clock',s=>change(s,'claim',0,m=>{m.clock.ageMs=5001;m.clock.sampledMs-=5001;}),'CLOCK'],
    ['N09 new origin',s=>change(s,'claim',0,m=>m.clock.originId='reset'),'CLOCK'],
    ['N09 mapped discontinuity',s=>change(s,'claim',1,m=>m.clock.monotonicMs++),'CLOCK'],
    ['N11 guessed R',s=>s.claim.reserveApproved=false,'RESERVE'],
    ['N13 replacement offer',s=>s.claim.reservedOffer='another','OFFER'],
    ['N13 false physical refresh',s=>s.claim.physicalMs--,'OFFER'],
    ['N14 CPU',s=>change(s,'claim',0,m=>m.capacity.availableCpuBasisPoints=1999),'CAPACITY'],
    ['N14 disk',s=>change(s,'claim',0,m=>m.capacity.diskHeadroomBytes=268435455),'CAPACITY'],
    ['N14 RAM',s=>change(s,'claim',0,m=>m.capacity.availableRamBytes=536870911),'CAPACITY'],
    ['unsigned alteration',s=>s.x.claim[0].payload.clock.errorMs--,'SIGNATURE'],
    ['mismatched continuity',s=>change(s,'claim',0,m=>m.continuityHash='0'.repeat(64)),'BINDING'],
    ['changed receipt origin',s=>s.receive.first.originId='new','CLOCK'],
    ['wrong host signing purpose',s=>s.claim.pins.Measurementmachine_b=s.claim.pins['Measurementmax-prime'],'TRUST'],
    ['key invalid at original observation',s=>s.claim.pins.Measurementmachine_b.from=T+10,'TRUST'],
    ['no isolation',s=>s.claim.isolationProved=false,'FENCED']
])test('claim blocks '+label,t=>{
    const {h}=fixture(t),s=sample();
    edit(s);
    if(label==='changed receipt origin')assert.throws(()=>take(h,s),{code:reason});
    else assert.equal(take(h,s).reason,reason);
    assert.equal(count(h,'w2_slot'),0);
    assert.equal(count(h,'w2_events'),0);
});
for(const [label,edit,reason] of [
    ['N51 drift',s=>change(s,'launch',1,m=>m.clock.errorMs++),'CLOCK'],
    ['N51 double charge',s=>s.launch.slotCharges=2,'CAPACITY'],
    ['N51 false freshness',s=>s.launch.physicalMs--,'OFFER'],
    ['N51 term loss',s=>s.launch.activeTerm='lost','TERM'],
    ['smaller U cannot move C',s=>{s.launch.U=500;s.launch.approvedU=500;},'CLOCK'],
    ['cancellation',s=>s.launch.cancelled=true,'FENCED'],
    ['disconnect',s=>s.launch.connected=false,'FENCED'],
    ['role loss',s=>s.launch.authenticated=false,'PEER'],
    ['capacity loss',s=>change(s,'launch',0,m=>m.capacity.availableRamBytes=1),'CAPACITY'],
    ['invalid signed launch ownership flag',s=>change(s,'launch',0,m=>m.slotOwned=false),'SHAPE']
])test('marker refuses '+label,t=>{
    const {h,tmp}=fixture(t),s=sample();
    assert.equal(take(h,s).reason,'RESERVED');
    edit(s);
    assert.equal(h.mark(s.x,s.launch).reason,reason);
    assert.equal(count(h,'w2_marker'),0);
    assert.equal(count(h,'w2_slot'),1);
    const next=tmp.reopen();
    const good=sample();
    assert.throws(()=>next.mark(good.x,good.launch),{code:'FENCED'});
});
test('lost local slot blocks an otherwise valid signed launch',t=>{
    const {h}=fixture(t),s=sample();
    take(h,s);
    h.db.exec('DELETE FROM w2_slot');
    assert.equal(h.mark(s.x,s.launch).reason,'CAPACITY');
    assert.equal(count(h,'w2_marker'),0);
});
test('N15.02 owned slot passes with zero unreserved slots',t=>{
    const {h}=fixture(t),s=sample();
    take(h,s);
    assert.equal(s.x.launch[0].payload.capacity.freeSlots,0);
    assert.equal(h.mark(s.x,s.launch).reason,'MARKED_ONLY');
    assert.equal(count(h,'w2_slot'),1);
});
test('N18.01 N19.02 lost reply and lookup preserve timing and identity',t=>{
    const {h}=fixture(t),s=sample();
    const result=take(h,s);
    const lookup=h.lookup(s.x.request.idempotencyKey);
    assert.equal(lookup.reason,'LOOKUP_ONLY');
    const dup=h.receive(s.x,{...s.receive,now:T+1500});
    assert.equal(dup.reason,'DUPLICATE');
    for(const k of ['taskId','firstReceiptMs','cutoffMs'])assert.equal(dup[k],result[k]);
    assert.equal(count(h,'w2_events'),1);
    assert.equal(h.lookup('missing').reason,'UNKNOWN');
    assert.equal(count(h,'w2_inbox'),1);
});
test('N18.02 conflicting valid grant fences original without overwrite',t=>{
    const {h}=fixture(t),s=sample(),r=sample({name:'rival',key:'one'});
    const old=take(h,s);
    assert.equal(h.receive(r.x,r.receive).reason,'CONFLICT');
    assert.equal(h.lookup(s.x.request.idempotencyKey).taskId,old.taskId);
    assert.throws(()=>h.mark(s.x,s.launch),{code:'FENCED'});
    assert.equal(count(h,'w2_conflicts'),1);
});
test('N19.01 interrupted claim rolls back slot, event and identity allocation',t=>{
    const {h,tmp}=fixture(t),s=sample();
    h.receive(s.x,s.receive);
    h.db.exec("CREATE TEMP TRIGGER stop BEFORE UPDATE ON w2_inbox BEGIN SELECT RAISE(ABORT,'interrupt'); END");
    assert.throws(()=>h.claim(s.x,s.claim),/interrupt/);
    const j=tmp.reopen();
    j.restart();
    const result=j.lookup(s.x.request.idempotencyKey);
    assert.equal(result.firstReceiptMs,T+50);
    assert.equal(result.taskId,null);
    assert.equal(count(j,'w2_events'),0);
    assert.equal(count(j,'w2_slot'),0);
    assert.equal(j.claim(s.x,s.claim).reason,'FENCED');
});
test('N20.01 crash after marker never permits a second creation',t=>{
    const {h,tmp}=fixture(t),s=sample();
    const r=take(h,s);
    h.mark(s.x,s.launch);
    const next=tmp.reopen();
    next.restart();
    assert.equal(next.lookup(s.x.request.idempotencyKey).reason,'LAUNCH_UNKNOWN');
    assert.throws(()=>next.mark(s.x,s.launch),{code:'FENCED'});
    assert.equal(count(next,'w2_marker'),1);
    assert.equal(count(next,'w2_slot'),1);
    assert.deepEqual(next.events(r.taskId).map(e=>e.state),['reserved','preflight','launch_marked']);
});
for(const identical of [false,true])test('N15.01 SQLite contention, identical='+identical,async t=>{
    const {tmp,h}=fixture(t),s=sample(),other=identical?s:sample({name:'rival'});
    h.receive(s.x,s.receive);
    if(!identical)h.receive(other.x,other.receive);
    const barrier=new SharedArrayBuffer(4);
    const workers=[s,other].map(scenario=>new Worker(new URL('./wire2/race.js',import.meta.url),
        {workerData:{scenario,barrier,dbPath:tmp.dbPath}}));
    const exits=workers.map(w=>once(w,'exit'));
    await Promise.all(workers.map(w=>once(w,'message')));
    const result=Promise.all(workers.map(w=>once(w,'message')));
    Atomics.store(new Int32Array(barrier),0,1);
    Atomics.notify(new Int32Array(barrier),0);
    const responses=(await result).flat();
    await Promise.all(exits);
    const peer=peerStep2.races[identical?'identical':'lastSlot'];
    assert.deepEqual(responses.map(x=>x.reason).sort(),peer.outcomes);
    assert.equal(count(h,'w2_slot'),peer.counts.slot);
    assert.equal(count(h,'w2_events'),peer.counts.events);
    assert.deepEqual(responses.map(x=>x.reason).sort(),[identical?'DUPLICATE':'CAPACITY','RESERVED']);
    if(identical)assert.equal(responses[0].taskId,responses[1].taskId);
    assert.equal(count(h,'w2_events'),1);
    assert.equal(count(h,'w2_slot'),1);
});
