import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import Database from 'better-sqlite3';
import { ModelTrainer } from '../../../core/ModelTrainer.js';
import { extractTrajectoriesFromDb } from '../../../tools/compile_trajectory_dataset.mjs';

describe('ModelTrainer', () => {
    let tmpDir;

    beforeEach(async () => {
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'model-trainer-test-'));
    });

    afterEach(async () => {
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    test('generateModelfile renders valid Ollama parameters and system prompt', () => {
        const trainer = new ModelTrainer();
        const modelfile = trainer.generateModelfile({
            ggufPath: './test_model.gguf',
            systemPrompt: 'You are MAX.',
            temperature: 0.15,
            topP: 0.85,
            stopTokens: ['<|im_start|>', '<|im_end|>']
        });

        expect(modelfile).toContain('FROM ./test_model.gguf');
        expect(modelfile).toContain('PARAMETER temperature 0.15');
        expect(modelfile).toContain('PARAMETER top_p 0.85');
        expect(modelfile).toContain('PARAMETER stop "<|im_start|>"');
        expect(modelfile).toContain('PARAMETER stop "<|im_end|>"');
        expect(modelfile).toContain('SYSTEM """You are MAX."""');
    });

    test('checkEnvironment returns structured capabilities object', async () => {
        const trainer = new ModelTrainer();
        const env = await trainer.checkEnvironment();

        expect(env).toHaveProperty('pythonAvailable');
        expect(env).toHaveProperty('cudaAvailable');
        expect(env).toHaveProperty('ollamaAvailable');
    }, 15000);

    test('promoteModel updates max config and brain fast tier', () => {
        const fakeMax = {
            config: { localModel: 'old-model', codeModel: 'old-code' },
            brain: { _fast: { model: 'old-model' } }
        };
        const trainer = new ModelTrainer(fakeMax);

        const r1 = trainer.promoteModel('max-coder:v3', { tier: 'fast' });
        expect(r1.promoted).toBe(true);
        expect(fakeMax.config.localModel).toBe('max-coder:v3');
        expect(fakeMax.brain._fast.model).toBe('max-coder:v3');

        const r2 = trainer.promoteModel('max-coder:v3-deep', { tier: 'code' });
        expect(r2.promoted).toBe(true);
        expect(fakeMax.config.codeModel).toBe('max-coder:v3-deep');
    });

    test('extractTrajectoriesFromDb correctly segments verified vs failed tasks into SFT and DPO', async () => {
        const dbFile = path.join(tmpDir, 'test_jobs.db');
        const db = new Database(dbFile);

        db.exec(`
            CREATE TABLE execution_jobs (
                job_id TEXT PRIMARY KEY,
                task TEXT NOT NULL,
                status TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                summary TEXT,
                tools_used_json TEXT,
                tool_results_json TEXT,
                verification_json TEXT,
                error TEXT
            );
        `);

        // Insert 1 completed verified job
        db.prepare(`
            INSERT INTO execution_jobs (job_id, task, status, created_at, summary, tools_used_json, tool_results_json, verification_json, error)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            'job_1',
            'Write test function',
            'completed',
            1000,
            'Created sum function successfully.',
            JSON.stringify(['file.write']),
            JSON.stringify([{ tool: 'file', action: 'write', success: true }]),
            JSON.stringify({ passed: true }),
            null
        );

        // Insert 1 failed job with the same task (for DPO pair)
        db.prepare(`
            INSERT INTO execution_jobs (job_id, task, status, created_at, summary, tools_used_json, tool_results_json, verification_json, error)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            'job_2',
            'Write test function',
            'failed',
            500,
            'Failed due to syntax error.',
            JSON.stringify(['file.write']),
            JSON.stringify([{ tool: 'file', action: 'write', success: false }]),
            JSON.stringify({ passed: false }),
            'Syntax error in file'
        );

        db.close();

        const { alpaca, sharegpt, dpo } = extractTrajectoriesFromDb(dbFile);

        expect(alpaca).toHaveLength(1);
        expect(alpaca[0].instruction).toBe('Write test function');
        expect(alpaca[0].output).toContain('### Result:\nCreated sum function successfully.');
        expect(sharegpt).toHaveLength(1);

        expect(dpo).toHaveLength(1);
        expect(dpo[0].prompt).toBe('Write test function');
        expect(dpo[0].chosen).toContain('Created sum function successfully.');
        expect(dpo[0].rejected).toContain('Failed due to syntax error.');
    });
});
