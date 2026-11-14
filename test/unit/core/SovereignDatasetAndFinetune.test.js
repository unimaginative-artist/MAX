import path from 'path';
import fs from 'fs';
import { execSync } from 'child_process';
import { compileSovereignDataset } from '../../../tools/compile_sovereign_dataset.mjs';

describe('Phase 2 Sovereign Dataset & Unsloth Pipeline', () => {
    test('sovereign_v3 datasets are compiled with verified trajectories and DPO pairs', () => {
        const datasetDir = path.resolve('.max', 'dataset');
        const alpacaPath = path.join(datasetDir, 'sovereign_v3_alpaca.json');
        const sharegptPath = path.join(datasetDir, 'sovereign_v3_sharegpt.json');
        const dpoPath = path.join(datasetDir, 'sovereign_v3_dpo.json');

        expect(fs.existsSync(alpacaPath)).toBe(true);
        expect(fs.existsSync(sharegptPath)).toBe(true);
        expect(fs.existsSync(dpoPath)).toBe(true);

        const alpaca = JSON.parse(fs.readFileSync(alpacaPath, 'utf8'));
        const sharegpt = JSON.parse(fs.readFileSync(sharegptPath, 'utf8'));
        const dpo = JSON.parse(fs.readFileSync(dpoPath, 'utf8'));

        expect(alpaca.length).toBeGreaterThan(100);
        expect(sharegpt.length).toBeGreaterThan(100);
        expect(dpo.length).toBeGreaterThan(100);

        // Verify structure of first Alpaca record
        expect(alpaca[0]).toHaveProperty('instruction');
        expect(alpaca[0]).toHaveProperty('output');

        // Verify structure of first ShareGPT record
        expect(sharegpt[0]).toHaveProperty('conversations');
        expect(Array.isArray(sharegpt[0].conversations)).toBe(true);

        // Verify structure of first DPO pair
        expect(dpo[0]).toHaveProperty('prompt');
        expect(dpo[0]).toHaveProperty('chosen');
        expect(dpo[0]).toHaveProperty('rejected');

        // Verify presence of verified execution trajectories
        const hasTrajectories = alpaca.some(r => r.metadata?.source === 'verified_execution_trajectory');
        expect(hasTrajectories).toBe(true);

        // Verify presence of curiosity reasoning chains
        const hasCuriosity = alpaca.some(r => r.metadata?.source === 'curiosity_reasoning_chain');
        expect(hasCuriosity).toBe(true);
    });

    test('finetune_unsloth.py inspect mode validates Machine A (RTX 5070 12GB) profile', () => {
        const scriptPath = path.resolve('scripts', 'finetune_unsloth.py');
        expect(fs.existsSync(scriptPath)).toBe(true);

        const stdout = execSync(
            'python scripts/finetune_unsloth.py --profile machine_a --format dpo --inspect',
            { encoding: 'utf8', cwd: process.cwd() }
        );

        expect(stdout).toContain('Qwen2.5-Coder-7B-Instruct');
        expect(stdout).toContain('Machine A RTX 5070 (12GB)');
        expect(stdout).toContain('FIT CONFIRMED');
        expect(stdout).toContain('Inspection complete');
    });

    test('finetune_unsloth.py inspect mode validates Machine B (GTX 1650 Ti 4GB) profile', () => {
        const stdout = execSync(
            'python scripts/finetune_unsloth.py --profile machine_b --format alpaca --inspect',
            { encoding: 'utf8', cwd: process.cwd() }
        );

        expect(stdout).toContain('Qwen2.5-Coder-1.5B-Instruct');
        expect(stdout).toContain('GTX 1650 Ti');
        expect(stdout).toContain('FIT CONFIRMED');
        expect(stdout).toContain('Inspection complete');
    });
});
