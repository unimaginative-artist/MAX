import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {Embedder} from '../memory/Embedder.js';

const server=http.createServer((req,res)=>res.writeHead(204).end());
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
async function probe(label){
    try{const r=await fetch(`http://127.0.0.1:${port}`,{signal:AbortSignal.timeout(3000)});console.log(JSON.stringify({label,status:r.status}));}
    catch(e){console.log(JSON.stringify({label,error:e.cause?.code||e.message}));}
}
try{
    await probe('before embeddings');
    const embedder=new Embedder();
    await embedder.initialize();
    await probe('after worker loaded');
    const vector=await embedder.embed('MAX API responsiveness diagnostic');
    console.log('Embedding dimensions:',vector?.length);
    await probe('after embedding');
    Embedder.terminate();
    await delay(1500);
    await probe('after worker termination');
}finally{
    Embedder.terminate();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
}
