import { jest } from '@jest/globals';
import { Brain } from '../../../core/Brain.js';

describe('Brain fallback', () => {
    test('a missing local model invokes DeepSeek once without recursive routing', async () => {
        const brain = new Brain(null, { deepseekKey: 'test-key-long-enough', ollamaModelFast: 'missing-model' });
        brain._fast.ready = false;
        brain._deepseek = jest.fn(async () => ({ text: 'ready', metadata: { backend: 'deepseek' } }));

        const result = await brain._runFast('ping', '', 0, 2048);

        expect(result.text).toBe('ready');
        expect(brain._deepseek).toHaveBeenCalledTimes(1);
        expect(brain._deepseek.mock.calls[0][3]).toBe(1024);
    });
});
