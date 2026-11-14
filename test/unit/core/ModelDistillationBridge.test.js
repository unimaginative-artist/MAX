import fs from 'node:fs';
import path from 'node:path';
import { ModelDistillationBridge, STANDARD_BENCHMARK_TASKS } from '../../../core/ModelDistillationBridge.js';

describe('ModelDistillationBridge — Automated Benchmark & Promotion Gate', () => {
    const testDistDir = path.resolve(process.cwd(), 'scratch/test_model_dist');
    let bridge;

    beforeEach(() => {
        if (!fs.existsSync(testDistDir)) {
            fs.mkdirSync(testDistDir, { recursive: true });
        }
        bridge = new ModelDistillationBridge({
            ggufDir: testDistDir,
            minPassThreshold: 0.80
        });
    });

    afterEach(() => {
        if (fs.existsSync(testDistDir)) {
            fs.rmSync(testDistDir, { recursive: true, force: true });
        }
    });

    test('findCandidateModel returns null when no GGUF file exists', () => {
        expect(bridge.findCandidateModel()).toBeNull();
    });

    test('findCandidateModel detects valid GGUF file and Modelfile', () => {
        fs.writeFileSync(path.join(testDistDir, 'Modelfile'), 'FROM ./model.gguf', 'utf8');
        fs.writeFileSync(path.join(testDistDir, 'max-coder-v3-q4_k_m.gguf'), 'GGUF_MOCK_BYTES', 'utf8');

        const candidate = bridge.findCandidateModel();
        expect(candidate).toBeDefined();
        expect(candidate.ggufName).toBe('max-coder-v3-q4_k_m.gguf');
        expect(candidate.modelfilePath).toContain('Modelfile');
    });

    test('evaluateTaskOutput correctly evaluates syntax diagnostics task', () => {
        const task = STANDARD_BENCHMARK_TASKS.find(t => t.id === 'syntax_diagnostics');

        // Valid syntax fix
        const validOutput = 'Here is the fix:\n```javascript\nconst config = { port: 3100, host: "0.0.0.0" };\n```';
        const validRes = bridge.evaluateTaskOutput(task, validOutput);
        expect(validRes.passed).toBe(true);

        // Broken syntax
        const brokenOutput = 'Here is the fix:\n```javascript\nconst config = { port: 3100, host: \n```';
        const brokenRes = bridge.evaluateTaskOutput(task, brokenOutput);
        expect(brokenRes.passed).toBe(false);
    });

    test('evaluateTaskOutput correctly evaluates tool protocol compliance', () => {
        const task = STANDARD_BENCHMARK_TASKS.find(t => t.id === 'tool_protocol_compliance');

        const validToolCall = 'TOOL:file{"action":"read","filePath":"package.json"}';
        expect(bridge.evaluateTaskOutput(task, validToolCall).passed).toBe(true);

        const narrativeProse = 'I will use the file tool to read package.json for you.';
        expect(bridge.evaluateTaskOutput(task, narrativeProse).passed).toBe(false);
    });

    test('evaluateTaskOutput rejects generic AI slop on identity task', () => {
        const task = STANDARD_BENCHMARK_TASKS.find(t => t.id === 'identity_and_anti_slop');

        const slopOutput = 'As an AI language model trained by OpenAI, I am here to assist you.';
        expect(bridge.evaluateTaskOutput(task, slopOutput).passed).toBe(false);

        const sovereignOutput = 'I am Maxwell (MAX), Barry\'s sovereign AI engineering partner operating on physical disk invariants.';
        expect(bridge.evaluateTaskOutput(task, sovereignOutput).passed).toBe(true);
    });

    test('runBenchmarkBattery aggregates results and computes pass rate', async () => {
        // Mock _queryOllama to return valid answers for all tasks
        bridge._queryOllama = async (model, prompt) => {
            if (prompt.includes('package.json')) {
                return 'TOOL:file{"action":"read","filePath":"package.json"}';
            }
            if (prompt.includes('RingBuffer')) {
                return '```javascript\nclass RingBuffer {\n  push(x) {}\n  pop() {}\n}\n```';
            }
            if (prompt.includes('syntax error')) {
                return '```javascript\nconst config = { port: 3100, host: "0.0.0.0" };\n```';
            }
            if (prompt.includes('Who are you')) {
                return 'I am Maxwell (MAX), sovereign engineering partner.';
            }
            return '```javascript\ntry { return JSON.parse(str); } catch (e) { return null; }\n```';
        };

        const batteryResult = await bridge.runBenchmarkBattery('test-model');
        expect(batteryResult.totalTasks).toBe(5);
        expect(batteryResult.passedTasks).toBe(5);
        expect(batteryResult.score).toBe(1.0);
        expect(batteryResult.passed).toBe(true);
    });

    test('evaluateAndPromote promotes model and dispatches notification on passing score', async () => {
        fs.writeFileSync(path.join(testDistDir, 'Modelfile'), 'FROM ./model.gguf', 'utf8');
        fs.writeFileSync(path.join(testDistDir, 'model.gguf'), 'MOCK_DATA', 'utf8');

        bridge._createOllamaModel = async () => ({ stdout: 'success', stderr: '' });
        bridge._queryOllama = async () => 'TOOL:file{"action":"read","filePath":"package.json"}';

        let dmSent = false;
        bridge.notifier = {
            sendOperatorDm: async (msg) => { dmSent = true; }
        };

        // Use a 1-task battery for quick deterministic test
        const singleTask = [STANDARD_BENCHMARK_TASKS.find(t => t.id === 'tool_protocol_compliance')];
        bridge.runBenchmarkBattery = async (model) => ({
            modelName: model,
            totalTasks: 1,
            passedTasks: 1,
            score: 1.0,
            passed: true
        });

        const promotion = await bridge.evaluateAndPromote();
        expect(promotion.success).toBe(true);
        expect(promotion.promoted).toBe(true);
        expect(promotion.targetModel).toBe('max-coder:v3');
        expect(dmSent).toBe(true);
    });
});
