// Phase 3 is an offline review boundary only. No transport, signer or runner.
import { classify } from './profile.js';
import { binding } from './records.js';
import { decodeHeader, exact, hash, requireThat as check, same, timestamp,
    uint, validateRequest, verifyEnvelope, windowAt } from './contract.js';

const profileDigest = 'c2d3e3e498d39514b54104f430df87cb193e0ccdaa76ad373ff40a16ee281300';
const requestDigest = '04d918682a9ef227c4cc4ffd7fbd1d3ce3d713b980a573de80fc9dda00a9df51';
const frozenGrant = '5ac309cef15687983ed77e4493e37e9df01664bd47f6de1f49a1bde8ab6584fd';
const origin = Date.parse('2026-01-01T00:00:00.000Z');
const disabled = {dispatchAllowed:false, executionAllowed:false};

function discovery(s, profile, now, grant) {
    exact(s,'mode paused connected offer registration live');
    check(s.mode==='offline' && !profile.operational,'OFFLINE_ONLY');
    check(s.connected===true,'PARTITION');
    check(s.paused===false,'PAUSED');
    check(s.offer?.nowMs===now,'CLOCK');
    const reason=classify(s.offer,profile);
    check(reason==='ELIGIBLE_SIMULATION',reason);
    for(const status of [s.registration,s.live]){
        const fields='id observedMs protocol schema kinds features policyDigest';
        exact(status, status===s.live ? fields+' ready noInference runnerManifestHash' : fields);
        check(status.id===profile.workerId,'IDENTITY');
        check(uint(status.observedMs) && status.observedMs<=now &&
            now-status.observedMs<=profile.maxObservationAgeMs,'STALE_DISCOVERY');
        check(status.protocol===2 && status.schema===1 && status.policyDigest===profile.policyDigest &&
            Array.isArray(status.kinds) && status.kinds.includes('verify') &&
            Array.isArray(status.features) && status.features.length===profile.requiredFeatures.length &&
            profile.requiredFeatures.every(k=>status.features.includes(k)), 'CAPABILITY');
    }
    check(s.live.ready===true && s.live.noInference===true &&
        s.live.runnerManifestHash===grant.runnerManifestHash,'RUNNER_UNAVAILABLE');
}

// All clocks are simulated offsets. Peer and key facts come from the independent
// test adapter, never from the body or self-declared HTTP identity.
export function assess(input) {
    const {profile,body,template,snapshot,peer,pin,headers,nowMs,manifest}=input;
    check(hash(profile)===profileDigest,'PROFILE');
    check(uint(nowMs) && nowMs<60000,'CLOCK');
    check(peer?.authenticated===true && peer.nodeId==='max-prime' && peer.role==='coordinator' &&
        peer.localId==='machine_b' && peer.localRole==='worker' && peer.trusted===true,'PEER_DENIED');
    check(template?.foreman?.requestHash===requestDigest && template.leaseMs===60000,'RESERVED_ONLY');
    const f=validateRequest(body,template);
    check(f.requestHash===requestDigest && body.leaseMs===60000,'RESERVED_ONLY');
    check(headers['X-Max-Node-Id']===peer.nodeId && headers['Idempotency-Key']===body.idempotencyKey &&
        body.coordinatorId===peer.nodeId && body.leaseOwner===peer.nodeId,'HEADER_BINDING');
    const envelope=decodeHeader(headers['X-Foreman-Authority']);
    check(pin?.testOnly===true && pin.keyId==='test-only.max-prime.authority.01','TEST_ONLY');
    const g=verifyEnvelope('grant',envelope,pin,origin+nowMs,{offline:true});
    check(hash(envelope)===frozenGrant && same(binding(f),binding(g)) &&
        ['missionId','stepId','attemptId'].every(k=>f[k]===g[k]) &&
        g.expectedVerifierId==='soma-fixture-verifier-v1' && g.runnerManifestHash===hash(manifest),'GRANT_BINDING');
    discovery(snapshot,profile,nowMs,g);
    const o=snapshot.offer;
    const issued=timestamp(g.issuedAt)-origin;
    check(issued>=o.leadershipStartMs && issued<=nowMs &&
        timestamp(g.authorityExpiresAt)-origin<=o.leadershipExpiresMs,'TERM_CHANGED');
    const window=windowAt({leadership:o.leadershipExpiresMs,authority:timestamp(g.authorityExpiresAt)-origin,
        worker:timestamp(g.workerExpiresAt)-origin,local:issued+body.leaseMs,
        deadline:timestamp(f.scope.deadline)-origin,uncertainty:o.uncertaintyMs,
        reliable:o.reliable,start:nowMs});
    check(window.windowSufficient,'INSUFFICIENT_WINDOW');
    return {body,envelope,at:origin+nowMs,offerId:o.offerId,
        leaseExpiresAt:origin+window.safeCutoff,
        review:{grantHash:hash(envelope),snapshotHash:hash(snapshot),term:o.leadershipStartMs,
            issued:o.offerIssuedMs,expires:o.offerExpiresMs,sequence:g.grantSequence},...disabled};
}

