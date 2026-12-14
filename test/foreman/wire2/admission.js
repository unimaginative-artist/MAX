// Wire 2 worker admission double. No network, process creation, or operational keys.
import {hash,requestHash,requireThat as check,same,timestamp,uint} from '../../../core/foreman/contract.js';
import {extensionHash} from '../../../core/foreman/wire2/pin.js';
import {decode,wire,verifyExample} from './codec.js';
import {features,manifest} from './schema.js';

const historicalDeadlines=['2026-01-01T00:01:00.000Z','2001-01-01T00:00:30.000Z'];
const hosts=['machine_b','max-prime'];
const bindingKeys=Object.keys(manifest.schema.definitions.Binding.properties);

export function windowCheck({term,authority,worker,firstReceipt,deadline,U,R,start}){
    check([term,authority,worker,deadline,start,U].every(uint)&&U<=1000,'CLOCK');
    check(uint(R)&&R>0,'RESERVE');
    check(authority<=term,'TERM');
    const local=firstReceipt===null?Infinity:firstReceipt+60000;
    check(firstReceipt===null||(uint(firstReceipt)&&uint(local)&&firstReceipt<=start),'CLOCK');
    const cutoffMs=Math.min(term,authority,worker,local,deadline)-U;
    check(cutoffMs-start>18000+R,'WINDOW');
    return cutoffMs;
}

function signed(type,envelope,trust,host=''){
    const pin=trust.pins[type+host];
    check(pin?.revoked===false&&pin.keyId==='test-only.step2.'+type+host&&
        pin.from<=trust.now&&trust.now<pin.until,'TRUST');
    decode(type+'Envelope',wire(envelope));
    verifyExample(type,envelope,pin);
    const issued=type==='Grant'?timestamp(envelope.payload.issuedAt):type==='Measurement'?envelope.payload.observedMs:
        type==='Term'?envelope.payload.startsMs:type==='Offer'?envelope.payload.issuedMs:trust.now;
    check(pin.from<=issued&&issued<=trust.now&&issued<pin.until,'TRUST');
    return envelope.payload;
}
function capacity(c,owned){
    check(c?.cpuWindowMs===1000&&c.availableCpuBasisPoints>=2000&&c.availableRamBytes>=536870912&&
        c.diskHeadroomBytes>=268435456&&c.gpuRequired===0&&(owned||c.freeSlots>=1),'CAPACITY');
}
function offerCheck(o,now){
    check(o.issuedMs<=now&&now<o.expiresMs&&o.expiresMs-o.issuedMs<=5000&&
        o.observedMs<=o.issuedMs&&now-o.observedMs<=2000,'OFFER');
    capacity(o.capacity,false);
}
function pair(stage,rows,now,t,previous=null){
    check(Array.isArray(rows)&&rows.length===2,'MEASUREMENTS');
    let bound=0;
    for(const [i,host] of hosts.entries()){
        const x=signed('Measurement',rows[i],t,host);
        check(x.hostId===host&&x.stage===stage&&x.observedMs===now&&
            x.termId===t.termId&&x.offerId===t.offerId&&x.requestHash===t.requestHash,'BINDING');
        const c=x.clock;
        check(c.reliable&&c.originId===t.origins[host]&&c.sourceId===t.sources[host]&&
            c.ageMs===now-c.sampledMs&&c.ageMs<=5000&&c.mappedMs===now,'CLOCK');
        if(previous){
            const prev=previous[i].payload.clock;
            check(c.monotonicMs>=prev.monotonicMs&&c.mappedMs-prev.mappedMs===c.monotonicMs-prev.monotonicMs,'CLOCK');
        }
        bound+=c.errorMs+c.driftMs;
        if(host==='machine_b'){
            check(stage==='issue'?same(x.capacity,t.offer.capacity):t.physicalMs===now,'OFFER');
            capacity(x.capacity,stage!=='issue');
            check(x.slotOwned===(stage!=='issue')&&t.slotCharges===(stage==='launch'?1:0),'CAPACITY');
        }
    }
    check(bound<=t.U,'CLOCK');
}

