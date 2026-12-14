import fs from 'node:fs';
import {body,pin,profile,vector,origin} from './data.js';
import {hash,sha} from '../../core/foreman/contract.js';
import {simulate} from '../../core/foreman/simulation.js';

const a=JSON.parse(fs.readFileSync(new URL('./machine-a-phase3.json',import.meta.url)));
const admission={body,template:structuredClone(body),profile,snapshot:a.snapshot,manifest:vector.manifest,
    peer:{nodeId:'max-prime',authenticated:true,role:'coordinator',trusted:true,localId:'machine_b',localRole:'worker'},
    headers:{'X-Foreman-Authority':vector.authority.headerValue,'X-Max-Node-Id':'max-prime',
        'Idempotency-Key':body.idempotencyKey},nowMs:0,pin:pin('grant')};
const input=fs.readFileSync(new URL('../../docs/foreman-fixture.cjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const stdout=`TAP version 13
# Subtest: fixture adds two integers
ok 1 - fixture adds two integers
  ---
  duration_ms: 2.875
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 135.5
`.replaceAll('\r\n','\n');
const isolation={isolated:true,readOnly:true,externalState:true,fixedRunner:true,networkDenied:true,
    noCredentials:true,modelToolsAbsent:true,providerCounters:true,treeControl:true};
export const trace={
    setup:{mode:'simulation',isolation,cwd:'fixture-root',argv:vector.manifest.argv,
        environment:{platform:'win32',nodeVersion:'synthetic-b-24',executableHash:sha('FOREMAN B simulated node v1')},
        input,baseCommit:body.foreman.scope.baseCommit,stateRoot:'external-memory',env:{},shell:false,tools:[]},
    process:{stdout,stderr:'',exitCode:0,signal:null,timedOut:false,stdoutTruncated:false,stderrTruncated:false,
        executions:1,resources:{cpuMicros:3210,peakRamBytes:2097152,elapsedMs:625},providerCalls:0,tokens:0,
        paidCostMicrousd:0,end:origin+1625,stop:origin+1700,verified:origin+1800,continuous:true,
        descendants:0,stopConfirmed:true,authority:'current',writes:0,after:input}
};
export const cases=[
    ...Object.keys(isolation).map(k=>['setup.isolation.'+k,false,'ISOLATION_'+k]),
    ['setup.mode','live','FIXED_RUNNER'],['setup.argv',[],'FIXED_RUNNER'],['setup.shell',true,'FIXED_RUNNER'],
    ['setup.cwd','other','FIXED_RUNNER'],['setup.env',{unapproved:true},'ENVIRONMENT'],
    ['setup.stateRoot','fixture-root','ENVIRONMENT'],['setup.tools',['model'],'ENVIRONMENT'],
    ['setup.environment.executableHash','0'.repeat(64),'ENVIRONMENT'],
    ['setup.baseCommit','other','REVISION'],['setup.input','changed','REVISION'],
    ['continuous',false,'CLOCK'],['end',origin+999,'CLOCK'],['verified',origin+29000,'CLOCK'],
    ['stop',origin+1624,'CLOCK'],['descendants',1,'TREE_UNPROVEN'],['stopConfirmed',null,'TREE_UNPROVEN'],
    ['stop',origin+4626,'TREE_UNPROVEN',{verified:origin+4700}],
    ...['cancelled','partition','revoked','restart','superseded'].map(v=>['authority',v,'AUTHORITY_LOST']),
    ['timedOut',true,'TIMEOUT'],['end',origin+16001,'TIMEOUT',{stop:origin+16002,verified:origin+16003}],
    ['exitCode',null,'PROCESS'],['signal','SIGTERM','PROCESS'],['exitCode',1,'PROCESS'],['executions',2,'PROCESS'],
    ['writes',1,'SCOPE'],['after','altered','SCOPE'],['tokens',1,'INFERENCE'],['providerCalls',null,'INFERENCE'],
    ['providerCalls',1,'INFERENCE'],['paidCostMicrousd',1,'INFERENCE'],['resources.elapsedMs',0,'RESOURCES'],
    ['resources.peakRamBytes',0,'RESOURCES'],['stdoutTruncated',true,'TRUNCATED'],['stderrTruncated',true,'TRUNCATED'],
    ['stdout',{repeat:40001},'OUTPUT_LIMIT'],['stderr',{repeat:8001},'OUTPUT_LIMIT'],
    ['stderr','warning','TAP'],['stdout','1..0\n','TAP'],['stdout',stdout+'1..1\n','TAP'],
    ['stdout',stdout.replace('ok 1','not ok 1'),'TAP'],['stdout',stdout.replace('# pass 1','# pass 2'),'TAP']
].map(([path,value,reason,also={}])=>({path:path.startsWith('setup.')?path:'process.'+path,value,reason,also}));
export function run(c){
    const obs=structuredClone(trace);
    if(c){
        const parts=c.path.split('.');
        const key=parts.pop();
        parts.reduce((v,k)=>v[k],obs)[key]=typeof c.value?.repeat==='number'?'x'.repeat(c.value.repeat):c.value;
        Object.assign(obs.process,c.also);
    }
    return simulate(admission,obs);
}
export function packet(){
    const positive=run();
    return {documentType:'offline-only-never-submit',...positive,trace,
        machineASampleHash:'0baabd651ad860ba56c60e13a39a7a19556b30f36c4c67cbe1a89555b0fcfaad',
        eventsHash:hash(positive.events),failures:cases.map(c=>{
            const x=run(c);
            return {...c,started:x.started,status:x.events.at(-1).status,receipt:x.receipt};
        })};
}