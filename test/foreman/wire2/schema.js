// P2.1 offline schema source. No runtime registration. The frozen fixture is data only.
import {readFileSync} from 'node:fs';
const base=JSON.parse(readFileSync(new URL('../../../docs/foreman/request.vector.json',import.meta.url)));
export const domains={
    Term:'term-v1', Grant:'authority-v2', Offer:'offer-v1', Witness:'witness-v1',
    SuccessSeal:'worker-seal-v1', FailureSeal:'worker-failure-v1', Decision:'decision-v2',
    Commit:'commit-v1', Ack:'mirror-ack-v1', Approval:'approval-v1', Measurement:'measurement-v1',
    NoLaunch:'no-launch-v1', Persistence:'persistence-v1', Refusal:'refusal-v1', Recovery:'recovery-v1'
};
for(const k of Object.keys(domains)) domains[k]='FOREMAN-'+domains[k];
export const features=['requestBinding','leaseEpoch','localOnly','evidenceV1','historyV1'];
export const limits={Request:65536,Delivery:65536,dependencyBundle:65536,Detail:524288,
    FailureDetail:524288,History:65536,events:32,envelope:16384,authorityHeader:8192,
    rawAuthority:6144,input:146,stdout:40000,stderr:8000,compression:false};
const d={};
const ref=name=>({$ref:'#/definitions/'+name});
const list=(name,minItems=1,maxItems)=>({type:'array',items:ref(name),minItems,...(maxItems?{maxItems}:{})});
const literal=value=>({const:value});
const text={type:'string'}, bool={type:'boolean'}, nil={type:'null'};
const pattern=p=>({...text,pattern:'^'+p+'$'});
const choices=s=>({enum:s.split(' ')});
const nullable=x=>({anyOf:[x,nil]});
const N={type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER}, P={...N,minimum:1};
const id=pattern('[A-Za-z0-9_.:-]{1,128}'), hex=pattern('[0-9a-f]{64}');
const iso=pattern('[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z');
const fields=(keys,type)=>Object.fromEntries(keys.split(' ').map(k=>[k,type]));
const ids=s=>fields(s,id), hashes=s=>fields(s,hex), times=s=>fields(s,N);
const fixed=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,literal(v)]));
function object(name,properties,extra={}){
    d[name]={type:'object',additionalProperties:false,properties,required:Object.keys(properties).sort(),...extra};
    return properties;
}
const hosts=fixed({coordinatorId:'max-prime',workerId:'machine_b'});
const one=literal(1), two=literal(2);
object('Pin',{...ids('keyId principalId role'),purpose:{enum:[...Object.values(domains),'receiptMac','transport']},
    algorithm:id,...hashes('keyReferenceHash rootHash buildHash sourcesHash'),
    ...times('validFromMs expiresMs'),revokedFromMs:nullable(N)},{
    if:{properties:{purpose:literal('receiptMac')}},then:{properties:{algorithm:literal('hmac-sha256')}},
    else:{if:{properties:{purpose:{enum:Object.values(domains)}}},then:{properties:{algorithm:literal('Ed25519')}}}
});
object('Trust',{version:one,stagedPairHash:hex,...times('validFromMs expiresMs'),maxOverlapMs:{...N,maximum:300000},
    entries:list('Pin'),revocationSnapshotHash:hex});
object('Pair',{version:one,...hashes('primeBuildHash somaBuildHash workerBuildHash supervisorBuildHash journalBuildHash storageBuildHash configurationHash dependencyHash')});
object('Profile',{...fixed({version:1,cpuWindowMs:1000,minCpuBasisPoints:2000,minRamBytes:536870912,
    minDiskBytes:268435456,maxClockAgeMs:5000,maxUncertaintyMs:1000,maxObservationAgeMs:2000,
    maxOfferMs:5000,termMs:30000,runtimeMs:15000,shutdownMs:3000}),
    ...fields('ramReserveBytes diskReserveBytes reserveMs worstMs marginMs sampleCount',P),
    ...hashes('loadEnvelopeHash measurementReportHash clockRulesHash'),expiresMs:N});
