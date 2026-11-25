import { jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    ProjectBuilder,
    sanitizeProjectSlug,
    hasRealTestAssertions
} from '../../../core/ProjectBuilder.js';

describe('ProjectBuilder — Manus 4-Stage Green-Field Build, Container Test, Preview & Self-Heal', () => {
    let tmpRoot;

    beforeEach(() => {
        tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'max-proj-builder-'));
    });

    afterEach(() => {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    });

    test('sanitizes slugs safely and rejects empty theatre tests without assertions', async () => {
        expect(sanitizeProjectSlug('  Crypto Pulse Dashboard!! ')).toBe('crypto-pulse-dashboard');
        expect(() => sanitizeProjectSlug('***')).toThrow(/alphanumeric/i);

        expect(hasRealTestAssertions('console.log("all good");')).toBe(false);
        expect(hasRealTestAssertions('import assert from "node:assert/strict"; assert.equal(1, 1);')).toBe(true);

        const builder = new ProjectBuilder(null, {
            projectsRoot: tmpRoot,
            maxRepairAttempts: 0,
            sandboxActions: {
                run: jest.fn(),
                preview_web: jest.fn()
            }
        });

        const fakeTestRes = await builder.buildProject({
            name: 'Fake Test App',
            files: {
                'src/index.mjs': 'export const run = () => 1;\n',
                'test.mjs': 'console.log("passing!");\n'
            }
        });
        expect(fakeTestRes.success).toBe(false);
        expect(fakeTestRes.stage).toBe('static_gate');
        expect(fakeTestRes.error).toMatch(/no real assertions/i);
        expect(fs.existsSync(path.join(tmpRoot, 'fake-test-app'))).toBe(false);
    });

    test('heals ESLint error then container test failure, verifies preview_web, and writes BUILD_RECEIPT.json', async () => {
        let brainTurn = 0;
        const mockMax = {
            agentBrain: {
                _ready: true,
                think: jest.fn(async () => {
                    brainTurn++;
                    if (brainTurn === 1) {
                        // Initial synthesis has an ESLint no-undef bug
                        return {
                            text: JSON.stringify({
                                summary: 'Task Velocity Tracker with web dashboard',
                                testCommand: 'node test.mjs',
                                files: {
                                    'src/calc.mjs': 'export function velocity(points, days) { return undeclaredFactor * (points / days); }\n',
                                    'test.mjs': 'import assert from "node:assert/strict";\nimport { velocity } from "./src/calc.mjs";\nassert.equal(velocity(20, 5), 4);\n',
                                    'index.html': '<!doctype html><html><head><title>Velocity Tracker</title></head><body><h1>Sprint Velocity Ready</h1></body></html>'
                                }
                            })
                        };
                    }
                    if (brainTurn === 2) {
                        // Repair 1 fixes ESLint, but introduces an off-by-one math bug caught by Docker test!
                        return {
                            text: JSON.stringify({
                                rationale: 'Removed undeclaredFactor',
                                updatedFiles: {
                                    'src/calc.mjs': 'export function velocity(points, days) { return (points / days) + 1; }\n'
                                }
                            })
                        };
                    }
                    // Repair 2 fixes the math bug caught by the Linux container test!
                    return {
                        text: JSON.stringify({
                            rationale: 'Fixed velocity division formula',
                            updatedFiles: {
                                'src/calc.mjs': 'export function velocity(points, days) { return points / days; }\n'
                            }
                        })
                    };
                })
            }
        };

        let containerRuns = 0;
        const sandboxActions = {
            run: jest.fn(async ({ files }) => {
                containerRuns++;
                if (files['src/calc.mjs'].includes('+ 1')) {
                    return {
                        success: false,
                        exitCode: 1,
                        code: 1,
                        backend: 'remote_container',
                        runtime: 'docker',
                        dockerVersion: '29.8.1',
                        stderr: 'AssertionError [ERR_ASSERTION]: 5 == 4'
                    };
                }
                return {
                    success: true,
                    exitCode: 0,
                    code: 0,
                    backend: 'remote_container',
                    runtime: 'docker',
                    dockerVersion: '29.8.1',
                    host: 'SOMA',
                    stdout: 'All assertions passed in Linux container\n',
                    durationMs: 310
                };
            }),
            preview_web: jest.fn(async () => ({
                success: true,
                httpStatus: 200,
                browserRendered: true,
                title: 'Velocity Tracker',
                renderedText: 'Sprint Velocity Ready'
            }))
        };

        const builder = new ProjectBuilder(mockMax, {
            projectsRoot: tmpRoot,
            sandboxActions,
            maxRepairAttempts: 3
        });

        const res = await builder.buildProject({
            name: 'Velocity Tracker',
            spec: 'Build a sprint velocity calculator and dashboard',
            includeWeb: true,
            requiredText: 'Sprint Velocity'
        });

        expect(res.success).toBe(true);
        expect(res.slug).toBe('velocity-tracker');
        expect(res.attempts).toBe(3);
        expect(res.repairedCount).toBe(2);
        expect(res.verification.backendUsed).toBe('remote_container');
        expect(res.verification.dockerVersion).toBe('29.8.1');
        expect(res.verification.webPreview.httpStatus).toBe(200);
        expect(containerRuns).toBe(2);

        const receiptFile = path.join(tmpRoot, 'velocity-tracker', 'BUILD_RECEIPT.json');
        expect(fs.existsSync(receiptFile)).toBe(true);

        const listed = builder.listProjects();
        expect(listed).toHaveLength(1);
        expect(listed[0].slug).toBe('velocity-tracker');
    });
});
