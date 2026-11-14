import { jest, describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { ModelTrainer } from '../../../core/ModelTrainer.js';
import { DatasetCurator } from '../../../core/DatasetCurator.js';
import path from 'path';
import fs from 'fs';

describe('ModelTrainer & DatasetCurator — Pillar 4: Unattended Distillation Flywheel (max-coder:v4)', () => {
    let trainer;
    let curator;
    let mockMax;

    beforeEach(() => {
        mockMax = {
            persona: { current: { id: 'sovereign_coder' } },
            reflection: { score: 9.0 }
        };
        trainer = new ModelTrainer(mockMax, { baseDir: process.cwd() });
        curator = new DatasetCurator(mockMax);
    });

    afterEach(() => {
        trainer.stopDistillationWatcher();
    });

    test('ModelTrainer initializes with distillationBridge and watcher null', () => {
        expect(trainer.distillationBridge).toBeDefined();
        expect(trainer._watcherInterval).toBeNull();
        expect(typeof trainer.startDistillationWatcher).toBe('function');
        expect(typeof trainer.stopDistillationWatcher).toBe('function');
    });

    test('checkAndTriggerDistillation checks threshold and reports qualified: false when below minSamples', async () => {
        const res = await trainer.checkAndTriggerDistillation({
            minSamples: 999999, // Unreachable threshold
            force: false
        });

        expect(res).toBeDefined();
        expect(res.qualified).toBe(false);
        expect(res.triggered).toBe(false);
        expect(res.reason).toContain('Insufficient verified trajectories');
    });

    test('checkAndTriggerDistillation supports dryRun mode with custom profile', async () => {
        const mockEnv = { pythonAvailable: true, cudaAvailable: true, unslothAvailable: true };
        const res = await trainer.checkAndTriggerDistillation({
            force: true,
            dryRun: true,
            profile: 'machine_a',
            env: mockEnv
        });

        expect(res).toBeDefined();
        expect(res.qualified).toBe(true);
        expect(res.triggered).toBe(false);
        expect(res.status).toBe('dry_run');
        expect(res.env.cudaAvailable).toBe(true);
    });

    test('startDistillationWatcher and stopDistillationWatcher control watcher timer', () => {
        trainer.startDistillationWatcher({ intervalMs: 100000 });
        expect(trainer._watcherInterval).not.toBeNull();

        trainer.stopDistillationWatcher();
        expect(trainer._watcherInterval).toBeNull();
    });

    test('DatasetCurator emits sample_saved and threshold_reached events', async () => {
        curator._ready = true;
        const events = [];

        curator.on('sample_saved', (data) => events.push({ event: 'sample_saved', ...data }));
        curator.on('threshold_reached', (data) => events.push({ event: 'threshold_reached', ...data }));

        // Simulate save
        curator.meta.totalSaved = 49;
        const saved = await curator.save('Fix the memory leak in worker', 'Here is the surgical fix:\n```javascript\nworker.terminate();\n```');
        expect(saved).toBe(true);
        expect(curator.meta.totalSaved).toBe(50);

        expect(events.some(e => e.event === 'sample_saved')).toBe(true);
        expect(events.some(e => e.event === 'threshold_reached' && e.totalSaved === 50)).toBe(true);
    });
});
