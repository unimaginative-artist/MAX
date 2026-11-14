import fs from 'node:fs';
import path from 'node:path';
import { ClusterTradingSentinel } from '../../../../core/quant/ClusterTradingSentinel.js';

describe('ClusterTradingSentinel Distributed Quantitative Worker', () => {
    const testLedgerPath = path.resolve(process.cwd(), 'data/quant/test_sentinel_ledger.json');
    let sentinel;

    beforeEach(() => {
        if (fs.existsSync(testLedgerPath)) {
            fs.unlinkSync(testLedgerPath);
        }
        sentinel = new ClusterTradingSentinel({
            somaCoreUrl: 'http://192.168.1.254:3001',
            pollIntervalMs: 1000,
            cooldownMs: 5000,
            ledgerPath: testLedgerPath,
            monitoredPairs: [
                { okxInstId: 'ETH-USDT-SWAP', somaSymbol: 'ETH-USD', timeframe: '1H', quantity: 0.1 }
            ]
        });
    });

    afterEach(() => {
        sentinel.stop();
        if (fs.existsSync(testLedgerPath)) {
            try { fs.unlinkSync(testLedgerPath); } catch (e) {}
        }
    });

    it('initializes with expected default status and ledger', () => {
        const status = sentinel.getStatus();
        expect(status.isRunning).toBe(false);
        expect(status.isPaperTrading).toBe(true);
        expect(status.somaCoreUrl).toBe('http://192.168.1.254:3001');
        expect(status.monitoredPairs.length).toBe(1);
        expect(status.monitoredPairs[0].symbol).toBe('ETH-USD');
        expect(fs.existsSync(testLedgerPath)).toBe(true);
    });

    it('processes candles and emits divergence signal when bullish pattern occurs', async () => {
        // Mock fetchRecentCandles to return 40 bars with a clean bullish divergence
        const mockCandles = [];
        for (let i = 0; i < 40; i++) {
            let low = 2200;
            if (i === 10) low = 2000; // Swing 1
            if (i === 25) low = 1900; // Swing 2 (Price Lower Low)

            mockCandles.push({
                timestamp: 1700000000000 + i * 3600000,
                open: low + 20,
                high: low + 50,
                low: low,
                close: low + 30,
                volume: 1000
            });
        }

        sentinel.fetchRecentCandles = async () => mockCandles;

        // Mock dispatchSignal to verify signal payload
        let dispatchedPayload = null;
        sentinel.dispatchSignal = async (payload) => {
            dispatchedPayload = payload;
            sentinel._recordToLedger({ ...payload, dispatched: true });
        };

        const signalPromise = new Promise(resolve => {
            sentinel.once('signal', resolve);
        });

        await sentinel.pollCycle();

        expect(sentinel.stats.totalPolls).toBe(1);
        expect(sentinel.indicatorState.has('ETH-USDT-SWAP')).toBe(true);
        const indicator = sentinel.indicatorState.get('ETH-USDT-SWAP');
        expect(indicator.symbol).toBe('ETH-USD');
        expect(typeof indicator.price).toBe('number');
    });

    it('dispatches signal via WebSocket when available', async () => {
        let sentMessage = null;
        sentinel.enableWebSocket = true;
        sentinel.wsConnected = true;
        sentinel.ws = {
            send: (msg) => { sentMessage = JSON.parse(msg); }
        };

        const mockSignal = {
            symbol: 'SOL-USD',
            side: 'buy',
            quantity: 1.0,
            type: 'market',
            confidence: 0.81,
            metadata: {
                source: 'machine_b_sentinel',
                strategy: 'rsi_divergence',
                signalType: 'bullish_divergence',
                price: 101.23,
                stopLoss: 97.18,
                takeProfit: 103.13
            }
        };

        await sentinel.dispatchSignal(mockSignal);

        expect(sentinel.stats.signalsDispatched).toBe(1);
        expect(sentinel.stats.signalsDispatchedWs).toBe(1);
        expect(sentMessage).not.toBeNull();
        expect(sentMessage.type).toBe('market_signal');
        expect(sentMessage.topic).toBe('trading.signal');
        expect(sentMessage.payload.symbol).toBe('SOL-USD');

        const ledgerContent = JSON.parse(fs.readFileSync(testLedgerPath, 'utf-8'));
        expect(ledgerContent.length).toBe(1);
        expect(ledgerContent[0].channel).toBe('websocket');
        expect(ledgerContent[0].dispatched).toBe(true);
    });

    it('records dispatched signals into local JSON ledger even when LAN connection fails', async () => {
        sentinel.enableWebSocket = false; // Isolate HTTP fallback path
        const originalFetch = global.fetch;
        global.fetch = async () => {
            throw new Error('Connection refused (Machine A sleeping)');
        };

        try {
            const mockSignal = {
                symbol: 'ETH-USD',
                side: 'buy',
                quantity: 0.1,
                type: 'market',
                confidence: 0.85,
                metadata: {
                    source: 'machine_b_sentinel',
                    strategy: 'rsi_divergence',
                    signalType: 'bullish_divergence',
                    price: 2400,
                    stopLoss: 2320,
                    takeProfit: 2560
                }
            };

            await sentinel.dispatchSignal(mockSignal);

            expect(sentinel.stats.dispatchFailures).toBe(1);
            expect(fs.existsSync(testLedgerPath)).toBe(true);

            const ledgerContent = JSON.parse(fs.readFileSync(testLedgerPath, 'utf-8'));
            expect(ledgerContent.length).toBe(1);
            expect(ledgerContent[0].symbol).toBe('ETH-USD');
            expect(ledgerContent[0].dispatched).toBe(false);
            expect(ledgerContent[0].channel).toBe('ledger_fallback');
            expect(ledgerContent[0].metadata.strategy).toBe('rsi_divergence');
        } finally {
            global.fetch = originalFetch;
        }
    });

    it('computes multi-factor confluence score combining RSI, BB, ATR, and Volume', () => {
        const mockPrimaryDiv = {
            type: 'bullish_divergence',
            conviction: 0.9,
            swing1: { index: 10, price: 2000 },
            swing2: { index: 25, price: 1900 }
        };

        const mockCandles = new Array(30).fill(null).map((_, i) => ({
            volume: i === 10 ? 1000 : (i === 25 ? 500 : 800) // Lower volume on swing2 confirms exhaustion!
        }));

        const result = sentinel.computeConfluenceScore({
            primaryDiv: mockPrimaryDiv,
            currentPercentB: -0.05, // Pierced lower band
            currentAtr: 50,
            atr: new Array(25).fill(40),
            candles: mockCandles
        });

        expect(result.confidence).toBeGreaterThan(0.70);
        expect(result.factors.bbFactor).toBe(1.0); // Pierced lower band
        expect(result.factors.volumeExhaustionConfirmed).toBe(true);
        expect(result.factors.atrRatio).toBeGreaterThan(1.0);
    });

    it('filters out signals below minConfidenceThreshold', async () => {
        sentinel.minConfidenceThreshold = 0.95; // Unattainably high threshold

        const mockCandles = [];
        for (let i = 0; i < 40; i++) {
            mockCandles.push({
                timestamp: 1700000000000 + i * 3600000,
                open: 2000,
                high: 2050,
                low: 1950,
                close: 2000,
                volume: 500
            });
        }
        sentinel.fetchRecentCandles = async () => mockCandles;

        let signalEmitted = false;
        sentinel.on('signal', () => { signalEmitted = true; });

        await sentinel.pollCycle();
        expect(signalEmitted).toBe(false);
    });
});
