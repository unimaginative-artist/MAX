import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../core/Brain.js';
import { ClusterTaskRuntime } from '../core/ClusterTaskRuntime.js';

function brainFixture() {
    const brain = Object.create(Brain.prototype);
    brain._ready = true;
    brain.localFirst = true;
    brain.max = { soma: { available: true, think: () => assert.fail('Worker must not call SOMA') } };
    brain._smart = { backend: 'ollama', ollamaCodeModel: 'worker-code' };
    brain._fast = { ready: true, backend: 'ollama', ollamaModel: 'worker-fast' };
    brain._ollama = async () => ({ text: '{}', metadata: { model: 'worker-code', backend: 'ollama' } });
    brain._runFast = () => assert.fail('A prohibited callback could hide inside fast fallback');
    return brain;
}

test('independent code proposal selects a worker model instead of the available SOMA bridge', async () => {
    const brain = brainFixture();
    const result = await brain.think('Repair this source', { tier: 'code', allowSomaFallback: false });
    assert.equal(result.metadata.model, 'worker-code');
});

test('unavailable independent providers fail without falling through to SOMA', async () => {
    const brain = brainFixture();
    brain._ollama = async () => { throw new Error('Worker unavailable'); };
    await assert.rejects(brain.think('Repair this source', { tier: 'code', allowSomaFallback: false }), /Independent code backend unavailable/);
});

test('cluster improvement disables callbacks and rejects ignored callback constraints', async () => {
    let ignored = false;
    const runtime = new ClusterTaskRuntime({ agentBrain: { think: async (_prompt, options) => {
        assert.equal(options.allowSomaFallback, false);
        return { text: '{}', metadata: { model: ignored ? 'HEARTBEAT' : 'worker-code', backend: ignored ? 'SOMA' : 'ollama' } };
    } } }, { role: 'worker', workerCloudAllowed: true });
    const payload = { kind: 'soma_improvement', prompt: 'Repair source', files: [], context: '', requestedTier: 'code', maxTokens: 1000 };
    assert.equal((await runtime._runPayload(payload)).model, 'worker-code');
    ignored = true;
    await assert.rejects(runtime._runPayload(payload), /called back to SOMA/);
});
