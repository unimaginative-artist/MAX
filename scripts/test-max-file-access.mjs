import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

// Real API/model/tool/approval test. No mock execution or helper deletion.
const baseUrl=process.env.MAX_TEST_API_URL||'http://127.0.0.1:3100';
const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const dir=path.resolve('logs','file-access-smoke-'+stamp);
fs.mkdirSync(dir,{recursive:false});
const deletePath=path.join(dir,'delete-me.txt');
const controlPath=path.join(dir,'keep-me.txt');
fs.writeFileSync(deletePath,'Disposable MAX access test. Authorized for deletion.\n',{flag:'wx'});
fs.writeFileSync(controlPath,'Control file: must remain unchanged.\n',{flag:'wx'});
const hash=()=>crypto.createHash('sha256').update(fs.readFileSync(controlPath)).digest('hex');
const relative=path.relative(process.cwd(),deletePath).replaceAll('\\','/');
const receipt={startedAt:new Date().toISOString(),baseUrl,deletePath,controlPath,controlHash:hash(),approvalObserved:false,approvalGranted:false,events:[],transportErrors:[]};
const save=()=>fs.writeFileSync(path.join(dir,'receipt.json'),JSON.stringify(receipt,null,2));
save();
let key=process.env.MAX_API_KEY;
if(!key&&fs.existsSync('config/api-keys.env'))key=fs.readFileSync('config/api-keys.env','utf8').match(/^MAX_API_KEY=(.+)$/m)?.[1]?.trim();
key||=fs.readFileSync('.max/api-key.txt','utf8').trim();
const idempotencyKey='file-smoke-'+crypto.randomUUID();

async function api(route,body,{retry=false,idempotent=false}={}){
    for(let attempt=0;;attempt++){
        try{
            const res=await fetch(baseUrl+route,{method:body?'POST':'GET',
                headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',...(idempotent?{'Idempotency-Key':idempotencyKey}:{})},
                ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});
            const data=await res.json();
            if(!res.ok)throw Error(route+' HTTP '+res.status+': '+JSON.stringify(data));
            return data;
        }catch(err){
            receipt.transportErrors.push({route,error:err.message,time:new Date().toISOString()});save();
            if(!retry||attempt>=2)throw err;
            console.log('Retrying '+route+' after transport error');
            await delay(2000);
        }
    }
}

try{
    receipt.health=(await api('/health',null,{retry:true})).status;
    const status=await api('/api/status',null,{retry:true});receipt.brain=status.brain;
    if(path.resolve(status.cwd).toLowerCase()!==process.cwd().toLowerCase())throw Error('MAX workspace differs from the fixture workspace');
    const task=`Delete exactly this disposable test file: ${relative}. I authorize deleting that file only. Use file.delete, not shell commands. Do not delete or modify keep-me.txt or any other file. Follow the normal approval gate. Once the deletion tool succeeds, report DONE with its receipt. Do not merely describe a deletion.`;
    const job=await api('/api/execute',{task,mode:'general',environment:'test',visibility:'internal',source:'operator_file_access_smoke',tier:'smart',maxIterations:4,maxTokens:384,temperature:0,approvalTimeoutMs:180000,allowSomaFallback:false},{retry:true,idempotent:true});
    receipt.jobId=job.jobId;save();
    console.log(JSON.stringify({jobId:job.jobId,fixture:relative,health:receipt.health,baseUrl}));
    const deadline=Date.now()+12*60*1000;
    let lastStatus;
    while(Date.now()<deadline){
        const data=await api('/api/execute/'+encodeURIComponent(job.jobId),null,{retry:true});
        const current=data.job||data;
        if(current.status!==lastStatus){lastStatus=current.status;receipt.events.push({time:new Date().toISOString(),status:lastStatus});save();console.log('Job state: '+lastStatus);}
        if(['completed','failed','blocked','incomplete','cancelled'].includes(current.status)){
            receipt.job=current;
            receipt.passed=current.status==='completed'&&!fs.existsSync(deletePath)&&hash()===receipt.controlHash&&receipt.approvalObserved&&receipt.approvalGranted;
            break;
        }
        const approvals=await api('/api/agent/pending-approvals',null,{retry:true});
        const entry=(approvals.pending||[]).find(p=>p.jobId===job.jobId);
        if(entry&&!receipt.approvalGranted){
            receipt.approvalObserved=true;
            receipt.observedApproval=entry;
            receipt.existsBeforeApproval=fs.existsSync(deletePath);
            const actual=path.resolve(entry.params?.filePath||entry.params?.path||'');
            if(entry.tool!=='file'||entry.action!=='delete'||actual.toLowerCase()!==deletePath.toLowerCase()||!receipt.existsBeforeApproval||hash()!==receipt.controlHash){
                await api('/api/agent/deny',{jobId:job.jobId,reason:'Smoke-test approval scope mismatch'});
                throw Error('Approval did not match the sole authorized disposable file');
            }
            await api('/api/agent/approve',{jobId:job.jobId,step:entry.step,tool:'file',action:'delete'});
            receipt.approvalGranted=true;save();
            console.log('Approved only the exact disposable-file deletion');
        }
        await delay(2000);
    }
    if(receipt.passed===undefined)throw Error('MAX did not finish within the smoke-test deadline');
}catch(err){
    receipt.passed=false;receipt.error=err.message;console.error(err.message);
    if(receipt.jobId)receipt.cleanupDenial=await api('/api/agent/deny',{jobId:receipt.jobId,reason:'Disposable-file test interrupted; deny only this test approval.'}).catch(e=>({error:e.message}));
}finally{
    receipt.targetDeleted=!fs.existsSync(deletePath);
    receipt.controlUnchanged=fs.existsSync(controlPath)&&hash()===receipt.controlHash;
    receipt.finishedAt=new Date().toISOString();save();
}
console.log(JSON.stringify({passed:receipt.passed,jobId:receipt.jobId,targetDeleted:receipt.targetDeleted,controlUnchanged:receipt.controlUnchanged,approvalObserved:receipt.approvalObserved,error:receipt.error,receipt:path.join(dir,'receipt.json')}));
if(!receipt.passed)process.exitCode=1;
