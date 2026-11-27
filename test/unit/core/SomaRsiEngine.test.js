import { jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SomaRsiEngine, normalizeLfSha256 } from '../../../core/SomaRsiEngine.js';

const SAMPLE_ARBITER = [
    'import fs from "node:fs/promises";',
    'import path from "node:path";',
    '',
    'export class ConductorSample {',
    '  constructor(name = "Conductor") {',
    '    this.name = name;',
    '    this.versionIndex = { alpha: 2 };',
    '    this.failures = [];',
    '  }',
    '',
    '  recordFailure(reason) {',
    '    this.failures.push(String(reason));',
    '  }',
    '',
    '  validateName(val) {',
    '    return typeof val === "string" && val.length > 0;',
    '  }',
    '',
    '  listTracked() {',
    '    return Object.keys(this.versionIndex);',
    '  }',
    '',
    '  async selfOptimize() {',
    '    // Placeholder: future optimization',
    '    return { success: true, message: "Self-optimization logic placeholder executed." };',
    '  }',
    '}'
].join('\n');

function createHarness(overrides = {}) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'soma-rsi-test-'));
    let diskCode = SAMPLE_ARBITER;

    const sandboxActions = {
        inspect_soma: jest.fn(async ({ filePath }) => ({
            success: true,
            filePath,
            totalLines: diskCode.split('\n').length,
            content: diskCode
        })),
        verify_soma: jest.fn(async ({ files }) => ({
            success: true,
            exitCode: 0,
            code: 0,
            syntaxChecks: Object.keys(files).map(f => ({ file: f, passed: true })),
            lineDeltas: [],
            stdout: 'Sandbox verification green',
            durationMs: 95
        })),
        apply_soma_verified: jest.fn(async ({ filePath, newCode, expectedSha256, proposalId }) => {
            const actualSha = normalizeLfSha256(diskCode);
            if (actualSha !== expectedSha256) {
                return { success: false, reason: 'source_hash_drift', error: 'SHA-256 mismatch' };
            }
            const backupPath = path.join(tmpDir, `${proposalId}.bak`);
            fs.writeFileSync(backupPath, diskCode, 'utf8');
            diskCode = newCode;
            return {
                success: true,
                applied: true,
                filePath,
                backupPath,
                beforeSha256: actualSha,
                afterSha256: normalizeLfSha256(newCode)
            };
        }),
        rollback_soma: jest.fn(async ({ filePath, backupPath }) => {
            const orig = fs.readFileSync(backupPath, 'utf8');
            diskCode = orig;
            return {
                success: true,
                restored: true,
                filePath,
                restoredSha256: normalizeLfSha256(orig)
            };
        }),
        ...overrides.sandboxActions
    };

    const engine = new SomaRsiEngine(null, {
        deploymentsDir: tmpDir,
        sandboxActions,
        somaReviewer: overrides.somaReviewer || (async () => ({
            approved: true,
            riskSeverity: 0.18,
            rationale: 'Clean deterministic replacement of placeholder stub.'
        })),
        fetchImpl: jest.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }))
    });

    return {
        tmpDir,
        engine,
        sandboxActions,
        getDiskCode: () => diskCode,
        setDiskCode: (next) => { diskCode = next; },
        cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true })
    };
}

