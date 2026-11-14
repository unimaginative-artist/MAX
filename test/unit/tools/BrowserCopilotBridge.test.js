import { jest, describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { BrowserTool } from '../../../tools/BrowserTool.js';

describe('BrowserTool — Pillar 3: SOMA Command Bridge & Marionette Copilot (Level 83.0)', () => {
    let capturedActions = [];
    let unsubscribe;

    beforeEach(() => {
        capturedActions = [];
        unsubscribe = BrowserTool.onAction((action) => {
            capturedActions.push(action);
        });
    });

    afterEach(() => {
        if (typeof unsubscribe === 'function') {
            unsubscribe();
        }
    });

    test('exposes event streaming hooks and methods', () => {
        expect(BrowserTool.events).toBeDefined();
        expect(typeof BrowserTool.onAction).toBe('function');
        expect(typeof BrowserTool.emitAction).toBe('function');
        expect(typeof BrowserTool.streamToSoma).toBe('function');
    });

    test('emitAction broadcasts action payload with timestamp', () => {
        const payload = BrowserTool.emitAction('click', { selector: 'button.trade', x: 120, y: 340 });
        expect(payload).toBeDefined();
        expect(payload.action).toBe('click');
        expect(payload.selector).toBe('button.trade');
        expect(payload.x).toBe(120);
        expect(payload.y).toBe(340);
        expect(typeof payload.ts).toBe('number');

        expect(capturedActions.length).toBe(1);
        expect(capturedActions[0].action).toBe('click');
    });

    test('streamToSoma handles network error gracefully', async () => {
        // Test against unreachable local port — must return error object, never throw
        const res = await BrowserTool.streamToSoma({
            action: { type: 'navigate', url: 'https://example.com' }
        }, 'http://127.0.0.1:59999');

        expect(res).toBeDefined();
        expect(res.success).toBe(false);
        expect(res.error).toBeDefined();
    });

    test('action stream captures multiple simulated actions sequentially', () => {
        BrowserTool.emitAction('navigate', { url: 'https://tradingview.com' });
        BrowserTool.emitAction('click', { selector: '#chart-container', x: 640, y: 400 });
        BrowserTool.emitAction('type', { selector: 'input.search', text: 'BTCUSD' });
        BrowserTool.emitAction('screenshot', { filename: 'chart_BTCUSD_1H.png' });

        expect(capturedActions.length).toBe(4);
        expect(capturedActions.map(a => a.action)).toEqual([
            'navigate',
            'click',
            'type',
            'screenshot'
        ]);
        expect(capturedActions[1].x).toBe(640);
        expect(capturedActions[2].text).toBe('BTCUSD');
    });
});
