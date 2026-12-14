import test from 'node:test';
import assert from 'node:assert/strict';
import {vector as v,body,origin,pin} from './data.js';
import {canonical,decodeHeader,hash,message,verifyEnvelope,parseWire,validateRequest,requestHash,windowAt,stoppedBy} from '../../core/foreman/contract.js';
import {createPrivateKey,sign} from 'node:crypto';
test('eight bindings, pinned request and header',()=>{
    const f=validateRequest(body,body);
    assert.equal(f.requestHash,v.requestHash);
    assert.equal(f.policy.policyDigest,v.policyDigest);
    assert.equal(hash(v.manifest),v.authority.envelope.grant.runnerManifestHash);
    assert.equal(hash(v.authority.envelope),v.authority.grantHash);
    const d=v.soma.envelope.decision;
    assert.equal(hash(v.syntheticReceiptPreimage),d.receiptHash);
    assert.equal(hash(v.syntheticReceiptPreimage.result.foremanEvidence),d.evidenceHash);
    assert.equal(hash(d),v.soma.decisionHash);
    assert.equal(hash(v.soma.envelope),v.soma.envelopeSha256);
    assert.equal(d.verdict,'rejected');
    assert.equal(v.authority.headerValue.length,986);
    assert.deepEqual(decodeHeader(v.authority.headerValue),v.authority.envelope);
    assert.throws(()=>decodeHeader(v.authority.headerValue+'='));
});
for(const [role,fixture] of [['grant',v.authority],['decision',v.soma]]){
    test(role+' exact bytes and six negative controls',()=>{
        const {signature,...p}=fixture.envelope;
        const raw=message(role,p);
        const key=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+fixture.publicTestSeedHex,'hex'),format:'der',type:'pkcs8'});
        assert.equal(raw.toString('hex'),fixture.messageHex);
        assert.equal(sign(null,raw,key).toString('base64url'),signature);
        const check=(env,pk=pin(role))=>verifyEnvelope(role,env,pk,origin,{offline:true});
        check(fixture.envelope);
        assert.throws(()=>verifyEnvelope(role,fixture.envelope,pin(role),origin),/TEST_KEY/);
        for(const changed of [raw.toString().replace('\n','\r\n'),raw.toString()+'\n'])
            assert.throws(()=>check({...p,signature:sign(null,Buffer.from(changed),key).toString('base64url')}),/SIGNATURE/);
        for(const delta of [{leaseEpoch:2},{requestHash:'0'.repeat(64)}])
            assert.throws(()=>check({...p,signature,[role]:{...p[role],...delta}}),/SIGNATURE/);
        assert.throws(()=>check({...p,signature,keyId:'other'}),/UNTRUSTED/);
        assert.throws(()=>check(fixture.envelope,{...pin(role),publicKeyHex:pin(role==='grant'?'decision':'grant').publicKeyHex}),/SIGNATURE/);
    });
}
test('strict wire and template',()=>{
    assert.deepEqual(parseWire(Buffer.from(canonical(body))),body);
    for(const s of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"a":1e80}','{"a":-0}'])
        assert.throws(()=>parseWire(Buffer.from(s)));
    for(const change of [{context:'private'},{maxTokens:64},{extra:null},{idempotencyKey:'different'},{leaseMs:0}]){
        const bad=Object.assign(structuredClone(body),change);
        bad.foreman.requestHash=requestHash(bad);
        assert.throws(()=>validateRequest(bad,body));
    }
});
for(const c of v.timing.cases)test(c.name,()=>{
    assert.deepEqual(windowAt({...v.timing.defaults,...c.override}),{safeCutoff:c.safeCutoff,windowSufficient:c.windowSufficient});
});
for(const c of v.timing.terminationCases)test('termination '+c.treeStopped,()=>assert.equal(stoppedBy(c.treeStopped,29000),c.stoppedByCutoff));