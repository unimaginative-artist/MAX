import test from 'node:test';
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import {read,vector,body} from './data.js';
const schema=read('foreman/schemas.v1.json');
const validate=new Ajv().compile(schema);
test('closed fields and versioned request, grant, decision, lookup, admission, event examples',()=>{
 const recovery=read('foreman/recovery.v1.json');
 const event={taskId:'fm-test',sourceSequence:1,at:0,status:'leased',reason:'IDENTITY_PERSISTED',leaseEpoch:1,requestHash:vector.requestHash};
 for(const x of [body,vector.authority.envelope,vector.soma.envelope,recovery.binding,recovery.cases[1].reply.body,read('foreman/admission.cases.json').base,event]){
    assert.ok(validate(x),JSON.stringify(validate.errors));
    assert.equal(validate({...x,unknownField:true}),false);
 }
});