import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHmac,createPrivateKey,createPublicKey,verify} from 'node:crypto';
import {hash,sha,requestHash} from '../../core/foreman/contract.js';
import {domains,manifest} from './wire2/schema.js';
import {wire,tagged,digest,decode} from './wire2/codec.js';
const read=name=>fs.readFileSync(new URL(name,import.meta.url));
const cp=read('wire2/checkpoint.a.json'), aBytes=read('wire2/examples.a.json');
const a=JSON.parse(aBytes),e=a.envelopes;
const b=JSON.parse(read('../../docs/foreman/wire2-step1/examples.json'));

test('A-P21-W2-S1-01 and independent manifest',()=>{
    assert.equal(sha(cp),'19444ea3cdc9714f6a93a4b9df00cf2ec26ce0a248aed25f4c5747cb2d42b933');
    const x=JSON.parse(cp);
    assert.equal(x.files.length,19);
    for(const row of x.files){
        let bytes;
        if(row.path.endsWith('examples.a.json'))bytes=aBytes;
        else if(row.path.endsWith('manifest.a.json'))bytes=wire(manifest);
        else if(row.path.includes('/peer/')&&row.path.endsWith('.json'))
            bytes=read('../../docs/foreman/wire2-step1/'+row.path.split('/').at(-1));
        else continue;
        assert.equal(sha(bytes),row.sha256);
        assert.equal(bytes.length,row.bytes);
    }
    assert.equal(hash(manifest),x.manifestCandidate);
    assert.equal(x.manifestCandidate,b.candidateHash);
    assert.equal(a.testOnly,true);
    assert.deepEqual(wire(a),aBytes);
});
function verifyA(kind,envelope){
    decode(kind+'Envelope',wire(envelope));
    const {keyId,payload,signature}=envelope;
    const suffix=kind==='Measurement'?payload.hostId:'';
    assert.equal(keyId,('untrusted.test.a.'+kind+suffix).padEnd(128,'x'));
    const seed=sha('untrusted.test.a.'+keyId);
    const key=createPrivateKey({type:'pkcs8',format:'der',key:Buffer.from('302e020100300506032b657004220420'+seed,'hex')});
    assert.ok(verify(null,tagged(domains[kind],{keyId,payload}),createPublicKey(key),Buffer.from(signature,'base64url')));
}
for(const kind of Object.keys(domains))test('A purpose '+kind,()=>verifyA(kind,e[kind]));
test('A request binds approved grant and immutable scopes',()=>{
    const {foreman:f}=decode('Request',wire(a.request));
    assert.equal(requestHash(a.request),f.requestHash);
    assert.equal(hash(f.scope),f.scopeHash);
    assert.equal(f.extensionHash,hash(manifest));
    for(const [k,v] of Object.entries(e.Grant.payload))if(Object.hasOwn(f,k))assert.deepEqual(v,f[k],k);
    for(const [k,v] of [['termHash','Term'],['offerHash','Offer'],['authorizationHash','Approval']])assert.equal(hash(e[v]),f[k]);
    assert.notEqual(f.scope.deadline,read('../../docs/foreman/request.vector.json').toString().match(/"deadline": "([^"]+)"/)[1]);
});
for(const [name,key] of [['positive','detail'],['denial','denial'],['prefix','prefix']])test('A '+name+' prefix and measurements',()=>{
    const d=decode(key==='detail'?'Detail':'FailureDetail',wire(a[key]));
    const seal=d.failureSeal??d.receipt.result.foremanEvidence.workerSeal;
    verifyA(d.failureSeal?'FailureSeal':'SuccessSeal',seal);
    const {history,timing,measurements}=d;
    const s=seal.payload;
    assert.equal(hash(history.binding),s.bindingHash);
    assert.equal(hash(e.Grant),history.binding.grantHash);
    assert.equal(digest('FOREMAN-history-v1',history),s.historyHash);
    assert.equal(s.historyHash,a.scenarios[name].historyHash);
    assert.equal(hash(timing),s.timingHash);
    assert.equal(s.count,history.events.length);
    const stages=key==='denial'?['issue','claim','seal']:['issue','claim','launch','seal'];
    assert.deepEqual(measurements.map(x=>x.payload.stage),stages.flatMap(v=>[v,v]));
    for(const m of measurements)verifyA('Measurement',m);
    assert.equal(measurements[2].payload.continuityHash,hash(decode('ClaimContinuity',wire(a.continuity))));
    assert.equal(history.events[0].elapsedMs,0);
    const other=b.records[name];
    assert.deepEqual(history.events,(other.detail??other.failureDetail).history.events.map(o=>({...o,utcMs:o.utcMs-Date.UTC(2026,0)+Date.UTC(2001,0)})));
    if(d.noLaunch)verifyA('NoLaunch',d.noLaunch);
});
test('A observed streams, signed evidence, result core, receipt and verdict',()=>{
    const {receipt:r,witness}=a.detail;
    verifyA('Witness',witness);
    const ev=r.result.foremanEvidence,{workerSeal,...core}=ev;
    const o=decode('Observation',wire(a.observation));
    for(const [k,v] of Object.entries(o))if(!['artifacts','bindingHash'].includes(k))assert.deepEqual(ev[k],v);
    for(const [k,v] of Object.entries(ev.artifacts)){
        assert.deepEqual(o.artifacts[k],{byteCount:v.byteCount,sha256:v.sha256});
        if(k==='input')assert.equal(v.sha256,a.request.foreman.scope.inputs[0].sha256);
        else assert.equal(Buffer.from(v.data,'base64').toString(),r.result[k]);
    }
    assert.equal(witness.payload.observationHash,digest('FOREMAN-observation-v1',o));
    assert.equal(witness.payload.historyHash,workerSeal.payload.historyHash);
    assert.equal(witness.payload.timingHash,workerSeal.payload.timingHash);
    assert.equal(witness.payload.bindingHash,hash(a.detail.history.binding));
    assert.equal(hash(witness),ev.witnessHash);
    assert.equal(hash(witness),workerSeal.payload.witnessHash);
    assert.equal(digest('FOREMAN-result-core-v1',{...r.result,foremanEvidence:core}),workerSeal.payload.resultCoreHash);
    const {kind,workerId,taskId,resultHash,verifiedAt,promotionBundle}=r;
    assert.equal(resultHash,hash(r.result));
    assert.equal(r.signature,createHmac('sha256','untrusted.test.a').update(wire({kind,workerId,taskId,resultHash,verifiedAt,promotionBundle})).digest('hex'));
    const d=decode('Delivery',wire(a.delivery));
    assert.deepEqual(d.binding,a.detail.history.binding);
    assert.deepEqual(d.decisionEnvelope,e.Decision);
    assert.deepEqual(d.commitProofEnvelope,e.Commit);
    assert.equal(hash(r),e.Decision.payload.receiptHash);
    assert.equal(hash(ev),e.Decision.payload.evidenceHash);
    assert.equal(hash(e.Decision),e.Commit.payload.decisionEnvelopeHash);
    assert.equal(hash(e.Commit),e.Persistence.payload.commitProofHash);
    assert.equal(hash(e.Commit),e.Ack.payload.commitProofHash);
    assert.equal(hash(e.Ack),a.scenarios.lostAck.ackHash);
    assert.equal(hash(e.Decision),a.scenarios.crashAfterFlush.decisionEnvelopeHash);
    for(const [k,v] of Object.entries(a.scenarios))assert.equal(v.expectedCount,b.records[k].expected.completions);
});
