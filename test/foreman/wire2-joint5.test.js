import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hash,requireThat as check} from '../../core/foreman/contract.js';
import {T} from './wire2/step2-data.js';
import {setup} from './wire2/step3-data.js';
import {example,published} from './wire2/step4-data.js';
import {scenario} from './wire2/step5-data.js';
import {makeBundle,review} from './wire2/evidence.js';

const a=JSON.parse(readFileSync(new URL('./wire2/step5.a.json',import.meta.url)));
function fixture(t,reject=false){
    const f=scenario(reject);
    t.after(f.close);
    return f;
}
for(const fault of ['abortInsert','beforeSign','afterSign','abortAck','lostReply','missingBytes','missingPin']){
    test('A S5 '+fault,t=>{
        const f=fixture(t),expected=a.faults[fault];
        let status;
        if(fault.startsWith('abort')){
            assert.throws(()=>f.deliver(2600,fault),/simulated .*abort/);
            status=fault==='abortInsert'?'INSERT_ABORT':'ACK_ABORT';
        }else status=f.deliver(2600,fault).status;
        const before=f.counts();
        if(fault==='missingBytes')f.db.exec('UPDATE w5_mirror SET ack=NULL');
        if(fault==='missingPin')f.ctx.history.clear();
        f.reopen();
        const after=f.counts().mirrors?f.deliver(31000).status:'NO_MIRROR';
        assert.deepEqual({status,before,after,counts:f.counts()},expected);
    });
}
for(const phase of ['none','pending','acknowledged'])for(const kind of ['otherProof','otherDecision']){
    test('A S5 conflict '+phase+' '+kind,t=>{
        const f=fixture(t),alternate=published();
        t.after(()=>alternate.tmp.close());
        const change=kind==='otherProof'?{commit:{durableByMs:T+2360}}:{reject:true};
        const delivery=example(alternate.store,change).delivery;
        // Here pending refers to A not yet receiving B's existing durable bytes.
        if(phase!=='none')f.deliver(2600,phase==='pending'?'lostReply':undefined);
        const retained=()=>f.counts().mirrors?f.db.prepare('SELECT intent,ack FROM w5_mirror').get():null;
        const original=retained(),before=f.counts();
        const status=f.deliver(31000,undefined,delivery).status;
        f.reopen();
        const replayStatus=f.deliver(31000,undefined,delivery).status;
        const {view,...expected}=a.conflicts[phase][kind];
        assert.deepEqual({status,replayStatus,before,after:f.counts()},expected);
        assert.deepEqual(retained(),original);
    });
}

const count=(db,name)=>db.prepare('SELECT count(*) n FROM '+name).get().n;
test('N34.02 uncertain prefix persistence after simulated launch',t=>{
    const s=setup('interrupted');
    t.after(()=>s.tmp.close());
    const j=s.j,db=j.db;
    const events=j.events(s.task);
    const launched={sourceSequence:4,state:'launched',reason:'START_OBSERVED',utcMs:T+400,elapsedMs:300};
    assert.equal(events[0].utcMs,T+100);
    const insert=db.prepare('INSERT INTO w2_events VALUES(?,?,?)');
    const row=JSON.parse(db.prepare('SELECT data FROM w2_inbox').get().data);
    db.transaction(()=>{
        insert.run(s.task,4,JSON.stringify(launched));
        row.position=4;
        row.state='launched';
        db.prepare('UPDATE w2_inbox SET data=?').run(JSON.stringify(row));
    }).immediate();
    const proved=[...events,launched];
    const next={sourceSequence:5,state:'exited',reason:'EXIT_OBSERVED',utcMs:T+1400,elapsedMs:1300};
    // External supervisor cannot prove the next append. No stop or terminal timestamp is inferred.
    s.observer.prefixHash=hash(proved);
    assert.throws(()=>db.transaction(()=>{
        insert.run(s.task,5,JSON.stringify(next));
        s.observer.prefixHash=hash([...proved,next]);
        throw Error('simulated loss of append confirmation');
    }).immediate(),/loss of append/);
    // Persist the first diagnostic outside the uncertain append. Never invent an event.
    let diagnostic;
    try{s.store.publish(s.mode,s.o);}catch(error){diagnostic=error.code;}
    assert.equal(diagnostic,'STORAGE_ERROR');
    db.prepare('INSERT INTO w3_quarantine VALUES(?,?)').run(s.task,diagnostic);
    const store=s.reopen();
    assert.deepEqual(store.j.events(s.task),proved);
    assert.throws(()=>store.reopen(),{code:'STORAGE_ERROR'});
    assert.throws(()=>store.publish(s.mode,s.o),{code:'PUBLICATION_UNKNOWN'});
    assert.throws(()=>store.j.mark(s.scenario.x,s.scenario.launch),{code:'FENCED'});
    assert.equal(count(store.db,'w2_marker'),1);
    assert.equal(count(store.db,'w2_slot'),1);
    for(const table of ['w3_intent','w3_objects','w3_visible'])assert.equal(count(store.db,table),0);
    assert.equal(store.j.lookup(s.store.key).executionAllowed,false);
    assert.equal(store.j.lookup(s.store.key).dispatchAllowed,false);
});

test('N25.07 signed review copy crosses independently fixed synthetic runner ceiling',t=>{
    const s=setup();
    t.after(()=>s.tmp.close());
    const db=s.j.db;
    const bound={runnerManifestHash:s.scenario.x.request.foreman.runnerManifestHash,peakRamBytes:2097152};
    const saved=s.store.publish(s.mode,s.o);
    const row=JSON.parse(db.prepare('SELECT data FROM w2_inbox').get().data);
    const {history,witness}=saved.bundle.detail;
    const checkCopy=copy=>{
        check(review(row,copy)==='completed','DISPOSITION');
        check(copy.detail.history.binding.runnerManifestHash===bound.runnerManifestHash,'BINDING');
        check(copy.detail.witness.payload.resources.peakRamBytes<=bound.peakRamBytes,'MEASUREMENT');
    };
    checkCopy(saved.bundle);
    const observation=structuredClone(s.o);
    observation.resources.peakRamBytes=bound.peakRamBytes+1;
    const copy=makeBundle(row,history.events,observation,witness.payload.observedMs-1,'CHECK_PASSED');
    assert.throws(()=>checkCopy(copy),{code:'MEASUREMENT'});
    assert.equal(count(db,'w2_slot'),0);
    assert.equal(count(db,'w2_marker'),1);
    assert.equal(witness.payload.remainingDescendants,0);
    assert.equal(s.reopen().reopen().digest,saved.digest);
});
