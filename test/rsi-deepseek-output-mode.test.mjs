import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { Brain } from '../core/Brain.js';

for (const thinking of [undefined, 'disabled']) {
    test(`DeepSeek preserves accounting and stop reason with output mode ${thinking || 'default'}`, async () => {
        let received, charged;
        const server = http.createServer(async (req, res) => {
            let text = '';
            for await (const bytes of req) text += bytes;
            received = JSON.parse(text);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ model: 'configured-code-model', choices: [{ message: { content: '{"patch":{}}' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 12, completion_tokens: 24, total_tokens: 36 } }));
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        try {
            const brain = new Brain({ economics: { reserveUsage: () => 'reservation', recordUsage: (...args) => { charged = args; } } },
                { deepseekKey: 'not-a-real-credential', deepseekUrl: `http://127.0.0.1:${server.address().port}`, deepseekThinking: thinking === undefined ? 'disabled' : thinking });
            const answer = await brain._deepseek('exact evidence', 'fixed instructions', .7, 6000, 'configured-code-model');
            assert.deepEqual(received.thinking, thinking ? { type: thinking } : undefined);
            assert.equal(received.max_tokens, 6000);
            assert.equal(received.model, 'configured-code-model');
            assert.equal(answer.metadata.finishReason, 'stop');
            assert.equal(answer.metadata.completionTokens, 24);
            assert.deepEqual(charged, ['configured-code-model', 12, 24, 'reservation']);
        } finally { await new Promise(resolve => server.close(resolve)); }
    });
}
