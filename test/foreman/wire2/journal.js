// Disposable ClusterControlPlane connection only. There is deliberately no launch callback.
import {hash,requireThat as check,same} from '../../../core/foreman/contract.js';
import {authenticate,assess} from './admission.js';
import {decode,wire} from './codec.js';

const disabled={dispatchAllowed:false,executionAllowed:false,synthetic:true};
function view(row,reason){
    return {...disabled,reason,status:row?.state??'unknown',taskId:row?.task??null,
        firstReceiptMs:row?.first.firstReceiptMs??null,cutoffMs:row?.claim?.cutoffMs??null};
}
function read(db,key){
    const r=db.prepare('SELECT data FROM w2_inbox WHERE idem=?').get(key);
    return r?JSON.parse(r.data):null;
}
function update(db,row){
    db.prepare('UPDATE w2_inbox SET data=? WHERE idem=?').run(JSON.stringify(row),row.key);
}
function fence(db,row,reason){
    row.state='fenced';
    row.reason=reason;
    update(db,row);
    return view(row,reason);
}
function event(db,row,state,reason,now){
    const sequence=row.position+1;
    const item={sourceSequence:sequence,utcMs:now,elapsedMs:now-row.claim.at,state,reason};
    decode('Event',wire(item));
    db.prepare('INSERT INTO w2_events VALUES(?,?,?)').run(row.task,sequence,JSON.stringify(item));
    row.position=sequence;
}

// first receipt must commit independently. A subsequent failure cannot restart the clock.
export class ReviewJournal {
    constructor(db){
        this.db=db;
        db.exec(`
          CREATE TABLE IF NOT EXISTS w2_inbox(
            idem TEXT PRIMARY KEY, auth TEXT UNIQUE NOT NULL, grantHash TEXT UNIQUE NOT NULL,
            mission TEXT NOT NULL, step TEXT NOT NULL, epoch INTEGER NOT NULL, data TEXT NOT NULL,
            UNIQUE(mission,step,epoch));
          CREATE TABLE IF NOT EXISTS w2_slot(
            slot INTEGER PRIMARY KEY CHECK(slot=1), offer TEXT UNIQUE NOT NULL, task TEXT UNIQUE NOT NULL);
          CREATE TABLE IF NOT EXISTS w2_events(
            task TEXT, position INTEGER, data TEXT NOT NULL, PRIMARY KEY(task,position));
          CREATE TABLE IF NOT EXISTS w2_marker(
            task TEXT PRIMARY KEY, intent TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS w2_conflicts(
            idem TEXT, digest TEXT, PRIMARY KEY(idem,digest));`);
    }
    receive(x,t){
        const {f}=authenticate(x,t);
        const key=f.idempotencyKey,grantHash=hash(x.grant);
        const coords=[key,f.authorizationId,grantHash,f.missionId,f.stepId,f.leaseEpoch];
        const db=this.db;
        return db.transaction(()=>{
            const existing=db.prepare(`SELECT data FROM w2_inbox WHERE idem=? OR auth=? OR grantHash=?
                OR (mission=? AND step=? AND epoch=?)`).all(...coords).map(r=>JSON.parse(r.data));
            if(existing.length){
                if(existing.length===1&&existing[0].grantHash===grantHash)
                    return view(existing[0],existing[0].state==='fenced'?'FENCED':'DUPLICATE');
                for(const old of existing){
                    db.prepare('INSERT OR IGNORE INTO w2_conflicts VALUES(?,?)').run(old.key,grantHash);
                    fence(db,old,'CONFLICT');
                }
                return view(null,'CONFLICT');
            }
            const first=decode('ClaimContinuity',wire(t.first));
            check(first.firstReceiptMs===t.now&&first.originId===t.origins.machine_b,'CLOCK');
            const row={key,grantHash,first,state:'received',position:0,request:x.request,grant:x.grant,
                U:t.approvedU};
            db.prepare('INSERT INTO w2_inbox VALUES(?,?,?,?,?,?,?)').run(...coords,JSON.stringify(row));
            return view(row,'RECEIVED');
        }).immediate();
    }
    claim(x,t){
        const db=this.db;
        authenticate(x,t);
        return db.transaction(()=>{
            const row=read(db,x.request.idempotencyKey);
            check(row&&row.grantHash===hash(x.grant),'BINDING');
            if(row.state!=='received')return view(row,row.state==='fenced'?'FENCED':'DUPLICATE');
            let decision;
            try{
                check(t.U===row.U,'CLOCK');
                decision=assess(x,t,'claim',row.first);
                check(!db.prepare('SELECT 1 FROM w2_slot').get(),'CAPACITY');
            }catch(err){return fence(db,row,err.code||'INVALID');}
            row.task=decision.binding.taskId;
            row.claim={...decision,at:t.now,issue:x.issue,claim:x.claim,term:x.term,approval:x.approval,offer:x.offer};
            db.prepare('INSERT INTO w2_slot VALUES(1,?,?)').run(decision.binding.offerId,row.task);
            event(db,row,'reserved','RESERVED',t.now);
            row.state='reserved';
            update(db,row);
            return view(row,'RESERVED');
        }).immediate();
    }
    mark(x,t){
        const db=this.db;
        return db.transaction(()=>{
            const row=read(db,x.request.idempotencyKey);
            check(row?.state==='reserved','FENCED');
            try{
                const d=assess(x,t,'launch',row.first,row.claim);
                check(same(d.binding,row.claim.binding)&&same(x.issue,row.claim.issue)&&same(x.claim,row.claim.claim)&&
                    same(x.request,row.request)&&same(x.grant,row.grant)&&row.task===d.binding.taskId,'BINDING');
                check(db.prepare('SELECT 1 FROM w2_slot WHERE task=? AND offer=?').get(row.task,d.binding.offerId),'CAPACITY');
                check(!db.prepare('SELECT 1 FROM w2_marker WHERE task=?').get(row.task),'LAUNCH_UNKNOWN');
                const history=this.events(row.task);
                check(history.length===1&&same(history[0],{state:'reserved',reason:'RESERVED',sourceSequence:1,
                    utcMs:row.claim.at,elapsedMs:0}),'STORAGE_ERROR');
            }catch(err){return fence(db,row,err.code||'INVALID');}
            row.launch=x.launch;
            event(db,row,'preflight','PREFLIGHT_OK',t.now);
            db.prepare('INSERT INTO w2_marker VALUES(?,?)').run(row.task,hash({binding:row.claim.binding,launch:x.launch}));
            event(db,row,'launch_marked','LAUNCH_MARKED',t.now);
            row.state='launch_marked';
            update(db,row);
            return view(row,'MARKED_ONLY');
        }).immediate();
    }
    // Explicit restart boundary, separate from attaching a second review connection.
    restart(){
        const db=this.db;
        return db.transaction(()=>{
            for(const r of db.prepare('SELECT data FROM w2_inbox').all()){
                const row=JSON.parse(r.data);
                if(row.state!=='fenced')fence(db,row,row.state==='launch_marked'?'LAUNCH_UNKNOWN':'RESTART_UNKNOWN');
            }
        }).immediate();
    }
    lookup(key){
        const row=read(this.db,key);
        return view(row,row?.reason??(row?'LOOKUP_ONLY':'UNKNOWN'));
    }
    events(task){
        return this.db.prepare('SELECT data FROM w2_events WHERE task=? ORDER BY position').all(task).map(r=>JSON.parse(r.data));
    }
}
