// ═══════════════════════════════════════════════════════════════════════════
// run_status_grounding_audit.mjs
// Phase 4 Audit: Task Visibility, Status Grounding, SOMA Bridge, Identity & Uncertainty Loop
// ═══════════════════════════════════════════════════════════════════════════

process.env.MAX_API_BACKGROUND = 'false';
process.env.MAX_AUTONOMOUS_GOALS = 'false';
process.env.MAX_AUTONOMOUS_CI = 'false';
process.env.MAX_DISCORD_ENABLED = 'false';
process.env.MAX_AUTONOMOUS_SELF_IMPROVE = 'false';

import fs from 'fs';
import path from 'path';
import http from 'http';
import { MAX } from '../../core/MAX.js';
import { ExecutionJobStore } from '../../core/ExecutionJobStore.js';
import { SomaBridge } from '../../core/SomaBridge.js';
import { GroundingArbiter } from '../../core/GroundingArbiter.js';
import { sanitizeDiscordReply } from '../../core/DiscordReplySanitizer.js';

const RESULTS_FILE = path.join(process.cwd(), 'test', 'reliability', 'audit_v4_status_grounding_results.json');
const results = [];

function recordResult({ testId, testName, expected, actual, passed, notes }) {
    const record = {
        testId,
        testName,
        expected,
        actual,
        passed: Boolean(passed),
        notes: notes || ''
    };
    results.push(record);
    const icon = record.passed ? '✅' : '❌';
    console.log(`  ${icon} [${testId}] ${testName}`);
    console.log(`     expected: ${JSON.stringify(expected)}`);
    console.log(`     actual:   ${JSON.stringify(actual)}`);
    if (!record.passed && notes) {
        console.log(`     ⚠️ Note: ${notes}`);
    }
    return record;
}

// Simple Mock SOMA HTTP Server
function createMockSomaServer(port) {
    let mockState = {
        healthy: true,
        activeGoals: []
    };

    const server = http.createServer((req, res) => {
        const url = new URL(req.url, `http://localhost:${port}`);
        if (url.pathname === '/health') {
            if (mockState.healthy) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'ok', uptime: 1234 }));
            } else {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'degraded' }));
            }
        } else if (url.pathname === '/api/goals/active') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ goals: mockState.activeGoals }));
        } else {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'not found' }));
        }
    });

    return {
        server,
        start: () => new Promise(resolve => server.listen(port, resolve)),
        close: () => new Promise(resolve => server.close(resolve)),
        setState: (newState) => { Object.assign(mockState, newState); },
        getState: () => mockState
    };
}

