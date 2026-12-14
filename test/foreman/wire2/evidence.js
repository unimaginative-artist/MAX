// P2.1 Step 3 offline evidence codec. All secrets are deterministic public test data.
import {createHmac,createPrivateKey,createPublicKey,sign,verify,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {hash,sha,same,requireThat as check,uint} from '../../../core/foreman/contract.js';
import {wire,decode,digest,tagged} from './codec.js';
import {domains,schema} from './schema.js';
import {T,signed} from './step2-data.js';

const label='FOREMAN/P2.1/step3/offline-only/';
const source=readFileSync(new URL('../../../docs/foreman-fixture.cjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const tap=["TAP version 13","# Subtest: fixture adds two integers","ok 1 - fixture adds two integers",
    "  ---","  duration_ms: 1.750","  type: 'test'","  ...","1..1","# tests 1","# suites 0",
    "# pass 1","# fail 0","# cancelled 0","# skipped 0","# todo 0","# duration_ms 125.5",""].join('\n');
const iso=t=>new Date(t).toISOString();
const executableHash=sha(label+'node');
const supervisorBuildHash=sha('FOREMAN/P2.1/step1/offline-only/supervisorBuild');
const witnessId='test-only.s3.supervisor';
const isolation=Object.freeze({isolated:true,readOnly:true,externalState:true,fixedRunner:true,
    networkDenied:true,noCredentials:true,modelToolsAbsent:true,providerCounters:true,treeControl:true});
const keys=new Map();
function key(kind){
    const role=['SuccessSeal','FailureSeal'].includes(kind)?'Worker':kind;
    const keyId='test-only.step3.'+role;
    if(!keys.has(role)){
        const secret=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+sha(label+keyId),'hex'),format:'der',type:'pkcs8'});
        keys.set(role,{secret,keyId,publicKey:createPublicKey(secret)});
    }
    return keys.get(role);
}
function seal(kind,payload){
    const {keyId,secret}=key(kind);
    const msg={keyId,payload};
    const env={...msg,signature:sign(null,tagged(domains[kind],msg),secret).toString('base64url')};
    return decode(kind+'Envelope',wire(env));
}
function authenticate(kind,env){
    const {keyId,publicKey}=key(kind);
    check(env?.keyId===keyId&&verify(null,tagged(domains[kind],{keyId,payload:env.payload}),publicKey,
        Buffer.from(env.signature,'base64url')),kind==='Witness'?'WITNESS':'SIGNATURE');
    decode(kind+'Envelope',wire(env));
    return env.payload;
}
function artifact(s){
    const buf=Buffer.from(s);
    return {encoding:'base64',byteCount:buf.length,sha256:sha(buf),data:buf.toString('base64')};
}
function observation(bindingHash,process,artifacts){
    const refs=Object.fromEntries(Object.entries(artifacts).map(([name,a])=>[name,{sha256:a.sha256,byteCount:a.byteCount}]));
    return {bindingHash,...process,artifacts:refs};
}
export function mac(r){
    const {taskId,workerId,kind,resultHash,verifiedAt,promotionBundle}=r;
    return createHmac('sha256',Buffer.from(sha(label+'receipt'),'hex'))
        .update(wire({taskId,workerId,kind,resultHash,verifiedAt,promotionBundle})).digest('hex');
}
export function simulate(){
    return {stdout:tap,stderr:'',input:source,after:source,exitCode:0,signal:null,timedOut:false,cancelled:false,
        startedMs:T+400,exitedMs:T+1400,stoppedMs:T+1500,remainingDescendants:0,
        executions:1,scopeClean:true,stdoutTruncated:false,stderrTruncated:false,
        isolation:{...isolation},resources:{cpuMicros:2500,peakRamBytes:2097152,elapsedMs:1000},
        tokens:0,providerCalls:0,paidCostMicrousd:0};
}
function cleanMetrics(o){
    return o.providerCalls===0&&o.tokens===0&&o.paidCostMicrousd===0&&same(o.isolation,isolation)&&
        uint(o.resources?.cpuMicros)&&uint(o.resources?.peakRamBytes)&&o.resources.peakRamBytes>0&&
        o.resources.peakRamBytes<=1073741824&&o.resources.elapsedMs===o.exitedMs-o.startedMs;
}
export function classify(o){
    if(!uint(o.stoppedMs)||o.remainingDescendants!==0||o.stoppedMs<o.exitedMs||
        o.stoppedMs-o.exitedMs>3000)return 'STOP_UNPROVEN';
    if(o.cancelled===true)return 'CANCELLED';
    if(o.timedOut===true||o.exitedMs-o.startedMs>15000)return 'TIMEOUT';
    if(!cleanMetrics(o)||o.input!==source||o.after!==o.input||!o.scopeClean)return 'POLICY_VIOLATION';
    if(o.exitCode!==0||o.signal!==null||o.timedOut!==false||o.cancelled!==false||o.executions!==1||
        o.stdoutTruncated!==false||o.stderrTruncated!==false||o.stdout!==tap||o.stderr!=='')return 'CHECK_FAILED';
    return 'CHECK_PASSED';
}
function measures(row,at){
    const base=[...row.claim.issue,...row.claim.claim,...(row.launch||[])];
    const sealPair=base.slice(-2).map(({payload:m})=>signed('Measurement',{...m,stage:'seal',observedMs:at,
        capacity:null,clock:{...m.clock,sampledMs:at,monotonicMs:at-T,mappedMs:at},
        continuityHash:hash({at,hostId:m.hostId,prior:m.continuityHash})}));
    const measurements=[...base,...sealPair];
    const g=row.grant.payload;
    const timing={firstReceiptMs:row.first.firstReceiptMs,localTimeoutMs:row.first.firstReceiptMs+60000,
        termExpiresMs:row.claim.term.payload.expiresMs,authorityExpiresMs:Date.parse(g.authorityExpiresAt),
        workerExpiresMs:Date.parse(g.workerExpiresAt),deadlineMs:Date.parse(row.request.foreman.scope.deadline),
        uncertaintyMs:row.claim.U,cutoffMs:row.claim.cutoffMs,measurementHashes:measurements.map(hash)};
    return {measurements,timing};
}
function supervise(row,history,o,links,at){
    // Direct simulated readback only. No API for signing externally supplied digests.
    const {scope}=row.request.foreman;
    const {startedMs,exitedMs,stoppedMs,remainingDescendants,resources,isolation,
        providerCalls,tokens,paidCostMicrousd,exitCode,signal,timedOut,stdoutTruncated,stderrTruncated,executions,scopeClean}=o;
    const process={environment:{platform:'win32',nodeVersion:'synthetic-24',executableHash},
        cwd:row.request.cwd,runner:scope.testPlan.runner,argv:scope.testPlan.argv,baseCommit:scope.baseCommit,
        beforeHash:sha(o.input),afterHash:sha(o.after),scopeClean,noChange:o.input===o.after,
        executions,exitCode,signal,timedOut,stdoutTruncated,stderrTruncated};
    const artifacts={input:artifact(o.input),stdout:artifact(o.stdout),stderr:artifact(o.stderr)};
    const obs=observation(links.bindingHash,process,artifacts);
    const available=typeof exitCode==='number'&&artifacts.input.byteCount===146&&
        artifacts.stdout.byteCount<=40000&&artifacts.stderr.byteCount<=8000;
    if(available)decode('Observation',wire(obs));
    const observationHash=available?digest('FOREMAN-observation-v1',obs):null;
    const measured={resources,isolation,providerCalls,tokens,paidCostMicrousd};
    const witness=seal('Witness',{...links,observationHash,witnessId,supervisorBuildHash,executableHash,
        ...measured,startedMs,exitedMs,stoppedMs,remainingDescendants,observedMs:at});
    return {witness,process,artifacts,measured,obs:available?obs:null};
}
export function makeBundle(row,events,o,at,reason){
    const binding=row.claim.binding;
    const history={binding,events};
    const {measurements,timing}=measures(row,at);
    const links={bindingHash:hash(binding),historyHash:digest('FOREMAN-history-v1',history),timingHash:hash(timing)};
    const last=events.at(-1),count=events.length;
    const terminalStatus=['completed','denied','interrupted','failed','cancelled'].includes(last.state)?last.state:null;
    const denied=terminalStatus==='denied';
    const capture=o?supervise(row,history,o,links,at+1):null;
    const witness=capture?.witness??null;
    const witnessHash=witness?hash(witness):null;
    const common={version:1,...links,count,firstSequence:1,lastSequence:count,terminalStatus,reason,witnessHash,sealedMs:at+2};
    const detail={history,measurements,timing,witness};
    if(terminalStatus!=='completed'){
        const noLaunch=denied?seal('NoLaunch',{journalId:'test-only.launch',bindingHash:links.bindingHash,
            historyHash:links.historyHash,lastSequence:count,journalSequence:count,originId:row.first.originId,
            continuityHash:hash({events,first:row.first,markerAbsent:true}),markerAbsent:true,observedMs:at+1}):null;
        const disposition=(!terminalStatus||terminalStatus==='interrupted')?'outcome_unknown':terminalStatus;
        const failureSeal=seal('FailureSeal',{...common,disposition,resultCoreHash:null,noLaunchHash:noLaunch?hash(noLaunch):null});
        return {detail:{...detail,noLaunch,failureSeal},retainedObservation:capture?.obs??null};
    }
    check(classify(o)==='CHECK_PASSED','SEMANTICS');
    const {schemaVersion,extensionHash,stagedPairHash,somaGoalId,termId,offerId,cutoffMs,...ids}=binding;
    const {command,cwd,foreman}=row.request;
    const core={...ids,...capture.process,...capture.measured,artifacts:capture.artifacts,
        policyVersion:foreman.policy.policyVersion,sourceSequence:count,executionWitnessId:witnessId,witnessHash,
        startedAt:iso(o.startedMs),finishedAt:iso(o.exitedMs),treeStoppedAt:iso(o.stoppedMs),effectiveExpiry:iso(cutoffMs),
        failures:[],checks:{tests:1,passed:1,failed:0,cancelled:0,skipped:0,todo:0}};
    const resultCore={command,cwd,code:o.exitCode,stdout:o.stdout,stderr:o.stderr,foremanEvidence:core};
    const resultCoreHash=digest('FOREMAN-result-core-v1',resultCore);
    const workerSeal=seal('SuccessSeal',{...common,resultCoreHash,noLaunchHash:null,disposition:'completed'});
    const result={...resultCore,foremanEvidence:{...core,workerSeal}};
    const {taskId,workerId,coordinatorId,idempotencyKey}=binding;
    const receipt={protocolVersion:2,taskId,workerId,coordinatorId,idempotencyKey,kind:'verify',result,
        resultHash:hash(result),verifiedAt:iso(at+3),promotionBundle:null,governance:null,signatureAlgorithm:'hmac-sha256'};
    receipt.signature=mac(receipt);
    return {detail:{...detail,receipt},retainedObservation:null};
}

