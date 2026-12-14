import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,createHmac} from 'node:crypto';
import {body,vector,read} from './data.js';
import {ClusterControlPlane} from '../../core/ClusterControlPlane.js';
import {OfflineHistory} from '../../core/foreman/reconciliation.js';
import {hash,canonical} from '../../core/foreman/contract.js';

export const a=JSON.parse(fs.readFileSync(new URL('./machine-a-phase5.json',import.meta.url)));
export const source=read('FOREMAN_MACHINE_B_PHASE_4.json');
export const variants=['positive','inferenceViolation'];
export function observation(name){
    const receipt=read('FOREMAN_MACHINE_B_PHASE_4.receipt.json');
    if(name==='inferenceViolation'){
        receipt.result.foremanEvidence.providerCalls=1;
        receipt.resultHash=hash(receipt.result);
        const {taskId,workerId,kind,resultHash,verifiedAt,promotionBundle}=receipt;
        const key=Buffer.from(source.trust.keyLabel);
        const digest=createHash('sha256').update(key).digest();
        receipt.signature=createHmac('sha256',digest)
            .update(canonical({taskId,workerId,kind,resultHash,verifiedAt,promotionBundle})).digest('hex');
    }
    return structuredClone({receipt,events:source.events,envelope:a[name].envelope});
}

export function temporary(){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'foreman-history-'));
    const dbPath=path.join(root,'review.db');
    let plane;
    return {
        reopen(){
            plane?.close();
            plane=new ClusterControlPlane({dbPath,nodeId:'machine_b'});
            return new OfflineHistory(plane.db,source,vector.authority.envelope,body);
        },
        close(){plane?.close();fs.rmSync(root,{recursive:true,force:true});}
    };
}
function audit(name){
    const tmp=temporary();
    try{
        const sample=observation(name);
        const staged=tmp.reopen().stage(sample);
        const pending=tmp.reopen();
        const beforeDecision=pending.recover().projection;
        const initial=pending.reconcile(sample);
        const reopened=tmp.reopen();
        const before=reopened.recover();
        const replay=reopened.reconcile(sample);
        const last=tmp.reopen();
        const after=last.recover();
        const {receipt,events,envelope,projection}=after;
        return {staged,beforeDecision,initial,replay,projection,unchangedAfterReplay:canonical(before)===canonical(after),
            decisionsStored:last.records.db.prepare("SELECT count(*) AS n FROM foreman_execution WHERE json_type(record,'$.decision')='object'").get().n,eventCount:events.length,eventsHash:hash(events),
            envelopeHash:hash(envelope),decisionHash:hash(envelope.decision),receiptHash:hash(receipt),
            evidenceHash:hash(receipt.result.foremanEvidence),resultHash:receipt.resultHash};
    }finally{tmp.close();}
}
export function packet(){
    return {documentType:'offline-only-never-submit',synthetic:true,coordinatorId:'max-prime',workerId:'machine_b',
        executionAllowed:false,dispatchAllowed:false,deploymentAllowed:false,controlsEnabled:false,
        machineAPacketHash:hash(a),sourceHash:hash(source),events:source.events,
        positive:audit('positive'),inferenceViolation:audit('inferenceViolation')};
}