describe('SomaRsiEngine — Cross-Machine Verified SOMA RSI Pipeline', () => {
    test('blocks immutable constitutional and trading SOMA files immediately', async () => {
        const h = createHarness();
        try {
            for (const protectedPath of [
                'launcher_ULTRA.mjs',
                'soma-server.js',
                'package.json',
                'arbiters/FinanceAgentArbiter.js',
                'arbiters/TradeLearningEngine.js'
            ]) {
                const res = await h.engine.auditFile(protectedPath);
                expect(res.success).toBe(false);
                expect(res.immutable).toBe(true);
            }
            expect(h.sandboxActions.inspect_soma).not.toHaveBeenCalled();
        } finally {
            h.cleanup();
        }
    });

    test('blocks truncation (>15% drop), missing exports, and ESLint no-undef before touching Machine A sandbox', async () => {
        const h = createHarness();
        try {
            // 1. Truncation
            const truncated = await h.engine.proposeAndVerify({
                filePath: 'arbiters/ConductorSample.js',
                newCode: 'export class ConductorSample {}\n'
            });
            expect(truncated.success).toBe(false);
            expect(truncated.stage).toBe('static_gate');
            expect(truncated.error).toMatch(/anti_truncation_blocked/i);

            // 2. Missing export
            const missingExport = await h.engine.proposeAndVerify({
                filePath: 'arbiters/ConductorSample.js',
                edits: [{ target: 'export class ConductorSample {', replacement: 'class ConductorSample {' }]
            });
            expect(missingExport.success).toBe(false);
            expect(missingExport.error).toMatch(/missing_exports/i);

            // 3. ESLint undeclared identifier
            const undefBug = await h.engine.proposeAndVerify({
                filePath: 'arbiters/ConductorSample.js',
                edits: [{
                    target: 'return { success: true, message: "Self-optimization logic placeholder executed." };',
                    replacement: 'return undeclaredGhostVariable + 1;'
                }]
            });
            expect(undefBug.success).toBe(false);
            expect(undefBug.error).toMatch(/eslint_static_gate_failed/i);

            expect(h.sandboxActions.verify_soma).not.toHaveBeenCalled();
        } finally {
            h.cleanup();
        }
    });

    test('blocks promotion if SOMA Queen peer review denies or exceeds risk ceiling', async () => {
        const h = createHarness({
            somaReviewer: async () => ({
                approved: false,
                riskSeverity: 0.82,
                reason: 'Unnecessary mutation'
            })
        });
        try {
            const res = await h.engine.proposeAndVerify({
                filePath: 'arbiters/ConductorSample.js',
                edits: [{
                    target: 'return { success: true, message: "Self-optimization logic placeholder executed." };',
                    replacement: 'return { success: true, failureCount: this.failures.length };'
                }],
                autoApply: true
            });
            expect(res.success).toBe(false);
            expect(res.stage).toBe('soma_peer_consent');
            expect(h.sandboxActions.apply_soma_verified).not.toHaveBeenCalled();
        } finally {
            h.cleanup();
        }
    });

    test('completes full propose -> Machine A sandbox -> SOMA peer consent -> atomic apply -> byte-exact rollback', async () => {
        const h = createHarness();
        try {
            const origSha = normalizeLfSha256(h.getDiskCode());
            const applied = await h.engine.proposeAndVerify({
                filePath: 'arbiters/ConductorSample.js',
                rationale: 'Replace selfOptimize placeholder with real failure tally summary',
                edits: [{
                    target: '    // Placeholder: future optimization\n    return { success: true, message: "Self-optimization logic placeholder executed." };',
                    replacement: '    const totalFailures = this.failures.length;\n    return { success: true, totalFailures, trackedArbiters: Object.keys(this.versionIndex).length };'
                }],
                autoApply: true
            });

            expect(applied.success).toBe(true);
            expect(applied.status).toBe('applied');
            expect(applied.staticGate.stubsRemoved).toBe(2);
            expect(applied.peerReview.approved).toBe(true);
            expect(fs.existsSync(applied.receiptFile)).toBe(true);
            expect(h.getDiskCode()).toContain('trackedArbiters');

            // Roll back and confirm exact original SHA-256 is restored
            const rolled = await h.engine.rollback(applied.proposalId);
            expect(rolled.success).toBe(true);
            expect(rolled.matchesOriginal).toBe(true);
            expect(normalizeLfSha256(h.getDiskCode())).toBe(origSha);
        } finally {
            h.cleanup();
        }
    });

    test('scanStubs filters immutable/trading/scanner files, deduplicates .cjs shadows, and ranks stub targets', async () => {
        const h = createHarness({
            sandboxActions: {
                inspect_soma: jest.fn(async ({ dir, pattern }) => {
                    if (dir !== 'arbiters') return { success: true, matches: [] };
                    if (pattern === 'not implemented') {
                        return {
                            success: true,
                            matches: [
                                { file: 'arbiters/AudioProcessingArbiter.js', line: 469, text: "error: 'Speaker detection not implemented'" },
                                { file: 'arbiters/AudioProcessingArbiter.js', line: 485, text: "error: 'Audio sentiment not implemented'" },
                                { file: 'arbiters/AudioProcessingArbiter.cjs', line: 469, text: "error: 'Speaker detection not implemented'" },
                                { file: 'arbiters/FinanceAgentArbiter.js', line: 12, text: 'not implemented' },
                                { file: 'core/ArbiterSourceReview.js', line: 45, text: 'not implemented' }
                            ]
                        };
                    }
                    if (pattern === 'placeholder') {
                        return {
                            success: true,
                            matches: [
                                { file: 'arbiters/LearningVelocityTracker.js', line: 599, text: 'loss: 0, // Placeholder' }
                            ]
                        };
                    }
                    return { success: true, matches: [] };
                })
            }
        });

        try {
            const scan = await h.engine.scanStubs({ dirs: ['arbiters'], limit: 10 });
            expect(scan.success).toBe(true);
            expect(scan.targets.map(t => t.filePath)).toEqual([
                'arbiters/AudioProcessingArbiter.js',
                'arbiters/LearningVelocityTracker.js'
            ]);
            expect(scan.targets[0].score).toBeGreaterThan(scan.targets[1].score);
        } finally {
            h.cleanup();
        }
    });
});
