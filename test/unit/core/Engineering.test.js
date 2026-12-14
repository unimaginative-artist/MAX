import { jest } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { AgentLoop } from '../../../core/AgentLoop.js';
import { ExecutionJobStore } from '../../../core/ExecutionJobStore.js';
import { coolingGoal,nextChecklistTask } from '../../../core/TaskIntake.js';
import { engineeringMetrics,dashboard } from '../../../core/EngineeringMetrics.js';
import { candidatePath,isolated,scopedCall,runEngineering,reviewCandidate } from '../../../core/EngineeringWorkspace.js';
import { DevinBuildLoop } from '../../../core/DevinBuildLoop.js';
import { ExploreLoop } from '../../../core/loops/ExploreLoop.js';
import { BuildLoop } from '../../../core/loops/BuildLoop.js';
import { assertSafeWorkspacePath } from '../../../tools/FileTools.js';

let root;
beforeEach(async()=>{root=await fs.mkdtemp(path.join(os.tmpdir(),'max-engineering-'));});
afterEach(async()=>{await fs.rm(root,{recursive:true,force:true});});

test('legacy failures and cooldown survive reopening the database',()=>{
    const dbPath=path.join(root,'runs.db');
    const store=new ExecutionJobStore({dbPath});
    for (let i=0;i<3;i++) store.createJob({task:'<old>',goalId:'task_'+i,status:'failed'});
    const title='fresh';
    store.createJob({task:title,goalId:nextChecklistTask([title],store.db).id,status:'failed'});
    store.close();
    const reopened=new ExecutionJobStore({dbPath});
    try {
        expect(nextChecklistTask(['<old>',title,'next'],reopened.db).title).toBe('next');
        expect(nextChecklistTask(['<old>',title],reopened.db,Date.now()+901000).title).toBe(title);
        const metrics=engineeringMetrics(reopened.db);
        expect(metrics.repeats[0].failures).toBe(3);
        for (let i=0;i<3;i++) reopened.createJob({task:title,goalId:'goal_'+i,status:'failed'});
        expect(coolingGoal(reopened.db,{title,source:'test_scanner'})).toBe(true);
        expect(coolingGoal(reopened.db,{title,source:'user'})).toBe(false);
        expect(dashboard(metrics)).toContain('&lt;old&gt;');
    } finally { reopened.close(); }
});

test('reads are bounded, mutations serialized and cycles rejected',()=>{
    const loop=new AgentLoop({});
    const steps=[1,2,3,4].map(step=>({step,tool:'file.read'}));
    steps.push({step:5,tool:'file.patch'},{step:6,tool:'shell.run'});
    expect(loop._buildExecutionWaves(steps).map(w=>w.length)).toEqual([3,1,1,1]);
    expect(()=>loop._buildExecutionWaves([{step:1,dependsOn:[1]}])).toThrow(/Cyclic/);
});

test('resume restores completed dependency receipts without rerunning the first read',async()=>{
    const loop=new AgentLoop({tools:{list:()=>[]}});
    loop._interruptFile=path.join(root,'state.json');
    loop._selector.classify=()=>({loop:'default'});
    loop._executeStep=jest.fn(async(step,goal,prior)=>{
        expect(prior.get(1).result).toBe('previous');
        return {step:2,tool:'file',success:true,summary:'ok'};
    });
    loop._finalizeGoal=jest.fn(async(g,ok,s,source,results)=>results);
    await loop._saveInterruptState({id:'g',title:'fixture',steps:[
        {step:1,tool:'file.read'},{step:2,tool:'file.read',dependsOn:[1]}
    ]},new Map([[1,{step:1,tool:'file',success:true,result:'previous'}]]));
    try {
        const results=await loop._resumeCycle(await loop._loadInterruptState());
        expect(results.map(r=>r.step)).toEqual([1,2]);
        expect(loop._executeStep).toHaveBeenCalledTimes(1);
    } finally {clearInterval(loop._heartbeatTimer);clearInterval(loop._progressTimer);}
});

test('empty research cannot become a finding',async()=>{
    expect((await new ExploreLoop().run({title:'Investigate'},{})).success).toBe(false);
});