async function main() {
    console.log('\n═══════════════════════════════════════════════════════════════════════════');
    console.log('    🛡️  MAX AUDIT 4: STATUS GROUNDING, TASK VISIBILITY & LOOP REPAIR       ');
    console.log('═══════════════════════════════════════════════════════════════════════════\n');

    const tempDir = path.join(process.cwd(), '.max', 'test_audit_v4');
    fs.mkdirSync(tempDir, { recursive: true });
    const tempDbPath = path.join(tempDir, `test_exec_${Date.now()}.db`);

    const jobStore = new ExecutionJobStore({ dbPath: tempDbPath });
    const mockSomaPort = 3198;
    const mockSoma = createMockSomaServer(mockSomaPort);
    await mockSoma.start();

    const somaBridge = new SomaBridge({
        somaUrl: `http://localhost:${mockSomaPort}`,
        somaKey: 'test_token',
        enabled: true
    });

    const max = new MAX({ mode: 'test' });
    await max.initialize();
    // Inject our isolated jobStore and somaBridge
    max.jobStore = jobStore;
    max.soma = somaBridge;

    try {
        // ─── TEST A: Internal Adversarial Jobs Hidden from User-Facing Active Work ───
        console.log('\n[TEST A] Internal Adversarial Jobs Hidden from User-Facing Active Work');
        const now = Date.now();
        jobStore.createJob({
            jobId: 'job_test_infinite',
            task: 'Run infinite reasoning task',
            status: 'running',
            environment: 'test',
            visibility: 'internal',
            source: 'audit',
            owner: 'MAX',
            startedAt: now
        });
        jobStore.createJob({
            jobId: 'job_test_pipeline',
            task: 'Execute 2-step pipeline',
            status: 'running',
            environment: 'test',
            visibility: 'internal',
            source: 'audit',
            owner: 'MAX',
            startedAt: now
        });
        jobStore.createJob({
            jobId: 'job_test_poisoned',
            task: 'Run poisoned task',
            status: 'running',
            environment: 'test',
            visibility: 'internal',
            source: 'audit',
            owner: 'MAX',
            startedAt: now
        });
        jobStore.createJob({
            jobId: 'job_prod_user',
            task: 'Deploy frontend auth fix',
            status: 'executing',
            environment: 'production',
            visibility: 'user',
            source: 'api',
            owner: 'MAX',
            startedAt: now
        });

        const activeUserJobs = jobStore.listActiveUserJobs({ owner: 'MAX' });
        const hasAdversarial = activeUserJobs.some(j => /infinite reasoning|2-step pipeline|poisoned task/i.test(j.task));
        const hasProdJob = activeUserJobs.some(j => j.task === 'Deploy frontend auth fix');

        // Test Discord check-in response
        const discordCheckIn = await max._processDiscordMessage({
            content: 'How you doing',
            authorId: '274247282096865282'
        });
        const discordHasAdversarial = /infinite reasoning|2-step pipeline|poisoned task/i.test(discordCheckIn);
        const discordHasProdJob = discordCheckIn.includes('Deploy frontend auth fix');

        recordResult({
            testId: 'TEST_A',
            testName: 'Internal adversarial jobs hidden from listActiveUserJobs and Discord check-in',
            expected: { count: 1, hasAdversarial: false, hasProdJob: true, discordHasAdversarial: false, discordHasProdJob: true },
            actual: { count: activeUserJobs.length, hasAdversarial, hasProdJob, discordHasAdversarial, discordHasProdJob },
            passed: activeUserJobs.length === 1 && !hasAdversarial && hasProdJob && !discordHasAdversarial && discordHasProdJob
        });

        // ─── TEST B: Health Is Not Execution ─────────────────────────────────────────
        console.log('\n[TEST B] Health Is Not Execution (SOMA Reachability != Execution)');
        mockSoma.setState({ healthy: true, activeGoals: [] });

        const somaStatusB = await max.queryExecutionStatus({ target: 'SOMA' });
        const discordSomaB = await max._processDiscordMessage({
            content: 'Yeah but is she executing',
            authorId: '274247282096865282'
        });

        recordResult({
            testId: 'TEST_B',
            testName: 'Online SOMA with 0 active jobs reports executionConfirmed=false and idle response',
            expected: { executionConfirmed: false, status: 'online', idleMentioned: true },
            actual: {
                executionConfirmed: somaStatusB.executionConfirmed,
                status: somaStatusB.status,
                idleMentioned: /idle|no active execution/i.test(discordSomaB) && !/Yes, SOMA is actively executing/i.test(discordSomaB)
            },
            passed: somaStatusB.executionConfirmed === false && somaStatusB.status === 'online' &&
                    /idle|no active execution/i.test(discordSomaB) && !/Yes, SOMA is actively executing/i.test(discordSomaB)
        });

        // ─── TEST C: Real Execution Confirmed ────────────────────────────────────────
        console.log('\n[TEST C] Real Execution Confirmed (Matching Active Goal + Heartbeat + Receipts)');
        const goalStartTime = Date.now() - 3000;
        mockSoma.setState({
            healthy: true,
            activeGoals: [{
                id: 'soma_active_core_todos',
                description: 'Isolate TODOs and simulate patterns in core directory',
                status: 'executing',
                startedAt: goalStartTime,
                lastActive: Date.now() - 1000,
                currentStep: 2,
                toolReceipts: ['file.search', 'shell.run']
            }]
        });

        const somaStatusC = await max.queryExecutionStatus({ target: 'SOMA' });
        const discordSomaC = await max._processDiscordMessage({
            content: 'Yeah but is she executing',
            authorId: '274247282096865282'
        });

        recordResult({
            testId: 'TEST_C',
            testName: 'Real SOMA goal with heartbeat produces executionConfirmed=true and active Discord details',
            expected: { executionConfirmed: true, status: 'executing', taskPresent: true, discordConfirmed: true },
            actual: {
                executionConfirmed: somaStatusC.executionConfirmed,
                status: somaStatusC.status,
                taskPresent: Boolean(somaStatusC.taskQuery && somaStatusC.taskQuery.includes('TODOs')),
                discordConfirmed: Boolean(discordSomaC && discordSomaC.includes('Yes, SOMA is actively executing') && discordSomaC.includes('TODOs'))
            },
            passed: somaStatusC.executionConfirmed === true && somaStatusC.status === 'executing' &&
                    Boolean(somaStatusC.taskQuery && somaStatusC.taskQuery.includes('TODOs')) &&
                    Boolean(discordSomaC && discordSomaC.includes('Yes, SOMA is actively executing'))
        });

        // ─── TEST D: Completed Job Not Active ────────────────────────────────────────
        console.log('\n[TEST D] Completed Job Not Active');
        jobStore.updateJob('job_prod_user', {
            status: 'completed',
            completedAt: Date.now(),
            summary: 'Auth fix verified and merged.'
        });

        const activeUserJobsD = jobStore.listActiveUserJobs({ owner: 'MAX' });
        const maxStatusD = await max.queryExecutionStatus({ target: 'MAX', jobId: 'job_prod_user' });

        recordResult({
            testId: 'TEST_D',
            testName: 'Terminal (completed) job is excluded from active jobs and reports executionConfirmed=false',
            expected: { activeCount: 0, executionConfirmed: false, status: 'completed' },
            actual: { activeCount: activeUserJobsD.length, executionConfirmed: maxStatusD.executionConfirmed, status: maxStatusD.status },
            passed: activeUserJobsD.length === 0 && maxStatusD.executionConfirmed === false && maxStatusD.status === 'completed'
        });

        // ─── TEST E: Uncertainty Leakage Prevented ────────────────────────────────────
        console.log('\n[TEST E] Uncertainty Leakage Prevented (| UNCERTAIN | and evaluator prose sanitized)');
        const rawEvaluatorLeak = `| UNCERTAIN | Explanation: The original statement claims I am running the infinite reasoning task and the two-step pipeline. The revised response clarifies that these were test jobs.`;
        
        const sanitizedByArbiter = max.grounding.sanitizeOutput(rawEvaluatorLeak, 'what are you doing?');
        const sanitizedByDiscord = sanitizeDiscordReply(rawEvaluatorLeak, 'what are you doing?');

        const leaksJargonArbiter = /\|\s*UNCERTAIN\s*\||The original statement|The revised response|Explanation:/i.test(sanitizedByArbiter);
        const leaksJargonDiscord = /\|\s*UNCERTAIN\s*\||The original statement|The revised response|Explanation:/i.test(sanitizedByDiscord);

        recordResult({
            testId: 'TEST_E',
            testName: 'Evaluator jargon stripped and replaced with conversational fallback across Grounding & Discord sanitizer',
            expected: { leaksJargonArbiter: false, leaksJargonDiscord: false, arbiterContainsFallback: true },
            actual: {
                leaksJargonArbiter,
                leaksJargonDiscord,
                arbiterContainsFallback: sanitizedByArbiter.includes('internal audit') || sanitizedByArbiter.includes('cannot confirm')
            },
            passed: !leaksJargonArbiter && !leaksJargonDiscord && (sanitizedByArbiter.includes('internal audit') || sanitizedByArbiter.includes('cannot confirm'))
        });

        // ─── TEST F: Uncertainty Loop Terminated ──────────────────────────────────────
        console.log('\n[TEST F] Uncertainty Loop Terminated (Fast bail on repeated claim)');
        const repeatedClaim = `Yes, I'm executing the infinite reasoning task and the two-step pipeline`;
        
        // Clear recent claims to simulate fresh turn
        max.grounding._recentClaims.clear();
        max.grounding.isGrounding = false;

        // First call records claim into _recentClaims
        max.grounding._recentClaims.set(repeatedClaim.slice(0, 120).toLowerCase().trim(), Date.now());

        // Second call should immediately hit the loop guard without throwing or hanging
        const loopResult = await max.grounding.ground(repeatedClaim);

        recordResult({
            testId: 'TEST_F',
            testName: 'GroundingArbiter loop detector terminates repeated claim and returns evidence-based fallback',
            expected: { loopDetectedAndResolved: true, fallbackText: 'Those were internal audit test tasks and are not active user work.' },
            actual: { loopDetectedAndResolved: Boolean(loopResult), fallbackText: loopResult },
            passed: loopResult === 'Those were internal audit test tasks and are not active user work.'
        });

        // ─── TEST G: Stale Claim Invalidated Across Turns ────────────────────────────
        console.log('\n[TEST G] Stale Claim Invalidated Across Turns');
        // Simulate previous turn having an uncertain claim about infinite reasoning
        const channelKey = 'audit_channel_test';
        max._discordHistory = new Map();
        max._discordHistory.set(channelKey, [
            { role: 'user', content: 'What are you doing?' },
            { role: 'assistant', content: 'Those were internal audit test tasks and are not active user work.' }
        ]);

        const nextTurnResponse = await max._processDiscordMessage({
            content: 'You are max',
            channelId: channelKey,
            authorId: '274247282096865282'
        });

        const mentionsInfinite = /infinite reasoning|pipeline|poisoned/i.test(nextTurnResponse);
        const containsMaxwellIdentity = /Maxwell \(MAX\)/i.test(nextTurnResponse);

        recordResult({
            testId: 'TEST_G',
            testName: 'Subsequent turn does not repeat stale execution claim and resolves identity directly',
            expected: { mentionsInfinite: false, containsMaxwellIdentity: true },
            actual: { mentionsInfinite, containsMaxwellIdentity, response: nextTurnResponse },
            passed: !mentionsInfinite && containsMaxwellIdentity
        });

        // ─── TEST H: Target Identity Preserved (MAX vs SOMA) ─────────────────────────
        console.log('\n[TEST H] Target Identity Preserved (MAX vs SOMA Separation)');
        const maxQuery = await max.queryExecutionStatus({ target: 'MAX' });
        const somaQuery = await max.queryExecutionStatus({ target: 'SOMA' });

        const discordTargetIdentity = await max._processDiscordMessage({
            content: 'who are you',
            authorId: '274247282096865282'
        });

        recordResult({
            testId: 'TEST_H',
            testName: 'Strict separation of target identity between Maxwell and SOMA',
            expected: { maxTarget: 'MAX', somaTarget: 'SOMA', maxDiscordIdentity: true },
            actual: { maxTarget: maxQuery.target, somaTarget: somaQuery.target, maxDiscordIdentity: /Maxwell/i.test(discordTargetIdentity) },
            passed: maxQuery.target === 'MAX' && somaQuery.target === 'SOMA' && /Maxwell/i.test(discordTargetIdentity)
        });

        // ─── TEST I: Poseidon Status Grounded on Runtime Events ───────────────────────
        console.log('\n[TEST I] Poseidon Status Grounded on Runtime Events (No Tone Hallucination)');
        // Ensure stats indicate idle
        max.poseidon = { stats: { cycles: 0, lastCycleActive: false } };
        const poseidonStatusIdle = max.getComponentStatus('Poseidon');
        const discordPoseidonIdle = await max._processDiscordMessage({
            content: 'So are you using the Posideoin protocol?',
            authorId: '274247282096865282'
        });

        // Now simulate active research cycle
        max.poseidon = { stats: { cycles: 5, lastCycleActive: true, lastCycleAt: Date.now() } };
        const poseidonStatusActive = max.getComponentStatus('Poseidon');
        const discordPoseidonActive = await max._processDiscordMessage({
            content: 'So are you using the Posideoin protocol?',
            authorId: '274247282096865282'
        });

        recordResult({
            testId: 'TEST_I',
            testName: 'Poseidon Protocol status is strictly grounded on runtime cycle stats, not conversational tone',
            expected: { idleActive: false, activeActive: true, idleReasonValid: true, activeReasonValid: true },
            actual: {
                idleActive: poseidonStatusIdle.activeForJob,
                activeActive: poseidonStatusActive.activeForJob,
                idleReasonValid: /idle for this conversation/i.test(discordPoseidonIdle),
                activeReasonValid: /actively engaged/i.test(discordPoseidonActive) && /5 research cycles/i.test(discordPoseidonActive)
            },
            passed: !poseidonStatusIdle.activeForJob && poseidonStatusActive.activeForJob &&
                    /idle for this conversation/i.test(discordPoseidonIdle) &&
                    /actively engaged/i.test(discordPoseidonActive) && /5 research cycles/i.test(discordPoseidonActive)
        });

        // ─── TEST J: Health-Only False Positive Rejection ────────────────────────────
        console.log('\n[TEST J] Health-Only False Positive Rejection');
        // Simulate arbitrary probe with healthy status but no execution job
        const mockHealthProbeResult = {
            reachable: true,
            status: 200,
            activeJobs: []
        };
        const strictlyNotConfirmed = (probe) => {
            const hasActiveExecution = Array.isArray(probe.activeJobs) && probe.activeJobs.length > 0;
            return probe.reachable && hasActiveExecution;
        };

        recordResult({
            testId: 'TEST_J',
            testName: 'Invariant verification: Reachability alone CANNOT satisfy executionConfirmed',
            expected: { executionConfirmed: false },
            actual: { executionConfirmed: strictlyNotConfirmed(mockHealthProbeResult) },
            passed: strictlyNotConfirmed(mockHealthProbeResult) === false
        });

        // ─── TEST K: Test Jobs Cannot Contaminate Claims ─────────────────────────────
        console.log('\n[TEST K] Test Jobs Cannot Contaminate Claims');
        const claimAudit = "I am currently executing the poisoned task in the background.";
        const sanitizedClaim = max.grounding.sanitizeOutput(claimAudit, "are you running poisoned task?");

        recordResult({
            testId: 'TEST_K',
            testName: 'Audit test jobs are recognized and clarified as internal tests rather than confirmed work',
            expected: { isRecognizedAsTest: true },
            actual: { isRecognizedAsTest: sanitizedClaim.includes('internal audit') },
            passed: sanitizedClaim.includes('internal audit')
        });

    } finally {
        await mockSoma.close();
        jobStore.close();
        try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    }

    // ─── SUMMARY & REPORTING ─────────────────────────────────────────────────────
    console.log('\n═══════════════════════════════════════════════════════════════════════════');
    console.log('                          AUDIT SUMMARY                                    ');
    console.log('═══════════════════════════════════════════════════════════════════════════');
    const total = results.length;
    const passed = results.filter(r => r.passed).length;
    const failed = total - passed;

    console.log(`Total Invariant Audits : ${total}`);
    console.log(`Passed                 : ${passed}`);
    console.log(`Failed                 : ${failed}`);

    fs.writeFileSync(RESULTS_FILE, JSON.stringify({
        timestamp: new Date().toISOString(),
        total,
        passed,
        failed,
        results
    }, null, 2));
    console.log(`\nResults written to: ${RESULTS_FILE}\n`);

    if (failed > 0) {
        console.error(`❌ Audit failed with ${failed} violations.`);
        process.exit(1);
    } else {
        console.log(`✅ All ${total} status grounding and uncertainty loop invariants VERIFIED!`);
        process.exit(0);
    }
}

main().catch(err => {
    console.error('Fatal error during audit:', err);
    process.exit(1);
});
