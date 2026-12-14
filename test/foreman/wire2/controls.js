import {wire} from './codec.js';
import {hash} from '../../../core/foreman/contract.js';

// Each row contains the exact bytes to reject, including malformed JSON.
// The enclosing packet is never a wire request.
export function controls(packet){
    const {positive:p,denial:d,prefix:u}=packet.records;
    const rows=[];
    function add(type,name,expected,raw){
        rows.push({type,name,expected,inputBase64:raw.toString('base64')});
    }
    const bad=(type,name,original,change,expected='SHAPE')=>{
        const x=structuredClone(original);
        change(x);
        add(type,name,expected,wire(x));
    };
    const request=p.request,detail=p.detail;
    const raw=wire(request).toString();
    add('Request','duplicate key','NON_CANONICAL_WIRE',Buffer.from('{"kind":"verify",'+raw.slice(1)));
    add('Request','escaped duplicate','NON_CANONICAL_WIRE',Buffer.from('{"k\\u0069nd":"verify",'+raw.slice(1)));
    add('Request','trailing space','NON_CANONICAL_WIRE',Buffer.from(raw+' '));
    add('Request','negative zero','INVALID_INTEGER',Buffer.from(raw.replace('"retryBudget":0','"retryBudget":-0')));
    add('Request','unsafe number','INVALID_INTEGER',Buffer.from(raw.replace('"leaseMs":60000','"leaseMs":9007199254740992')));
    bad('Request','wire downgrade',request,x=>x.foreman.schemaVersion=1);
    bad('Request','altered lease',request,x=>x.leaseMs=59000);
    bad('Request','grant backreference',request,x=>x.foreman.grantHash=hash(p.grant));
    bad('Request','bound features reordered',request,x=>x.foreman.requiredFeatures.reverse());
    bad('Request','scope extension',request,x=>x.foreman.scope.allowedWrites.push('extra'));
    bad('Request','invalid calendar',request,x=>x.foreman.scope.deadline='2026-02-30T00:00:00.000Z','INVALID_TIME');
    bad('GrantEnvelope','padding',p.grant,x=>x.signature+='=');
    bad('GrantEnvelope','noncanonical tail',p.grant,x=>x.signature=x.signature.slice(0,-1)+'B');
    bad('GrantEnvelope','renewal',p.grant,x=>x.payload.grantSequence=2);
    bad('GrantEnvelope','preassigned task',p.grant,x=>x.payload.taskId='assigned');
    bad('Profile','short reserve',p.profile,x=>x.reserveMs--,'RESERVE');
    bad('Detail','missing measurement',detail,x=>x.measurements.pop());
    bad('Detail','unordered measurements',detail,x=>x.measurements.reverse(),'MEASUREMENTS');
    bad('Detail','prime capacity',detail,x=>x.measurements[1].payload.capacity=p.offer.payload.capacity);
    bad('Detail','missing claim capacity',detail,x=>x.measurements[2].payload.capacity=null);
    bad('Detail','missing claim ownership',detail,x=>x.measurements[2].payload.slotOwned=false);
    bad('Detail','unknown success counter',detail,x=>x.witness.payload.tokens=null);
    bad('Detail','missing witness hash',detail,x=>delete x.receipt.result.foremanEvidence.witnessHash);
    bad('Detail','wrong bytes',detail,x=>x.receipt.result.foremanEvidence.artifacts.stdout.data='AAAA','ARTIFACT');
    bad('Detail','truncated',detail,x=>x.receipt.result.foremanEvidence.stdoutTruncated=true);
    bad('Detail','unknown isolation field',detail,x=>x.witness.payload.isolation.extra=true);
    bad('Detail','new seal field',detail,x=>x.receipt.result.foremanEvidence.workerSeal.payload.extra=1);
    bad('FailureDetail','denial lacks proof',d.failureDetail,x=>x.noLaunch=null,'SEAL');
    bad('FailureDetail','false completed prefix',u.failureDetail,x=>x.failureSeal.payload.terminalStatus='completed');
    bad('FailureDetail','receipt on failure',u.failureDetail,x=>x.receipt=detail.receipt);
    bad('Recovery','stop without proof',u.recovery.payload,x=>x.reason='TREE_STOPPED');
    bad('Delivery','fourth field',p.delivery,x=>x.persistence=p.persistence);
    bad('Delivery','contradictory verdict',p.delivery,x=>x.decisionEnvelope.payload.verdict='rejected');
    bad('AckEnvelope','missing binding',p.ack,x=>delete x.payload.bindingHash);
    bad('PersistenceEnvelope','unsafe position',p.persistence,x=>x.payload.journalSequence=0);
    return rows;
}
