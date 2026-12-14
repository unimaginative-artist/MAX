import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {ClusterControlPlane} from '../../core/ClusterControlPlane.js';
import {ForemanRecords,binding} from '../../core/foreman/records.js';
import {body,origin,vector} from './data.js';
function fixture(t){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'foreman-db-'));
    let plane;
    const open=()=>{
        plane?.close();
        plane=new ClusterControlPlane({dbPath:path.join(root,'control.db'),nodeId:'machine_b'});
        return new ForemanRecords(plane.db);
    };
    t.after(()=>{plane.close();fs.rmSync(root,{recursive:true,force:true});});
    return {open,file:path.join(root,'intent.json')};
}
const proposal={body,envelope:vector.authority.envelope,leaseExpiresAt:origin+29000,at:origin,offerId:'one'};
const b=binding(body.foreman);
test('lost first reply after commit, restart both stores, read after expiry',t=>{
    const {open,file}=fixture(t);
    fs.writeFileSync(file,JSON.stringify(b));
    open().persist(proposal);
    const db=open();
    db.interrupt(origin+60000);
    const count=db.db.prepare('select total_changes() n').get().n;
    const found=db.lookup(JSON.parse(fs.readFileSync(file)));
    assert.equal(found.outcome,'found');
    assert.equal(found.workerStatus,'outcome_unknown');
    assert.equal(found.leaseExpiresAt,proposal.leaseExpiresAt);
    assert.equal(db.events(found.taskId).length,2);
    assert.equal(db.db.prepare('select total_changes() n').get().n,count);
    assert.equal(db.db.prepare('select count(*) n from foreman_execution').get().n,1);
    assert.equal(db.events(found.taskId).some(e=>e.status==='running'),false);
    assert.deepEqual(db.persist(proposal),{duplicate:true,taskId:found.taskId});
    assert.throws(()=>db.transition(found.taskId,'running',origin+60001,'REPLAY'));
});
test('precommit failure leaves neither identity nor event',t=>{
    const {open}=fixture(t),db=open();
    db.db.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON foreman_events BEGIN SELECT RAISE(ABORT,'stop'); END");
    assert.throws(()=>db.persist(proposal),/stop/);
    const next=open();
    assert.equal(next.lookup(b).outcome,'outcome_unknown');
    assert.equal(next.db.prepare('select count(*) n from foreman_events').get().n,0);
});
test('changed binding and grant conflict survive reload, reads do not mutate',t=>{
    const {open}=fixture(t),db=open();
    db.persist(proposal);
    const before=db.db.prepare('select total_changes() n').get().n;
    for(const delta of [{leaseEpoch:2},{requestHash:'1'.repeat(64)}])
        assert.equal(db.lookup({...b,...delta}).outcome,'conflict');
    assert.throws(()=>db.lookup({...b,workerId:'other'}));
    assert.equal(db.db.prepare('select total_changes() n').get().n,before);
    assert.throws(()=>db.persist({...proposal,envelope:{}}),/CONFLICT/);
    assert.equal(open().db.prepare('select count(*) n from foreman_conflict').get().n,1);
});