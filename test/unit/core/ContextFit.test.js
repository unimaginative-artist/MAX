import { fitMessages, estimateTokens } from '../../../core/ContextFit.js';

describe('ContextFit.fitMessages', () => {
    const system = { role: 'system', content: 'SYSTEM PROMPT: tool protocol. '.repeat(20) };
    const task = { role: 'user', content: 'TASK: fix median() in median.js so the tests pass.' };
    const longResult = (n) => ({ role: 'user', content: `TOOL RESULTS #${n}: ` + 'x'.repeat(3000) });
    const longReply = (n) => ({ role: 'assistant', content: `reply ${n} ` + 'y'.repeat(1200) });

    function history(steps) {
        const h = [system, task];
        for (let i = 0; i < steps; i++) h.push(longReply(i), longResult(i));
        return h;
    }
    const total = (msgs) => msgs.reduce((a, m) => a + estimateTokens(m.content) + 4, 0);

    it('leaves a history that fits untouched', () => {
        const h = history(1);
        const res = fitMessages(h, 100000);
        expect(res.fitted).toBe(false);
        expect(res.messages.map(m => m.content)).toEqual(h.map(m => m.content));
    });

    it('never cuts the system prompt or the task, and fits the budget', () => {
        const h = history(12);
        const budget = 6000;
        const res = fitMessages(h, budget);
        expect(res.fitted).toBe(true);
        expect(res.messages[0].content).toBe(system.content);
        expect(res.messages[1].content).toBe(task.content);
        expect(total(res.messages)).toBeLessThanOrEqual(budget);
        expect(res.estimate).toBe(total(res.messages));
    });

    it('keeps the newest message whole when shortening older ones is enough', () => {
        const h = history(4);
        const res = fitMessages(h, total(h) - 1000);
        expect(res.messages.at(-1).content).toBe(h.at(-1).content);
        expect(res.messages.some(m => /elided to fit the context window/.test(m.content))).toBe(true);
    });

    it('marks every cut (no silent removal)', () => {
        const res = fitMessages(history(30), 3000);
        const text = res.messages.map(m => m.content).join('\n');
        expect(text).toMatch(/removed to fit the context window|elided to fit the context window|clipped to fit the context window/);
    });

    it('does not modify the caller\'s array', () => {
        const h = history(12);
        const before = JSON.stringify(h);
        fitMessages(h, 3000);
        expect(JSON.stringify(h)).toBe(before);
    });
});
