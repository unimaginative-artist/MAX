import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const args=process.argv.slice(2);
const urls=args.filter(a=>!a.startsWith('--'));
if(!urls.length)urls.push('http://127.0.0.1:3100');
const count=Number(args.find(a=>a.startsWith('--samples='))?.split('=')[1]||60);
if(!Number.isInteger(count)||count<1||count>1000)throw Error('Choose 1–1000 samples per address');
const dir=path.resolve('logs','api-check-'+new Date().toISOString().replace(/[:.]/g,'-'));
fs.mkdirSync(dir,{recursive:true});
const report={startedAt:new Date().toISOString(),urls,samplesPerAddress:count,timeoutMs:3000,rows:[]};
const save=()=>fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify(report,null,2));
console.log('REPORT '+dir);
for(let i=0;i<count;i++){
    const rows=await Promise.all(urls.map(async baseUrl=>{
        const start=Date.now();
        try{
            const res=await fetch(new URL('/health',baseUrl),{signal:AbortSignal.timeout(report.timeoutMs)});
            const body=await res.json();
            return {time:new Date().toISOString(),baseUrl,status:res.status,healthy:res.status===200&&body.status==='healthy',ms:Date.now()-start};
        }catch(err){return {time:new Date().toISOString(),baseUrl,healthy:false,error:err.message,ms:Date.now()-start};}
    }));
    report.rows.push(...rows);save();
    if(i%10===0)console.log(JSON.stringify({sample:i+1,requests:report.rows.length,failed:report.rows.filter(r=>!r.healthy).length}));
    if(i<count-1)await delay(1000);
}
report.finishedAt=new Date().toISOString();
report.summary=urls.map(baseUrl=>{
    const rows=report.rows.filter(r=>r.baseUrl===baseUrl);
    const times=rows.filter(r=>r.healthy).map(r=>r.ms).sort((a,b)=>a-b);
    return {baseUrl,requests:rows.length,failed:rows.filter(r=>!r.healthy).length,medianMs:times[Math.floor(times.length/2)]??null,p95Ms:times[Math.floor(times.length*.95)]??null,maxMs:times.at(-1)??null};
});
save();console.log('SUMMARY '+JSON.stringify(report.summary));
if(report.summary.some(s=>s.failed))process.exitCode=1;
