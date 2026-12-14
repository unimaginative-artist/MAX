// Test-only SQLite contention. No fixture execution or network.
import {workerData,parentPort} from 'node:worker_threads';
import {ClusterControlPlane} from '../../core/ClusterControlPlane.js';
import {ForemanRecords} from '../../core/foreman/records.js';
const {dbPath,proposal,barrier}=workerData;
const plane=new ClusterControlPlane({dbPath,nodeId:'machine_b'});
const records=new ForemanRecords(plane.db);
const gate=new Int32Array(barrier);
parentPort.postMessage('ready');
if(Atomics.wait(gate,0,0,10000)==='timed-out')throw Error('barrier timeout');
try {
    parentPort.postMessage(records.persist(proposal));
} catch(err) {
    parentPort.postMessage({code:err.code});
} finally {
    plane.close();
}