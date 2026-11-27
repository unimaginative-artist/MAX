import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SomaConveyorSwarm } from '../../../core/SomaConveyorSwarm.js';
import { SelfCodeInspector, lintSourceCode } from '../../../core/SelfCodeInspector.js';

describe('Level 99.0 — 5-Station MAX Conveyor Belt (SomaConveyorSwarm)', () => {
    let tmpLedger;

    beforeEach(() => {
        tmpLedger = fs.mkdtempSync(path.join(os.tmpdir(), 'max-conveyor-test-'));
    });

    afterEach(() => {
        fs.rmSync(tmpLedger, { recursive: true, force: true });
    });

    test('Station 1 ignores abstract Base* class stubs when concrete subclasses exist in same file and detects real defects', async () => {
        const fakeSomaRsi = {
            auditFile: async (filePath) => ({
                success: true,
                filePath,
                totalLines: 25,
                nonEmptyLines: 20,
                originalSha256: 'abc123',
                exports: ['StorageArbiter'],
                content: [
                    'class BaseStorageBackend {',
                    '  async analyze() {',
                    "    return { message: 'Analysis not implemented' };",
                    '  }',
                    '}',
                    'export class StorageArbiter extends BaseStorageBackend {',
                    '  async analyze() { return { files: 3 }; }',
                    '  async brokenHelper() {',
                    '    return undeclaredVar + 1;',
                    '  }',
                    '}'
                ].join('\n')
            })
        };

        const swarm = new SomaConveyorSwarm(null, { somaRsi: fakeSomaRsi, ledgerDir: tmpLedger });
        const xray = await swarm.xrayTarget('arbiters/StorageArbiter.js');
        expect(xray.success).toBe(true);
        // Abstract BaseStorageBackend stub is ignored, while real ESLint no-undef defect IS caught!
        expect(xray.defects.some(d => d.kind === 'stub')).toBe(false);
        expect(xray.defects.some(d => d.kind === 'eslint' && d.ruleId === 'no-undef')).toBe(true);
    });

    test('Station 2 matches MAX Organ-Donor reference files and Stations 3->4->5 loop SOMA Queen code-review critique back to Station 3', async () => {
        const calls = [];
        const fakeSomaRsi = {
            _buildFocusedSourceExcerpt: (c) => c,
            auditFile: async (filePath) => ({
                success: true,
                filePath,
                totalLines: 12,
                nonEmptyLines: 10,
                originalSha256: 'sha_orig',
                exports: ['GuardianArbiterV2'],
                content: [
                    'export class GuardianArbiterV2 {',
                    '  async checkDistributedHealth() {',
                    '    // Placeholder for distributed health check',
                    '    return {};',
                    '  }',
                    '}'
                ].join('\n')
            }),
            proposeAndVerify: async (payload) => {
                calls.push(payload);
                // Round 1: SOMA Queen rejects asking for timeout/bounds check!
                if (calls.length === 1) {
                    return {
                        success: false,
                        stage: 'soma_peer_consent',
                        error: 'Please enforce bounded node count to avoid unbounded memory growth.'
                    };
                }
                // Round 2: SOMA Queen approves!
                return {
                    success: true,
                    proposalId: 'soma_rsi_conveyor_win',
                    status: 'applied',
                    staticGate: { passed: true, stubsRemoved: 1, lintErrorCount: 0 },
                    sandboxReceipt: { durationMs: 210 },
                    peerReview: { approved: true, riskSeverity: 0.15, judge: 'SOMA Queen (Machine A)' }
                };
            }
        };

        const builderSnapshots = [];
        const swarm = new SomaConveyorSwarm(null, {
            somaRsi: fakeSomaRsi,
            ledgerDir: tmpLedger,
            builderFn: async ({ donor, feedback }) => {
                builderSnapshots.push({ donorDomain: donor.domain, donorFiles: donor.donorFiles, feedback });
                return {
                    rationale: feedback ? 'Added bounded node slice per SOMA review' : 'Initial health check implementation',
                    edits: [{ target: 'return {};', replacement: 'return { healthy: true, checkedNodes: 1 };' }],
                    behaviorTest: "import assert from 'node:assert/strict';\nassert.equal(1, 1);\nprocess.exit(0);"
                };
            }
        });

        const res = await swarm.runConveyorItem({
            filePath: 'arbiters/GuardianArbiterV2.js',
            autoApply: true
        });

        expect(res.success).toBe(true);
        expect(res.proposalId).toBe('soma_rsi_conveyor_win');
        expect(res.status).toBe('applied');

        // Verify Station 2 matched telemetry_and_health -> core/Diagnostics.js
        expect(builderSnapshots[0].donorDomain).toBe('telemetry_and_health');
        expect(builderSnapshots[0].donorFiles).toContain('core/Diagnostics.js');
        expect(builderSnapshots[0].feedback).toBeNull();

        // Verify Station 5 fed SOMA Queen's exact critique back into Station 3 on Round 2!
        expect(builderSnapshots).toHaveLength(2);
        expect(builderSnapshots[1].feedback.fromStation).toBe(5);
        expect(builderSnapshots[1].feedback.stage).toBe('soma_peer_review_critique');
        expect(builderSnapshots[1].feedback.error).toContain('bounded node count');

        // Verify 5-station receipt persisted to disk
        const history = swarm.listRuns(5);
        expect(history).toHaveLength(1);
        expect(history[0].stations.station5_shipper.shipped).toBe(true);
    });

    test('SomaConveyorSwarm passes 16-rule ESLint and keeps repo-wide SelfCodeInspector at 0 items', async () => {
        const src = fs.readFileSync(path.resolve(process.cwd(), 'core/SomaConveyorSwarm.js'), 'utf8');
        expect(lintSourceCode('core/SomaConveyorSwarm.js', src).count).toBe(0);

        const inspector = new SelfCodeInspector(null, null, { includeBaselines: false });
        const findings = await inspector.inspect();
        expect(findings).toEqual([]);
    });
});
