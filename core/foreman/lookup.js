import {checkBinding} from './records.js';
import {requireThat} from './contract.js';

export function marked(body,headers={}) {
    if (Object.entries(headers??{}).some(([name,value])=>/^x-foreman-/i.test(name) ||
        (/^idempotency-key$/i.test(name) && /^foreman-/i.test(String(value).trim())))) return true;
    const pending=[body], seen=new Set();
    while(pending.length){
        const obj=pending.pop();
        if(!obj || typeof obj!=='object' || seen.has(obj)) continue;
        seen.add(obj);
        for(const [key,value] of Object.entries(obj)){
            if (/^(?:foreman|exampleBody$|x-foreman-)/i.test(key) ||
                (/^(?:grantHash|leaseEpoch|runnerManifestHash|expectedVerifierId)$/i.test(key)) ||
                (/^idempotencyKey$/i.test(key) && /^foreman-/i.test(String(value).trim())) ||
                (/^cwd$/i.test(key) && /^fixture-root$/i.test(String(value).trim())) ||
                (typeof value==='string' && /foreman-fixture\.cjs|verify\.fixture\.v1/i.test(value)))
                return true;
            if(value && typeof value==='object') pending.push(value);
        }
    }
    return false;
}

// Read-only adapter for isolated review. Never infer identity from the request.
export function lookupBinding(headers,peer) {
    requireThat(peer?.nodeId==='max-prime' && peer.role==='coordinator' &&
        peer.authenticated===true && peer.readAllowed===true,'PEER_DENIED');
    const raw=headers['x-foreman-lease-epoch'];
    requireThat(typeof raw==='string' && /^[1-9][0-9]*$/.test(raw),'INVALID_EPOCH');
    const b={coordinatorId:headers['x-max-node-id'],workerId:headers['x-foreman-worker-id'],
        idempotencyKey:headers['idempotency-key'],requestHash:headers['x-foreman-request-hash'],leaseEpoch:Number(raw)};
    checkBinding(b);
    return b;
}