export function authenticate(x,t){
    check(t.mode==='offline-only'&&t.authenticated===true&&t.peer==='max-prime'&&t.worker==='machine_b','PEER');
    check(uint(t.now)&&t.authorized===true,'AUTHORIZATION');
    const f=x.request.foreman;
    check(f.schemaVersion===2,'NEGOTIATION');
    check(f.extensionHash===extensionHash,'BINDING');
    check(same(f.requiredFeatures,features)&&requestHash(x.request)===f.requestHash,'BINDING');
    check(x.request.leaseMs===60000&&x.grant.payload.grantSequence===1,'TERM');
    decode('Request',wire(x.request));
    check(!historicalDeadlines.includes(f.scope.deadline)&&
        ['missionId','somaGoalId','stepId','attemptId','idempotencyKey','termId','offerId','authorizationId']
            .every(k=>f[k].startsWith('offline.s2.')),'RESERVED');
    const grant=signed('Grant',x.grant,t),term=signed('Term',x.term,t);
    const offer=signed('Offer',x.offer,t),approval=signed('Approval',x.approval,t);
    check(wire(x.grant).length<=6144,'ENCODING');
    const {scope,policy,parentId,...common}=f;
    for(const [k,v] of Object.entries(common))check(same(grant[k],v),'BINDING');
    check(f.stagedPairHash===t.pairHash&&f.runnerManifestHash===t.runnerHash&&f.profileHash===hash(t.profile)&&
        f.expectedVerifierId===t.verifier&&f.policyDigest===policy.policyDigest&&f.scopeHash===hash(scope)&&
        f.termHash===hash(x.term)&&f.offerHash===hash(x.offer)&&f.authorizationHash===hash(x.approval)&&
        x.request.idempotencyKey===f.idempotencyKey,'BINDING');
    for(const o of [offer,approval,term])for(const k of Object.keys(o))
        if(Object.hasOwn(common,k))check(same(o[k],common[k]),'BINDING');
    const issued=timestamp(grant.issuedAt);
    check(t.epoch===f.leaseEpoch&&term.termId===t.activeTerm&&t.continuous===true&&term.startsMs<=issued&&
        term.expiresMs-term.startsMs===30000&&issued<=t.now&&t.now<term.expiresMs&&
        timestamp(grant.authorityExpiresAt)<=term.expiresMs&&t.now<timestamp(grant.authorityExpiresAt)&&
        t.now<timestamp(grant.workerExpiresAt),'TERM');
    check(approval.operatorId===t.operator&&timestamp(scope.deadline)<=approval.expiresMs&&
        t.now<approval.expiresMs,'AUTHORIZATION');
    return {grant,offer,term,issued,f};
}

export function assess(x,t,stage,first,prior){
    const {grant,offer,term,issued,f}=authenticate(x,t);
    const p=decode('Profile',wire(t.profile));
    check(t.reserveApproved===true&&p.expiresMs>t.now,'RESERVE');
    check(t.U===t.approvedU,'CLOCK');
    for(const status of [t.registration,t.live]){
        check(status?.verify===true&&status.observedMs<=t.now&&t.now-status.observedMs<=2000&&
            status.features.length===features.length&&features.every(k=>status.features.includes(k)),'NEGOTIATION');
    }
    check(t.isolationProved===true&&t.connected===true&&t.cancelled===false,'FENCED');
    const inputs={term:term.expiresMs,authority:timestamp(grant.authorityExpiresAt),worker:timestamp(grant.workerExpiresAt),
        deadline:timestamp(f.scope.deadline),U:t.U,R:p.reserveMs};
    windowCheck({...inputs,firstReceipt:null,start:issued});
    const cutoffMs=windowCheck({...inputs,firstReceipt:first.firstReceiptMs,start:t.now});
    offerCheck(offer,issued);
    offerCheck(offer,t.now);
    check(offer.offerId===t.reservedOffer,'OFFER');
    const context={...t,offer,offerId:offer.offerId,termId:term.termId,requestHash:f.requestHash};
    if(stage==='claim'){
        pair('issue',x.issue,issued,context);
        check(first.firstReceiptMs>=issued&&first.originId===t.origins.machine_b,'CLOCK');
    }else{
        check(prior.cutoffMs===cutoffMs&&prior.U===t.U&&prior.R===p.reserveMs,'CLOCK');
    }
    const rows=x[stage];
    pair(stage,rows,t.now,context,stage==='claim'?x.issue:prior.claim);
    const m=rows[0].payload;
    if(stage==='claim'){
        check(m.continuityHash===hash(first),'BINDING');
        check(m.clock.monotonicMs-first.receiptMonotonicMs===t.now-first.firstReceiptMs,'CLOCK');
    }
    const all={...f,cutoffMs,grantHash:hash(x.grant),taskId:'offline.s2.task.'+f.requestHash};
    const binding=Object.fromEntries(bindingKeys.map(k=>[k,all[k]]));
    decode('Binding',wire(binding));
    return {binding,cutoffMs,U:t.U,R:p.reserveMs};
}
