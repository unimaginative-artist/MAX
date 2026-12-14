// Offline journal over an existing temporary Step 2 store. All times are synthetic.
import {hash,requireThat as check,same,uint} from '../../../core/foreman/contract.js';
import {T} from './step2-data.js';
import {classify,makeBundle,review,recoveryAudit,verifyStop} from './evidence.js';
import {assess} from './admission.js';

function append(events,state,reason,utcMs){
    events.push({sourceSequence:events.length+1,state,reason,utcMs,elapsedMs:utcMs-events[0].utcMs});
}
function candidate(events,mode,o){
    if(mode==='denied'){
        append(events,'denied','ADMISSION_DENIED',T+200);
        return {reason:'ADMISSION_DENIED',at:T+210};
    }
    if(mode==='prefix')return {reason:'RESTART_UNKNOWN',at:T+355};
    check(mode==='observed'&&uint(o.startedMs)&&uint(o.exitedMs)&&o.startedMs>=events.at(-1).utcMs&&
        o.exitedMs>o.startedMs,'CLOCK');
    const reason=classify(o);
    append(events,'launched','START_OBSERVED',o.startedMs);
    const uncertain=reason==='STOP_UNPROVEN';
    const clean=reason==='CHECK_PASSED';
    append(events,'exited',clean||uncertain?'EXIT_OBSERVED':reason,o.exitedMs);
    if(uncertain){
        append(events,'interrupted',reason,o.exitedMs+3000);
    }else{
        append(events,'tree_stopped',clean?'TREE_STOPPED':reason,o.stoppedMs);
        append(events,clean?'completed':reason==='CANCELLED'?'cancelled':'failed',reason,o.stoppedMs+100);
    }
    return {reason,at:events.at(-1).utcMs+10};
}
function rowFor(db,key){
    const row=db.prepare('SELECT data FROM w2_inbox WHERE idem=?').get(key);
    check(row,'BINDING');
    return JSON.parse(row.data);
}
function persist(db,row){
    db.prepare('UPDATE w2_inbox SET data=? WHERE idem=?').run(JSON.stringify(row),row.key);
}
export class Publication {
    constructor(journal,scenario,observer){
        this.j=journal;
        this.db=journal.db;
        this.input=structuredClone(scenario);
        this.observer=observer;
        this.key=scenario.x.request.idempotencyKey;
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS w3_intent(task TEXT PRIMARY KEY, prefix TEXT NOT NULL, candidate TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS w3_objects(digest TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS w3_visible(task TEXT PRIMARY KEY, digest TEXT NOT NULL, position INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS w3_quarantine(task TEXT PRIMARY KEY, reason TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS w3_audit(task TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS w3_head(task TEXT PRIMARY KEY, position INTEGER, digest TEXT, prefix TEXT);
        `);
    }
    // The launch journal and control-plane facts are test doubles, not host attestations.
    #bound(row,at){
        const t=this.observer,c=row.claim;
        check(t.authority===true&&t.termId===c.binding.termId&&t.epoch===c.binding.leaseEpoch&&
            same(c.term,this.input.x.term)&&same(c.approval,this.input.x.approval)&&
            same(c.offer,this.input.x.offer),'AUTHORITY_LOST');
        check(t.continuous===true&&t.U===c.U&&uint(t.errorMs)&&t.errorMs<=t.U,'CLOCK');
        check(t.R===c.R&&c.R===this.input.claim.profile.reserveMs,'RESERVE');
        check(uint(at)&&at<c.cutoffMs&&at<c.term.payload.expiresMs,'CUTOFF');
    }
    #prefix(row,mode){
        const {x,claim,launch}=this.input;
        const denied=mode==='denied';
        const marker=this.db.prepare('SELECT intent FROM w2_marker WHERE task=?').get(row.task);
        const events=this.j.events(row.task);
        check(this.observer?.continuous===true&&this.observer.bindingHash===hash(row.claim.binding)&&
            this.observer.markerPresent===!denied&&this.observer.prefixHash===hash(events),
            denied?'LAUNCH_UNKNOWN':'STORAGE_ERROR');
        check(this.observer.originId===row.first.originId,'CLOCK');
        check(row.state===(denied?'reserved':'launch_marked')&&row.position===(denied?1:3),'LAUNCH_UNKNOWN');
        check(events.length===row.position,'STORAGE_ERROR');
        check(denied?!marker:marker?.intent===hash({binding:row.claim.binding,launch:row.launch}),'LAUNCH_UNKNOWN');
        check(this.db.prepare('SELECT 1 FROM w2_slot WHERE task=? AND offer=?').get(row.task,x.offer.payload.offerId),'CAPACITY');
        check(row.first.originId===this.input.receive.first.originId,'CLOCK');
        check(same(x.request,row.request)&&same(x.grant,row.grant)&&same(row.first,this.input.receive.first)&&
            same(row.claim.issue,x.issue)&&same(row.claim.claim,x.claim),'BINDING');
        const d=assess(x,claim,'claim',row.first);
        check(same(d.binding,row.claim.binding)&&d.cutoffMs===row.claim.cutoffMs,'BINDING');
        if(!denied){
            check(same(row.launch,x.launch),'BINDING');
            assess(x,launch,'launch',row.first,row.claim);
        }
        const expected=[];
        expected.push({sourceSequence:1,utcMs:claim.now,elapsedMs:0,state:'reserved',reason:'RESERVED'});
        if(!denied){
            append(expected,'preflight','PREFLIGHT_OK',launch.now);
            append(expected,'launch_marked','LAUNCH_MARKED',launch.now);
        }
        check(same(events,expected),'STORAGE_ERROR');
        return events;
    }
    publish(mode,o=null,fault=null){
        const db=this.db;
        const capture=structuredClone(o);
        check((mode==='observed')===(capture!==null),'DISPOSITION');
        const frozen=db.transaction(()=>{
            const row=rowFor(db,this.key);
            check(!db.prepare('SELECT 1 FROM w3_intent WHERE task=?').get(row.task),'INTENT_SPENT');
            check(!db.prepare('SELECT 1 FROM w3_quarantine WHERE task=?').get(row.task),'PUBLICATION_UNKNOWN');
            const prefix=this.#prefix(row,mode);
            const events=structuredClone(prefix);
            const {at,reason}=candidate(events,mode,capture);
            this.#bound(row,at+4);
            if(reason==='CHECK_PASSED'){
                check(row.claim.cutoffMs-capture.startedMs>18000+row.claim.R,'WINDOW');
                check(capture.startedMs<row.claim.offer.payload.expiresMs&&
                    capture.startedMs-row.claim.offer.payload.observedMs<=2000,'OFFER');
            }
            const intent={events,at,reason,capture};
            check(!this.observer.terminal,'INTENT_SPENT');
            db.prepare('INSERT INTO w3_intent VALUES(?,?,?)').run(row.task,hash(prefix),hash(intent));
            return {row,prefix,intent};
        }).immediate();
        const {row,prefix,intent}=frozen;
        this.observer.terminal={task:row.task,candidate:hash(intent)};
        const {events,at,reason}=intent;
        if(fault==='intent')return null;
        const b=makeBundle(row,events,capture,at,reason);
        const disposition=review(row,b);
        if(fault==='signed')return null;
        const digest=hash(b);
        db.prepare('INSERT INTO w3_objects VALUES(?,?)').run(digest,JSON.stringify(b));
        if(fault==='orphan')return null;
        db.transaction(()=>{
            const current=rowFor(db,this.key);
            const publication=this.observer.publicationMs??at+4;
            this.#bound(current,publication);
            check(publication>=at+4,'CLOCK');
            if(disposition==='completed')check(publication-capture.stoppedMs<=row.claim.R,'RESERVE');
            const saved=db.prepare('SELECT * FROM w3_intent WHERE task=?').get(row.task);
            check(saved?.candidate===hash(intent)&&saved.prefix===hash(prefix)&&same(current,row)&&
                same(this.#prefix(current,mode),prefix),'ROLLBACK');
            check(!db.prepare('SELECT 1 FROM w3_quarantine WHERE task=?').get(row.task),'PUBLICATION_UNKNOWN');
            for(const e of events.slice(prefix.length))
                db.prepare('INSERT INTO w2_events VALUES(?,?,?)').run(row.task,e.sourceSequence,JSON.stringify(e));
            row.state=disposition;
            row.position=events.length;
            row.bundleHash=digest;
            persist(db,row);
            if(disposition!=='outcome_unknown')db.prepare('DELETE FROM w2_slot WHERE task=?').run(row.task);
            if(fault==='inside')throw Error('simulated transaction abort');
            db.prepare('INSERT INTO w3_visible VALUES(?,?,?)').run(row.task,digest,row.position);
            db.prepare('INSERT INTO w3_head VALUES(?,?,?,?)').run(row.task,row.position,digest,hash(events));
        }).immediate();
        this.observer.terminal.published=digest;
        return this.reopen();
    }
    releaseAfterStop(proof){
        const {bundle}=this.reopen();
        const db=this.db;
        return db.transaction(()=>{
            const row=rowFor(db,this.key);
            check(row.state==='outcome_unknown'&&row.bundleHash===hash(bundle)&&
                same(this.j.events(row.task),bundle.detail.history.events),'ROLLBACK');
            const {launch}=this.input;
            check(this.observer?.continuous===true&&this.observer.originId===row.first.originId&&
                launch.continuous===true&&launch.origins.machine_b===row.first.originId,'CLOCK');
            const audit=recoveryAudit(row,bundle.detail.history.events,bundle.detail.failureSeal,proof);
            verifyStop(row,bundle,audit,proof);
            db.prepare('INSERT INTO w3_audit VALUES(?,?)').run(row.task,JSON.stringify({proof,audit}));
            check(db.prepare('DELETE FROM w2_slot WHERE task=?').run(row.task).changes===1,'STOP_UNPROVEN');
            return audit;
        }).immediate();
    }
    reopen(){
        const db=this.db;
        const out=db.transaction(()=>{
            const row=rowFor(db,this.key);
            const existing=db.prepare('SELECT reason FROM w3_quarantine WHERE task=?').get(row.task);
            if(existing)return {error:existing.reason};
            const head=db.prepare('SELECT * FROM w3_visible WHERE task=?').get(row.task);
            const intent=db.prepare('SELECT * FROM w3_intent WHERE task=?').get(row.task);
            try{
                const external=this.observer?.terminal;
                if(external)check(external.task===row.task&&external.candidate===intent?.candidate,'ROLLBACK');
                if(!head){
                    check(!row.bundleHash&&!external?.published,'INCONSISTENT');
                    check(!intent,'PUBLICATION_UNKNOWN');
                    return null;
                }
                const retained=db.prepare('SELECT * FROM w3_head WHERE task=?').get(row.task);
                check(external?.published===head.digest,'ROLLBACK');
                check(intent&&retained&&head.digest===row.bundleHash&&head.position===row.position&&
                    retained.position===head.position&&retained.digest===head.digest,'ROLLBACK');
                const item=db.prepare('SELECT data FROM w3_objects WHERE digest=?').get(head.digest);
                check(item,'INCONSISTENT');
                const bundle=JSON.parse(item.data);
                check(hash(bundle)===head.digest,'INCONSISTENT');
                const events=this.j.events(row.task);
                check(events.length===head.position&&hash(events)===retained.prefix&&same(events,bundle.detail.history.events),'ROLLBACK');
                const audit=db.prepare('SELECT data FROM w3_audit WHERE task=?').get(row.task);
                if(audit){
                    const linked=JSON.parse(audit.data);
                    verifyStop(row,bundle,linked.audit,linked.proof);
                }
                check(review(row,bundle)===row.state,'INCONSISTENT');
                return {bundle,status:row.state,position:row.position,digest:head.digest};
            }catch(err){
                const reason=err.code??'INCONSISTENT';
                if(reason==='PUBLICATION_UNKNOWN'&&intent.prefix===hash(this.j.events(row.task))){
                    const audit=recoveryAudit(row,this.j.events(row.task),null);
                    db.prepare('INSERT OR IGNORE INTO w3_audit VALUES(?,?)').run(row.task,JSON.stringify({audit}));
                }
                db.prepare('INSERT INTO w3_quarantine VALUES(?,?)').run(row.task,reason);
                row.state='fenced';
                row.reason=reason;
                persist(db,row);
                return {error:reason};
            }
        }).immediate();
        check(!out?.error,out?.error);
        return out;
    }
}
