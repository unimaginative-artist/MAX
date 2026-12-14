// Deterministic, public, non-operational vectors. No private key input or disk/network state.
import {createPrivateKey,createPublicKey,sign,createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {hash,sha,requestHash} from '../../../core/foreman/contract.js';
import {domains,manifest,features} from './schema.js';
import {digest,tagged,wire,headerBytes} from './codec.js';

const T=Date.parse('2026-01-01T00:00:00.000Z');
const iso=ms=>new Date(T+ms).toISOString();
const source=readFileSync(new URL('../../../docs/foreman-fixture.cjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const fixture=JSON.parse(readFileSync(new URL('../../../docs/foreman/request.vector.json',import.meta.url)));
const stream=["TAP version 13","# Subtest: fixture adds two integers","ok 1 - fixture adds two integers",
    "  ---","  duration_ms: 000001.123456789012","  type: 'test'","  ...","1..1","# tests 1","# suites 0",
    "# pass 1","# fail 0","# cancelled 0","# skipped 0","# todo 0","# duration_ms 000120.123456789012",""].join('\r\n');
const keyLabel='FOREMAN/P2.1/step1/offline-only/';
const bytes=s=>({sha256:sha(s),byteCount:Buffer.byteLength(s)});
const artifact=s=>({...bytes(s),encoding:'base64',data:Buffer.from(s).toString('base64')});
const cases=['positive','denial','prefix','crashAfterFlush','lostAck'];
const states=['reserved','preflight','launch_marked','launched','exited','tree_stopped','completed'];
const reasons=['RESERVED','PREFLIGHT_OK','LAUNCH_MARKED','START_OBSERVED','EXIT_OBSERVED','TREE_STOPPED','CHECK_PASSED'];

function example(name,keys){
    const denied=name==='denial',prefix=name==='prefix',lost=name==='lostAck',crash=name==='crashAfterFlush';
    const long=name==='positive';
    const id=x=>('test-only.'+name+'.'+x).padEnd(long?128:0,'x');
    function signed(type,payload){
        const role=type==='Measurement'?type+'.'+payload.hostId:type;
        const keyId=('test-only.'+role).padEnd(128,'x');
        const seed=sha(keyLabel+keyId);
        const key=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+seed,'hex'),type:'pkcs8',format:'der'});
        keys[keyId]={type,keyId,publicKeyHex:createPublicKey(key).export({type:'spki',format:'der'}).subarray(-32).toString('hex')};
        const body={keyId,payload};
        return {...body,signature:sign(null,tagged(domains[type],body),key).toString('base64url')};
    }
    const pair={version:1};
    for(const field of ['primeBuild','somaBuild','workerBuild','supervisorBuild','journalBuild','storageBuild','configuration','dependency'])
        pair[field+'Hash']=sha(keyLabel+field);
    const stagedPairHash=hash(pair);
    const profile={version:1,cpuWindowMs:1000,minCpuBasisPoints:2000,minRamBytes:536870912,minDiskBytes:268435456,
        ramReserveBytes:268435456,diskReserveBytes:134217728,maxClockAgeMs:5000,maxUncertaintyMs:1000,
        maxObservationAgeMs:2000,maxOfferMs:5000,termMs:30000,runtimeMs:15000,shutdownMs:3000,reserveMs:4000,
        worstMs:3500,marginMs:500,sampleCount:10,loadEnvelopeHash:sha('synthetic-load'),
        measurementReportHash:sha('illustration-only'),clockRulesHash:sha('illustrative-U-1000'),expiresMs:T+90000};
    const profileHash=hash(profile),extensionHash=hash(manifest);
    const {coordinatorId,workerId,policy}=fixture.foreman;
    const {policyDigest,policyVersion}=policy;
    const scope={...fixture.foreman.scope,deadline:iso(60000),requiredFeatures:features};
    const scopeHash=hash(scope),runnerManifestHash=sha('offline-only-runner');
    const identity={coordinatorId,workerId,missionId:id('mission'),somaGoalId:id('goal'),stepId:id('step'),
        attemptId:id('attempt'),idempotencyKey:id('idem'),leaseEpoch:1};
    const termId=id('term'),offerId=id('offer'),authorizationId=id('approval'),expectedVerifierId=id('verifier');
    const approval=signed('Approval',{authorizationId,stagedPairHash,operatorId:id('operator'),scopeHash,expiresMs:T+90000,uses:1});
    const term=signed('Term',{coordinatorId,termId,leaseEpoch:1,startsMs:T,expiresMs:T+30000,stagedPairHash});
    const capacity={cpuWindowMs:1000,availableCpuBasisPoints:4000,availableRamBytes:1073741824,
        diskHeadroomBytes:536870912,freeSlots:1,gpuRequired:0};
    const offer=signed('Offer',{workerId,coordinatorId,offerId,issuedMs:T,expiresMs:T+5000,observedMs:T,
        capacity,profileHash,policyDigest,runnerManifestHash,stagedPairHash});
    const common={...identity,schemaVersion:2,extensionHash,stagedPairHash,profileHash,policyDigest,runnerManifestHash,
        scopeHash,expectedVerifierId,termId,termHash:hash(term),offerId,offerHash:hash(offer),requiredFeatures:features,
        authorizationId,authorizationHash:hash(approval)};
    const request={...fixture,idempotencyKey:identity.idempotencyKey,foreman:{...common,scope,policy,parentId:null}};
    const req=request.foreman.requestHash=requestHash(request);
    const grant=signed('Grant',{...common,requestHash:req,taskId:null,grantSequence:1,issuedAt:iso(0),
        authorityExpiresAt:iso(30000),workerExpiresAt:iso(60000)});
    const grantHash=hash(grant),taskId=id('task'),cutoffMs=T+29000;
    const binding={...identity,schemaVersion:2,extensionHash,stagedPairHash,taskId,requestHash:req,
        grantHash,policyDigest,runnerManifestHash,termId,offerId,cutoffMs};
    if(name==='refusal')return {request,grant,audit:signed('Refusal',{requestHash:req,grantHash,workerId,observedMs:T+60,reason:'ADMISSION_DENIED'})};
    const events=[100,200,300,400,1400,1500,1600].slice(0,denied?2:prefix?3:7).map((ms,i)=>({
        sourceSequence:i+1,utcMs:T+ms,elapsedMs:ms-100,state:states[i],reason:reasons[i]}));
    if(denied)Object.assign(events[1],{state:'denied',reason:'ADMISSION_DENIED'});
    const history={binding,events},bindingHash=hash(binding),historyHash=digest('FOREMAN-history-v1',history);
    const claimContinuity={continuityProofHash:sha(id('continuous')),firstReceiptMs:T+50,originId:id(workerId),receiptMonotonicMs:50};
    const measurements=[];
    const stages={issue:0,claim:100};
    if(!denied)stages.launch=290;
    // Prefix crash affects the simulated launcher only. Trusted clocks and journal survive.
    stages.seal=denied?210:prefix?355:1610;
    for(const [stage,ms] of Object.entries(stages))for(const hostId of [workerId,coordinatorId]){
        const b=hostId===workerId;
        const clock={sourceId:id('clock'),originId:id(hostId),sampledMs:T+ms,monotonicMs:ms,mappedMs:T+ms,
            ageMs:0,errorMs:100,driftMs:20,reliable:true};
        measurements.push(signed('Measurement',{hostId,requestHash:req,termId,offerId,stage,observedMs:T+ms,clock,
            capacity:b&&stage!=='seal'?{...capacity,availableCpuBasisPoints:4000-ms}:null,
            slotOwned:b&&stage!=='issue',continuityHash:b&&stage==='claim'?hash(claimContinuity):sha(id(stage+hostId))}));
    }
    const timing={firstReceiptMs:T+50,localTimeoutMs:T+60050,termExpiresMs:T+30000,authorityExpiresMs:T+30000,
        workerExpiresMs:T+60000,deadlineMs:T+60000,uncertaintyMs:1000,cutoffMs,measurementHashes:measurements.map(hash)};
    const timingHash=hash(timing),detail={history,timing,measurements};
    const seal={version:1,bindingHash,historyHash,count:events.length,firstSequence:1,lastSequence:events.length,timingHash};
    const shared={pair,profile,approval,term,offer,request,grant,authorityHeader:headerBytes(wire(grant)),claimContinuity};
    if(denied||prefix){
        const noLaunch=denied?signed('NoLaunch',{journalId:id('launchJournal'),bindingHash,historyHash,lastSequence:2,
            journalSequence:2,originId:id(workerId),continuityHash:sha(id('denial-through-2')),markerAbsent:true,observedMs:T+215}):null;
        const failureSeal=signed('FailureSeal',{...seal,terminalStatus:denied?'denied':null,
            disposition:denied?'denied':'outcome_unknown',reason:denied?'ADMISSION_DENIED':'RESTART_UNKNOWN',
            witnessHash:null,resultCoreHash:null,noLaunchHash:denied?hash(noLaunch):null,sealedMs:T+(denied?220:360)});
        const failureDetail={...detail,witness:null,noLaunch,failureSeal};
        const recovery=prefix?signed('Recovery',{bindingHash,historyHash,priorSealHash:hash(failureSeal),
            journalSequence:4,observedMs:T+370,originId:id(workerId),reason:'RESTART_UNKNOWN',proofHash:null}):null;
        return {...shared,failureDetail,recovery,expected:{completions:0,slotHeld:prefix,verdict:null}};
    }
    const executableHash=sha('test-only.node');
    const processFields={environment:{platform:'win32',nodeVersion:id('node'),executableHash},cwd:request.cwd,runner:'node',
        argv:scope.testPlan.argv,baseCommit:scope.baseCommit,beforeHash:sha(source),afterHash:sha(source),
        scopeClean:true,noChange:true,executions:1,exitCode:0,signal:null,timedOut:false,stdoutTruncated:false,stderrTruncated:false};
    const observation={bindingHash,...processFields,artifacts:{input:bytes(source),stdout:bytes(stream),stderr:bytes('')}};
    const observationHash=digest('FOREMAN-observation-v1',observation);
    const observed={providerCalls:0,tokens:0,paidCostMicrousd:0,
        isolation:{isolated:true,readOnly:true,externalState:true,fixedRunner:true,networkDenied:true,noCredentials:true,
            modelToolsAbsent:true,providerCounters:true,treeControl:true},
        resources:{cpuMicros:3125,peakRamBytes:1048576,elapsedMs:1000}};
    const witnessId=id('witness');
    const witness=signed('Witness',{...observed,bindingHash,historyHash,observationHash,timingHash,witnessId,
        supervisorBuildHash:pair.supervisorBuildHash,executableHash,startedMs:T+400,exitedMs:T+1400,stoppedMs:T+1500,
        remainingDescendants:0,observedMs:T+1620});
    const witnessHash=hash(witness);
    const {somaGoalId,...worker}=identity;
    const core={...worker,...processFields,...observed,taskId,requestHash:req,grantHash,sourceSequence:7,policyDigest,
        policyVersion,runnerManifestHash,executionWitnessId:witnessId,startedAt:iso(400),finishedAt:iso(1400),
        treeStoppedAt:iso(1500),effectiveExpiry:iso(29000),artifacts:{input:artifact(source),stdout:artifact(stream),stderr:artifact('')},
        failures:[],checks:{tests:1,passed:1,failed:0,skipped:0,cancelled:0,todo:0},witnessHash};
    const resultCore={command:request.command,cwd:request.cwd,code:0,stdout:stream,stderr:'',foremanEvidence:core};
    const resultCoreHash=digest('FOREMAN-result-core-v1',resultCore);
    const workerSeal=signed('SuccessSeal',{...seal,terminalStatus:'completed',disposition:'completed',reason:'CHECK_PASSED',
        witnessHash,resultCoreHash,noLaunchHash:null,sealedMs:T+1650});
    const result={...resultCore,foremanEvidence:{...core,workerSeal}};
    const macFields={taskId,workerId,kind:'verify',resultHash:hash(result),verifiedAt:iso(1700),promotionBundle:null};
    const signature=createHmac('sha256',Buffer.from(sha(keyLabel+'receipt'),'hex')).update(wire(macFields)).digest('hex');
    const receipt={protocolVersion:2,...macFields,idempotencyKey:identity.idempotencyKey,coordinatorId,result,
        governance:null,signatureAlgorithm:'hmac-sha256',signature};
    const {missionId,stepId,leaseEpoch,attemptId}=identity;
    const slot={missionId,stepId,leaseEpoch};
    const decisionEnvelope=signed('Decision',{...slot,attemptId,taskId,requestHash:req,receiptHash:hash(receipt),
        evidenceHash:hash(result.foremanEvidence),sourceSequence:7,verifierId:expectedVerifierId,
        verifierBuild:id('build'),decidedAt:iso(2200),verdict:'accepted',reason:'EVIDENCE_VERIFIED',nextStep:'keep_disabled'});
    const decisionEnvelopeHash=hash(decisionEnvelope);
    const completed={...shared,observation,detail:{...detail,witness,receipt},publishedMs:T+1800};
    if(crash)return {...completed,decisionEnvelope,flushObservedMs:T+2300,crashMs:T+2310,reopenMs:T+30000,
        expected:{completions:0,quarantine:true,proof:null}};
    const point={transactionId:id('transaction'),journalId:id('journal'),journalSequence:7,bindingHash};
    const commitProofEnvelope=signed('Commit',{...slot,...point,decisionEnvelopeHash,cutoffMs,observedMs:T+2300,durableByMs:T+2350});
    const commitProofHash=hash(commitProofEnvelope);
    const persistence=signed('Persistence',{...point,commitProofHash,durableUpperMs:T+2450,storageId:id('storage'),highWaterSequence:8});
    const delivery={binding,decisionEnvelope,commitProofEnvelope};
    const ack=signed('Ack',{workerId,taskId,leaseEpoch,decisionEnvelopeHash,commitProofHash,mirroredMs:T+2600,bindingHash,ackId:id('ack')});
    return {...completed,delivery,persistence,ack,ackDurableMs:T+2700,replayMs:lost?T+31000:null,
        expected:{completions:1,ackHash:hash(ack),headAtLookup:10,closeoutMs:950}};
}
export function examples(){
    const keys={};
    const records=Object.fromEntries(cases.map(k=>[k,example(k,keys)]));
    const refusal=example('refusal',keys);
    return {documentType:'offline-only-never-submit',synthetic:true,dispatchAllowed:false,executionAllowed:false,
        candidateHash:hash(manifest),keyLabel,keys,records,refusal};
}