function validateHistory(events){
    const normal=['reserved','preflight','launch_marked','launched','exited','tree_stopped','completed'];
    const normalReasons=['RESERVED','PREFLIGHT_OK','LAUNCH_MARKED','START_OBSERVED','EXIT_OBSERVED','TREE_STOPPED','CHECK_PASSED'];
    let cause=null;
    for(const [i,e] of events.entries()){
        check(e.sourceSequence===i+1&&e.elapsedMs===e.utcMs-events[0].utcMs&&
            (!i||e.utcMs>=events[i-1].utcMs),'HISTORY');
        const terminal=i===events.length-1;
        if(terminal&&((e.state==='denied'&&(i===1||i===2))||(e.state==='interrupted'&&i>=1&&i<=6)))continue;
        if(terminal&&i===6&&['failed','cancelled'].includes(e.state)){
            check(e.reason===cause,'HISTORY');
            continue;
        }
        check(e.state===normal[i],'HISTORY');
        if((i===4||i===5)&&e.reason!==normalReasons[i])cause??=e.reason;
        check(e.reason===(cause??normalReasons[i]),'HISTORY');
    }
}
export function review(row,bundle){
    const {detail:d,retainedObservation:retained}=bundle;
    const {history,timing,measurements,witness,receipt:r}=d;
    const {binding,events}=history;
    check(same(binding,row.claim.binding),'BINDING');
    decode('History',wire(history));
    validateHistory(events);
    const end=events.at(-1);
    const terminal=['completed','denied','cancelled','failed','interrupted'].includes(end.state)?end.state:null;
    check(!!r===(terminal==='completed')&&!!r!==!!d.failureSeal,'DISPOSITION');
    const env=r?r.result.foremanEvidence.workerSeal:d.failureSeal;
    const s=authenticate(r?'SuccessSeal':'FailureSeal',env);
    check(s.terminalStatus===terminal&&(!terminal||s.reason===end.reason),'DISPOSITION');
    check(s.historyHash===digest('FOREMAN-history-v1',history)&&s.bindingHash===hash(binding),'HISTORY');
    check(s.count===events.length&&s.lastSequence===end.sourceSequence&&s.timingHash===hash(timing),'SEAL');
    const at=s.sealedMs-2;
    check(at>=end.utcMs&&s.sealedMs<binding.cutoffMs,'CUTOFF');
    check(same(measures(row,at),{timing,measurements}),'MEASUREMENT');
    const w=witness?authenticate('Witness',witness):null;
    check(s.witnessHash===(w?hash(witness):null),'SEAL');
    if(w){
        check(w.witnessId===witnessId&&w.supervisorBuildHash===supervisorBuildHash&&w.executableHash===executableHash&&
            w.bindingHash===s.bindingHash&&w.timingHash===s.timingHash&&w.historyHash===s.historyHash&&
            w.observedMs===at+1,'WITNESS');
        check(w.startedMs===events[3]?.utcMs&&w.exitedMs===events[4]?.utcMs,'MEASUREMENT');
        if(events[5]?.state==='tree_stopped')check(w.stoppedMs===events[5].utcMs&&w.remainingDescendants===0&&
            w.stoppedMs-w.exitedMs<=3000,'STOP_UNPROVEN');
        if(s.reason==='STOP_UNPROVEN')check(w.stoppedMs===null||w.remainingDescendants!==0||
            w.stoppedMs<w.exitedMs||w.stoppedMs-w.exitedMs>3000,'STOP_UNPROVEN');
    }
    if(!r){
        decode('FailureDetail',wire(d));
        if(terminal==='denied'){
            const n=authenticate('NoLaunch',d.noLaunch);
            check(n.journalId==='test-only.launch'&&n.observedMs===at+1&&
                n.historyHash===s.historyHash&&n.bindingHash===s.bindingHash&&n.lastSequence===events.length&&
                n.journalSequence>=n.lastSequence&&n.originId===row.first.originId&&
                n.continuityHash===hash({events,first:row.first,markerAbsent:true}),'LAUNCH_UNKNOWN');
        }
        if(w?.observationHash){
            check(retained&&retained.bindingHash===s.bindingHash&&
                digest('FOREMAN-observation-v1',retained)===w.observationHash,'OBSERVATION');
            decode('Observation',wire(retained));
        }else check(retained===null,'OBSERVATION');
        if(s.reason==='POLICY_VIOLATION'&&retained)check(!cleanMetrics(w)||!retained.scopeClean||
            !retained.noChange||retained.beforeHash!==sha(source),'MEASUREMENT');
        return s.disposition;
    }
    check(w&&cleanMetrics(w)&&w.exitedMs-w.startedMs<=15000,'MEASUREMENT');
    const {result}=r;
    const {workerSeal,...core}=result.foremanEvidence;
    const observed=Object.fromEntries(Object.keys(schema.definitions.Process.properties).map(k=>[k,core[k]]));
    const obs=observation(s.bindingHash,observed,core.artifacts);
    check(digest('FOREMAN-observation-v1',obs)===w.observationHash,'OBSERVATION');
    check(digest('FOREMAN-result-core-v1',{...result,foremanEvidence:core})===s.resultCoreHash,'RESULT_BINDING');
    decode('Detail',wire(d));
    check(r.resultHash===hash(result)&&timingSafeEqual(Buffer.from(r.signature,'hex'),Buffer.from(mac(r),'hex')),'MAC');
    for(const k of ['taskId','workerId','coordinatorId','idempotencyKey'])check(r[k]===binding[k],'BINDING');
    for(const k of Object.keys(binding))if(Object.hasOwn(core,k))check(core[k]===binding[k],'BINDING');
    for(const k of ['isolation','resources','tokens','providerCalls','paidCostMicrousd'])check(same(w[k],core[k]),'MEASUREMENT');
    check(core.executionWitnessId===w.witnessId&&core.witnessHash===s.witnessHash&&core.sourceSequence===s.count&&
        core.environment.executableHash===w.executableHash&&core.startedAt===iso(w.startedMs)&&
        core.finishedAt===iso(w.exitedMs)&&core.treeStoppedAt===iso(w.stoppedMs)&&core.effectiveExpiry===iso(binding.cutoffMs)&&
        r.verifiedAt===iso(at+3)&&at+3<binding.cutoffMs,'BINDING');
    check(core.beforeHash===sha(source)&&core.afterHash===core.beforeHash&&core.artifacts.input.sha256===core.beforeHash&&
        core.artifacts.stdout.sha256===sha(result.stdout)&&core.artifacts.stderr.sha256===sha(result.stderr)&&
        result.stdout===tap&&result.stderr==='','SEMANTICS');
    return 'completed';
}

