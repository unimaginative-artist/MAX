import { randomUUID } from 'node:crypto';
import { requireThat, hash, same, id, hex, uint, exact } from './contract.js';

export function binding(f) {
    const {coordinatorId,workerId,idempotencyKey,requestHash,leaseEpoch}=f;
    return {coordinatorId,workerId,idempotencyKey,requestHash,leaseEpoch};
}
export function checkBinding(b) {
    exact(b,'coordinatorId workerId idempotencyKey requestHash leaseEpoch');
    requireThat(b.coordinatorId==='max-prime' && b.workerId==='machine_b' &&
        id(b.idempotencyKey) && hex(b.requestHash) && uint(b.leaseEpoch) && b.leaseEpoch>0,'INVALID_BINDING');
}

// Reuse ClusterControlPlane's SQLite connection. No queue, scheduler or new DB.
export class ForemanRecords {
    constructor(db,makeId=randomUUID) {
        this.makeId=makeId;
        this.db=db;
        db.exec(`
          CREATE TABLE IF NOT EXISTS foreman_execution (
            task_id TEXT PRIMARY KEY, idem TEXT UNIQUE NOT NULL, mission TEXT NOT NULL,
            step TEXT NOT NULL, record TEXT NOT NULL, UNIQUE(mission,step)
          );
          CREATE TABLE IF NOT EXISTS foreman_events (
            task_id TEXT NOT NULL, seq INTEGER NOT NULL, event TEXT NOT NULL,
            PRIMARY KEY(task_id,seq)
          );
          CREATE TABLE IF NOT EXISTS foreman_conflict (
            idem TEXT PRIMARY KEY, conflict_hash TEXT NOT NULL
          );
        `);
    }
    // v2 read projection for an already authenticated coordinator.
    reply(b) {
        const {outcome,...row}=this.lookup(b);
        if(outcome!=='found') return {status:outcome==='conflict'?409:404,body:null};
        const workerStatus=({leased:'queued',outcome_unknown:'failed'})[row.workerStatus] ?? row.workerStatus;
        return {status:200,body:{...row,workerStatus,leaseExpiresAt:new Date(row.leaseExpiresAt).toISOString()}};
    }
    read(taskId) {
        const row=this.db.prepare('SELECT record FROM foreman_execution WHERE task_id=?').get(taskId);
        return row ? JSON.parse(row.record) : null;
    }
    events(taskId) {
        return this.db.prepare('SELECT event FROM foreman_events WHERE task_id=? ORDER BY seq')
            .all(taskId).map(row=>JSON.parse(row.event));
    }
    lookup(b) {
        checkBinding(b);
        const row=this.db.prepare('SELECT record FROM foreman_execution WHERE idem=?').get(b.idempotencyKey);
        if(!row) return {outcome:'outcome_unknown'};
        const r=JSON.parse(row.record);
        if(!same(r.binding,b)) return {outcome:'conflict'};
        return {outcome:'found',...b,taskId:r.taskId,workerStatus:r.status,
            sourceSequence:r.sourceSequence,leaseExpiresAt:r.leaseExpiresAt};
    }
    append(r,status,at,reason) {
        const event={taskId:r.taskId,sourceSequence:r.sourceSequence+1,at,status,reason,
            leaseEpoch:r.binding.leaseEpoch,requestHash:r.binding.requestHash};
        this.db.prepare('INSERT INTO foreman_events VALUES(?,?,?)').run(r.taskId,event.sourceSequence,JSON.stringify(event));
        Object.assign(r,{status,sourceSequence:event.sourceSequence,lastAt:at,reason});
        this.db.prepare('UPDATE foreman_execution SET record=? WHERE task_id=?').run(JSON.stringify(r),r.taskId);
        return r;
    }
    // Caller has checked the authority, scope and offer before committing.
    persist({body,envelope,leaseExpiresAt,at,offerId,review}) {
        const f=body.foreman, b=binding(f);
        checkBinding(b);
        const result=this.db.transaction(()=>{
            const rows=this.db.prepare('SELECT record FROM foreman_execution WHERE idem=? OR (mission=? AND step=?)')
                .all(b.idempotencyKey,f.missionId,f.stepId);
            if(rows.length){
                const r=JSON.parse(rows[0].record);
                if(rows.length===1 && same(body,r.body) && same(envelope,r.envelope))
                    return {duplicate:true,taskId:r.taskId};
                this.db.prepare('INSERT OR IGNORE INTO foreman_conflict VALUES(?,?)')
                    .run(b.idempotencyKey,hash({body,envelope}));
                for(const row of rows) {
                    const original=JSON.parse(row.record);
                    this.db.prepare('INSERT OR IGNORE INTO foreman_conflict VALUES(?,?)')
                        .run(original.binding.idempotencyKey,hash({body,envelope}));
                }
                return {conflict:true};
            }
            requireThat(!this.db.prepare('SELECT 1 FROM foreman_conflict WHERE idem=?').get(b.idempotencyKey),'CONFLICT');
            requireThat(!this.db.prepare(`SELECT 1 FROM foreman_execution WHERE json_extract(record,'$.offerId')=?
                OR json_extract(record,'$.status') IN ('leased','running','outcome_unknown')`).get(offerId),'CAPACITY');
            const taskId='fm-'+this.makeId();
            const r={taskId,body,envelope,binding:b,leaseExpiresAt,offerId,sourceSequence:0,review};
            this.db.prepare('INSERT INTO foreman_execution VALUES(?,?,?,?,?)')
                .run(taskId,b.idempotencyKey,f.missionId,f.stepId,JSON.stringify(r));
            this.append(r,'leased',at,'IDENTITY_PERSISTED');
            return {taskId,duplicate:false};
        }).immediate();
        requireThat(!result.conflict,'CONFLICT');
        return result;
    }
    transition(taskId,status,at,reason,receipt=null) {
        return this.db.transaction(()=>{
            const r=this.read(taskId);
            requireThat(r && ['leased','running'].includes(r.status),'TERMINAL_OR_UNKNOWN');
            if (r.review) requireThat(!['running','completed'].includes(status),'OFFLINE_ONLY');
            requireThat(uint(at) && at>=r.lastAt && id(reason),'EVENT_ORDER');
            requireThat(['failed','cancelled','expired','outcome_unknown'].includes(status) ||
                (status==='running' && r.status==='leased') ||
                (status==='completed' && r.status==='running' && receipt?.taskId===taskId),'BAD_TRANSITION');
            if(['running','completed'].includes(status)) requireThat(at<r.leaseExpiresAt,'EXPIRED');
            if(status==='completed') r.receipt=receipt;
            return this.append(r,status,at,reason);
        }).immediate();
    }
    interrupt(at) {
        return this.db.transaction(()=>{
            for(const row of this.db.prepare('SELECT record FROM foreman_execution').all()){
                const r=JSON.parse(row.record);
                if(['running','leased'].includes(r.status))
                    this.append(r,'outcome_unknown',Math.max(r.lastAt,at),'RESTART_RECONCILE');
            }
        }).immediate();
    }
}