export class OfflineWorker {
    constructor(records, restartMs=0) {
        check(uint(restartMs) && uint(origin+restartMs),'CLOCK');
        this.records=records;
        records.interrupt(origin+restartMs);
    }

    reserve(input) {
        const r=this.records;
        // Check the local observation after obtaining the write lock.
        return r.db.transaction(()=>{
            const candidate=assess(input);
            const result=r.persist(candidate);
            const saved=r.read(result.taskId);
            return {...disabled,...result,status:saved.status,leaseExpiresAt:saved.leaseExpiresAt};
        }).immediate();
    }

    renew() { check(false,'RENEWAL_PROHIBITED'); }

    fence(taskId,atMs,reason) {
        check(['CANCELLED','SUPERSEDED','REVOKED','PARTITION','AUTHORITY_LOST'].includes(reason)
            && uint(atMs),'INVALID_FENCE');
        return this.records.transition(taskId,'outcome_unknown',origin+atMs,reason);
    }

    // A successful recheck only returns a simulated observation. A failure
    // permanently fences the attempt, including across a later term or restart.
    recheck(taskId,input) {
        const r=this.records;
        const result=r.db.transaction(()=>{
            const saved=r.read(taskId);
            check(saved?.status==='leased' && saved.review,'FENCED');
            try {
                const now=origin+input.nowMs;
                check(!r.db.prepare('SELECT 1 FROM foreman_conflict WHERE idem=?').get(saved.binding.idempotencyKey),'CONFLICT');
                check(uint(input.nowMs) && now>=saved.lastAt,'CLOCK');
                check(now<saved.leaseExpiresAt,'EXPIRED');
                const next=assess(input);
                check(same(binding(next.body.foreman),saved.binding) && same(saved.envelope,next.envelope) &&
                    saved.review.sequence===next.review.sequence && next.review.term===saved.review.term && next.review.grantHash===saved.review.grantHash &&
                    next.offerId===saved.offerId && next.review.issued===saved.review.issued &&
                    next.review.expires===saved.review.expires && same(saved.body,next.body),'REBOUND');
                check(next.leaseExpiresAt>=saved.leaseExpiresAt,'CLOCK_CHANGED');
                check(saved.leaseExpiresAt-now>=18000,'INSUFFICIENT_WINDOW');
                r.append(saved,'leased',now,'SIMULATED_RECHECK');
                return {...disabled,leaseExpiresAt:saved.leaseExpiresAt};
            } catch(error) {
                const now=uint(input?.nowMs) && uint(origin+input.nowMs) ? origin+input.nowMs : saved.lastAt;
                const reason=typeof error.code==='string' ? error.code : 'INVALID_INPUT';
                r.append(saved,reason==='EXPIRED'?'expired':'outcome_unknown',Math.max(saved.lastAt,now),reason);
                return {error};
            }
        }).immediate();
        if(result.error) throw result.error;
        return result;
    }
}