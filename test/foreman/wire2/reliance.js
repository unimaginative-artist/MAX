// Isolated verifier only. No signer, mirror, counter or transport.
import {hash,requireThat as check,same,timestamp,uint} from '../../../core/foreman/contract.js';
import {decode,verifyExample} from './codec.js';
import {authenticate as authenticateAdmission} from './admission.js';

function authenticate(type,env,trust){
    const pin=trust.pins[type];
    verifyExample(type,env,pin);
    const p=env.payload;
    const at=type==='Decision'?timestamp(p.decidedAt):type==='Commit'?p.observedMs:p.durableUpperMs;
    check(pin.historical===true&&pin.revoked===false&&uint(pin.from)&&uint(pin.until)&&
        pin.from<=at&&at<pin.until,'PIN');
    return env.payload;
}

function remember(db,journal,head){
    check(uint(head)&&head>0,'PROOF_MISSING');
    db.exec('CREATE TABLE IF NOT EXISTS w2_seen(journal TEXT PRIMARY KEY,head INTEGER NOT NULL)');
    const result=db.prepare(`INSERT INTO w2_seen VALUES(?,?) ON CONFLICT(journal)
        DO UPDATE SET head=excluded.head WHERE excluded.head>=head`).run(journal,head);
    check(result.changes===1,'ROLLBACK');
}

export function inspectDelivery(store,bytes,trust,reader,now){
    const saved=store.reopen();
    check(saved?.status==='completed','NO_RECEIPT');
    const {receipt,witness,history}=saved.bundle.detail;
    const b=history.binding;
    check(uint(now)&&trust.readUntilMs>now&&trust.pair===b.stagedPairHash&&
        trust.readOnly===true&&trust.executionGrant===null,'PEER');
    check(bytes!=null,now>=b.cutoffMs?'EXPIRED':'PROOF_MISSING');
    const {binding,decisionEnvelope,commitProofEnvelope}=decode('Delivery',bytes);
    const d=authenticate('Decision',decisionEnvelope,trust);
    const c=authenticate('Commit',commitProofEnvelope,trust);
    // Recheck the retained admission at claim time, even for post-expiry reads.
    const row=store.db.prepare('SELECT data FROM w2_inbox WHERE idem=?').get(b.idempotencyKey);
    check(row,'BINDING');
    const {request,grant}=JSON.parse(row.data);
    const {x,claim}=store.input;
    check(same(request,x.request)&&same(grant,x.grant)&&hash(grant)===b.grantHash,'BINDING');
    const admission=authenticateAdmission({...x,request,grant},claim);
    check(admission.f.requestHash===b.requestHash,'BINDING');
    check(admission.f.expectedVerifierId===admission.grant.expectedVerifierId&&
        admission.grant.expectedVerifierId===trust.verifierId&&trust.verifierId===d.verifierId,'VERIFIER');
    const evidence=receipt.result.foremanEvidence;
    const {missionId,stepId,leaseEpoch,attemptId,taskId,requestHash,cutoffMs}=b;
    const identity={missionId,stepId,leaseEpoch};
    const decisionEnvelopeHash=hash(decisionEnvelope),bindingHash=hash(b);
    const exact=(o,fields)=>Object.entries(fields).every(([k,v])=>o[k]===v);
    check(same(binding,b)&&exact(d,{...identity,attemptId,taskId,requestHash,
        receiptHash:hash(receipt),evidenceHash:hash(evidence),sourceSequence:history.events.at(-1).sourceSequence,
        verifierBuild:trust.verifierBuild})&&
        exact(c,{...identity,decisionEnvelopeHash,bindingHash,cutoffMs,journalId:trust.journalId}),'BINDING');
    const decided=timestamp(d.decidedAt);
    check(decided<cutoffMs,'EXPIRED');
    check(c.durableByMs<cutoffMs,'CUTOFF');
    check(uint(store.observer.publicationMs)&&store.observer.publicationMs<=decided&&
        witness.payload.stoppedMs<=decided&&decided<=c.observedMs&&c.observedMs<=c.durableByMs,'DURABILITY');
    const {journalId,journalSequence,transactionId}=c;
    const commitProofHash=hash(commitProofEnvelope);
    const key=Object.freeze({journalId,journalSequence,transactionId,bindingHash,commitProofHash});
    const reply=reader.lookup(key,{cache:'no-store',pair:b.stagedPairHash,at:now});
    check(reply?.authenticated===true&&reply.pair===trust.pair&&reply.cache==='no-store'&&
        reply.at===now&&reply.storageId===trust.storageId&&reply.journalId===journalId,'PEER');
    check(uint(reader.protectedHead)&&reader.protectedHead>0&&uint(reply.head),'PROOF_MISSING');
    check(reader.protectedHead<=reply.head,'ROLLBACK');
    remember(store.db,journalId,reply.head);
    reader.protectedHead=reply.head;
    check(Array.isArray(reply.rows)&&reply.rows.length===1,'PROOF_MISSING');
    const original=decode('PersistenceEnvelope',reply.rows[0]);
    const p=authenticate('Persistence',original,trust);
    check(exact(p,{...key,storageId:trust.storageId}),'BINDING');
    check(journalSequence<=p.highWaterSequence&&p.highWaterSequence<=reply.head,'ROLLBACK');
    const tx=reply.transaction;
    check(tx&&exact(tx,{...key,decisionEnvelopeHash})&&tx.unique===true,'CONFLICT');
    check(reply.entry?.sequence===journalSequence&&reply.entry.persistenceHash===hash(original)&&
        reply.entry.commitProofHash===commitProofHash,'ROLLBACK');
    check(p.durableUpperMs<cutoffMs,'CUTOFF');
    check(uint(tx.flushMs)&&decided<=tx.flushMs&&tx.flushMs<=c.observedMs&&
        uint(reply.entry.persistedMs)&&c.durableByMs<=reply.entry.persistedMs&&
        reply.entry.persistedMs<=p.durableUpperMs&&p.durableUpperMs<=now,'DURABILITY');
    // Already mapped conservative instants. C already accounts for U.
    check(uint(store.observer.R)&&p.durableUpperMs-witness.payload.stoppedMs<=store.observer.R,'RESERVE');
    // Retain the independent journal observation, never an acknowledgement or verdict.
    store.db.exec(`CREATE TABLE IF NOT EXISTS w2_position(
        journal TEXT,seq INTEGER,tx TEXT,digest TEXT,PRIMARY KEY(journal,seq),UNIQUE(journal,tx))`);
    store.db.transaction(()=>{
        const db=store.db;
        db.prepare('INSERT OR IGNORE INTO w2_position VALUES(?,?,?,?)')
            .run(journalId,journalSequence,transactionId,hash(original));
        const retained=db.prepare('SELECT tx,digest FROM w2_position WHERE journal=? AND seq=?')
            .get(journalId,journalSequence);
        check(retained?.tx===transactionId,'CONFLICT');
        check(retained.digest===hash(original),'ROLLBACK');
        check(db.prepare('SELECT head FROM w2_seen WHERE journal=?').get(journalId).head===reply.head,'ROLLBACK');
    }).immediate();
    return {bindingHash,decisionEnvelopeHash,commitProofHash,persistenceHash:hash(original),
        verdict:d.verdict,status:now>=cutoffMs?'REPLAY':'VERIFIED'};
}
