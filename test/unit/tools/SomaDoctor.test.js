import { jest } from '@jest/globals';
import { SomaTool } from '../../../tools/SomaTool.js';
import { AutonomyPolicy } from '../../../core/AutonomyPolicy.js';

describe('Phase 3 — soma:doctor 1-shot SOMA diagnosis tool', () => {
    it('reports health, failed SOMA goals, inference auth check, and targetFile inspection', async () => {
        const mockFetch = jest.fn(async (url) => {
            const u = String(url);
            if (u.endsWith('/health')) {
                return { ok: true, status: 200, json: async () => ({ uptime: 1234, memory: { heapUsed: 120 } }) };
            }
            if (u.includes('/api/goals')) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        goals: [
                            { id: 'g1', status: 'pending', title: 'Monitor cluster' },
                            { id: 'g2', status: 'failed', title: 'Fix EdgeWorker', error: 'timeout' }
                        ]
                    })
                };
            }
            if (u.endsWith('/api/soma/reason')) {
                return { ok: true, status: 200, json: async () => ({ text: 'OK' }) };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        });

        const mockSandbox = {
            inspect_soma: jest.fn(async ({ filePath }) => ({ success: true, filePath, content: 'export class EdgeWorker {}' }))
        };

        const report = await SomaTool.actions.doctor({
            baseUrl: 'http://soma.test',
            targetFile: 'arbiters/EdgeWorker.cjs',
            checkInference: true,
            fetchImpl: mockFetch,
            sandboxActions: mockSandbox
        });

        expect(report.success).toBe(true);
        expect(report.healthy).toBe(true);
        expect(report.activeGoals).toHaveLength(1);
        expect(report.failedGoals).toHaveLength(1);
        expect(report.inferenceBridge).toEqual({ checked: true, ok: true, http: 200 });
        expect(report.targetInspection.success).toBe(true);
        expect(report.recommendedNextAction).toContain('Fix EdgeWorker');
    });

    it('is permitted as a read-only action in inspect mode', () => {
        const policy = new AutonomyPolicy({ level: 'self_edit' });
        expect(policy.can('soma', 'doctor', {}, { mode: 'inspect' }).allowed).toBe(true);
    });
});
