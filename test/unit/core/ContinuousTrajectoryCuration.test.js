import { extractTrajectoriesFromDb, compileAndSaveTrajectories } from '../../../tools/compile_trajectory_dataset.mjs';
import { DatasetCurator } from '../../../core/DatasetCurator.js';
import { ExecutionReporter } from '../../../core/ExecutionReporter.js';
import path from 'path';
import fs from 'fs';

describe('Continuous Ground-Truth Trajectory Ingestion', () => {
    test('extractTrajectoriesFromDb extracts verified jobs and pairs DPO contrastive examples', () => {
        const dbPath = path.resolve('.max', 'execution-jobs.db');
        if (!fs.existsSync(dbPath)) return;

        const data = extractTrajectoriesFromDb(dbPath);
        expect(data).toHaveProperty('alpaca');
        expect(data).toHaveProperty('sharegpt');
        expect(data).toHaveProperty('dpo');
        expect(Array.isArray(data.alpaca)).toBe(true);
        expect(Array.isArray(data.sharegpt)).toBe(true);
        expect(Array.isArray(data.dpo)).toBe(true);

        if (data.alpaca.length > 0) {
            const first = data.alpaca[0];
            expect(first).toHaveProperty('instruction');
            expect(first).toHaveProperty('output');
        }

        if (data.dpo.length > 0) {
            const firstPair = data.dpo[0];
            expect(firstPair).toHaveProperty('prompt');
            expect(firstPair).toHaveProperty('chosen');
            expect(firstPair).toHaveProperty('rejected');
        }
    });

    test('DatasetCurator.curateFromExecutionJobs compiles and persists datasets', async () => {
        const curator = new DatasetCurator();
        const result = await curator.curateFromExecutionJobs();
        expect(result).toHaveProperty('success', true);
        expect(result).toHaveProperty('alpacaCount');
        expect(typeof result.alpacaCount).toBe('number');
    });

    test('ExecutionReporter schedules debounced trajectory curation on verified job', async () => {
        let curated = false;
        const mockCurator = {
            curateFromExecutionJobs: async () => {
                curated = true;
                return { success: true };
            }
        };

        const mockMax = {
            datasetCurator: mockCurator,
            tools: { execute: async () => ({ success: true }) }
        };

        const mockJobStore = {
            getJob: () => ({
                jobId: 'job_test_123',
                status: 'completed',
                task: 'Fix syntax error',
                verification: { passed: true }
            }),
            updateJob: () => {}
        };

        const reporter = new ExecutionReporter(mockMax, mockJobStore);
        // Call with 50ms debounce for rapid test execution
        reporter._scheduleTrajectoryCuration(50);

        await new Promise(resolve => setTimeout(resolve, 80));
        expect(curated).toBe(true);
    });
});
