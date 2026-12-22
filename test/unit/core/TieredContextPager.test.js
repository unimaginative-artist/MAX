import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ContextPagerArbiter } from '../../../core/ContextPagerArbiter.js';

describe('Tiered ContextPagerArbiter — Virtual Memory, Provenance & Resilience', () => {
    let tmpDir;
    let dbPath;
    let blobsDir;
    let archiveDir;
    let pager;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-ctx-pager-'));
        dbPath = path.join(tmpDir, 'context-pages.db');
        blobsDir = path.join(tmpDir, 'blobs');
        archiveDir = path.join(tmpDir, 'usb-archive');
        pager = new ContextPagerArbiter({}, {
            dbPath,
            blobsDir,
            archiveDir,
            l1MaxPages: 4,
            l1MaxBytes: 16 * 1024,
            maxTextBytes: 32 * 1024,
            spillThresholdBytes: 512
        });
    });

    afterEach(() => {
        pager?.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('1. 30-step task: stays strictly within token budget while preserving pinned goal & invariants', () => {
        const taskId = 'task_30_steps';
        pager.setActiveGoal(taskId, 'Refactor BridgeTaskLedger with full test verification', {
            phase: 'build',
            pinnedInvariants: ['NEVER modify trading code', 'Require verified Jest receipt']
        });

        const history = [{ role: 'system', content: 'You are MAX in engineering workspace.' }];
        for (let step = 1; step <= 30; step++) {
            history.push({ role: 'assistant', content: `TOOL:file:read:{"filePath":"core/mod_${step}.js"}` });
            history.push({
                role: 'user',
                content: `Step ${step} output:\n${`export function fn${step}() { return ${step}; }\n`.repeat(30)}`
            });

            const { messages, budget } = pager.compactAgentHistory(history, {
                taskId,
                phase: `step_${step}`,
                tokenBudget: 1200,
                keepRecentTurns: 4
            });

            expect(budget.usedTokens).toBeLessThanOrEqual(1200);
            const joined = messages.map(m => m.content).join('\n');
            expect(joined).toContain('Refactor BridgeTaskLedger with full test verification');
            expect(joined).toContain('NEVER modify trading code');
        }

        // L1 LRU cache stayed bounded at <= 4 pages and recorded evictions
        expect(pager.store._l1.size).toBeLessThanOrEqual(4);
        expect(pager.store.stats.evictions).toBeGreaterThan(0);
    });

    test('2. Restart recovery & replay: restores checkpoint, ledger, event replay, and exact line ranges from NVMe', () => {
        const taskId = 'task_restart';
        const srcFile = path.join(tmpDir, 'sample.js');
        const lines = Array.from({ length: 40 }, (_, i) => `const line${i + 1} = ${i + 1};`);
        fs.writeFileSync(srcFile, lines.join('\n'), 'utf8');

        pager.setActiveGoal(taskId, 'Verify restart durability', {
            phase: 'reading',
            pinnedInvariants: ['Keep exact provenance']
        });
        const ing = pager.ingestToolOutput({
            taskId,
            phase: 'reading',
            toolName: 'file.read',
            sourcePath: srcFile,
            content: lines.join('\n'),
            extractedFacts: ['sample.js has 40 lines']
        });
        expect(ing.ok).toBe(true);
        pager.checkpointTask(taskId, 'reading', { usedTokens: 450, tokenBudget: 4000 });

        // Simulate full process restart (close & reopen SQLite; L1 RAM is empty!)
        pager.close();
        pager = new ContextPagerArbiter({}, { dbPath, blobsDir, archiveDir });

        const resumed = pager.resumeTask(taskId);
        expect(resumed).not.toBeNull();
        expect(resumed.goalText).toBe('Verify restart durability');
        expect(resumed.ledger.facts).toContain('sample.js has 40 lines');

        // Exact line-range paging hydrates cleanly from L2 NVMe compressed blob
        const slice = pager.pageLineRange(ing.page.pageId, 10, 15);
        expect(slice.ok).toBe(true);
        expect(slice.tier).toBe('nvme');
        expect(slice.lineStart).toBe(10);
        expect(slice.lineEnd).toBe(15);
        expect(slice.text).toContain('const line10 = 10;');
        expect(slice.text).toContain('const line15 = 15;');

        // Replay log preserves full chronological audit trail
        const events = pager.replayTask(taskId);
        expect(events.map(e => e.eventType)).toEqual(['page_stored', 'checkpoint_saved']);
    });

    test('3. Stale files: detects SHA-256 hash mismatch on disk and automatically re-reads fresh source', () => {
        const file = path.join(tmpDir, 'evolving.js');
        fs.writeFileSync(file, 'export const version = 1;\n', 'utf8');

        const ing = pager.ingestToolOutput({
            taskId: 'task_stale',
            sourcePath: file,
            content: 'export const version = 1;\n',
            summary: 'evolving.js exports version 1'
        });

        // Fresh before modification
        expect(pager.verifyOrRefreshPage(ing.page.pageId).fresh).toBe(true);

        // Modify file on disk -> old summary is now stale!
        fs.writeFileSync(file, 'export const version = 2;\n', 'utf8');
        const refreshed = pager.verifyOrRefreshPage(ing.page.pageId);
        expect(refreshed.reread).toBe(true);
        expect(refreshed.fresh).toBe(true);
        expect(refreshed.canClaimMemory).toBe(true);
        expect(refreshed.refreshedPageId).not.toBe(ing.page.pageId);
        expect(pager.store.getPageMeta(ing.page.pageId).stale).toBe(true);
        expect(pager.store.loadPageContent(refreshed.refreshedPageId).text).toContain('version = 2');
    });

    test('4. Conflicting summaries: flags divergent hashes and opposing summary claims for the same source', () => {
        const file = path.join(tmpDir, 'auth.js');
        fs.writeFileSync(file, 'export const auth = true;\n', 'utf8');
        pager.ingestToolOutput({
            taskId: 'task_conflict',
            sourcePath: file,
            content: 'export const auth = true;\n',
            summary: 'Auth checks passed and token validation is enabled.'
        });

        fs.writeFileSync(file, 'export const auth = false;\n', 'utf8');
        pager.ingestToolOutput({
            taskId: 'task_conflict',
            sourcePath: file,
            content: 'export const auth = false;\n',
            summary: 'Auth checks failed and token validation is disabled.'
        });

        const conflicts = pager.detectConflicts({ sourcePath: file });
        expect(conflicts.some(c => c.type === 'divergent_source_hash')).toBe(true);
        expect(conflicts.some(c => c.type === 'contradictory_summary_claims')).toBe(true);
    });

    test('5. Repeated tool output: deduplicates identical outputs by SHA-256 without duplicating blobs', () => {
        const bigOutput = 'INFO: test suite passed 42/42\n'.repeat(40);
        const first = pager.ingestToolOutput({ taskId: 'task_dup', toolName: 'shell.run', content: bigOutput });
        expect(first.deduplicated).toBe(false);

        for (let i = 0; i < 4; i++) {
            const again = pager.ingestToolOutput({ taskId: 'task_dup', toolName: 'shell.run', content: bigOutput });
            expect(again.ok).toBe(true);
            expect(again.deduplicated).toBe(true);
            expect(again.page.pageId).toBe(first.page.pageId);
        }

        expect(pager.store.stats.dedupHits).toBe(4);
        expect(pager.store.listPages('task_dup')).toHaveLength(1);
    });

    test('6. Large binary rejection: rejects null-byte binaries and oversized payloads cleanly', () => {
        const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
        const binRes = pager.ingestToolOutput({ taskId: 'task_bin', toolName: 'file.read', content: pngHeader });
        expect(binRes.ok).toBe(false);
        expect(binRes.rejected).toBe(true);
        expect(binRes.reason).toBe('binary_payload_rejected');

        const hugeText = 'X'.repeat(40 * 1024); // > 32 KB test maxTextBytes
        const bigRes = pager.ingestToolOutput({ taskId: 'task_bin', toolName: 'file.read', content: hugeText });
        expect(bigRes.ok).toBe(false);
        expect(bigRes.rejected).toBe(true);
        expect(bigRes.reason).toMatch(/payload_exceeds_max_bytes/);
    });

    test('7. Context overflow, symbol/dependency paging, external archive disconnect & honest provenance', () => {
        // Symbol-aware + dependency-aware paging
        const depFile = path.join(tmpDir, 'helper.js');
        const mainFile = path.join(tmpDir, 'main.js');
        fs.writeFileSync(depFile, 'export function computeScore(x) {\n  return x * 2;\n}\n', 'utf8');
        fs.writeFileSync(mainFile, "import { computeScore } from './helper.js';\nexport function runMain() {\n  return computeScore(21);\n}\n", 'utf8');

        const sym = pager.pageSymbolSlice(depFile, 'computeScore', { taskId: 'task_sym' });
        expect(sym.ok).toBe(true);
        expect(sym.text).toContain('return x * 2;');

        const deps = pager.retrieveDependencyAware(mainFile, { taskId: 'task_sym' });
        expect(deps.dependencies).toContain(depFile);
        expect(deps.pages.length).toBeGreaterThanOrEqual(1);

        // Archive to optional external dir, then simulate USB disconnect by deleting archiveDir
        const archived = pager.store.archiveColdPages({ olderThanMs: -1000 });
        expect(archived.archived).toBeGreaterThanOrEqual(1);
        fs.rmSync(archiveDir, { recursive: true, force: true });

        // Active execution still recovers cleanly from local NVMe source file!
        const recovered = pager.store.loadPageContent(sym.page.pageId);
        expect(recovered.ok).toBe(true);
        expect(recovered.tier).toBe('source_reread');

        // If BOTH backing blob and source file vanish -> NEVER claim memory!
        fs.unlinkSync(depFile);
        const honest = pager.verifyOrRefreshPage(sym.page.pageId);
        expect(honest.canClaimMemory).toBe(false);
        expect(honest.reason).toBe('backing_source_and_blob_missing');

        // Tight context overflow enforcement
        const hugeTurn = [{ role: 'system', content: 'Sys' }, { role: 'user', content: 'word '.repeat(5000) }];
        const { budget } = pager.compactAgentHistory(hugeTurn, { taskId: 'task_overflow', tokenBudget: 400 });
        expect(budget.usedTokens).toBeLessThanOrEqual(400);
    });
});
