import test from 'node:test';
import assert from 'node:assert/strict';
import {read,profile} from './data.js';
import {classify} from '../../core/foreman/profile.js';
const {base,cases}=read('foreman/admission.cases.json');
for(const c of cases)test(c.id+' '+c.reason,()=>{
    const x={...base,...c.set};
    for(const k of c.omit)delete x[k];
    const actual=classify(x,profile);
    assert.equal(actual,c.reason);
    assert.equal(actual==='ELIGIBLE_SIMULATION'?'pass':'block',c.expected);
});