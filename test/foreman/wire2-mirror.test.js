import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {wire} from './wire2/codec.js';
import {T,temporary} from './wire2/step2-data.js';
import {example,published} from './wire2/step4-data.js';
import {scenario,packet5} from './wire2/step5-data.js';
import {recoveryLookup} from './wire2/mirror.js';

function fixture(t,reject=false){
    const f=scenario(reject);
    t.after(f.close);
    return f;
}
test('regenerate S5 bytes',()=>{
    assert.deepEqual(wire(packet5()),readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_WIRE_2_STEP_5.json',import.meta.url)));
});
test('N39.01 first delivery after expiry',t=>{
    const f=fixture(t);
    f.reopen();
    const reply=f.deliver(31000);
    assert.equal(reply.status,'REPLAY');
    assert.equal(JSON.parse(reply.bytes).payload.mirroredMs,T+31000);
    assert.equal(f.counts().events,7);
});
test('N39.02 lost acknowledgement',t=>{
    const f=fixture(t);
    assert.deepEqual(f.deliver(2600,'lostReply'),{status:'LOST_REPLY'});
    const bytes=f.db.prepare('SELECT ack FROM w5_mirror').get().ack;
    const counts=f.counts();
    f.reopen();
    assert.deepEqual(f.deliver(31000),{status:'REPLAY',bytes});
    assert.deepEqual(f.counts(),counts);
});
for(const [id,field] of [['N40.01','decisionEnvelope'],['N49.04','commitProofEnvelope']]){
    for(const state of ['none','pending','complete'])test(id+' '+state,t=>{
        const f=fixture(t);
        const other=fixture(t,true);
        const changed=structuredClone(f.x.delivery);
        if(field==='decisionEnvelope')Object.assign(changed,other.x.delivery);
        else changed.commitProofEnvelope=other.x.delivery.commitProofEnvelope;
        const original=state==='none'?null:f.deliver(2600,state==='pending'?'beforeSign':undefined);
        f.reopen();
        const before=f.counts();
        for(let i=0;i<2;i++)assert.deepEqual(f.deliver(31000,undefined,changed),{status:'CONFLICT'});
        assert.deepEqual(f.counts(),{...before,conflicts:1});
        if(original)assert.deepEqual(f.deliver(31000).bytes,original.bytes);
    });
}
test('N49.04 newly signed commit for the identical decision is quarantined',t=>{
    const f=fixture(t),s=published();
    t.after(()=>s.tmp.close());
    const alternate=example(s.store,{commit:{durableByMs:T+2351}});
    assert.deepEqual(alternate.delivery.decisionEnvelope,f.x.delivery.decisionEnvelope);
    const {bytes}=f.deliver();
    f.reopen();
    assert.deepEqual(f.deliver(31000,undefined,alternate.delivery),{status:'CONFLICT'});
    assert.deepEqual(f.deliver(31000).bytes,bytes);
    assert.equal(f.counts().conflicts,1);
});
test('N40.02 substituted acknowledgement cannot be returned',t=>{
    const f=fixture(t),other=fixture(t,true);
    f.deliver(2600,'beforeSign');
    const {bytes}=other.deliver();
    f.db.prepare('UPDATE w5_mirror SET ack=?').run(bytes);
    assert.deepEqual(f.deliver(31000),{status:'CONFLICT'});
    assert.equal(f.ctx.calls,0);
});
test('N40.01 retained mirror survives substitution of both peer record and delivery',t=>{
    const f=fixture(t),other=fixture(t,true);
    const {bytes}=f.deliver();
    const original=f.ctx.original;
    f.ctx.original=other.ctx.original;
    f.reopen();
    assert.deepEqual(f.deliver(31000,undefined,other.x.delivery),{status:'CONFLICT'});
    f.ctx.original=original;
    assert.deepEqual(f.deliver(31000).bytes,bytes);
});
test('N40.02 wrong signed hash leaves the original acknowledgement pending',t=>{
    const f=fixture(t);
    const sign=f.ctx.sign.bind(f.ctx);
    f.ctx.sign=(id,payload)=>sign(id,{...payload,commitProofHash:'0'.repeat(64)});
    assert.throws(()=>f.deliver(),{code:'CONFLICT'});
    f.reopen();
    assert.deepEqual(f.deliver(31000),{status:'ACK_PENDING'});
    assert.equal(f.counts().acknowledgements,0);
    assert.equal(f.ctx.calls,1);
});
for(const [id,change,expected] of [
    ['N41.01',()=>{},'LOOKUP_ONLY'],['N41.02',q=>q.leaseEpoch++,'CONFLICT'],
    ['N41.03',(_,a)=>a.query='credential','PEER'],['N41.04',(_,a)=>a.worker='other','PEER']
])test(id,t=>{
    const f=fixture(t),tmp=temporary();
    t.after(()=>tmp.close());
    const j=tmp.reopen(),b=f.x.delivery.binding,q=structuredClone(b),a={...f.ctx.auth,purpose:'lookup'};
    change(q,a);
    const read=()=>recoveryLookup(j,b,q,a,T+31000);
    if(expected==='PEER')assert.throws(read,{code:expected});
    else assert.equal(read(),expected);
    assert.equal(j.db.prepare('SELECT count(*) n FROM w2_inbox').get().n,0);
});
for(const id of ['N44.01','N44.02'])test(id,t=>{
    const f=fixture(t,true);
    const first=f.deliver();
    if(id==='N44.02')f.reopen();
    assert.equal(first.status,'REJECTED');
    assert.deepEqual(f.deliver(31000),first);
    assert.equal(f.ctx.calls,1);
});
for(const fault of ['beforeSign','afterSign','abortAck'])test('N49.01 '+fault,t=>{
    const f=fixture(t);
    if(fault==='abortAck')assert.throws(()=>f.deliver(2600,fault),/abort/);
    else assert.equal(f.deliver(2600,fault).status,'ACK_PENDING');
    f.reopen();
    assert.deepEqual(f.deliver(31000),{status:'ACK_PENDING'});
    assert.deepEqual(f.counts(),{events:7,mirrors:1,acknowledgements:0,signatures:fault==='beforeSign'?0:1,conflicts:0});
});
test('N49.02 missing bytes after rotation',t=>{
    const f=fixture(t);
    f.deliver();
    f.db.exec('UPDATE w5_mirror SET ack=NULL');
    f.reopen();
    f.ctx.active='new';
    assert.deepEqual(f.deliver(31000),{status:'ACK_PENDING'});
    assert.equal(f.ctx.calls,1);
});
test('N49.03 retained bytes after rotation and historical key expiry',t=>{
    const f=fixture(t);
    const {bytes}=f.deliver();
    f.reopen();
    f.ctx.active='new';
    assert.deepEqual(f.deliver(41000),{bytes,status:'REPLAY'});
    assert.equal(f.ctx.calls,1);
});
test('rollback before signing intent',t=>{
    const f=fixture(t);
    assert.throws(()=>f.deliver(2600,'abortInsert'),/abort/);
    assert.equal(f.counts().mirrors,0);
    assert.equal(f.ctx.calls,0);
});
for(const [name,change,code] of [
    ['expired',f=>f.ctx.auth.until=T+31000,'PEER'],
    ['wrong purpose',f=>f.ctx.auth.purpose='execute','PEER'],
    ['query',f=>f.ctx.auth.query='credential','PEER'],
    ['changed pair',f=>f.ctx.auth.pair='other','PEER'],
    ['wrong worker',f=>f.ctx.auth.worker='other','PEER'],
    ['grant',f=>f.ctx.auth.executionGrant='present','PEER'],
    ['no proof',f=>f.x.reply.rows=[],'PROOF_MISSING'],
    ['revoked history',f=>f.pin.revoked=true,'PIN'],
    ['worker purpose',f=>f.pin.purpose='general','PIN'],
    ['lost mirror',f=>f.db.exec('DELETE FROM w5_mirror'),'ROLLBACK'],
    ['mutated intent',f=>f.db.exec("UPDATE w5_mirror SET intent=x'00'"),'ROLLBACK']
])test('withhold replay '+name,t=>{
    const f=fixture(t);
    f.deliver();
    f.reopen();
    change(f);
    assert.throws(()=>f.deliver(31000),{code});
    assert.equal(f.ctx.calls,1);
});
test('expiry between insertion and reply',t=>{
    const f=fixture(t);
    f.ctx.auth.until=T+2700;
    assert.throws(()=>f.deliver(),{code:'PEER'});
    assert.equal(f.counts().acknowledgements,1);
});
test('missing historical trust never re-signs',t=>{
    const f=fixture(t);
    f.deliver();
    f.ctx.history.clear();
    assert.deepEqual(f.deliver(31000),{status:'ACK_PENDING'});
    assert.equal(f.ctx.calls,1);
});
