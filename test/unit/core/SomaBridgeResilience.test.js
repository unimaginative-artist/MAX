import { SomaBridge } from '../../../core/SomaBridge.js';

describe('SomaBridgeResilience (Component 4)', () => {
    let bridge;

    afterEach(() => {
        if (bridge) {
            bridge.disconnectSignal();
            bridge = null;
        }
    });

    test('computes exponential backoff 1s -> 2s -> 4s -> 8s -> 16s -> capped at 30s', () => {
        bridge = new SomaBridge({ url: 'http://127.0.0.1:59998' });
        const delays = [];
        for (let i = 0; i < 7; i++) {
            delays.push(bridge._scheduleSignalReconnect());
        }
        expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
        expect(bridge.getClusterTopology().resilience.reconnectAttempts).toBe(7);
    });

    test('buffers offline signals capped at 50 and flushes them FIFO upon WebSocket reconnect', () => {
        bridge = new SomaBridge({ url: 'http://127.0.0.1:59998' });

        // Enqueue 55 signals while disconnected -> oldest 5 evicted, 50 retained
        for (let i = 0; i < 55; i++) {
            const sent = bridge.publish('quant.signal', { seq: i });
            expect(sent).toBe(false);
        }

        const topology = bridge.getClusterTopology();
        expect(topology.localRole).toBe('MAX_DAEMON');
        expect(topology.resilience.offlineQueueLength).toBe(50);

        const sentPayloads = [];
        bridge._signalConnected = true;
        bridge._signalWs = {
            send: (raw) => sentPayloads.push(JSON.parse(raw))
        };

        const flushed = bridge.flushOfflineQueue();
        expect(flushed).toBe(50);
        expect(bridge.getStatus().offlineQueueLength).toBe(0);
        expect(sentPayloads[0].data.seq).toBe(5);
        expect(sentPayloads[49].data.seq).toBe(54);
    });
});
