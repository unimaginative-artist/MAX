import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setup} from './wire2/step3-data.js';
import {review} from './wire2/evidence.js';

const {records}=JSON.parse(readFileSync(new URL('../../docs/FOREMAN_MACHINE_B_WIRE_2_STEP_3.json',import.meta.url)));
for(const name of Object.keys(records))test('Authenticate before trusting seal count: '+name,t=>{
    const s=setup(name);
    t.after(()=>s.tmp.close());
    const row=JSON.parse(s.j.db.prepare('SELECT data FROM w2_inbox').get().data);
    const b=structuredClone(records[name].bundle);
    const seal=b.detail.failureSeal??b.detail.receipt.result.foremanEvidence.workerSeal;
    seal.payload.count--;
    assert.throws(()=>review(row,b),{code:'SIGNATURE'});
});