object('Approval',{authorizationId:id,stagedPairHash:hex,operatorId:id,scopeHash:hex,expiresMs:N,uses:one});
object('Term',{coordinatorId:hosts.coordinatorId,termId:id,leaseEpoch:P,startsMs:N,expiresMs:N,stagedPairHash:hex});
object('Capacity',{cpuWindowMs:N,availableCpuBasisPoints:{...N,maximum:10000},availableRamBytes:N,
    diskHeadroomBytes:N,freeSlots:N,gpuRequired:literal(0)});
object('Offer',{...hosts,offerId:id,...times('issuedMs expiresMs observedMs'),capacity:ref('Capacity'),
    ...hashes('profileHash policyDigest runnerManifestHash stagedPairHash')});
const identity=object('Identity',{...hosts,...ids('missionId somaGoalId stepId attemptId idempotencyKey'),leaseEpoch:P});
const pins=object('Pins',{...hashes('extensionHash stagedPairHash profileHash policyDigest runnerManifestHash scopeHash termHash offerHash authorizationHash'),
    ...ids('expectedVerifierId termId offerId authorizationId'),requiredFeatures:literal(features)});
const scope=base.foreman.scope;
object('Scope',{...fixed(scope),deadline:iso,requiredFeatures:literal(features)});
d.Policy=literal(base.foreman.policy);
const common={...identity,...pins,schemaVersion:two,requestHash:hex};
object('Foreman',{...common,parentId:nil,scope:ref('Scope'),policy:ref('Policy')});
object('Request',{...fixed(base),idempotencyKey:id,foreman:ref('Foreman')});
object('Grant',{...common,taskId:nil,grantSequence:one,...fields('issuedAt authorityExpiresAt workerExpiresAt',iso)});
object('Binding',{...identity,schemaVersion:two,...hashes('extensionHash stagedPairHash requestHash grantHash policyDigest runnerManifestHash'),
    ...ids('taskId termId offerId'),cutoffMs:N});
object('Clock',{...ids('sourceId originId'),...times('sampledMs monotonicMs mappedMs ageMs errorMs driftMs'),reliable:bool});
object('ClaimContinuity',{continuityProofHash:hex,firstReceiptMs:N,originId:id,receiptMonotonicMs:N});
const stages=['issue','claim','launch','seal'];
object('Measurement',{hostId:choices('machine_b max-prime'),requestHash:hex,...ids('termId offerId'),
    stage:{enum:stages},observedMs:N,clock:ref('Clock'),capacity:nullable(ref('Capacity')),slotOwned:bool,continuityHash:hex},{
    oneOf:stages.flatMap(stage=>['machine_b','max-prime'].map(hostId=>({properties:{
        ...fixed({stage,hostId}),capacity:hostId==='max-prime'||stage==='seal'?nil:ref('Capacity'),
        slotOwned:hostId==='max-prime'||stage==='issue'?literal(false):stage==='seal'?bool:literal(true)
    }})))});
object('Timing',{...times('firstReceiptMs localTimeoutMs termExpiresMs authorityExpiresMs workerExpiresMs deadlineMs uncertaintyMs cutoffMs'),
    measurementHashes:{type:'array',items:hex,minItems:1,maxItems:8}});
const interrupt='AUTHORITY_LOST CLOCK_UNCERTAIN STORAGE_ERROR RESTART_UNKNOWN WITNESS_LOST STOP_UNPROVEN';
const failed='TIMEOUT CHECK_FAILED POLICY_VIOLATION', denied='ADMISSION_DENIED CANCELLED';
const edge={reserved:'RESERVED',preflight:'PREFLIGHT_OK',launch_marked:'LAUNCH_MARKED',launched:'START_OBSERVED',
    exited:'EXIT_OBSERVED CANCELLED '+failed,tree_stopped:'TREE_STOPPED CANCELLED '+failed,
    completed:'CHECK_PASSED',denied,interrupted:interrupt,failed,cancelled:'CANCELLED'};
