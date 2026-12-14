import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHmac} from 'node:crypto';
import Ajv from 'ajv';
import {read,body,vector} from './data.js';
import {cases,packet,run} from './phase4-data.js';
import {hash,sha,canonical} from '../../core/foreman/contract.js';

const valid=new Ajv().compile(read('foreman/schemas.v1.1.json'));
const raw=fs.readFileSync(new URL('./machine-a-phase4.json',import.meta.url));
const a=JSON.parse(raw);
test('A comparison bytes, canonical hashes and closed profile',()=>{
    assert.equal(sha(raw),'1f8424c6844f114ff6439ee0b5c42b02e805d3dcc7bf444f90750365aac709c0');
    assert.equal(hash(a),packet().machineASampleHash);
    assert.equal(hash(a.result),a.resultHash);
    assert.equal(hash(a.result.foremanEvidence),a.evidenceHash);
    assert.ok(valid(a.result.foremanEvidence));
    assert.equal(a.requestHash,body.foreman.requestHash);
    assert.equal(a.grantHash,hash(vector.authority.envelope));
});
test('B independent synthetic original and ordered terminal binding',()=>{
    const x=run(),r=x.receipt,e=r.result.foremanEvidence;
    assert.ok(valid(e));
    assert.notEqual(x.resultHash,a.resultHash);
    assert.equal(x.receiptHash,hash(r));
    assert.equal(hash(r.result),r.resultHash);
    assert.equal(hash(e),x.evidenceHash);
    assert.deepEqual(x.events.map(v=>v.sourceSequence),[1,2,3]);
    for(const v of x.events){
        assert.ok(valid(v));
        assert.equal(v.taskId,r.taskId);
        assert.equal(v.requestHash,a.requestHash);
    }
    assert.equal(e.sourceSequence,x.events.at(-1).sourceSequence);
    assert.equal(x.events.at(-1).status,'completed');
    assert.equal(e.executionWitnessId,x.trust.witness);
    assert.notEqual(e.executionWitnessId,vector.authority.envelope.grant.expectedVerifierId);
    for(const k of ['grantHash','baseCommit','requestHash','policyDigest','runnerManifestHash','effectiveExpiry'])
        assert.equal(e[k],a.result.foremanEvidence[k]);
    for(const [name,v] of Object.entries(e.artifacts)){
        const bytes=Buffer.from(v.data,'base64');
        assert.equal(bytes.toString('base64'),v.data);
        assert.equal(bytes.length,v.byteCount);
        assert.equal(sha(bytes),v.sha256);
        if(name!=='input')assert.equal(bytes.toString(),r.result[name]);
    }
    const {kind,taskId,workerId,resultHash,verifiedAt,promotionBundle}=r;
    const payload={kind,taskId,workerId,resultHash,verifiedAt,promotionBundle};
    const mac=obj=>createHmac('sha256',Buffer.from(sha(x.trust.keyLabel),'hex')).update(canonical(obj)).digest('hex');
    assert.equal(mac(payload),r.signature);
    for(const k in payload)assert.notEqual(mac({...payload,[k]:'altered'}),r.signature);
    for(const k of ['executionAllowed','dispatchAllowed','acceptedMission'])assert.equal(x[k],false);
});
for(const [i,c] of cases.entries())test('simulation denial '+i+' '+c.path+' '+c.reason,()=>{
    const x=run(c);
    assert.equal(x.receipt,null);
    assert.equal(x.reason,c.reason);
    assert.equal(x.started,c.path.startsWith('process.'));
    assert.equal(x.events.at(-1).status,x.started?'outcome_unknown':'failed');
    assert.equal(x.events.at(-1).reason,c.reason);
    assert.equal(x.events.some(e=>e.status==='completed'),false);
});
test('B checkpoint regenerates exactly',()=>{
    const x=packet();
    assert.deepEqual(x,read('FOREMAN_MACHINE_B_PHASE_4.json'));
    assert.equal(canonical(x.receipt),fs.readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_PHASE_4.receipt.json',import.meta.url),'utf8'));
});