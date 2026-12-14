// Offline Phase 4 model. No process adapter, transport, operational DB or key input.
import Database from 'better-sqlite3';
import {createHmac} from 'node:crypto';
import {OfflineWorker} from './authority.js';
import {ForemanRecords} from './records.js';
import {canonical, exact, hash, requireThat as check, same, sha, uint} from './contract.js';

const epoch=Date.parse('2026-01-01T00:00:00Z');
const iso=ms=>new Date(ms).toISOString();
const environment={platform:'win32',nodeVersion:'synthetic-b-24',executableHash:sha('FOREMAN B simulated node v1')};
const witness='test-only.machine_b.phase4';
const keyLabel='FOREMAN/v0.2/offline-only/machine_b/phase4/vector-1';
const flags='isolated readOnly externalState fixedRunner networkDenied noCredentials modelToolsAbsent providerCounters treeControl';
const disabled={synthetic:true,executionAllowed:false,dispatchAllowed:false,acceptedMission:false};

function artifact(value,max){
    check(typeof value==='string' && Buffer.byteLength(value)<=max,'OUTPUT_LIMIT');
    const bytes=Buffer.from(value);
    check(bytes.toString()===value,'ENCODING');
    return {encoding:'base64',byteCount:bytes.length,sha256:sha(bytes),data:bytes.toString('base64')};
}
function preflight(o,scope){
    exact(o,'mode isolation cwd argv environment input baseCommit stateRoot env shell tools');
    check(o.mode==='simulation' && o.shell===false && o.cwd==='fixture-root' &&
        same(o.argv,scope.testPlan.argv),'FIXED_RUNNER');
    exact(o.isolation,flags);
    for(const flag of flags.split(' ')) check(o.isolation[flag]===true,'ISOLATION_'+flag);
    check(o.stateRoot==='external-memory' && same(o.env,{}) && same(o.tools,[]) &&
        same(o.environment,environment),'ENVIRONMENT');
    check(o.baseCommit===scope.baseCommit && typeof o.input==='string' &&
        Buffer.byteLength(o.input)===146 && sha(o.input)===scope.inputs[0].sha256,'REVISION');
}
function collect(r,o,p){
    exact(p,'stdout stderr exitCode signal timedOut stdoutTruncated stderrTruncated executions resources providerCalls tokens paidCostMicrousd end stop verified continuous descendants stopConfirmed authority writes after');
    const {scope,policy,missionId,stepId,attemptId}=r.body.foreman;
    const {stdout,stderr,exitCode,signal,timedOut,stdoutTruncated,stderrTruncated,executions,
        resources,providerCalls,tokens,paidCostMicrousd,end,stop,verified}=p;
    check(p.continuous===true && [end,stop,verified].every(uint) &&
        r.lastAt<end && end<=stop && stop<=verified && verified<r.leaseExpiresAt,'CLOCK');
    check(p.descendants===0 && p.stopConfirmed===true && stop-end<=3000,'TREE_UNPROVEN');
    check(p.authority==='current','AUTHORITY_LOST');
    check(timedOut===false && end-r.lastAt<=scope.testPlan.timeoutMs,'TIMEOUT');
    check(executions===1 && exitCode===0 && signal===null,'PROCESS');
    check(p.writes===0 && p.after===o.input,'SCOPE');
    check(providerCalls===0 && tokens===0 && paidCostMicrousd===0,'INFERENCE');
    exact(resources,'cpuMicros peakRamBytes elapsedMs');
    check(uint(resources.cpuMicros) && uint(resources.peakRamBytes) && resources.peakRamBytes>0 &&
        resources.elapsedMs===end-r.lastAt,'RESOURCES');
    check(stdoutTruncated===false && stderrTruncated===false,'TRUNCATED');
    const limits=scope.resourceCeilings;
    const artifacts={input:artifact(o.input,146),stdout:artifact(stdout,limits.stdoutBytes),
        stderr:artifact(stderr,limits.stderrBytes)};
    // Only this one deterministic synthetic trace is permitted, including both durations.
    const name=scope.testPlan.expectedTest;
    const tap=['TAP version 13','# Subtest: '+name,'ok 1 - '+name,'  ---','  duration_ms: 2.875',
        "  type: 'test'",'  ...','1..1','# tests 1','# suites 0','# pass 1','# fail 0',
        '# cancelled 0','# skipped 0','# todo 0','# duration_ms 135.5',''].join('\n');
    check(stderr==='' && stdout===tap,'TAP');
    return {...r.binding,missionId,stepId,attemptId,taskId:r.taskId,grantHash:r.review.grantHash,
        sourceSequence:r.sourceSequence+1,policyDigest:policy.policyDigest,policyVersion:policy.policyVersion,
        runnerManifestHash:r.envelope.grant.runnerManifestHash,executionWitnessId:witness,
        startedAt:iso(r.lastAt),finishedAt:iso(end),treeStoppedAt:iso(stop),effectiveExpiry:iso(r.leaseExpiresAt),
        baseCommit:o.baseCommit,beforeHash:artifacts.input.sha256,afterHash:sha(p.after),noChange:true,
        scopeClean:true,cwd:o.cwd,runner:scope.testPlan.runner,argv:o.argv,environment:o.environment,
        artifacts,isolation:o.isolation,executions,exitCode,signal,timedOut,stdoutTruncated,stderrTruncated,
        failures:[],checks:{tests:1,passed:1,failed:0,skipped:0,cancelled:0,todo:0},
        resources,providerCalls,tokens,paidCostMicrousd};
}

