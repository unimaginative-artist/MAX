// Disposable SQLite only. No endpoint, credit, dispatch, or signing key.
import {hash,same,sha,uint,requireThat as check} from '../../../core/foreman/contract.js';
import {wire,decode,verifyExample} from './codec.js';
import {inspectDelivery} from './reliance.js';

function authorize(auth,b,now,purpose='mirror'){
    check(auth?.authenticated===true&&auth.purpose===purpose&&auth.pair===b.stagedPairHash&&
        auth.peer===b.coordinatorId&&auth.worker===b.workerId&&auth.query===null&&
        auth.executionGrant===null&&auth.cache==='no-store'&&uint(now)&&uint(auth.from)&&
        uint(auth.until)&&auth.from<=now&&now<auth.until,'PEER');
}
function valid(pin,b,at){
    check(pin?.type==='Ack'&&pin.worker===b.workerId&&pin.purpose==='mirror'&&pin.pair===b.stagedPairHash&&
        pin.revoked===false&&uint(pin.from)&&uint(pin.until)&&pin.from<=at&&at<pin.until,'PIN');
}
function verify(bytes,intent,ctx,b){
    const env=decode('AckEnvelope',bytes);
    const pin=ctx.history.get(intent.keyId);
    valid(pin,b,intent.payload.mirroredMs);
    check(hash(pin)===intent.pinHash&&env.keyId===intent.keyId&&same(env.payload,intent.payload),'CONFLICT');
    verifyExample('Ack',env,pin);
}

export function mirror(store,bytes,trust,reader,ctx,now,fault){
    const {db}=store;
    const b=store.input.x.request.foreman;
    authorize(ctx.auth,b,now);
    check(trust.readUntilMs>now&&trust.executionGrant===null&&trust.readOnly===true&&
        trust.pair===b.stagedPairHash,'PEER');
    const delivery=decode('Delivery',bytes);
    const {binding,decisionEnvelope,commitProofEnvelope}=delivery;
    const id=hash([b.missionId,b.stepId,b.leaseEpoch]);
    const links={bindingHash:hash(binding),decisionEnvelopeHash:hash(decisionEnvelope),
        commitProofHash:hash(commitProofEnvelope)};
    db.exec(`CREATE TABLE IF NOT EXISTS w5_mirror(
        id TEXT PRIMARY KEY, intent BLOB NOT NULL, ackId TEXT UNIQUE NOT NULL, ack BLOB);
        CREATE TABLE IF NOT EXISTS w5_conflicts(id TEXT, digest TEXT, PRIMARY KEY(id,digest))`);
    function conflict(){
        db.prepare('INSERT OR IGNORE INTO w5_conflicts VALUES(?,?)').run(id,sha(bytes));
        return {status:'CONFLICT'};
    }
    // Independent authenticated original from the simulated A journal, never supplied by Delivery.
    check(ctx.original?.authenticated===true&&ctx.original.pair===b.stagedPairHash,'PROOF_MISSING');
    const get=()=>db.prepare('SELECT * FROM w5_mirror WHERE id=?').get(id);
    const existing=get();
    if(existing){
        check(ctx.retained?.intent===sha(existing.intent),'ROLLBACK');
        if(!same(JSON.parse(existing.intent.toString()).links,links))return conflict();
    }
    if(!same(ctx.original.links,links))return conflict();
    const proved=inspectDelivery(store,bytes,trust,reader,now);
    const pending={status:'ACK_PENDING'};
    const first=db.transaction(()=>{
        const prior=get();
        if(prior){
            check(ctx.retained?.intent===sha(prior.intent),'ROLLBACK');
            const intent=JSON.parse(prior.intent.toString());
            if(!same(intent.links,links)||!same(intent.binding,binding)||intent.payload.ackId!==prior.ackId)
                return conflict();
            return {intent};
        }
        check(!ctx.retained,'ROLLBACK');
        const pin=ctx.history.get(ctx.active);
        valid(pin,b,now);
        check(pin.keyId===ctx.active,'PIN');
        const ackId='offline.ack.'+hash(links);
        const payload={workerId:binding.workerId,taskId:binding.taskId,leaseEpoch:binding.leaseEpoch,
            ...links,mirroredMs:now,ackId};
        const intent={binding,links,payload,keyId:pin.keyId,pinHash:hash(pin)};
        db.prepare('INSERT INTO w5_mirror VALUES(?,?,?,NULL)').run(id,wire(intent),ackId);
        if(fault==='abortInsert')throw Error('simulated insert abort');
        return {intent,created:true};
    }).immediate();
    if(first.status)return first;
    const {intent,created}=first;
    if(created){
        ctx.retained={intent:hash(intent)};
        if(fault==='beforeSign')return pending;
        const signed=ctx.sign(intent.keyId,structuredClone(intent.payload));
        if(fault==='afterSign')return pending;
        verify(signed,intent,ctx,b);
        db.transaction(()=>{
            const result=db.prepare('UPDATE w5_mirror SET ack=? WHERE id=? AND intent=? AND ack IS NULL')
                .run(signed,id,wire(intent));
            check(result.changes===1,'CONFLICT');
            if(fault==='abortAck')throw Error('simulated acknowledgement abort');
        }).immediate();
        ctx.retained.ack=sha(signed);
        ctx.retained.storedMs=ctx.observeStore(now);
        if(fault==='lostReply')return {status:'LOST_REPLY'};
    }
    const row=get();
    check(row&&sha(row.intent)===ctx.retained.intent,'ROLLBACK');
    if(!row.ack)return pending;
    if(sha(row.ack)!==ctx.retained.ack)return conflict();
    check(uint(ctx.retained.storedMs)&&intent.payload.mirroredMs<=ctx.retained.storedMs,'CLOCK');
    const release=created?ctx.retained.storedMs:now;
    check(release>=ctx.retained.storedMs,'CLOCK');
    authorize(ctx.auth,b,release);
    check(trust.readUntilMs>release,'PEER');
    if(!ctx.history.has(intent.keyId))return pending;
    verify(row.ack,intent,ctx,b);
    return {status:proved.verdict==='rejected'?'REJECTED':created&&proved.status!=='REPLAY'?'ACK':'REPLAY',
        bytes:row.ack};
}

// An ambiguous submission has no route back to submit, even on a lookup miss.
export function recoveryLookup(journal,expected,requested,auth,now){
    authorize(auth,expected,now,'lookup');
    if(!same(expected,requested))return 'CONFLICT';
    const result=journal.lookup(expected.idempotencyKey);
    return result.reason==='UNKNOWN'?'LOOKUP_ONLY':result.reason;
}
