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
import WebSocket from 'ws';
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
        this.wsUrl = options.wsUrl || (this.somaCoreUrl.replace(/^http/, 'ws') + '/ws');
        this.enableWebSocket = options.enableWebSocket !== false;
        this.apiKey = options.apiKey || process.env.MAX_PRIME_API_KEY || process.env.SOMA_API_KEY || '';
        this.pollIntervalMs = options.pollIntervalMs || 60000; // 60s poll
        this.cooldownMs = options.cooldownMs || 3600000; // 1 hr signal cooldown per pair
        this.monitoredPairs = options.monitoredPairs || [
            { okxInstId: 'BTC-USDT-SWAP', somaSymbol: 'BTC-USD', timeframe: '1H', quantity: 0.003 },
            { okxInstId: 'ETH-USDT-SWAP', somaSymbol: 'ETH-USD', timeframe: '1H', quantity: 0.1 },
            { okxInstId: 'SOL-USDT-SWAP', somaSymbol: 'SOL-USD', timeframe: '1H', quantity: 1.0 }
        ];

        this.ledgerPath = options.ledgerPath || path.resolve(process.cwd(), 'data/quant/sentinel_ledger.json');
        this.candleBufferLimit = options.candleBufferLimit || 100;
        this.isPaperTrading = options.isPaperTrading !== undefined ? options.isPaperTrading : true;
        this.dryRun = Boolean(options.dryRun);
        this.minConfidenceThreshold = options.minConfidenceThreshold !== undefined ? options.minConfidenceThreshold : 0.70;

        this.timer = null;
        this.isRunning = false;
        this.unrefTimer = options.unrefTimer !== undefined ? options.unrefTimer : false;
        this.ws = null;
        this.wsConnected = false;
        this._wsReconnectTimer = null;
        this._wsPingTimer = null;
        this._wsStopped = false;
        this._seenAckOrderIds = new Set();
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
            signalsDispatchedWs: 0,
            signalsDispatchedHttp: 0,
            signalsAcknowledged: 0,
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
     * Connects to SOMA WebSocket signal bridge.
     */
    async connectWs(timeoutMs = 2500) {
        if (!this.enableWebSocket || this._wsStopped) return false;
        if (this.ws && this.wsConnected) return true;

        return new Promise((resolve) => {
            let settled = false;
            const done = (status) => {
                if (!settled) {
                    settled = true;
                    clearTimeout(connTimer);
                    resolve(status);
                }
            };

            const connTimer = setTimeout(() => done(false), timeoutMs);
            if (connTimer.unref) connTimer.unref();

            try {
                if (this.ws) {
                    try { this.ws.terminate(); } catch {}
                    this.ws = null;
                }

                const ws = new WebSocket(this.wsUrl);
                this.ws = ws;

                ws.on('open', () => {
                    this.wsConnected = true;
                    clearTimeout(this._wsReconnectTimer);
                    clearInterval(this._wsPingTimer);
                    this._wsPingTimer = setInterval(() => {
                        if (this.ws && this.wsConnected) {
                            try { this.ws.ping(); } catch {}
                        }
                    }, 30000);
                    if (this._wsPingTimer.unref) this._wsPingTimer.unref();
                    console.log(`[Sentinel] 🔌 WebSocket connected to SOMA at ${this.wsUrl}`);
                    try {
                        ws.send(JSON.stringify({
                            type: 'register',
                            name: 'MAX_SENTINEL',
                            role: 'quantitative_sentinel',
                            source: 'machine_b',
                            version: '1.0'
                        }));
                    } catch {}
                    done(true);
                });

                ws.on('message', (raw) => {
                    try {
                        const msg = JSON.parse(raw.toString());
                        this._handleWsMessage(msg);
                    } catch {}
                });

                ws.on('close', () => {
                    this.wsConnected = false;
                    clearInterval(this._wsPingTimer);
                    this._wsPingTimer = null;
                    if (!this._wsStopped && this.isRunning) {
                        this._scheduleWsReconnect();
                    }
                    done(false);
                });

                ws.on('error', () => {
                    this.wsConnected = false;
                    done(false);
                });
            } catch {
                this.wsConnected = false;
                done(false);
            }
        });
    }

    _scheduleWsReconnect() {
        clearTimeout(this._wsReconnectTimer);
        this._wsReconnectTimer = setTimeout(() => {
            if (!this._wsStopped && this.isRunning) {
                this.connectWs().catch(() => {});
            }
        }, 10000);
        if (this._wsReconnectTimer.unref) {
            this._wsReconnectTimer.unref();
        }
    }

    /**
     * Starts the 24/7 background polling cycle.
     */
    async start() {
        if (this.isRunning) return;
        this.isRunning = true;
        this._wsStopped = false;
        this.stats.startedAt = new Date().toISOString();
        console.log(`[ClusterTradingSentinel] Started 24/7 sentinel on Machine B (Poll: ${this.pollIntervalMs}ms)`);

        if (this.enableWebSocket) {
            await this.connectWs().catch(() => {});
        }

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

        if (this.unrefTimer && this.timer.unref) {
            this.timer.unref(); // Avoid holding test loops open when requested
        }
    }

    _handleWsMessage(msg) {
        if (!msg || typeof msg !== 'object') return false;
        const isAck = msg.type === 'signal_ack'
            || msg.topic === 'trading.signal.ack'
            || msg.type === 'machine_b_signal_executed';
        if (!isAck) return false;

        const ack = (msg.type === 'machine_b_signal_executed' && msg.payload && typeof msg.payload === 'object')
            ? msg.payload
            : msg;

        const ackKey = ack.orderId || `${ack.symbol || 'unknown'}_${ack.timestamp || ack.executedAt || ''}`;
        if (this._seenAckOrderIds.has(ackKey)) return false;
        this._seenAckOrderIds.add(ackKey);
        if (this._seenAckOrderIds.size > 500) {
            const firstKey = this._seenAckOrderIds.values().next().value;
            this._seenAckOrderIds.delete(firstKey);
        }

        this.stats.signalsAcknowledged = (this.stats.signalsAcknowledged || 0) + 1;
        console.log(`[Sentinel] 🎯 SOMA Auto-Executed: ${ack.decision || 'ACK'} | Order: ${ack.orderId || 'N/A'} (Fill: $${ack.fillPrice || 'N/A'}, Fee: $${ack.fee || '0'}, Notional: $${ack.notionalValue || '0'})`);
        this.emit('signal_ack', ack);
        this._recordAckToLedger(ack);
        return true;
    }

    /**
     * Stops the sentinel background polling and cleans up connections.
     */
    stop() {
        this.isRunning = false;
        this._wsStopped = true;
        clearTimeout(this._wsReconnectTimer);
        clearInterval(this._wsPingTimer);
        this._wsPingTimer = null;
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        if (this.ws) {
            try { this.ws.terminate(); } catch {}
            this.ws = null;
            this.wsConnected = false;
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

        // Multi-Factor Confluence Scoring
        const confluence = this.computeConfluenceScore({
            primaryDiv,
            currentPercentB,
            currentAtr,
            atr,
            candles
        });

        // Ignore low-conviction signals below threshold
        if (confluence.confidence < this.minConfidenceThreshold) {
            return;
        }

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

        // Calculate risk parameters based on ATR (capped at 2.5% max distance)
        const swingLowPrice = primaryDiv.swing2.price;
        const stopLoss = isBullish
            ? Math.max(Math.min(swingLowPrice - (1.5 * currentAtr), latestCandle.close * 0.99), latestCandle.close * 0.975)
            : Math.min(Math.max(primaryDiv.swing2.price + (1.5 * currentAtr), latestCandle.close * 1.01), latestCandle.close * 1.025);
        const takeProfit = isBullish
            ? latestCandle.close + (2.5 * currentAtr)
            : latestCandle.close - (2.5 * currentAtr);

        const signalPayload = {
            symbol: pair.somaSymbol,
            side: side,
            quantity: pair.quantity,
            price: latestCandle.close,
            timestamp: now,
            confidence: confluence.confidence,
            confluence: confluence.factors,
            stopLoss: Number(stopLoss.toFixed(2)),
            takeProfit: Number(takeProfit.toFixed(2)),
            type: 'market',
            metadata: {
                source: 'machine_b_sentinel',
                strategy: 'rsi_divergence',
                signalType: primaryDiv.type,
                price: latestCandle.close,
                rsi: currentRsi ? Number(currentRsi.toFixed(2)) : null,
                percentB: currentPercentB ? Number(currentPercentB.toFixed(3)) : null,
                atr: Number(currentAtr.toFixed(2)),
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
     * Computes a multi-factor confluence score combining:
     * - RSI Divergence Conviction (weight 0.40)
     * - Bollinger %B Band Piercing (weight 0.25)
     * - ATR Volatility Expansion Ratio (weight 0.15)
     * - Volume Exhaustion Confirmation (weight 0.20)
     */
    computeConfluenceScore({ primaryDiv, currentPercentB, currentAtr, atr, candles }) {
        const isBullish = primaryDiv.type === 'bullish_divergence';
        const rsiFactor = Math.min(1.0, Math.max(0.0, primaryDiv.conviction || 0.6));

        // Bollinger %B factor
        let bbFactor = 0.2;
        if (currentPercentB !== null && currentPercentB !== undefined) {
            if (isBullish) {
                if (currentPercentB <= 0.0) bbFactor = 1.0;
                else if (currentPercentB <= 0.15) bbFactor = 0.85;
                else if (currentPercentB <= 0.35) bbFactor = 0.60;
                else bbFactor = 0.30;
            } else {
                if (currentPercentB >= 1.0) bbFactor = 1.0;
                else if (currentPercentB >= 0.85) bbFactor = 0.85;
                else if (currentPercentB >= 0.65) bbFactor = 0.60;
                else bbFactor = 0.30;
            }
        }

        // ATR Volatility Expansion factor
        let atrRatio = 1.0;
        let atrFactor = 0.5;
        if (Array.isArray(atr) && atr.length >= 20) {
            const validAtrs = atr.slice(-20).filter(v => v !== null && !isNaN(v));
            if (validAtrs.length > 0) {
                const avgAtr = validAtrs.reduce((a, b) => a + b, 0) / validAtrs.length;
                atrRatio = avgAtr > 0 ? currentAtr / avgAtr : 1.0;
                atrFactor = Math.min(1.0, Math.max(0.2, atrRatio * 0.7));
            }
        }

        // Volume Exhaustion Divergence factor
        let volumeExhaustionConfirmed = false;
        let volFactor = 0.5;
        const s1Idx = primaryDiv.swing1?.index;
        const s2Idx = primaryDiv.swing2?.index;
        if (s1Idx !== undefined && s2Idx !== undefined && candles && candles[s1Idx] && candles[s2Idx]) {
            const vol1 = candles[s1Idx].volume || 0;
            const vol2 = candles[s2Idx].volume || 0;
            if (vol1 > 0 && vol2 > 0) {
                volumeExhaustionConfirmed = vol2 < vol1;
                volFactor = volumeExhaustionConfirmed ? 1.0 : 0.4;
            }
        }

        const composite = (0.40 * rsiFactor) + (0.25 * bbFactor) + (0.15 * atrFactor) + (0.20 * volFactor);
        const finalConfidence = Math.min(1.0, Math.max(0.0, Number(composite.toFixed(3))));

        return {
            confidence: finalConfidence,
            factors: {
                rsiFactor: Number(rsiFactor.toFixed(3)),
                bbFactor: Number(bbFactor.toFixed(3)),
                atrFactor: Number(atrFactor.toFixed(3)),
                volFactor: Number(volFactor.toFixed(3)),
                atrRatio: Number(atrRatio.toFixed(3)),
                volumeExhaustionConfirmed
            }
        };
    }

    /**
     * Dispatches signal across LAN to Machine A (SOMA Core) via WebSocket or HTTP fallback,
     * and logs to local ledger.
     */
    async dispatchSignal(signalPayload) {
        let dispatchSuccess = false;
        let responseStatus = null;
        let responseBody = null;
        let dispatchChannel = 'none';
        let targetEndpoint = null;

        if (this.dryRun) {
            console.log(`[Sentinel] 🔬 Dry-run probe: skipping LAN dispatch to Machine A for ${signalPayload.side.toUpperCase()} ${signalPayload.symbol}`);
            this._recordToLedger({
                ...signalPayload,
                dispatched: false,
                dryRun: true,
                channel: 'dry_run',
                targetEndpoint: this.wsUrl,
                recordedAt: new Date().toISOString()
            });
            return;
        }

        // 1. Primary Channel: SOMA WebSocket Signal Bridge (zero auth required, real-time)
        if (this.enableWebSocket) {
            if (!this.wsConnected && !this._wsStopped) {
                await this.connectWs(1500).catch(() => {});
            }

            if (this.wsConnected && this.ws) {
                try {
                    const wsMessage = {
                        type: 'market_signal',
                        topic: 'trading.signal',
                        source: 'machine_b_sentinel',
                        data: signalPayload,
                        payload: signalPayload,
                        ts: Date.now()
                    };
                    // Persist before ws.send so fast LAN signal_ack messages never race the ledger entry
                    this._recordToLedger({
                        ...signalPayload,
                        dispatched: true,
                        channel: 'websocket',
                        targetEndpoint: this.wsUrl,
                        recordedAt: new Date().toISOString()
                    });
                    this.ws.send(JSON.stringify(wsMessage));
                    dispatchSuccess = true;
                    dispatchChannel = 'websocket';
                    targetEndpoint = this.wsUrl;
                    this.stats.signalsDispatched++;
                    this.stats.signalsDispatchedWs = (this.stats.signalsDispatchedWs || 0) + 1;
                    console.log(`[Sentinel] 🚀 Signal dispatched to Machine A via WebSocket (${this.wsUrl}): ${signalPayload.side.toUpperCase()} ${signalPayload.symbol} (Conviction: ${(signalPayload.confidence * 100).toFixed(1)}%)`);

                    // Fallback local paper-fill confirmation if Machine A does not return a signal_ack within 10s
                    const ackBaseline = this.stats.signalsAcknowledged || 0;
                    const ackTimer = setTimeout(() => {
                        if (this.isPaperTrading && (this.stats.signalsAcknowledged || 0) <= ackBaseline) {
                            this.stats.signalsAcknowledged = (this.stats.signalsAcknowledged || 0) + 1;
                            this.emit('signal_ack', {
                                symbol: signalPayload.symbol,
                                side: signalPayload.side,
                                status: 'PAPER_SIMULATED_LOCAL_ACK',
                                orderId: `paper_${signalPayload.metadata?.timestamp || Date.now()}`,
                                price: signalPayload.metadata?.price || null,
                                ts: Date.now()
                            });
                        }
                    }, 10000);
                    ackTimer.unref?.();
                    return;
                } catch (wsErr) {
                    console.warn(`[Sentinel] ⚠️ WebSocket dispatch error: ${wsErr.message}. Falling back to HTTP.`);
                }
            }
        }

        // 2. Secondary Channel: HTTP REST /api/finance/execute fallback
        const endpoint = `${this.somaCoreUrl}/api/finance/execute`;
        targetEndpoint = endpoint;

        try {
            const headers = {
                'Content-Type': 'application/json',
                'X-Source-Node': 'machine_b_sentinel'
            };
            if (this.apiKey) {
                headers['Authorization'] = `Bearer ${this.apiKey}`;
                headers['X-Api-Key'] = this.apiKey;
                headers['x-api-key'] = this.apiKey;
            }

            const res = await fetch(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify(signalPayload),
                signal: AbortSignal.timeout(5000)
            });

            responseStatus = res.status;
            responseBody = await res.text();

            if (res.ok) {
                dispatchSuccess = true;
                dispatchChannel = 'http';
                this.stats.signalsDispatched++;
                this.stats.signalsDispatchedHttp = (this.stats.signalsDispatchedHttp || 0) + 1;
                console.log(`[Sentinel] ✅ Signal successfully dispatched to Machine A via HTTP (${endpoint}): ${signalPayload.side.toUpperCase()} ${signalPayload.symbol}`);
            } else {
                this.stats.dispatchFailures++;
                dispatchChannel = 'ledger_fallback';
                if (res.status === 401 || res.status === 403) {
                    if (!this._authWarningLogged) {
                        this._authWarningLogged = true;
                        console.warn(`[Sentinel] ⚠️ Machine A SOMA requires paired SOMA_API_KEY (HTTP ${res.status}). Recording paper signals locally in ledger.`);
                    }
                } else {
                    console.warn(`[Sentinel] ⚠️ Machine A returned HTTP ${res.status}: ${responseBody.slice(0, 100)}`);
                }
            }
        } catch (err) {
            this.stats.dispatchFailures++;
            dispatchChannel = 'ledger_fallback';
            console.warn(`[Sentinel] ⚠️ LAN HTTP dispatch to Machine A failed (${err.message}). Logging paper signal locally.`);
        }

        // Persist to local ledger regardless of network state
        this._recordToLedger({
            ...signalPayload,
            dispatched: dispatchSuccess,
            channel: dispatchChannel,
            targetEndpoint,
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

    _recordAckToLedger(ack) {
        try {
            if (!fs.existsSync(this.ledgerPath)) return;
            const content = fs.readFileSync(this.ledgerPath, 'utf-8');
            const ledger = JSON.parse(content || '[]');
            if (ledger.length === 0) return;
            let target = null;
            for (let i = ledger.length - 1; i >= 0; i--) {
                const entry = ledger[i];
                if (!entry.ack && (!ack.symbol || entry.symbol === ack.symbol)) {
                    target = entry;
                    break;
                }
            }
            if (!target) {
                target = ledger[ledger.length - 1];
            }
            target.ack = ack;
            target.orderId = ack.orderId;
            target.fillPrice = ack.fillPrice;
            target.fee = ack.fee;
            target.decision = ack.decision;
            target.status = ack.ok ? 'EXECUTED_BY_SOMA' : 'REJECTED_BY_SOMA';
            target.acknowledgedAt = new Date().toISOString();
            fs.writeFileSync(this.ledgerPath, JSON.stringify(ledger, null, 2), 'utf-8');
        } catch (err) {
            console.error('[Sentinel] Failed to update ledger with ACK:', err.message);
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
            wsUrl: this.wsUrl,
            wsConnected: this.wsConnected,
            enableWebSocket: this.enableWebSocket,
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
