import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {T} from './wire2/step2-data.js';
import {setup} from './wire2/step3-data.js';
import {wire} from './wire2/codec.js';
import {inspectDelivery} from './wire2/reliance.js';
import {published,example,run,cases,packet} from './wire2/step4-data.js';

function fixture(t){
    const s=published();
    t.after(()=>s.tmp.close());
    return s;
}
test('S4 canonical checkpoint from two independent disposable stores',()=>{
    assert.deepEqual(wire(packet()),readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_WIRE_2_STEP_4_R2.json',import.meta.url)));
});
for(const verdict of ['accepted','rejected'])test('signed substituted verifier and matching pin refused before lookup '+verdict,t=>{
    const s=fixture(t);
    const old=JSON.parse(readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_WIRE_2_STEP_4.json',import.meta.url))).records[verdict];
    const x=example(s.store,{reject:verdict==='rejected',decision:{verifierId:'test-only.soma'}});
    x.trust.verifierId='test-only.soma';
    for(const field of ['trust','delivery','persistence','reply'])assert.deepEqual(x[field],old[field]);
    x.reader.lookup=()=>assert.fail('unauthorized lookup');
    assert.throws(()=>run(s.reopen(),x),{code:'VERIFIER'});
});
for(const field of ['request','grant'])test('retained '+field+' verifier changed',t=>{
    const s=fixture(t),x=example(s.store);
    const db=s.store.db;
    const row=JSON.parse(db.prepare('SELECT data FROM w2_inbox').get().data);
    (field==='request'?row.request.foreman:row.grant.payload).expectedVerifierId='test-only.soma';
    db.prepare('UPDATE w2_inbox SET data=?').run(JSON.stringify(row));
    assert.throws(()=>run(s.store,x),{code:'BINDING'});
});
for(const [id,options,expected,reply,change] of cases)test(id,t=>{
    const s=fixture(t), x=example(s.store,options);
    Object.assign(x.reply,reply);
    change?.(x);
    if(expected==='REPLAY')assert.equal(run(s.store,x).status,expected);
    else assert.throws(()=>run(s.store,x),{code:expected});
});
for(const [id,change,code] of [
    ['N38.03',x=>x.trust.executionGrant='present','PEER'],
    ['independent verifier pin',x=>x.trust.verifierId='other','VERIFIER'],
    ['independent build pin',x=>x.trust.verifierBuild='other','BINDING'],
    ['expired permission',x=>x.trust.readUntilMs=T+31000,'PEER'],
    ['pair',x=>x.reply.pair='wrong','PEER'],
    ['cached',x=>x.reply.cache='public','PEER'],
    ['stale',x=>x.reply.at=T+2500,'PEER'],
    ['no authentication',x=>x.reply.authenticated=false,'PEER'],
    ['unavailable',x=>x.reader.lookup=()=>null,'PEER'],
    ['duplicate',x=>x.reply.rows=Array(2).fill(wire(x.persistence)),'PROOF_MISSING'],
    ['lost protected head',x=>delete x.reader.protectedHead,'PROOF_MISSING'],
    ['changed entry',x=>x.reply.entry.persistenceHash='0'.repeat(64),'ROLLBACK'],
    ['moved entry',x=>x.reply.entry.sequence++,'ROLLBACK'],
    ['substitution',x=>x.reply.transaction.decisionEnvelopeHash='0'.repeat(64),'CONFLICT'],
    ['revoked',x=>x.trust.pins.Decision.revoked=true,'PIN'],
    ['untrusted history',x=>x.trust.pins.Persistence.historical=false,'PIN'],
    ['wrong purpose',x=>x.trust.pins.Commit=x.trust.pins.Decision,'PIN'],
    ['outside historical interval',x=>x.trust.pins.Commit.until=T+2300,'PIN'],
    ['tamper verdict',x=>x.delivery.decisionEnvelope.payload.sourceSequence++,'SIGNATURE'],
    ['tamper commit',x=>x.delivery.commitProofEnvelope.payload.durableByMs++,'SIGNATURE'],
    ['tamper proof',x=>x.persistence.payload.durableUpperMs++,'SIGNATURE'],
    ['supplied URL',x=>x.delivery.url='unused','SHAPE']
])test(id,t=>{
    const s=fixture(t),x=example(s.store);
    change(x);
    assert.throws(()=>run(s.store,x),{code});
});
test('freshly signed replacement at retained position across restart',t=>{
    const s=fixture(t),x=example(s.store);
    const first=run(s.store,x);
    const store=s.reopen();
    const replacement=example(store,{proof:{durableUpperMs:T+2451}});
    assert.throws(()=>run(store,replacement),{code:'ROLLBACK'});
    assert.deepEqual(run(store,x),first);
});
test('N38.01 absent verdict after expiry',t=>{
    const s=fixture(t),x=example(s.store);
    assert.throws(()=>inspectDelivery(s.store,null,x.trust,x.reader,T+31000),{code:'EXPIRED'});
});
test('no verdict reliance without receipt',t=>{
    const s=setup('failed');
    t.after(()=>s.tmp.close());
    s.store.publish(s.mode,s.o);
    assert.throws(()=>inspectDelivery(s.store,null,{},null,T+31000),{code:'NO_RECEIPT'});
});
test('N39.01 original proof recovered, nonregression survives restart',t=>{
    const s=fixture(t),x=example(s.store);
    x.reply.rows=[];
    assert.throws(()=>run(s.store,x,2500),{code:'PROOF_MISSING'});
    delete x.reply.rows;
    x.reply.head=10;
    const recovered=run(s.reopen(),x);
    assert.equal(recovered.status,'REPLAY');
    const store=s.reopen();
    x.reply.head=9;
    assert.throws(()=>run(store,x),{code:'ROLLBACK'});
    x.reader.protectedHead=8;
    assert.throws(()=>run(store,x),{code:'ROLLBACK'});
    x.reply.head=11;
    assert.deepEqual(run(store,x),recovered);
    assert.equal(store.reopen().position,7);
});
