import { jest } from '@jest/globals';
import { Brain } from '../../../core/Brain.js';

describe('Brain fallback', () => {
    function localBrain() {
        const brain = new Brain({ clusterRole: 'worker', economics: { isOverBudget: () => true } }, {
            localFirst: true, ollamaModelFast: 'qwen2.5-coder:1.5b'
        });
        brain._ready = true;
        brain._fast.ready = true;
        brain._fast.backend = 'ollama';
        brain._smart.ready = true;
        brain._smart.backend = 'ollama';
        brain._smart.ollamaModel = 'gemma3:4b';
        brain._smart.ollamaCodeModel = 'max-coder:v3';
        brain.max.soma = { available: true, think: jest.fn(async () => ({ text: 'peer' })) };
        brain._ollama = jest.fn(async model => ({ text: 'local', metadata: { model, backend: 'ollama' } }));
        brain._deepseek = jest.fn(() => { throw new Error('Unexpected cloud call'); });
        return brain;
    }

    test('selected local chat, code and quick models keep their roles even at the cloud budget cap', async () => {
        const brain = localBrain();
        for (const [tier, model] of [['smart', 'gemma3:4b'], ['code', 'max-coder:v3'], ['fast', 'qwen2.5-coder:1.5b']]) {
            const result = await brain.think('test request', { tier, origin: 'interactive' });
            expect(result.metadata.model).toBe(model);
        }
        expect(brain.max.soma.think).not.toHaveBeenCalled();
        expect(brain._deepseek).not.toHaveBeenCalled();
    });

    test('Discord retries a stalled primary with the local quick model', async () => {
        const brain = localBrain();
        const messages = [{ role: 'system', content: 'Be concise' }, { role: 'user', content: 'What is a causal model?' }];
        brain._ollama.mockRejectedValueOnce(new Error('Ollama timed out'));
        const result = await brain.thinkDiscord(messages[1].content, messages);
        expect(result.metadata.model).toBe('qwen2.5-coder:1.5b');
        expect(brain._ollama.mock.calls.map(([model]) => model)).toEqual(['gemma3:4b', 'qwen2.5-coder:1.5b']);
        expect(brain._deepseek).not.toHaveBeenCalled();
    });

    test('Discord sends a short turn directly to the quick model', async () => {
        const brain = localBrain();
        const result = await brain.thinkDiscord('Short question', [{ role: 'user', content: 'Short question' }], { quickReply: true });
        expect(result.metadata.model).toBe('qwen2.5-coder:1.5b');
        expect(brain._ollama).toHaveBeenCalledTimes(1);
    });

    test('Discord cancellation does not start a second model', async () => {
        const brain = localBrain();
        const controller = new AbortController();
        brain._ollama.mockImplementationOnce(async () => {
            controller.abort();
            throw new Error('Ollama aborted');
        });
        await expect(brain.thinkDiscord('hello', [], { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
        expect(brain._ollama).toHaveBeenCalledTimes(1);
    });

    test('local-first code failure tries the peer once without repeating the failed local call', async () => {
        const brain = localBrain();
        brain._ollama.mockRejectedValue(new Error('coder unavailable'));
        const result = await brain.think('fix a bug', { tier: 'code' });
        expect(result.text).toBe('peer');
        expect(brain._ollama).toHaveBeenCalledTimes(1);
        expect(brain.max.soma.think).toHaveBeenCalledTimes(1);
    });

    test('independent code proposals never fall back to SOMA when local coding fails', async () => {
        const brain = localBrain();
        brain._ollama.mockRejectedValue(new Error('coder unavailable'));
        await expect(brain.think('fix a bug', { tier: 'code', allowSomaFallback: false })).rejects.toThrow(/Independent code backend unavailable/);
        expect(brain.max.soma.think).not.toHaveBeenCalled();
    });

    test('cancelled local-first coding does not trigger peer or cloud calls', async () => {
        const brain = localBrain();
        brain._ollama.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        await expect(brain.think('fix a bug', { tier: 'code' })).rejects.toThrow('aborted');
        expect(brain.max.soma.think).not.toHaveBeenCalled();
        expect(brain._deepseek).not.toHaveBeenCalled();
    });

    test('a missing local model invokes DeepSeek once without recursive routing', async () => {
        const brain = new Brain(null, { deepseekKey: 'test-key-long-enough', ollamaModelFast: 'missing-model' });
        brain._fast.ready = false;
        brain._checkOllama = jest.fn(async () => null);
        brain._cloudAllowed = jest.fn(() => true);
        brain._deepseek = jest.fn(async () => ({ text: 'ready', metadata: { backend: 'deepseek' } }));

        const result = await brain._runFast('ping', '', 0, 2048);

        expect(result.text).toBe('ready');
        expect(brain._deepseek).toHaveBeenCalledTimes(1);
        expect(brain._deepseek.mock.calls[0][3]).toBe(1024);
    });
});
