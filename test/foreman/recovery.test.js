import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ClusterControlPlane} from '../../core/ClusterControlPlane.js';
import {ForemanRecords} from '../../core/foreman/records.js';
import {read,body,origin,vector} from './data.js';
const {binding,cases}=read('foreman/recovery.v1.json');
test('committed lookup and post-expiry interrupted projections match A schema, byte-stable reads',t=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'foreman-interop-'));
    const dbPath=path.join(root,'fixture.db');
    let plane;
    t.after(()=>{plane?.close();fs.rmSync(root,{recursive:true,force:true});});
    function reopen(){
        plane?.close();
        plane=new ClusterControlPlane({dbPath,nodeId:'machine_b'});
        return new ForemanRecords(plane.db,()=> 'fixture-b-001');
    }
    function compare(store,index,b=binding){
        store.db.pragma('wal_checkpoint(TRUNCATE)');
        const before=fs.readFileSync(dbPath);
        const {authenticatedPeer,...expected}=cases[index].reply;
        assert.deepEqual(store.reply(b),expected);
        assert.deepEqual(fs.readFileSync(dbPath),before);
        assert.equal(fs.statSync(dbPath+'-wal').size,0);
    }
    const db=reopen();
    compare(db,0);
    db.persist({body,envelope:vector.authority.envelope,leaseExpiresAt:origin+29000,at:origin,offerId:'one'});
    compare(db,1);
    const restored=reopen();
    restored.interrupt(origin+60000);
    const persisted=reopen();
    compare(persisted,2);
    compare(persisted,3,{...binding,requestHash:'1'.repeat(64)});
    compare(persisted,4,{...binding,leaseEpoch:2});
    assert.equal(persisted.read('fm-fixture-b-001').status,'outcome_unknown');
    assert.throws(()=>persisted.transition('fm-fixture-b-001','running',origin+60001,'retry'));
});