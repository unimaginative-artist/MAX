import fs from 'fs';
import os from 'os';
import path from 'path';
import { ModelTrainer } from '../../../core/ModelTrainer.js';

describe('DistillationPreFlight (Component 2)', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-distill-preflight-'));
        fs.mkdirSync(path.join(tmpDir, '.max', 'dataset'), { recursive: true });
        fs.mkdirSync(path.join(tmpDir, 'scripts'), { recursive: true });
        fs.writeFileSync(
            path.join(tmpDir, 'scripts', 'finetune_unsloth.py'),
            '# mock training script\n',
            'utf8'
        );
        fs.writeFileSync(
            path.join(tmpDir, '.max', 'dataset', 'trajectories_alpaca.json'),
            JSON.stringify(Array.from({ length: 60 }, (_, i) => ({ instruction: `task ${i}`, output: 'ok' }))),
            'utf8'
        );
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('runPreFlightInspect parses records and VRAM fit and writes latest_inspect.json', async () => {
        const trainer = new ModelTrainer(null, {
            baseDir: tmpDir,
            inspectRunner: async ({ profile }) => ({
                stdout: `Profile: ${profile}\nTotal Records: 6574\nTotal VRAM Required: ~9.0 GB\nFIT CONFIRMED for RTX 5070 (12GB)\n`,
                stderr: ''
            })
        });

        const res = await trainer.runPreFlightInspect({
            profile: 'machine_a',
            env: { pythonAvailable: true }
        });

        expect(res.ok).toBe(true);
        expect(res.fitConfirmed).toBe(true);
        expect(res.totalRecords).toBe(6574);
        expect(res.estimatedVramGb).toBe(9.0);
        expect(fs.existsSync(path.join(tmpDir, '.max', 'distillation', 'latest_inspect.json'))).toBe(true);

        const saved = JSON.parse(
            fs.readFileSync(path.join(tmpDir, '.max', 'distillation', 'latest_inspect.json'), 'utf8')
        );
        expect(saved.profile).toBe('machine_a');
        expect(saved.ok).toBe(true);
    });

    test('checkAndTriggerDistillation blocks spawn when pre-flight inspect fails', async () => {
        const trainer = new ModelTrainer(null, {
            baseDir: tmpDir,
            inspectRunner: async () => ({
                stdout: 'Total Records: 6574\nTotal VRAM Required: ~14.2 GB\nFIT FAILED: INSUFFICIENT VRAM\n',
                stderr: ''
            })
        });

        const gate = await trainer.checkAndTriggerDistillation({
            minSamples: 50,
            profile: 'machine_a',
            env: { pythonAvailable: true }
        });

        expect(gate.qualified).toBe(true);
        expect(gate.triggered).toBe(false);
        expect(gate.status).toBe('preflight_failed');
        expect(gate.inspect.ok).toBe(false);
        expect(gate.inspect.estimatedVramGb).toBe(14.2);
    });
});
