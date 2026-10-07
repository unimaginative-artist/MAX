/**
 * ClusterTradingSentinel.js
 * 
 * 24/7 Quantitative Sentinel running on Machine B (192.168.1.250).
 * Ingests public OKX candle feeds (zero API keys), computes Wilder RSI,
 * Bollinger Bands, ATR, and detects Multi-Peak RSI Divergence.
 * 
 * Dispatches high-conviction paper trade signals across the LAN
 * to SOMA Core on Machine A (192.168.1.254:3001) with local ledger fallback.
 */

import fs from 'node:fs';
import path from 'node:path';
import EventEmitter from 'node:events';
import {
    calculateRSI,
    calculateBollingerBands,
    calculateATR,
    detectRSIDivergence
} from './TechnicalIndicators.js';

export class ClusterTradingSentinel extends EventEmitter {
    constructor(options = {}) {
        super();
        this.somaCoreUrl = options.somaCoreUrl || 'http://192.168.1.254:3001';
        this.pollIntervalMs = options.pollIntervalMs || 60000; // 60s poll
        this.cooldownMs = options.cooldownMs || 3600000; // 1 hr signal cooldown per pair
        this.monitoredPairs = options.monitoredPairs || [
            { okxInstId: 'ETH-USDT-SWAP', somaSymbol: 'ETH-USD', timeframe: '1H', quantity: 0.1 },
            { okxInstId: 'SOL-USDT-SWAP', somaSymbol: 'SOL-USD', timeframe: '1H', quantity: 1.0 }
        ];

        this.ledgerPath = options.ledgerPath || path.resolve(process.cwd(), 'data/quant/sentinel_ledger.json');
        this.candleBufferLimit = options.candleBufferLimit || 100;
        this.isPaperTrading = options.isPaperTrading !== undefined ? options.isPaperTrading : true;
        this.dryRun = Boolean(options.dryRun);

        this.timer = null;
        this.isRunning = false;
        this.lastSignals = new Map(); // okxInstId -> { timestamp, signal }
        this.candleCache = new Map(); // okxInstId -> candles[]
        this.indicatorState = new Map(); // okxInstId -> { rsi, bb, atr, lastUpdate }

        this.stats = {
            startedAt: null,
            totalPolls: 0,
            successfulPolls: 0,
            failedPolls: 0,
            signalsDetected: 0,
            signalsDispatched: 0,
            dispatchFailures: 0,
            lastPollAt: null
        };

        this._ensureLedgerExists();
    }

