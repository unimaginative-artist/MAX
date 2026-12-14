import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';
import {createServer} from 'node:http';
import {a,source,variants,observation,temporary,packet} from './phase5-data.js';
import {hash,sha,canonical} from '../../core/foreman/contract.js';
import {createClusterRoutes} from '../../server/clusterRoutes.js';
import {read} from './data.js';

const {binding,lookup}=read('foreman/recovery.v1.json');
const {taskId}=source.receipt;
function fixture(t){
    const tmp=temporary();
    t.after(()=>tmp.close());
    return tmp;
}
test('pinned A reference and independent checkpoint regeneration',()=>{
    assert.equal(sha(fs.readFileSync(new URL('./machine-a-phase5.json',import.meta.url))),
        '4ec9c582c69e057cdc7a9e90a2617caa15f6205ea4109cf5fce8cfdbe0009cd8');
    assert.equal(hash(a),'2a0dd1e90722af410e577c8434414ac2977f0de66e5bd7b55ab48b9e9a794764');
    assert.equal(hash(source),a.checkpointHash);
    assert.equal(hash(source.events),a.eventsHash);
    assert.equal(canonical(source.receipt),fs.readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_PHASE_4.receipt.json',import.meta.url),'utf8'));
    const result=packet();
    assert.deepEqual(result,read('FOREMAN_MACHINE_B_PHASE_5.json'));
    for(const name of variants){
        const x=result[name];
        for(const k of ['envelopeHash','decisionHash','projection','replay'])assert.deepEqual(x[k],a[name][k]);
        assert.equal(x.decisionsStored,a[name].decisionEvents);
        assert.equal(x.unchangedAfterReplay,true);
        assert.equal(x.beforeDecision.completions,0);
        assert.equal(x.eventCount,3);
        assert.equal(x.eventsHash,a.eventsHash);
    }
});
for(const name of variants){
    test(name+' survives disconnected worker restart and repeated delivery',t=>{
        const tmp=fixture(t),o=observation(name);
        assert.equal(tmp.reopen().stage(o),'stored');
        const pending=tmp.reopen();
        assert.equal(pending.stage(o),'duplicate');
        assert.equal(pending.recover().projection.acceptance,'pending');
        assert.equal(pending.reply(binding).body.workerStatus,'completed');
        assert.equal(pending.reconcile(o),'stored');
        const reopened=tmp.reopen();
        for(let i=0;i<5;i++)assert.equal(reopened.reconcile(o),'duplicate');
        assert.equal(reopened.stage(o),'duplicate');
        assert.deepEqual(tmp.reopen().recover(),{...o,projection:a[name].projection});
    });
    for(const [field,value] of Object.entries({leaseEpoch:2,taskId:'other',verifierId:'self',
        receiptHash:'0'.repeat(64),evidenceHash:'1'.repeat(64),sourceSequence:4,requestHash:'2'.repeat(64)}))
        test(name+' rejects altered '+field,t=>{
            const h=fixture(t).reopen(),o=observation(name);
            o.envelope.decision[field]=value;
            assert.throws(()=>h.reconcile(o),{code:'SIGNATURE'});
            assert.equal(h.recover(),null);
        });
    test(name+' refuses signature corruption',t=>{
        const h=fixture(t).reopen(),o=observation(name);
        o.envelope.signature='A'.repeat(86);
        assert.throws(()=>h.reconcile(o),{code:'SIGNATURE'});
    });
    test(name+' interrupted decision update leaves pending history',t=>{
        const tmp=fixture(t),h=tmp.reopen(),o=observation(name);
        h.stage(o);
        h.records.db.exec("CREATE TEMP TRIGGER interrupt BEFORE UPDATE ON foreman_execution BEGIN SELECT RAISE(ABORT,'interrupt'); END");
        assert.throws(()=>h.reconcile(o),/interrupt/);
        const next=tmp.reopen();
        assert.equal(next.recover().projection.completions,0);
        assert.equal(next.reconcile(o),'stored');
        assert.deepEqual(next.recover().projection,a[name].projection);
    });
}
for(const [reason,change] of [
    ['missing',o=>o.events.splice(1,1)],['out of order',o=>o.events.reverse()],
    ['duplicate',o=>o.events.push(o.events[2])],['changed observation',o=>o.events[0].at++],
    ['stale epoch',o=>o.events[1].leaseEpoch++],['changed MAC',o=>o.receipt.signature='invalid'],
    ['unbound counter',o=>o.receipt.result.foremanEvidence.providerCalls++],
    ['unknown field',o=>o.receipt.privateContext='forbidden']
])test('reconcile after '+reason,t=>{
    const tmp=fixture(t),o=observation('positive');
    change(o);
    assert.throws(()=>tmp.reopen().reconcile(o),{code:/MAC|counter|field/.test(reason)?'ORIGINAL':'RECONCILE'});
    const h=tmp.reopen();
    assert.equal(h.recover(),null);
    assert.equal(h.reconcile(observation('positive')),'stored');
});
test('interrupted source batch rolls back every event and identity',t=>{
    const tmp=fixture(t),h=tmp.reopen(),o=observation('positive');
    h.records.db.exec("CREATE TEMP TRIGGER interrupt BEFORE INSERT ON foreman_events WHEN NEW.seq=3 BEGIN SELECT RAISE(ABORT,'interrupt'); END");
    assert.throws(()=>h.stage(o),/interrupt/);
    const next=tmp.reopen();
    assert.equal(next.recover(),null);
    assert.deepEqual(next.records.events(taskId),[]);
    assert.equal(next.stage(o),'stored');
});
test('valid signature with wrong evidence cannot decide a pending attempt',t=>{
    const h=fixture(t).reopen(),o=observation('positive');
    h.stage(o);
    assert.throws(()=>h.reconcile({...o,envelope:a.inferenceViolation.envelope}),{code:'DECISION_BINDING'});
    assert.equal(h.recover().projection.completions,0);
});
test('conflicting source receipt quarantines without importing another decision',t=>{
    const tmp=fixture(t),h=tmp.reopen(),o=observation('positive');
    h.reconcile(o);
    const old=h.records.read(taskId);
    assert.equal(h.stage(observation('inferenceViolation')),'quarantined');
    const next=tmp.reopen();
    assert.deepEqual(next.records.read(taskId),old);
    assert.throws(()=>next.reply(binding),{code:'QUARANTINED'});
    assert.throws(()=>next.reconcile(o),{code:'QUARANTINED'});
});
for(const sql of [
    'DELETE FROM foreman_events WHERE seq=2',
    'UPDATE foreman_events SET seq=4 WHERE seq=3',
    "UPDATE foreman_execution SET record=json_set(record,'$.decision.signature','tampered')",
    "UPDATE foreman_execution SET record=json_set(record,'$.receipt.result.code',1)",
    "UPDATE foreman_execution SET idem='other'"
])test('reopen fails closed '+sql,t=>{
    const tmp=fixture(t),h=tmp.reopen();
    h.reconcile(observation('positive'));
    h.records.db.exec(sql);
    const next=tmp.reopen();
    assert.throws(()=>next.recover());
    assert.throws(()=>next.detail(binding,taskId));
});
for(const enabled of [false,true])test('v2 isolated history read '+enabled,async t=>{
    const tmp=fixture(t);
    tmp.reopen().reconcile(observation('positive'));
    const records=tmp.reopen();
    let peer=null;
    const app=express();
    app.use('/api/swarm',createClusterRoutes({clusterRole:'worker',clusterTasks:{getTask:()=>({legacy:true})}},
        {clusterSecret:'review-only',foremanReview:enabled?{records,authenticateRead:()=>peer}:null}));
    const srv=createServer(app);
    await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise(resolve=>srv.close(resolve)));
    const get=(id=taskId,extra={})=>fetch('http://127.0.0.1:'+srv.address().port+'/api/swarm/tasks/'+id,
        {headers:{...lookup.headers,'X-Max-Cluster-Secret':'review-only',...extra}});
    assert.equal((await get()).status,enabled?403:404);
    if(!enabled)return;
    peer={nodeId:'max-prime',role:'coordinator',authenticated:true,readAllowed:true};
    assert.equal((await get('fm-other')).status,404);
    assert.equal((await get(taskId+'?q=1')).status,400);
    assert.equal((await get(taskId,{'X-Foreman-Authority':'expired'})).status,400);
    assert.equal((await get(taskId,{'X-Foreman-Lease-Epoch':'2'})).status,409);
    const lookupResult=await (await get('lookup')).json();
    assert.equal(lookupResult.taskId,taskId);
    const res=await get();
    assert.equal(res.headers.get('cache-control'),'no-store');
    const {task}=await res.json();
    assert.deepEqual(task.events,source.events);
    assert.deepEqual(task.receipt,source.receipt);
    assert.deepEqual(task.projection,a.positive.projection);
    assert.deepEqual(Object.keys(task).sort(),[...Object.keys(lookupResult),'events','receipt','projection','eventsHash','receiptHash'].sort());
    assert.equal(records.recover().projection.completions,1);
});