object('Event',{sourceSequence:P,utcMs:N,elapsedMs:N,state:id,reason:id},{
    oneOf:Object.entries(edge).map(([state,reasons])=>({properties:{state:literal(state),reason:choices(reasons)}}))});
object('History',{binding:ref('Binding'),events:list('Event',1,32)});
const journal={journalId:id,bindingHash:hex,historyHash:hex,journalSequence:P,originId:id,observedMs:N};
object('NoLaunch',{...journal,lastSequence:P,continuityHash:hex,markerAbsent:literal(true)});
object('Refusal',{requestHash:hex,grantHash:hex,workerId:hosts.workerId,observedMs:N,reason:literal('ADMISSION_DENIED')});
const {journalId,...recovery}=journal;
object('Recovery',{...recovery,priorSealHash:nullable(hex),reason:choices(interrupt+' TREE_STOPPED'),proofHash:nullable(hex)},
    {if:{properties:{reason:literal('TREE_STOPPED')}},then:{properties:{proofHash:hex}}});
object('Environment',{platform:id,nodeVersion:id,executableHash:hex});
const isolation=object('Isolation',fields('isolated readOnly externalState fixedRunner networkDenied noCredentials modelToolsAbsent providerCounters treeControl',bool));
object('Resources',{cpuMicros:N,peakRamBytes:P,elapsedMs:P});
const byteRef=object('ByteRef',{byteCount:N,sha256:hex});
object('Artifact',{...byteRef,encoding:literal('base64'),data:{...text,maxLength:53336,pattern:'^[A-Za-z0-9+/]*={0,2}$'}});
for(const [name,kind] of [['Refs','ByteRef'],['Artifacts','Artifact']]){
    object(name,Object.fromEntries(['input','stdout','stderr'].map(k=>[k,{allOf:[ref(kind),
        {properties:{byteCount:k==='input'?literal(146):{maximum:limits[k]}}}]}])));
}
const processFields=object('Process',{environment:ref('Environment'),...fixed({cwd:base.cwd,runner:'node',argv:scope.testPlan.argv,baseCommit:scope.baseCommit}),
    beforeHash:hex,afterHash:hex,scopeClean:bool,noChange:bool,executions:N,exitCode:{...N,minimum:-Number.MAX_SAFE_INTEGER},
    signal:nullable(id),timedOut:bool,stdoutTruncated:bool,stderrTruncated:bool});
object('Observation',{...processFields,bindingHash:hex,artifacts:ref('Refs')});
const counters=object('Counters',fields('providerCalls tokens paidCostMicrousd',N));
const measured={...counters,observationHash:hex,executableHash:hex,isolation:ref('Isolation'),resources:ref('Resources'),
    ...times('startedMs exitedMs stoppedMs'),remainingDescendants:N};
const witness=object('Witness',{...hashes('bindingHash historyHash timingHash supervisorBuildHash'),witnessId:id,observedMs:N,
    ...Object.fromEntries(Object.entries(measured).map(([k,v])=>[k,nullable(v)]))});
const allTrue={allOf:[ref('Isolation'),{properties:Object.fromEntries(Object.keys(isolation).map(k=>[k,literal(true)]))}]};
const zero=fields('providerCalls tokens paidCostMicrousd',literal(0));
object('SuccessWitness',{...witness,...measured,...zero,isolation:allTrue,remainingDescendants:literal(0)});
const seal={version:one,...hashes('bindingHash historyHash timingHash'),count:P,firstSequence:one,lastSequence:P,sealedMs:N};
object('SuccessSeal',{...seal,...fixed({terminalStatus:'completed',disposition:'completed',reason:'CHECK_PASSED'}),
    witnessHash:hex,resultCoreHash:hex,noLaunchHash:nil});
object('FailureSeal',{...seal,terminalStatus:nullable(id),disposition:id,reason:id,witnessHash:nullable(hex),resultCoreHash:nil,noLaunchHash:nullable(hex)},
    {oneOf:['denied','failed','cancelled','interrupted',null].map(status=>({properties:{
        terminalStatus:literal(status),disposition:literal(!status||status==='interrupted'?'outcome_unknown':status),
        reason:choices(edge[status]||interrupt),noLaunchHash:status==='denied'?hex:nil,
        witnessHash:status==='denied'?nil:['failed','cancelled'].includes(status)?hex:nullable(hex)
    }}))});
