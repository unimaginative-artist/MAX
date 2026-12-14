// Public deterministic examples of peer responses. No operational identities.
import {createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {hash,sha,same} from '../../../core/foreman/contract.js';
import {domains} from './schema.js';
import {tagged,wire} from './codec.js';
import {T} from './step2-data.js';
import {setup} from './step3-data.js';
import {inspectDelivery} from './reliance.js';

export function published(){
    const s=setup();
    s.observer.publicationMs=T+1800;
    s.store.publish(s.mode,s.o);
    return s;
}
export function example(store,opts={}){
    const {history,receipt}=store.reopen().bundle.detail;
    const binding=history.binding;
    const {missionId,stepId,leaseEpoch,attemptId,taskId,requestHash,cutoffMs}=binding;
    const identity={missionId,stepId,leaseEpoch};
    const pins={};
    function envelope(type,payload){
        const keyId='test-only.step4.'+type;
        const seed=sha('FOREMAN/P2.1/step4/offline-only/'+keyId);
        const key=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+seed,'hex'),format:'der',type:'pkcs8'});
        pins[type]={type,keyId,historical:true,from:T,until:T+30000,revoked:false,
            publicKeyHex:createPublicKey(key).export({type:'spki',format:'der'}).subarray(-32).toString('hex')};
        const msg={keyId,payload};
        return {...msg,signature:sign(null,tagged(domains[type],msg),key).toString('base64url')};
    }
    const trust={pins,pair:binding.stagedPairHash,readUntilMs:T+60000,readOnly:true,executionGrant:null,
        journalId:'test-only.A.journal',storageId:'test-only.A.storage',
        verifierId:'offline.s2.soma',verifierBuild:'offline.s4'};
    const verdict=opts.reject?{verdict:'rejected',reason:'EVIDENCE_REJECTED',nextStep:'review_violation'}:
        {verdict:'accepted',reason:'EVIDENCE_VERIFIED',nextStep:'keep_disabled'};
    const decisionEnvelope=envelope('Decision',{...identity,attemptId,taskId,requestHash,receiptHash:hash(receipt),
        evidenceHash:hash(receipt.result.foremanEvidence),sourceSequence:history.events.at(-1).sourceSequence,
        verifierId:trust.verifierId,verifierBuild:trust.verifierBuild,decidedAt:new Date(T+2200).toISOString(),
        ...verdict,...opts.decision});
    const position={journalId:trust.journalId,journalSequence:7,transactionId:'test-only.tx.'+verdict.verdict,bindingHash:hash(binding)};
    const decisionEnvelopeHash=hash(decisionEnvelope);
    const commitProofEnvelope=envelope('Commit',{...identity,...position,decisionEnvelopeHash,
        observedMs:T+2300,durableByMs:T+2350,cutoffMs,...opts.commit});
    const key={...position,commitProofHash:hash(commitProofEnvelope)};
    const persistence=envelope('Persistence',{...key,storageId:trust.storageId,highWaterSequence:8,
        durableUpperMs:T+2450,...opts.proof});
    const delivery={binding,decisionEnvelope,commitProofEnvelope};
    const reply={authenticated:true,pair:trust.pair,cache:'no-store',storageId:trust.storageId,journalId:trust.journalId,
        head:8,transaction:{...key,decisionEnvelopeHash,flushMs:T+2300,unique:true},
        entry:{sequence:7,persistenceHash:hash(persistence),commitProofHash:key.commitProofHash,persistedMs:T+2450}};
    const reader={protectedHead:8,lookup(query,request){
        if(!same(query,key)||!same(request,{cache:'no-store',pair:binding.stagedPairHash,at:request.at}))throw Error('lookup mismatch');
        return {at:request.at,rows:[wire(persistence)],...reply};
    }};
    return {trust,delivery,persistence,reply,reader};
}
export function run(store,x,at=31000){
    return inspectDelivery(store,wire(x.delivery),x.trust,x.reader,T+at);
}
export const cases=[
    ['N36.03',{commit:{durableByMs:T+29000}},'CUTOFF'],
    ['N36.04',{commit:{durableByMs:T+29001}},'CUTOFF'],
    ['N36.05',{},'PROOF_MISSING',{rows:[]}],
    ['N38.02',{decision:{decidedAt:new Date(T+29000).toISOString()}},'EXPIRED'],
    ['N48.01',{commit:{observedMs:T+2299}},'DURABILITY'],
    ['N48.02',{proof:{durableUpperMs:T+29000}},'CUTOFF'],
    ['N48.03',{},'ROLLBACK',{head:7}],
    ['N48.04',{},'CONFLICT',{},x=>x.reply.transaction.unique=false],
    ['N48.05',{},'PROOF_MISSING',{head:null}],
    ['reserve-at',{proof:{durableUpperMs:T+5500}},'REPLAY'],
    ['reserve-over',{proof:{durableUpperMs:T+5501}},'RESERVE'],
    ['proof-after',{proof:{durableUpperMs:T+29001}},'CUTOFF'],
    ['before-stop',{decision:{decidedAt:new Date(T+1499).toISOString()}},'DURABILITY'],
    ['inverted',{commit:{durableByMs:T+2299}},'DURABILITY'],
    ['pre-persistence',{proof:{durableUpperMs:T+2449}},'DURABILITY'],
    ['low-water',{proof:{highWaterSequence:6}},'ROLLBACK'],
    ['wrong-storage',{proof:{storageId:'other'}},'BINDING'],
    ['wrong-journal',{commit:{journalId:'other'}},'BINDING'],
    ['wrong-position',{proof:{journalSequence:8}},'BINDING'],
    ['wrong-transaction',{proof:{transactionId:'other'}},'BINDING'],
    ['wrong-commit',{proof:{commitProofHash:'0'.repeat(64)}},'BINDING'],
    ['wrong-evidence',{decision:{evidenceHash:'0'.repeat(64)}},'BINDING'],
    ['wrong-receipt',{decision:{receiptHash:'0'.repeat(64)}},'BINDING'],
    ['wrong-sequence',{decision:{sourceSequence:6}},'BINDING'],
    ['wrong-binding',{commit:{bindingHash:'0'.repeat(64)}},'BINDING'],
    ['wrong-decision',{commit:{decisionEnvelopeHash:'0'.repeat(64)}},'BINDING']
];
export function packet(){
    const records={};
    for(const reject of [false,true]){
        const s=published();
        try{
            const x=example(s.store,{reject});
            const {trust,delivery,persistence,reply}=x;
            const initial=run(s.store,x,2500);
            const snapshot=structuredClone(reply);
            reply.head=10;
            const later=run(s.reopen(),x);
            records[initial.verdict]={trust,delivery,persistence,reply:snapshot,initial,later,laterHead:10};
        }finally{s.tmp.close();}
    }
    return {build:'B-P21-W2-S4-02',documentType:'offline-only-never-submit',executionAllowed:false,
        dispatchAllowed:false,step3Hash:'ecc3338d4f2c8df696960999fb7557f6aa296b889df4470e61a1666ddc1f624a',
        extensionHash:records.accepted.delivery.binding.extensionHash,originMs:T,publicationMs:T+1800,
        firstReadMs:T+2500,laterReadMs:T+31000,records,
        controls:cases.map(([id,options,expected,reply={}])=>({id,options,expected,reply:
            id==='N48.04'?{transaction:{unique:false}}:reply}))};
}