// Linked audit only. It cannot produce or replace a terminal bundle.
export function recoveryAudit(row,events,prior,proof=null){
    const history={binding:row.claim.binding,events};
    return seal('Recovery',{bindingHash:hash(history.binding),historyHash:digest('FOREMAN-history-v1',history),
        priorSealHash:prior?hash(prior):null,journalSequence:events.length+1,originId:row.first.originId,
        observedMs:proof?proof.payload.observedMs+1:row.claim.cutoffMs+1,
        reason:proof?'TREE_STOPPED':'RESTART_UNKNOWN',proofHash:proof?hash(proof):null});
}
export function simulateStopProof(bundle){
    const d=bundle.detail;
    check(d.failureSeal?.payload.disposition==='outcome_unknown','DISPOSITION');
    const s=d.failureSeal.payload;
    return seal('Witness',{bindingHash:s.bindingHash,historyHash:s.historyHash,timingHash:s.timingHash,
        witnessId,supervisorBuildHash,executableHash,observationHash:null,startedMs:null,exitedMs:null,
        stoppedMs:T+31000,observedMs:T+31010,remainingDescendants:0,isolation:null,resources:null,
        providerCalls:null,tokens:null,paidCostMicrousd:null});
}
export function verifyStop(row,bundle,audit,proof){
    const d=bundle.detail;
    const a=authenticate('Recovery',audit);
    const w=authenticate('Witness',proof);
    const s=d.failureSeal.payload;
    check(s.disposition==='outcome_unknown'&&a.reason==='TREE_STOPPED'&&a.proofHash===hash(proof)&&
        a.priorSealHash===hash(d.failureSeal)&&a.historyHash===s.historyHash&&a.bindingHash===s.bindingHash&&
        a.journalSequence>s.count&&a.originId===row.first.originId&&
        w.timingHash===s.timingHash&&w.historyHash===s.historyHash&&w.bindingHash===s.bindingHash&&
        w.witnessId===witnessId&&w.supervisorBuildHash===supervisorBuildHash&&
        uint(w.stoppedMs)&&w.stoppedMs>=s.sealedMs&&w.stoppedMs<=w.observedMs&&w.observedMs<=a.observedMs&&
        w.remainingDescendants===0,'STOP_UNPROVEN');
}
