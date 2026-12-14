import fs from 'node:fs/promises';
import path from 'node:path';
import { EvalHarness, compareRuns } from './EvalHarness.js';
import { candidatePath, isolated } from './EngineeringWorkspace.js';

export class DevinBuildLoop {
    constructor(max = null, options = {}) {
        this.max = max;
        this.options = options;
        this.repoRoot = options.repoRoot || process.cwd();
    }

    async executeTddCycle({task,targetFile,patchedContent,reproductionTest,suites,onProgress}) {
        if (!targetFile || !patchedContent || path.isAbsolute(targetFile)) throw Error('Expected relative target and patch');
        const fail = reason => ({success:false,promoted:false,reason,summary:reason});
        const harness = this.options.harness || new EvalHarness(suites ? {suites} : {});
        if (reproductionTest && (!/^[\w][\w./-]*\.(test|spec)\.[cm]?[jt]sx?$/.test(reproductionTest.path) || reproductionTest.path.includes('..')))
            return fail('Invalid reproduction test path');
        if (reproductionTest && !suites && !this.options.harness) {
            harness.suites = [...harness.suites,{kind:'jest',id:'reproduction',paths:['--runTestsByPath',reproductionTest.path]}];
        }
        return isolated(this.repoRoot, async dir => {
            const target = candidatePath(targetFile,true);
            let test;
            if (reproductionTest) {
                test = candidatePath(reproductionTest.path,true);
                if (test === target || !reproductionTest.content) return fail('Invalid reproduction test');
                await fs.mkdir(path.dirname(test),{recursive:true});
                await fs.writeFile(test,reproductionTest.content,{flag:'wx'});
            }
            onProgress?.('baseline',{task});
            const baseline = await harness.run(dir);
            const red = Object.keys(baseline.tests).filter(k => baseline.tests[k] === 'failed' && !k.endsWith('::<suite>') &&
                (!test || k.slice(k.indexOf('/')+1).startsWith(path.relative(dir,test).split(path.sep).join('/')+'::')));
            if (baseline.suites.some(s=>s.error) || !baseline.total || (test && !red.length)) return {...fail('No valid failing reproduction or baseline'), diagnostics:baseline.suites, sample:Object.keys(baseline.tests).slice(0,3)};
            await fs.mkdir(path.dirname(target),{recursive:true});
            await fs.writeFile(target,patchedContent);
            onProgress?.('candidate',{task});
            const candidate = await harness.run(dir);
            const verdict = compareRuns(baseline,candidate);
            if (!verdict.accept || !candidate.passed || candidate.suites.some(s=>s.error) ||
                red.some(k=>candidate.tests[k]!=='passed') || await fs.readFile(target,'utf8') !== patchedContent ||
                (test && await fs.readFile(test,'utf8') !== reproductionTest.content))
                return fail(verdict.accept ? 'Candidate failed reproduction or changed during tests' : verdict.reason);
            return {success:true,summary:'Verified '+targetFile,verification:{passed:true,red,delta:verdict.delta},
                toolResults:[{tool:'eval',action:'compare',success:true,result:verdict}]};
        },this.options.review || (async()=>{}),this.options.manager);
    }
}
export { DevinBuildLoop as OdysseyCodingEngine };
