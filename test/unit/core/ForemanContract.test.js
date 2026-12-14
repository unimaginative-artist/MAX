import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { ClusterTaskRuntime } from '../../../core/ClusterTaskRuntime.js';

const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])) : v;
const encode = v => JSON.stringify(stable(v));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const example = new URL('../../../docs/FOREMAN_FIXTURE.json',import.meta.url);
const command = 'node --test --test-reporter=tap foreman-fixture.cjs';

function checkV2(receipt,expected,secret) {
    const {taskId,workerId,kind,resultHash,verifiedAt,promotionBundle} = receipt;
    assert.equal(receipt.protocolVersion,2);
    assert.equal(receipt.signatureAlgorithm,'hmac-sha256');
    assert.equal(receipt.signature,createHmac('sha256',secret).update(encode({
        taskId,workerId,kind,resultHash,verifiedAt,promotionBundle
    })).digest('hex'));
    assert.equal(resultHash,digest(encode(receipt.result)));
    assert.equal(taskId,expected.id);
    assert.equal(workerId,expected.workerId);
    assert.equal(kind,'verify');
    assert.equal(receipt.coordinatorId,expected.coordinatorId);
    assert.equal(receipt.idempotencyKey,expected.idempotencyKey);
    assert.equal(promotionBundle,null);
}

function checkFixture(evidence,commit,artifact) {
    assert.equal(evidence.commit,commit);
    assert.equal(evidence.artifactHash,digest(artifact));
    assert.equal(evidence.tests,1);
    assert.equal(evidence.passed,1);
    assert.equal(evidence.exitCode,0);
}

test('isolated v2 verification, identical retry and independently reopened evidence',async t=>{
    const dir=mkdtempSync(path.join(tmpdir(),'foreman-fixture-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const fixture=readFileSync(new URL('../../../docs/foreman-fixture.cjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
    const env={...process.env,GIT_AUTHOR_DATE:'2026-01-01T00:00:00Z',GIT_COMMITTER_DATE:'2026-01-01T00:00:00Z',
        GIT_AUTHOR_NAME:'Fixture',GIT_COMMITTER_NAME:'Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_EMAIL:'fixture@example.invalid'};
    delete env.NODE_TEST_CONTEXT;
    const git=(...args)=>execFileSync('git',['-c','core.autocrlf=false','-c','commit.gpgSign=false',...args],{cwd:dir,env,windowsHide:true,encoding:'utf8'}).trim();
    git('init','-q','--object-format=sha1');
    writeFileSync(path.join(dir,'foreman-fixture.cjs'),fixture);
    git('add','foreman-fixture.cjs');
    git('commit','-qm','FOREMAN fixture');
    const commit=git('rev-parse','HEAD');
    const secret=randomBytes(32).toString('hex');
    let executions=0;
    const tools={execute:async(tool,action,p)=>{
        assert.deepEqual([tool,action,p.command,p.cwd],['shell','run',command,dir]);
        executions++;
        const stdout=execFileSync(process.execPath,['--test','--test-reporter=tap','foreman-fixture.cjs'],
            {cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:15000}).replaceAll('\r\n','\n');
        return {success:true,code:0,stdout,stderr:''};
    }};
    const options={role:'worker',nodeId:'fixture-b',secret,allowedRoots:dir,stateDir:path.join(dir,'.git','tasks'),workerCloudAllowed:false};
    const runtime=new ClusterTaskRuntime({tools},options);
    const request={kind:'verify',command,cwd:dir};
    const context={coordinatorId:'fixture-a',idempotencyKey:'fixture-1'};
    const {task}=await runtime.submit(request,context);
    // Reopen the persisted record rather than the in-memory completion.
    let saved;
    for(let i=0;i<200;i++){
        await wait(25);
        saved=JSON.parse(readFileSync(path.join(options.stateDir,task.id+'.json'),'utf8'));
        if(saved.receipt || saved.error) break;
    }
    assert.equal(saved.status,'completed',saved.error);
    const retry=await new ClusterTaskRuntime({tools},options).submit(request,context);
    assert.equal(retry.deduplicated,true);
    assert.equal(retry.task.id,task.id);
    assert.equal(executions,1);
    const receipt=saved.receipt;
    checkV2(receipt,task,secret);
    assert.throws(()=>checkV2({...receipt,result:{...receipt.result,stdout:'changed'}},task,secret));
    assert.throws(()=>checkV2(receipt,{...task,id:'different'},secret));
    const artifact=readFileSync(path.join(dir,'foreman-fixture.cjs'));
    const count=name=>Number(receipt.result.stdout.match(new RegExp('^# '+name+' ([0-9]+)$','m'))?.[1]);
    const evidence={commit,artifactHash:digest(artifact),tests:count('tests'),passed:count('pass'),exitCode:receipt.result.code};
    checkFixture(evidence,commit,artifact);
    assert.throws(()=>checkFixture({...evidence,tests:0},commit,artifact));
    assert.throws(()=>checkFixture(evidence,'wrong',artifact));
    assert.throws(()=>checkFixture(evidence,commit,Buffer.from('changed')));
    assert.equal(git('status','--porcelain'),'');
    const sample={scope:'local test only',evidence,receipt:{...receipt,result:{...receipt.result,cwd:'<fixture-root>'},signature:'<redacted>'},
        note:'Original signature and result hash verified before redaction. Display only. Evidence is measured by the test harness and is not signed by v2.'};
    if(process.env.FOREMAN_WRITE_SAMPLE==='1') writeFileSync(example,JSON.stringify(sample,null,2)+'\n');
    assert.deepEqual(JSON.parse(readFileSync(example,'utf8')).evidence,evidence);
});