function original(r,e,p){
    const {taskId,workerId,idempotencyKey,coordinatorId}=e;
    const result={command:r.body.command,cwd:e.cwd,code:e.exitCode,stdout:p.stdout,stderr:p.stderr,foremanEvidence:e};
    const signed={taskId,workerId,kind:'verify',resultHash:hash(result),verifiedAt:iso(p.verified),promotionBundle:null};
    const signature=createHmac('sha256',Buffer.from(sha(keyLabel),'hex')).update(canonical(signed)).digest('hex');
    return {protocolVersion:2,...signed,idempotencyKey,coordinatorId,result,governance:null,
        signatureAlgorithm:'hmac-sha256',signature};
}

export function simulate(admission,observation){
    const {setup,process:p}=structuredClone(observation);
    const db=new Database(':memory:');
    try {
        const records=new ForemanRecords(db,()=> 'synthetic-b-phase4-001');
        const worker=new OfflineWorker(records);
        const {taskId}=worker.reserve(admission);
        const start=structuredClone(admission);
        start.nowMs=start.snapshot.offer.nowMs=1000;
        let started=false;
        try {
            preflight(setup,admission.body.foreman.scope);
            worker.recheck(taskId,start);
            started=true;
            const r=records.read(taskId);
            const evidence=collect(r,setup,p);
            r.receipt=original(r,evidence,p);
            // Detached review projection only. Never transition a runtime task.
            records.append(r,'completed',p.verified,'SYNTHETIC_ONLY');
            const {receipt}=records.read(taskId);
            return {...disabled,receipt,events:records.events(taskId),receiptHash:hash(receipt),
                resultHash:hash(receipt.result),evidenceHash:hash(receipt.result.foremanEvidence),
                trust:{witness,environment:{...environment},keyLabel,continuous:true,
                    uncertaintyMs:start.snapshot.offer.uncertaintyMs}};
        } catch(error) {
            const saved=records.read(taskId);
            const reason=typeof error.code==='string' ? error.code : 'INVALID';
            if(saved.status==='leased') records.transition(taskId,started?'outcome_unknown':'failed',
                started && uint(p?.verified) ? Math.max(saved.lastAt,p.verified) : saved.lastAt,reason);
            return {...disabled,receipt:null,started,reason:error.code||'INVALID',events:records.events(taskId)};
        }
    } finally { db.close(); }
}