    _ensureLedgerExists() {
        try {
            const dir = path.dirname(this.ledgerPath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            if (!fs.existsSync(this.ledgerPath)) {
                fs.writeFileSync(this.ledgerPath, JSON.stringify([], null, 2), 'utf-8');
            }
        } catch (err) {
            console.error('[Sentinel] Failed to initialize ledger file:', err.message);
        }
    }

    /**
     * Starts the 24/7 background polling cycle.
     */
    async start() {
        if (this.isRunning) return;
        this.isRunning = true;
        this.stats.startedAt = new Date().toISOString();
        console.log(`[ClusterTradingSentinel] Started 24/7 sentinel on Machine B (Poll: ${this.pollIntervalMs}ms)`);

        // Immediate first evaluation
        await this.pollCycle();

        this.timer = setInterval(async () => {
            if (!this.isRunning) return;
            try {
                await this.pollCycle();
            } catch (err) {
                console.error('[ClusterTradingSentinel] Unhandled error during poll cycle:', err.message);
            }
        }, this.pollIntervalMs);

        if (this.timer.unref) {
            this.timer.unref(); // Avoid holding test loops open
        }
    }

    /**
     * Stops the sentinel background polling.
     */
    stop() {
        this.isRunning = false;
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        console.log('[ClusterTradingSentinel] Stopped');
    }

    /**
     * Executes one complete evaluation cycle across all monitored pairs.
     */
    async pollCycle() {
        this.stats.totalPolls++;
        this.stats.lastPollAt = new Date().toISOString();

        for (const pair of this.monitoredPairs) {
            try {
                await this.evaluatePair(pair);
                this.stats.successfulPolls++;
            } catch (err) {
                this.stats.failedPolls++;
                console.warn(`[Sentinel] Evaluation failed for ${pair.okxInstId}: ${err.message}`);
            }
        }
    }

    /**
     * Evaluates a single cryptocurrency pair.
     */
    async evaluatePair(pair) {
        const candles = await this.fetchRecentCandles(pair.okxInstId, pair.timeframe, this.candleBufferLimit);
        if (!candles || candles.length < 35) return;

        this.candleCache.set(pair.okxInstId, candles);

        const closes = candles.map(c => c.close);
        const rsiValues = calculateRSI(closes, 14);
        const bb = calculateBollingerBands(closes, 20, 2);
        const atr = calculateATR(candles, 14);

        const latestIdx = candles.length - 1;
        const latestCandle = candles[latestIdx];
        const currentRsi = rsiValues[latestIdx];
        const currentAtr = atr[latestIdx] || (latestCandle.close * 0.02);
        const currentPercentB = bb.percentB[latestIdx];

        this.indicatorState.set(pair.okxInstId, {
            symbol: pair.somaSymbol,
            timeframe: pair.timeframe,
            price: latestCandle.close,
            rsi: currentRsi ? Number(currentRsi.toFixed(2)) : null,
            percentB: currentPercentB ? Number(currentPercentB.toFixed(3)) : null,
            atr: Number(currentAtr.toFixed(2)),
            lastUpdate: new Date(latestCandle.timestamp).toISOString()
        });

        // Run Multi-Peak RSI Divergence detection
        const divergences = detectRSIDivergence(candles, rsiValues, {
            leftBars: 3,
            rightBars: 2,
            minDistance: 4,
            maxDistance: 30,
            oversoldThreshold: 42,
            overboughtThreshold: 58,
            minRsiDelta: 1.5
        });

        if (divergences.length === 0) return;

        // Check if there is a divergence confirmed within the last 2 bars
        const recentDivergences = divergences.filter(d => d.confirmedAt >= latestIdx - 1);
        if (recentDivergences.length === 0) return;

        const primaryDiv = recentDivergences[recentDivergences.length - 1];

        // Cooldown check
        const lastSignal = this.lastSignals.get(pair.okxInstId);
        const now = Date.now();
        if (lastSignal && (now - lastSignal.timestamp) < this.cooldownMs) {
            return;
        }

        // Record detection
        this.stats.signalsDetected++;
        this.lastSignals.set(pair.okxInstId, { timestamp: now, signal: primaryDiv });

        const isBullish = primaryDiv.type === 'bullish_divergence';
        const side = isBullish ? 'buy' : 'sell';

        // Calculate risk parameters based on ATR
        const swingLowPrice = primaryDiv.swing2.price;
        const stopLoss = isBullish
            ? Math.min(swingLowPrice - (1.5 * currentAtr), latestCandle.close * 0.96)
            : Math.max(primaryDiv.swing2.price + (1.5 * currentAtr), latestCandle.close * 1.04);
        const takeProfit = isBullish
            ? latestCandle.close + (2.5 * currentAtr)
            : latestCandle.close - (2.5 * currentAtr);

        const signalPayload = {
            symbol: pair.somaSymbol,
            side: side,
            quantity: pair.quantity,
            type: 'market',
            confidence: primaryDiv.conviction,
            metadata: {
                source: 'machine_b_sentinel',
                strategy: 'rsi_divergence',
                signalType: primaryDiv.type,
                price: latestCandle.close,
                rsi: currentRsi ? Number(currentRsi.toFixed(2)) : null,
                stopLoss: Number(stopLoss.toFixed(2)),
                takeProfit: Number(takeProfit.toFixed(2)),
                swing1Price: primaryDiv.swing1.price,
                swing2Price: primaryDiv.swing2.price,
                priceDelta: primaryDiv.priceDelta,
                rsiDelta: primaryDiv.rsiDelta,
                timeframe: pair.timeframe,
                timestamp: now,
                isoTime: new Date(now).toISOString()
            }
        };

        this.emit('signal', signalPayload);
        await this.dispatchSignal(signalPayload);
    }

    /**
     * Dispatches signal across LAN to Machine A (SOMA Core) and logs to local ledger.
     */
    async dispatchSignal(signalPayload) {
        let dispatchSuccess = false;
        let responseStatus = null;
        let responseBody = null;

        const endpoint = `${this.somaCoreUrl}/api/finance/execute`;

        if (this.dryRun) {
            console.log(`[Sentinel] 🔬 Dry-run probe: skipping LAN dispatch to Machine A (${endpoint}) for ${signalPayload.side.toUpperCase()} ${signalPayload.symbol}`);
            this._recordToLedger({
                ...signalPayload,
                dispatched: false,
                dryRun: true,
                targetEndpoint: endpoint,
                recordedAt: new Date().toISOString()
            });
            return;
        }

        try {
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Source-Node': 'machine_b_sentinel'
                },
                body: JSON.stringify(signalPayload),
                signal: AbortSignal.timeout(5000)
            });

