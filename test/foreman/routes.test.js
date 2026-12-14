import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createServer} from 'node:http';
import {createClusterRoutes} from '../../server/clusterRoutes.js';
import {ClusterTaskRuntime} from '../../core/ClusterTaskRuntime.js';
import {RemoteSwarmWorker} from '../../core/RemoteSwarmWorker.js';
import {body,read} from './data.js';
const r=read('foreman/recovery.v1.json');
test('no marked requests in either legacy path',async()=>{
    for (const payload of [body,{foreman:null},{exampleBody:body},{cwd:'fixture-root'},{command:body.command}]){
        await assert.rejects(ClusterTaskRuntime.prototype.submit.call({},payload),/FOREMAN execution disabled/);
        await assert.rejects(RemoteSwarmWorker.prototype.dispatchTaskToWorker.call({},'machine_b',payload),/FOREMAN dispatch disabled/);
    }
});
for (const configured of [false,true])test('loopback lookup, injected read adapter '+configured,async t=>{
    let peer=null,reads=0;
    const adapter={authenticateRead:()=>peer,records:{reply:b=>{
        reads++;
        assert.deepEqual(b,r.binding);
        return r.cases[1].reply;
    }}};
    const app=express();
    app.use(express.json());
    app.use('/api/swarm',createClusterRoutes({clusterRole:'worker'},{
        clusterSecret:'loopback-review-only',foremanReview:configured?adapter:null
    }));
    const server=createServer(app);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    const base='http://127.0.0.1:'+server.address().port+'/api/swarm';
    const headers={'X-Max-Cluster-Secret':'loopback-review-only',...r.lookup.headers};
    const lookup=(h=headers)=>fetch(base+'/tasks/lookup',{headers:h});
    assert.equal((await lookup()).status,configured?403:404);
    assert.equal(reads,0);
    peer={nodeId:'max-prime',role:'coordinator',authenticated:true,readAllowed:true};
    if(configured){
        assert.equal((await lookup({...headers,'X-Foreman-Lease-Epoch':'01'})).status,400);
        const res=await lookup();
        assert.equal(res.headers.get('cache-control'),'no-store');
        assert.deepEqual(await res.json(),r.cases[1].reply.body);
        assert.equal(reads,1);
    }
    for(const path of ['/tasks','/tasks/fm-test/lease','/tasks/fm-test/cancel']){
        const response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','X-Max-Cluster-Secret':'loopback-review-only'},
            body:JSON.stringify(path==='/tasks'?{foreman:null}:{})});
        assert.equal(response.status,409);
    }
});