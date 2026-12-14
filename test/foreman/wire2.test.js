import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hash,requestHash,sha} from '../../core/foreman/contract.js';
import {domains,manifest,schema} from './wire2/schema.js';
import {authority,decode,digest,framing,headerBytes,verifyExample,wire} from './wire2/codec.js';
import {artifacts} from './wire2/packet.js';

const read=f=>readFileSync(new URL('../../docs/foreman/wire2-step1/'+f,import.meta.url));
const packet=JSON.parse(read('examples.json'));
const {records,keys}=packet;
const validRequest=wire(records.positive.request);
const header='X-Foreman-Authority';
const rawBad=name=>Buffer.from(JSON.parse(read('malformed.json')).find(c=>c.name===name).inputBase64,'base64');
const matrix=readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_PHASE_6_MATRIX_P2.md',import.meta.url),'utf8');
for(const [id,input] of Object.entries({
    'N04.01':{bytes:rawBad('duplicate key')},
    'N04.02':{bytes:rawBad('grant backreference')},
    'N04.03':{bytes:rawBad('unsafe number')},
    'N04.04':{type:'GrantEnvelope',bytes:Buffer.from(JSON.stringify(records.positive.grant,null,2))},
    'N04.05':{bytes:Buffer.concat([validRequest.subarray(0,10),Buffer.from([255]),validRequest.subarray(11)])},
    'N04.06':{type:'authority',headers:[[header,'A'.repeat(8194)]]},
    'N50.01':{side:'send',type:'authority',bytes:Buffer.alloc(6145)},
    'N50.02':{headers:[[header,records.positive.authorityHeader],[header.toLowerCase(),records.positive.authorityHeader]]},
    'N50.03':{headers:[['Idempotency-Key','one'],['idempotency-key','one']]},
    'N50.04':{type:'Detail',bytes:wire({stdout:'\u0000'.repeat(90000)})},
    'N50.05':{type:'Detail',headers:[['Content-Encoding','gzip']],bytes:Buffer.alloc(1)}
}))test(id+' framing diagnostic only',()=>{
    const expected=matrix.split('\n').find(s=>s.startsWith('| '+id+' |')).split('|')[4].trim();
    assert.equal(framing({type:'Request',side:'receive',bytes:validRequest,...input}),expected);
});
const seen=new Set();
function scan(value){
    if(!value||typeof value!=='object')return;
    if(value.payload && value.signature){
        const pin=keys[value.keyId];
        const e=decode(pin.type+'Envelope',wire(value));
        verifyExample(pin.type,e,pin);
        assert.throws(()=>verifyExample(pin.type,{...e,payload:{...e.payload,changed:true}},pin),{code:'SIGNATURE'});
        seen.add(pin.type);
    }
    for(const child of Object.values(value))scan(child);
}
test('wire 2 frozen baseline and canonical reproducibility',()=>{
    const report=readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_WIRE_2_IMPLEMENTATION_SEQUENCE.md',import.meta.url),'utf8');
    const pins=[...report.matchAll(/^\| (\S+) \| (\d+) \| ([a-f0-9]{64}) \|/gm)];
    assert.equal(pins.length,5);
    for(const [,file,length,h] of pins){
        const b=readFileSync(new URL('../../docs/'+file,import.meta.url));
        assert.equal(b.length,Number(length));
        assert.equal(sha(b),h);
    }
    for(const [f,b] of Object.entries(artifacts()))assert.deepEqual(b,read(f));
    assert.equal(packet.candidateHash,hash(manifest));
    assert.equal(JSON.parse(read('checkpoint.json')).extensionHash,null);
    assert.equal(packet.executionAllowed,false);
    assert.equal(packet.dispatchAllowed,false);
});
test('all envelope purposes have offline signatures and reject altered payloads',()=>{
    scan(records);scan(packet.refusal);
    assert.deepEqual(seen,new Set(Object.keys(domains)));
    assert.equal(seen.size,15);
    assert.throws(()=>verifyExample('Term',records.positive.grant,keys[records.positive.grant.keyId]),{code:'PIN'});
});
test('typed schema enforces exact field sets',()=>{
    for(const def of Object.values(schema.definitions))if(def.properties){
        assert.equal(def.additionalProperties,false);
        assert.deepEqual(def.required,Object.keys(def.properties).sort());
    }
    assert.equal(Object.keys(schema.definitions.Binding.properties).length,19);
});
for(const [name,r] of Object.entries(records))test('wire comparison '+name,()=>{
    const typed={pair:'Pair',profile:'Profile',request:'Request',claimContinuity:'ClaimContinuity',detail:'Detail',
        failureDetail:'FailureDetail',observation:'Observation',delivery:'Delivery'};
    for(const [key,type] of Object.entries(typed))if(r[key])decode(type,wire(r[key]));
    const grant=authority([['X-Foreman-Authority',r.authorityHeader]]);
    assert.deepEqual(grant,r.grant);
    const f=r.request.foreman;
    assert.equal(f.requestHash,requestHash(r.request));
    assert.equal(f.extensionHash,packet.candidateHash);
    for(const key of ['term','offer','profile'])assert.equal(f[key+'Hash'],hash(r[key]));
    assert.equal(f.authorizationHash,hash(r.approval));
    const detail=r.detail??r.failureDetail;
    const h=detail.history;
    const seal=(detail.failureSeal??detail.receipt.result.foremanEvidence.workerSeal).payload;
    assert.equal(seal.bindingHash,hash(h.binding));
    assert.equal(seal.historyHash,digest(manifest.digestDomains.history,h));
    assert.equal(seal.timingHash,hash(detail.timing));
    assert.equal(seal.count,h.events.length);
    assert.equal(h.binding.grantHash,hash(grant));
    assert.equal(detail.measurements[2].payload.continuityHash,hash(r.claimContinuity));
    if(r.detail){
        const {workerSeal,...core}=detail.receipt.result.foremanEvidence;
        const resultCore={...detail.receipt.result,foremanEvidence:core};
        decode('ResultCore',wire(resultCore));
        assert.equal(seal.resultCoreHash,digest(manifest.digestDomains.resultCore,resultCore));
        assert.equal(detail.witness.payload.observationHash,digest(manifest.digestDomains.observation,r.observation));
        assert.equal(core.witnessHash,hash(detail.witness));
        assert.equal(detail.receipt.resultHash,hash(detail.receipt.result));
        assert.equal(core.artifacts.stdout.byteCount,276);
        assert.equal(wire(detail.receipt.result.stdout).length,310);
    }
    if(name==='crashAfterFlush'){
        assert.equal(r.persistence,undefined);
        assert.equal(r.expected.completions,0);
    }
    if(r.delivery){
        assert.equal(r.ack.payload.commitProofHash,hash(r.delivery.commitProofEnvelope));
        assert.equal(r.ack.payload.decisionEnvelopeHash,hash(r.delivery.decisionEnvelope));
        assert.equal(r.persistence.payload.commitProofHash,r.ack.payload.commitProofHash);
        assert.equal(r.expected.ackHash,hash(r.ack));
    }
});
for(const c of JSON.parse(read('malformed.json')))test('wire rejects '+c.name,()=>{
    assert.throws(()=>decode(c.type,Buffer.from(c.inputBase64,'base64')),{code:c.expected});
});
test('encoded authority boundary and duplicate headers',()=>{
    // A schema-shaped upper bound, not a signed replacement grant.
    const upper=structuredClone(records.positive.grant);
    for(const [k,v] of Object.entries(upper.payload)){
        if((k.endsWith('Id')||k==='idempotencyKey')&&!['workerId','coordinatorId','taskId'].includes(k))
            assert.equal(v.length,128);
    }
    assert.equal(upper.keyId.length,128);
    upper.payload.leaseEpoch=Number.MAX_SAFE_INTEGER;
    decode('GrantEnvelope',wire(upper));
    assert.equal(wire(upper).length,2725);
    assert.equal(headerBytes(Buffer.alloc(6144)).length,8192);
    assert.equal(Buffer.alloc(6145).toString('base64url').length,8194);
    assert.throws(()=>headerBytes(Buffer.alloc(6145)),{code:'SIZE'});
    const entry=['x-foreman-authority',records.positive.authorityHeader];
    assert.throws(()=>authority([entry,entry]),{code:'HEADERS'});
    assert.throws(()=>authority([[entry[0],'A'.repeat(8194)]]),{code:'ENCODING'});
});
test('enclosing and nested byte ceilings',()=>{
    for(const [type,n] of Object.entries({Detail:524288,FailureDetail:524288,History:65536,GrantEnvelope:16384,Request:65536,Delivery:65536}))
        assert.throws(()=>decode(type,Buffer.alloc(n+1)),{code:'SIZE'});
    const data=structuredClone(records.positive.detail);
    data.history.events=Array(32).fill(data.history.events[0]);
    assert.throws(()=>decode('Detail',wire({...data,history:{...data.history,events:[...data.history.events,data.history.events[0]]}})),{code:'SHAPE'});
    const a=data.receipt.result.foremanEvidence.artifacts;
    for(const [k,n] of [['stdout',40000],['stderr',8000]]){
        const raw=Buffer.alloc(n);
        a[k]={encoding:'base64',data:raw.toString('base64'),sha256:sha(raw),byteCount:n};
        data.receipt.result[k]=raw.toString();
    }
    assert.equal(Object.values(a).reduce((n,b)=>n+b.data.length,0),64200);
    assert.ok(wire(data).length>352200);
    decode('Detail',wire(data)); // framing only, not valid TAP or a valid signature
});