            responseStatus = res.status;
            responseBody = await res.text();

            if (res.ok) {
                dispatchSuccess = true;
                this.stats.signalsDispatched++;
                console.log(`[Sentinel] ✅ Signal successfully dispatched to Machine A (${endpoint}): ${signalPayload.side.toUpperCase()} ${signalPayload.symbol}`);
            } else {
                this.stats.dispatchFailures++;
                console.warn(`[Sentinel] ⚠️ Machine A returned HTTP ${res.status}: ${responseBody.slice(0, 100)}`);
            }
        } catch (err) {
            this.stats.dispatchFailures++;
            console.warn(`[Sentinel] ⚠️ LAN dispatch to Machine A failed (${err.message}). Logging paper signal locally.`);
        }

        // Persist to local ledger regardless of network state
        this._recordToLedger({
            ...signalPayload,
            dispatched: dispatchSuccess,
            targetEndpoint: endpoint,
            responseStatus,
            responsePreview: responseBody ? responseBody.slice(0, 150) : null,
            recordedAt: new Date().toISOString()
        });
    }

    _recordToLedger(record) {
        try {
            let ledger = [];
            if (fs.existsSync(this.ledgerPath)) {
                const content = fs.readFileSync(this.ledgerPath, 'utf-8');
                ledger = JSON.parse(content || '[]');
            }
            ledger.push(record);
            // Keep last 200 records
            if (ledger.length > 200) {
                ledger = ledger.slice(-200);
            }
            fs.writeFileSync(this.ledgerPath, JSON.stringify(ledger, null, 2), 'utf-8');
        } catch (err) {
            console.error('[Sentinel] Failed to write to local ledger:', err.message);
        }
    }

    /**
     * Fetches recent candles from OKX public REST endpoint.
     */
    async fetchRecentCandles(instId, bar = '1H', limit = 100) {
        const url = `https://www.okx.com/api/v5/market/candles?instId=${instId}&bar=${bar}&limit=${limit}`;
        const res = await fetch(url, {
            headers: { 'Accept': 'application/json' },
            signal: AbortSignal.timeout(8000)
        });

        if (!res.ok) {
            throw new Error(`OKX HTTP ${res.status}: ${res.statusText}`);
        }

        const data = await res.json();
        if (data.code !== '0' || !Array.isArray(data.data)) {
            throw new Error(`OKX API error code ${data.code}: ${data.msg}`);
        }

        const candles = data.data.map(row => ({
            timestamp: Number(row[0]),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5])
        }));

        candles.reverse(); // Chronological order
        return candles;
    }

    /**
     * Returns real-time health, indicators, and status summary.
     */
    getStatus() {
        return {
            isRunning: this.isRunning,
            isPaperTrading: this.isPaperTrading,
            dryRun: this.dryRun,
            somaCoreUrl: this.somaCoreUrl,
            pollIntervalMs: this.pollIntervalMs,
            stats: this.stats,
            indicators: Object.fromEntries(this.indicatorState),
            monitoredPairs: this.monitoredPairs.map(p => ({
                symbol: p.somaSymbol,
                okxInstId: p.okxInstId,
                timeframe: p.timeframe,
                quantity: p.quantity
            }))
        };
    }
}