const first={missionId:id,stepId:id,leaseEpoch:P};
object('Decision',{...first,...ids('attemptId taskId verifierId verifierBuild'),...hashes('requestHash receiptHash evidenceHash'),
    sourceSequence:P,decidedAt:iso,verdict:id,reason:id,nextStep:id},{oneOf:[
        {properties:fixed({verdict:'accepted',reason:'EVIDENCE_VERIFIED',nextStep:'keep_disabled'})},
        {properties:fixed({verdict:'rejected',reason:'EVIDENCE_REJECTED',nextStep:'review_violation'})}]});
const position={journalId:id,journalSequence:P,transactionId:id,bindingHash:hex};
object('Commit',{...first,...position,decisionEnvelopeHash:hex,durableByMs:N,cutoffMs:N,observedMs:N});
object('Persistence',{...position,commitProofHash:hex,durableUpperMs:N,storageId:id,highWaterSequence:P});
object('Ack',{workerId:hosts.workerId,taskId:id,leaseEpoch:P,...hashes('decisionEnvelopeHash commitProofHash bindingHash'),mirroredMs:N,ackId:id});
for(const kind of [...Object.keys(domains),'SuccessWitness']){
    object(kind+'Envelope',{keyId:id,payload:ref(kind),signature:pattern('[A-Za-z0-9_-]{85}[AQgw]')});
}
const env=k=>ref(k+'Envelope');
object('Checks',fixed({tests:1,passed:1,failed:0,skipped:0,cancelled:0,todo:0}));
const {somaGoalId,...worker}=identity;
const evidence={...worker,...processFields,...zero,...ids('taskId executionWitnessId'),...hashes('requestHash grantHash policyDigest runnerManifestHash witnessHash'),
    sourceSequence:P,policyVersion:literal(base.foreman.policy.policyVersion),...fields('startedAt finishedAt treeStoppedAt effectiveExpiry',iso),
    artifacts:ref('Artifacts'),isolation:allTrue,resources:ref('Resources'),checks:ref('Checks'),
    ...fixed({failures:[],exitCode:0,signal:null,scopeClean:true,noChange:true,executions:1,timedOut:false,stdoutTruncated:false,stderrTruncated:false})};
object('EvidenceCore',evidence);
object('Evidence',{...evidence,workerSeal:env('SuccessSeal')});
const result={...fixed({command:base.command,cwd:base.cwd,code:0}),stdout:text,stderr:text};
object('ResultCore',{...result,foremanEvidence:ref('EvidenceCore')});
object('Result',{...result,foremanEvidence:ref('Evidence')});
object('Receipt',{protocolVersion:two,...hosts,...ids('taskId idempotencyKey'),kind:literal('verify'),resultHash:hex,verifiedAt:iso,
    promotionBundle:nil,result:ref('Result'),governance:nil,signatureAlgorithm:literal('hmac-sha256'),signature:hex});
const details={history:ref('History'),timing:ref('Timing')};
object('Detail',{...details,measurements:list('MeasurementEnvelope',8,8),witness:env('SuccessWitness'),receipt:ref('Receipt')});
object('FailureDetail',{...details,measurements:list('MeasurementEnvelope',1,8),witness:nullable(env('Witness')),
    noLaunch:nullable(env('NoLaunch')),failureSeal:env('FailureSeal')});
object('Delivery',{binding:ref('Binding'),decisionEnvelope:env('Decision'),commitProofEnvelope:env('Commit')});
export const schema={$schema:'http://json-schema.org/draft-07/schema#',definitions:d,
    anyOf:Object.keys(d).sort().map(ref)};
export const manifest={schema,limits,domains,digestDomains:{history:'FOREMAN-history-v1',observation:'FOREMAN-observation-v1',resultCore:'FOREMAN-result-core-v1'}};
