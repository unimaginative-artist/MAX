import {workerData,parentPort} from 'node:worker_threads';
import {ClusterControlPlane} from '../../../core/ClusterControlPlane.js';
import {ReviewJournal} from './journal.js';
const {dbPath,scenario,barrier}=workerData;
const gate=new Int32Array(barrier);
const plane=new ClusterControlPlane({dbPath,nodeId:'machine_b'});
try{
    const j=new ReviewJournal(plane.db);
    parentPort.postMessage('ready');
    if(Atomics.wait(gate,0,0,15000)==='timed-out')throw Error('barrier timeout');
    parentPort.postMessage(j.claim(scenario.x,scenario.claim));
}finally{plane.close();}
