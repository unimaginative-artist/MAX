import { jest } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ClusterTradingSentinel } from '../../../../core/quant/ClusterTradingSentinel.js';

describe('DaemonQuantSentinel (Component 1)', () => {
    let tmpDir;
    let sentinel;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-quant-daemon-'));
    });

    afterEach(() => {
        if (sentinel) {
            sentinel.stop();
            sentinel = null;
        }
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('boots in paper-trading mode with unrefTimer, exposes status, and stops cleanly', async () => {
        const ledgerPath = path.join(tmpDir, 'paper_ledger.json');
        sentinel = new ClusterTradingSentinel({
            somaCoreUrl: 'http://127.0.0.1:59999', // unreachable offline test port
            enableWebSocket: false,
            pollIntervalMs: 60000,
            isPaperTrading: true,
            dryRun: false,
            unrefTimer: true,
            ledgerPath
        });

        await sentinel.start();
        const status = sentinel.getStatus();

        expect(status.isRunning).toBe(true);
        expect(status.isPaperTrading).toBe(true);
        expect(status.enableWebSocket).toBe(false);
        expect(Array.isArray(status.monitoredPairs)).toBe(true);
        expect(status.monitoredPairs.length).toBeGreaterThan(0);
        expect(status.stats).toBeDefined();
        expect(typeof status.stats.totalPolls).toBe('number');
        expect(typeof status.stats.signalsDetected).toBe('number');
        expect(status.indicators).toBeDefined();

        sentinel.stop();
        const stoppedStatus = sentinel.getStatus();
        expect(stoppedStatus.isRunning).toBe(false);
    });

    test('handles signal_ack + duplicate machine_b_signal_executed and matches ack to ledger by symbol', () => {
        const ledgerPath = path.join(tmpDir, 'paper_ledger.json');
        sentinel = new ClusterTradingSentinel({
            somaCoreUrl: 'http://127.0.0.1:59999',
            enableWebSocket: false,
            isPaperTrading: true,
            unrefTimer: true,
            ledgerPath
        });

        sentinel._recordToLedger({ symbol: 'BTC-USD', side: 'buy', price: 64000, dispatched: true });
        sentinel._recordToLedger({ symbol: 'ETH-USD', side: 'buy', price: 1800, dispatched: true });

        const ackedEvents = [];
        sentinel.on('signal_ack', (ack) => ackedEvents.push(ack));

        const ackPayload = {
            type: 'signal_ack',
            topic: 'trading.signal.ack',
            ok: true,
            decision: 'PAPER_EXECUTE',
            orderId: 'mb_order_test_001',
            symbol: 'BTC-USD',
            fillPrice: 64050,
            fee: 0.05,
            notionalValue: 192.15,
            timestamp: Date.now()
        };

        // First receipt (direct signal_ack) should record
        expect(sentinel._handleWsMessage(ackPayload)).toBe(true);
        // Second duplicate receipt wrapped as machine_b_signal_executed with same orderId should deduplicate
        expect(sentinel._handleWsMessage({ type: 'machine_b_signal_executed', payload: ackPayload })).toBe(false);

        expect(sentinel.stats.signalsAcknowledged).toBe(1);
        expect(ackedEvents).toHaveLength(1);
        expect(ackedEvents[0].orderId).toBe('mb_order_test_001');

        const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
        const btcEntry = ledger.find(e => e.symbol === 'BTC-USD');
        const ethEntry = ledger.find(e => e.symbol === 'ETH-USD');
        expect(btcEntry.status).toBe('EXECUTED_BY_SOMA');
        expect(btcEntry.orderId).toBe('mb_order_test_001');
        expect(ethEntry.status).toBeUndefined();
    });
});