function manager() {
    return {async create(){
        const dir=await fs.mkdtemp(path.join(root,'candidate-'));
        await fs.copyFile(path.join(root,'x.js'),path.join(dir,'x.js'));
        return {dir};
    },destroy:jest.fn()};
}
test('parallel candidates cannot overwrite the winning edit',async()=>{
    await fs.writeFile(path.join(root,'x.js'),'base');
    let ready=0,release;
    const wait=new Promise(r=>{release=r;});
    const run=text=>isolated(root,async dir=>{
        expect(assertSafeWorkspacePath(path.join(root,'x.js'))).toBe(path.join(dir,'x.js'));
        expect(()=>candidatePath('../other')).toThrow();
        expect(()=>scopedCall('shell','run',{command:'npm test && echo hello'})).toThrow();
        await fs.writeFile(candidatePath('x.js',true),text);
        if (++ready===2) release();
        await wait;
        return {success:true};
    },async()=>{},manager());
    const outcomes=await Promise.allSettled([run('a'),run('b')]);
    expect(outcomes.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(outcomes.find(r=>r.status==='rejected').reason.message).toMatch(/Concurrent/);
});

test('a passing baseline rejects an unnecessary patch',async()=>{
    await fs.writeFile(path.join(root,'x.js'),'base');
    const m=manager();
    const loop=new DevinBuildLoop(null,{repoRoot:root,manager:m});
    const result=await loop.executeTddCycle({targetFile:'x.js',patchedContent:'bad',
        reproductionTest:{path:'bug.test.js',content:'test'},
        suites:[{id:'a',kind:'fn',fn:()=>({passed:1,tests:{'bug.test.js::bug':'passed'}})}]});
    expect(result.promoted).toBe(false);
    expect(m.destroy).toHaveBeenCalledTimes(1);
    expect(await fs.readFile(path.join(root,'x.js'),'utf8')).toBe('base');
});

test('both reviewers must agree',async()=>{
    const brain = {think:jest.fn(async()=>({text:'APPROVE'}))};
    const soma = {think:jest.fn(async()=>({text:'REJECT missing case'}))};
    await expect(reviewCandidate({config:{engineeringReview:'both'},brain,soma},{title:'fixture'},new Map(),{})).rejects.toThrow(/withheld/);
    expect(brain.think).toHaveBeenCalledTimes(1);
    expect(soma.think).toHaveBeenCalledTimes(1);
});

test('real worktree runs red then green and promotes both files',async()=>{
    const git=(...args)=>execFileSync('git',args,{cwd:root,windowsHide:true});
    git('init','-q');
    await fs.writeFile(path.join(root,'package.json'),'{"type":"commonjs"}');
    await fs.writeFile(path.join(root,'x.js'),'module.exports = 1;');
    git('add','x.js');
    git('-c','user.name=MAX test','-c','user.email=max@example.invalid','commit','-qm','fixture');
    await fs.symlink(path.resolve('node_modules'),path.join(root,'node_modules'),process.platform==='win32'?'junction':'dir');
    await fs.writeFile(path.join(root,'.gitignore'),'node_modules/\n');
    await fs.writeFile(path.join(root,'jest.config.js'),'module.exports = {};');
    const result=await new BuildLoop().run({title:'fix fixture',tdd:{
        targetFile:'x.js',patchedContent:'module.exports = 2;',
        reproductionTest:{path:'bug.test.js',content:"test('bug',()=>expect(require('./x')).toBe(2));"},
        suites:[{kind:'jest',id:'unit',paths:['bug.test.js'],maxWorkers:1}]
    }},{_autonomyPolicyInstalled:true,workspaceRoot:root});
    if (!result.success) throw Error(JSON.stringify(result));
    expect(result.verification?.red).toEqual(['unit/bug.test.js::bug']);
    expect(result.promoted).toBe(true);
    expect(await fs.readFile(path.join(root,'x.js'),'utf8')).toContain('2');
    const edit = async () => {
        const params = {filePath:'x.js'};
        scopedCall('file','patch',params);
        const content = 'module.exports = 3;';
        await fs.writeFile(assertSafeWorkspacePath('x.js'),content);
        return {success:true,toolResults:[
            {tool:'file',action:'patch',success:true,params},
            {tool:'file',action:'read',success:true,params,result:{content}},
            {tool:'shell',action:'run',success:true,params:{command:'node --check x.js'},result:{code:0,success:true}}
        ]};
    };
    await expect(runEngineering({},root,{},async()=>{
        const res = await edit();
        res.toolResults.pop();
        return res;
    })).rejects.toThrow(/missing_post_edit_check/);
    expect(await fs.readFile(path.join(root,'x.js'),'utf8')).toContain('2');
    expect((await runEngineering({},root,{},edit)).promoted).toBe(true);
    expect(await fs.readFile(path.join(root,'x.js'),'utf8')).toContain('3');
    expect(git('worktree','list','--porcelain').toString().match(/^worktree /gm)).toHaveLength(1);
},90000);
