import fs from 'node:fs';
import path from 'node:path';
import { grade } from './compare-coder-versions.mjs';

const inputFiles=process.argv.slice(2);
if(!inputFiles.length)throw Error('Pass benchmark results.json paths');
const summaries=[];
for(const file of inputFiles){
  const report=JSON.parse(fs.readFileSync(file,'utf8'));
  for(const model of report.models){
    const results=report.results.filter(r=>r.model===model.name).map(r=>({...r,...(r.requestFailed?{passed:false}:grade(report.tasks.find(t=>t.id===r.task),r.output||''))}));
    const tokens=results.reduce((n,r)=>n+(r.evalCount||0),0);
    const evalNs=results.reduce((n,r)=>n+(r.evalDurationNs||0),0);
    summaries.push({model:model.name,budget:report.settings.num_predict,passed:results.filter(r=>r.passed).length,total:results.length,codePassed:results.filter(r=>!report.tasks.find(t=>t.id===r.task).tool&&r.passed).length,codeTotal:results.filter(r=>!report.tasks.find(t=>t.id===r.task).tool).length,toolPassed:results.filter(r=>report.tasks.find(t=>t.id===r.task).tool&&r.passed).length,toolTotal:results.filter(r=>report.tasks.find(t=>t.id===r.task).tool).length,truncated:results.filter(r=>r.doneReason==='length').length,requestErrors:results.filter(r=>r.requestFailed).length,wallSeconds:results.reduce((n,r)=>n+r.wallMs,0)/1000,loadSeconds:results.reduce((n,r)=>n+(r.loadDurationNs||0),0)/1e9,tokensPerSecond:evalNs?tokens/(evalNs/1e9):null,source:path.resolve(file),results});
  }
}
const outDir=path.resolve('logs/model-selection-2026-11-02');fs.mkdirSync(outDir,{recursive:true});
fs.writeFileSync(path.join(outDir,'summary.json'),JSON.stringify(summaries,null,2));
const lines=['# Installed-model diagnostic results','', '| Model | Token budget | Code | Tools | Total | Truncated | Generated tok/s |','|---|---:|---:|---:|---:|---:|---:|'];
for(const s of summaries)lines.push(`| ${s.model} | ${s.budget} | ${s.codePassed}/${s.codeTotal} | ${s.toolPassed}/${s.toolTotal} | ${s.passed}/${s.total} | ${s.truncated} | ${s.tokensPerSecond?.toFixed(1)||'N/A'} |`);
lines.push('','One attempt per task. Installed prompts/settings retained except common temperature, seed, context, and output cap. Tests measure small-function correctness and the explicitly requested MAX text tool protocol, not full repository autonomy. Generation throughput excludes load time but still reflects this shared, active machine. Larger-budget retries are shown separately and must not be silently mixed with the equal-budget results. Truncated responses are reported explicitly.','','## Evidence','');
for(const s of summaries){lines.push(`### ${s.model} (${s.budget} tokens)`,'',`Raw report: ${s.source}`,'');for(const r of s.results)lines.push(`- ${r.task}: ${r.passed?'PASS':'FAIL — '+r.reason}${r.doneReason==='length'?' [output limit reached]':''}`);lines.push('');}
fs.writeFileSync(path.join(outDir,'comparison.md'),lines.join('\n')+'\n');
console.log(JSON.stringify(summaries.map(({results,...s})=>s),null,2));
