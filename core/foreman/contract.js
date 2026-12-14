import { createHash, createPublicKey, verify } from 'node:crypto';

export function requireThat(ok, code) {
    if (!ok) throw Object.assign(new Error(code), {code});
}
export const sha = value => createHash('sha256').update(value).digest('hex');
export const canonical = value => JSON.stringify(value, (_, v) => {
    if (typeof v === 'number') requireThat(Number.isSafeInteger(v) && !Object.is(v,-0), 'INVALID_INTEGER');
    requireThat(['object','number','string','boolean'].includes(typeof v), 'INVALID_VALUE');
    if (v && typeof v === 'object' && !Array.isArray(v))
        return Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]]));
    return v;
});
export const hash = value => sha(canonical(value));
export const same = (a,b) => canonical(a) === canonical(b);
export function exact(o, names) {
    requireThat(o && typeof o === 'object' && !Array.isArray(o) &&
        same(Object.keys(o).sort(), names.split(' ').sort()),'INVALID_FIELDS');
}
export const id = s => typeof s==='string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(s);
export const hex = s => typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
export const uint = n => Number.isSafeInteger(n) && n>=0;
export function timestamp(s) {
    const n = Date.parse(s);
    requireThat(Number.isFinite(n) && new Date(n).toISOString()===s,'INVALID_TIME');
    return n;
}
// The restricted profile requires canonical wire bytes. Comparison also catches
// duplicate names (including escapes) before any parsed value is acted upon.
export function parseWire(bytes) {
    requireThat(Buffer.isBuffer(bytes) && bytes.length<=524288,'INVALID_WIRE');
    const value = JSON.parse(bytes.toString('utf8'));
    requireThat(Buffer.from(canonical(value)).equals(bytes),'NON_CANONICAL_WIRE');
    return value;
}
export function requestHash(body) {
    const copy=structuredClone(body);
    delete copy.leaseMs;
    delete copy.foreman.requestHash;
    return hash(copy);
}
export function validateRequest(body, pinned) {
    const f=body.foreman;
    const {policyDigest,...policy}=f.policy;
    requireThat(hash(policy)===policyDigest,'POLICY_HASH');
    requireThat(requestHash(body)===f.requestHash,'REQUEST_HASH');
    // All pilot fields except identity, deadline and epoch match the frozen template.
    const template=structuredClone(pinned);
    for(const k of ['missionId','somaGoalId','attemptId','stepId','idempotencyKey']){
        requireThat(id(f[k]),'INVALID_ID');
        template.foreman[k]=f[k];
    }
    requireThat(uint(f.leaseEpoch) && f.leaseEpoch>0,'INVALID_EPOCH');
    timestamp(f.scope.deadline);
    template.foreman.leaseEpoch=f.leaseEpoch;
    template.foreman.scope.deadline=f.scope.deadline;
    template.foreman.requestHash=f.requestHash;
    template.idempotencyKey=f.idempotencyKey;
    requireThat(same(body,template),'SCOPE_MISMATCH');
    return f;
}
export function message(role,payload) {
    requireThat(['grant','decision'].includes(role),'ROLE');
    return Buffer.from('FOREMAN-'+(role==='grant'?'authority':'decision')+'-v1\n'+canonical(payload));
}
export function decodeHeader(header) {
    requireThat(typeof header==='string' && header.length<=8192,'BAD_HEADER');
    const bytes=Buffer.from(header,'base64url');
    requireThat(bytes.toString('base64url')===header,'BAD_HEADER');
    return parseWire(bytes);
}
export function verifyEnvelope(role,envelope,pin,at,{offline=false}={}) {
    exact(envelope,role+' keyId signature');
    const {keyId,signature,...rest}=envelope;
    requireThat(pin && pin.role===role && pin.keyId===keyId && id(keyId) &&
        pin.revoked===false && hex(pin.publicKeyHex) && uint(at) &&
        uint(pin.from) && uint(pin.until) && at>=pin.from && at<pin.until,'UNTRUSTED_KEY');
    requireThat(offline || (pin.testOnly===false && !keyId.startsWith('test-only.')),'TEST_KEY');
    const key=createPublicKey({key:Buffer.from('302a300506032b6570032100'+pin.publicKeyHex,'hex'),type:'spki',format:'der'});
    const bytes=Buffer.from(signature,'base64url');
    requireThat(bytes.length===64 && bytes.toString('base64url')===signature &&
        verify(null,message(role,{keyId,...rest}),key,bytes),'SIGNATURE');
    const obj=envelope[role];
    const common='missionId stepId attemptId leaseEpoch requestHash taskId ';
    exact(obj,common+(role==='grant'
        ? 'coordinatorId workerId idempotencyKey grantSequence issuedAt authorityExpiresAt workerExpiresAt runnerManifestHash expectedVerifierId'
        : 'receiptHash evidenceHash sourceSequence verifierId verifierBuild decidedAt verdict reason nextStep'));
    requireThat([obj.missionId,obj.stepId,obj.attemptId].every(id) && hex(obj.requestHash) &&
        uint(obj.leaseEpoch) && obj.leaseEpoch>0,'INVALID_BINDING');
    if(role==='grant'){
        requireThat(obj.taskId===null && obj.grantSequence===1 && obj.coordinatorId==='max-prime' &&
            obj.workerId==='machine_b' && id(obj.idempotencyKey) && id(obj.expectedVerifierId) &&
            hex(obj.runnerManifestHash),'GRANT_SCOPE');
        const issued=timestamp(obj.issuedAt);
        requireThat(timestamp(obj.authorityExpiresAt)>issued && timestamp(obj.workerExpiresAt)>issued,'GRANT_TIME');
    } else {
        timestamp(obj.decidedAt);
        requireThat(id(obj.taskId) && id(obj.verifierId) && id(obj.verifierBuild) &&
            hex(obj.receiptHash) && hex(obj.evidenceHash) && uint(obj.sourceSequence) && obj.sourceSequence>0 &&
            ['accepted','rejected'].includes(obj.verdict) &&
            [obj.reason,obj.nextStep].every(s=>typeof s==='string' && s.length>0),'DECISION_SCOPE');
    }
    return obj;
}
export function windowAt(t) {
    const {leadership,authority,worker,local,deadline,uncertainty,reliable,start}=t;
    if(![leadership,authority,worker,local,deadline,uncertainty,start].every(uint) ||
        reliable!==true || uncertainty>1000 || authority>leadership)
        return {safeCutoff:null,windowSufficient:false};
    const safeCutoff=Math.min(authority,worker,local,deadline)-uncertainty;
    return {safeCutoff,windowSufficient:safeCutoff-start>=18000};
}
export const stoppedBy = (stop,cutoff)=>uint(stop)&&uint(cutoff)&&stop<=cutoff;