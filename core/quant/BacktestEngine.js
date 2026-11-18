/**
 * BacktestEngine.js
 * Event-driven quantitative backtesting engine for cryptocurrency strategies.
 * 
 * Accurately models:
 * - Trade entry & exit pricing with realistic taker fees (0.05%) and slippage (0.02%)
 * - Dynamic stop losses, profit targets, and trailing stops
 * - Equity curve & peak-to-trough maximum drawdown tracking
 * - Comparative strategy evaluation:
 *   1. Static RSI (30 / 70)
 *   2. Boozy Bee (SOMA RSI + Bollinger %B with loss streak modulation)
 *   3. RSI Divergence + Dynamic ATR Trailing Stops
 */

import {
    calculateRSI,
    calculateBollingerBands,
    calculateATR,
    detectRSIDivergence
} from './TechnicalIndicators.js';

export class BacktestEngine {
    constructor(options = {}) {
        this.initialCapital = options.initialCapital || 10000;
        this.feeRate = options.feeRate !== undefined ? options.feeRate : 0.0005; // 0.05% taker fee
        this.slippage = options.slippage !== undefined ? options.slippage : 0.0002; // 0.02% slippage
        this.positionSizeRatio = options.positionSizeRatio || 0.20; // 20% of capital per position
    }

    /**
     * Runs backtest for a specific strategy on a list of candles.
     * 
     * @param {string} strategyName 'static_rsi' | 'boozy_bee' | 'rsi_divergence'
     * @param {Array<{ timestamp: number, open: number, high: number, low: number, close: number, volume?: number }>} candles 
     * @param {object} params Custom strategy parameters
     * @returns {object} Backtest summary and trade log
     */
    run(strategyName, candles, params = {}) {
        if (!candles || candles.length < 50) {
            throw new Error(`Insufficient candles for backtest (minimum 50 required, received ${candles ? candles.length : 0})`);
        }

        switch (strategyName) {
            case 'static_rsi':
                return this._runStaticRSI(candles, params);
            case 'boozy_bee':
                return this._runBoozyBee(candles, params);
            case 'rsi_divergence':
                return this._runRSIDivergence(candles, params);
            default:
                throw new Error(`Unknown strategy: ${strategyName}`);
        }
    }

    /**
     * Compares all built-in strategies on the same candle series, ranked by net return.
     */
    compareAllStrategies(candles, params = {}) {
        const strategies = ['static_rsi', 'boozy_bee', 'rsi_divergence'];
        const results = strategies.map(name => this.run(name, candles, params));
        results.sort((a, b) => b.netReturnPct - a.netReturnPct);
        return {
            bestStrategy: results[0]?.strategy || 'rsi_divergence',
            ranked: results
        };
    }

    /**
     * Strategy 1: Static RSI (Wilder 14)
     * Buy when RSI < 30, Exit when RSI > 70 or stop loss.
     */
    _runStaticRSI(candles, params = {}) {
        const period = params.period || 14;
        const oversold = params.oversold || 30;
        const overbought = params.overbought || 70;
        const stopLossPct = params.stopLossPct || 0.04; // 4% fixed stop

        const closes = candles.map(c => c.close);
        const rsiValues = calculateRSI(closes, period);

        let cash = this.initialCapital;
        let position = null; // { entryPrice, size, entryBar, entryTime, stopPrice }
        const trades = [];
        const equityCurve = [];

        for (let i = period + 1; i < candles.length; i++) {
            const candle = candles[i];
            const currentRsi = rsiValues[i];

            // If in position, check exit conditions first
            if (position) {
                let shouldExit = false;
                let exitReason = '';
                let rawExitPrice = candle.close;

                // Stop loss check against candle low
                if (candle.low <= position.stopPrice) {
                    shouldExit = true;
                    exitReason = 'stop_loss';
                    rawExitPrice = position.stopPrice;
                } else if (currentRsi !== null && currentRsi >= overbought) {
                    shouldExit = true;
                    exitReason = 'rsi_overbought';
                    rawExitPrice = candle.close;
                }

                if (shouldExit) {
                    const exitPrice = rawExitPrice * (1 - this.slippage);
                    const grossValue = position.size * exitPrice;
                    const fee = grossValue * this.feeRate;
                    const netProceeds = grossValue - fee;
                    const pnl = netProceeds - position.costBasis;
                    const pnlPercent = (pnl / position.costBasis) * 100;

                    cash += netProceeds;

                    trades.push({
                        strategy: 'static_rsi',
                        entryIndex: position.entryBar,
                        entryTime: position.entryTime,
                        entryPrice: position.entryPrice,
                        exitIndex: i,
                        exitTime: candle.timestamp,
                        exitPrice: exitPrice,
                        size: position.size,
                        pnl: Number(pnl.toFixed(2)),
                        pnlPercent: Number(pnlPercent.toFixed(2)),
                        fee: Number((position.entryFee + fee).toFixed(2)),
                        exitReason: exitReason,
                        holdingBars: i - position.entryBar
                    });

                    position = null;
                }
            }

            // Entry check if flat
            if (!position && currentRsi !== null && currentRsi <= oversold) {
                const rawEntryPrice = candle.close;
                const entryPrice = rawEntryPrice * (1 + this.slippage);
                const allocatable = cash * this.positionSizeRatio;

                if (allocatable >= 50) {
                    const size = allocatable / entryPrice;
                    const entryFee = allocatable * this.feeRate;
                    const costBasis = allocatable + entryFee;

                    cash -= costBasis;
                    position = {
                        entryPrice,
                        size,
                        costBasis,
                        entryFee,
                        entryBar: i,
                        entryTime: candle.timestamp,
                        stopPrice: entryPrice * (1 - stopLossPct)
                    };
                }
            }

            const currentEquity = cash + (position ? position.size * candle.close : 0);
            equityCurve.push({
                bar: i,
                timestamp: candle.timestamp,
                equity: Number(currentEquity.toFixed(2))
            });
        }

        // Close open position at final bar for complete accounting
        if (position) {
            const finalCandle = candles[candles.length - 1];
            const exitPrice = finalCandle.close * (1 - this.slippage);
            const grossValue = position.size * exitPrice;
            const fee = grossValue * this.feeRate;
            const netProceeds = grossValue - fee;
            const pnl = netProceeds - position.costBasis;
            const pnlPercent = (pnl / position.costBasis) * 100;
            cash += netProceeds;

            trades.push({
                strategy: 'static_rsi',
                entryIndex: position.entryBar,
                entryTime: position.entryTime,
                entryPrice: position.entryPrice,
                exitIndex: candles.length - 1,
                exitTime: finalCandle.timestamp,
                exitPrice: exitPrice,
                size: position.size,
                pnl: Number(pnl.toFixed(2)),
                pnlPercent: Number(pnlPercent.toFixed(2)),
                fee: Number((position.entryFee + fee).toFixed(2)),
                exitReason: 'backtest_end',
                holdingBars: candles.length - 1 - position.entryBar
            });
        }

        return this._computeMetrics('static_rsi', trades, equityCurve);
    }

    /**
     * Strategy 2: Boozy Bee (SOMA Swarm System 1)
     * Entry: RSI < oversold OR BB %B < 0.10.
     * Exit: RSI > overbought OR BB %B > 0.90.
     * Streak modulation: consecutive losses tighten thresholds to RSI < 24 / > 76.
     */
    _runBoozyBee(candles, params = {}) {
        const period = params.period || 14;
        const bbPeriod = params.bbPeriod || 20;
        const stopLossPct = params.stopLossPct || 0.04;

        const closes = candles.map(c => c.close);
        const rsiValues = calculateRSI(closes, period);
        const bb = calculateBollingerBands(closes, bbPeriod, 2);

        let cash = this.initialCapital;
        let position = null;
        let consecutiveLosses = 0;
        const trades = [];
        const equityCurve = [];

        const startBar = Math.max(period, bbPeriod) + 1;

        for (let i = startBar; i < candles.length; i++) {
            const candle = candles[i];
            const currentRsi = rsiValues[i];
            const currentPercentB = bb.percentB[i];

            // Dynamic streak modulation: tighten on consecutive losses
            let oversold = 30;
            let overbought = 70;
            if (consecutiveLosses >= 2) {
                oversold = 24;
                overbought = 76;
            }

            // Exit evaluation
            if (position) {
                let shouldExit = false;
                let exitReason = '';
                let rawExitPrice = candle.close;

                if (candle.low <= position.stopPrice) {
                    shouldExit = true;
                    exitReason = 'stop_loss';
                    rawExitPrice = position.stopPrice;
                } else if (
                    (currentRsi !== null && currentRsi >= overbought) ||
                    (currentPercentB !== null && currentPercentB >= 0.90)
                ) {
                    shouldExit = true;
                    exitReason = currentRsi >= overbought ? 'rsi_overbought' : 'bb_upper_band';
                    rawExitPrice = candle.close;
                }

                if (shouldExit) {
                    const exitPrice = rawExitPrice * (1 - this.slippage);
                    const grossValue = position.size * exitPrice;
                    const fee = grossValue * this.feeRate;
                    const netProceeds = grossValue - fee;
                    const pnl = netProceeds - position.costBasis;
                    const pnlPercent = (pnl / position.costBasis) * 100;

                    cash += netProceeds;

                    if (pnl < 0) {
                        consecutiveLosses++;
                    } else {
                        consecutiveLosses = 0;
                    }

                    trades.push({
                        strategy: 'boozy_bee',
                        entryIndex: position.entryBar,
                        entryTime: position.entryTime,
                        entryPrice: position.entryPrice,
                        exitIndex: i,
                        exitTime: candle.timestamp,
                        exitPrice: exitPrice,
                        size: position.size,
                        pnl: Number(pnl.toFixed(2)),
                        pnlPercent: Number(pnlPercent.toFixed(2)),
                        fee: Number((position.entryFee + fee).toFixed(2)),
                        exitReason: exitReason,
                        holdingBars: i - position.entryBar
                    });

                    position = null;
                }
            }

            // Entry evaluation
            if (!position && currentRsi !== null && currentPercentB !== null) {
                const isRsiOversold = currentRsi <= oversold;
                const isBbOversold = currentPercentB <= 0.10;

                if (isRsiOversold || isBbOversold) {
                    const rawEntryPrice = candle.close;
                    const entryPrice = rawEntryPrice * (1 + this.slippage);
                    const allocatable = cash * this.positionSizeRatio;

                    if (allocatable >= 50) {
                        const size = allocatable / entryPrice;
                        const entryFee = allocatable * this.feeRate;
                        const costBasis = allocatable + entryFee;

                        cash -= costBasis;
                        position = {
                            entryPrice,
                            size,
                            costBasis,
                            entryFee,
                            entryBar: i,
                            entryTime: candle.timestamp,
                            stopPrice: entryPrice * (1 - stopLossPct)
                        };
                    }
                }
            }

            const currentEquity = cash + (position ? position.size * candle.close : 0);
            equityCurve.push({
                bar: i,
                timestamp: candle.timestamp,
                equity: Number(currentEquity.toFixed(2))
            });
        }

        if (position) {
            const finalCandle = candles[candles.length - 1];
            const exitPrice = finalCandle.close * (1 - this.slippage);
            const grossValue = position.size * exitPrice;
            const fee = grossValue * this.feeRate;
            const netProceeds = grossValue - fee;
            const pnl = netProceeds - position.costBasis;
            const pnlPercent = (pnl / position.costBasis) * 100;
            cash += netProceeds;

            trades.push({
                strategy: 'boozy_bee',
                entryIndex: position.entryBar,
                entryTime: position.entryTime,
                entryPrice: position.entryPrice,
                exitIndex: candles.length - 1,
                exitTime: finalCandle.timestamp,
                exitPrice: exitPrice,
                size: position.size,
                pnl: Number(pnl.toFixed(2)),
                pnlPercent: Number(pnlPercent.toFixed(2)),
                fee: Number((position.entryFee + fee).toFixed(2)),
                exitReason: 'backtest_end',
                holdingBars: candles.length - 1 - position.entryBar
            });
        }

        return this._computeMetrics('boozy_bee', trades, equityCurve);
    }

    /**
     * Strategy 3: Multi-Peak RSI Divergence + Dynamic ATR Trailing Stops
     * Entry: Bullish RSI Divergence (Price Lower Low, RSI Higher Low).
     * Stop Loss: Swing Low - 1.5 * ATR.
     * Take Profit: Entry + 2.5 * ATR with dynamic trailing stop once in 1.5 ATR profit.
     */
    _runRSIDivergence(candles, params = {}) {
        const period = params.period || 14;
        const atrPeriod = params.atrPeriod || 14;
        const atrStopMultiplier = params.atrStopMultiplier || 1.5;
        const atrTargetMultiplier = params.atrTargetMultiplier || 2.5;
        const allowShorts = params.allowShorts !== false;
        const minConviction = params.minConviction !== undefined ? params.minConviction : 0.65;

        const closes = candles.map(c => c.close);
        const rsiValues = calculateRSI(closes, period);
        const atrValues = calculateATR(candles, atrPeriod);

        const divergences = detectRSIDivergence(candles, rsiValues, {
            leftBars: params.leftBars || 3,
            rightBars: params.rightBars || 2,
            minDistance: params.minDistance || 4,
            maxDistance: params.maxDistance || 30,
            oversoldThreshold: params.oversoldThreshold || 42,
            overboughtThreshold: params.overboughtThreshold || 58,
            minRsiDelta: params.minRsiDelta || 1.5
        });

        // Group divergences by confirmedAt bar index
        const divByBar = new Map();
        for (const div of divergences) {
            if (!divByBar.has(div.confirmedAt)) {
                divByBar.set(div.confirmedAt, []);
            }
            divByBar.get(div.confirmedAt).push(div);
        }

        let cash = this.initialCapital;
        let position = null;
        const trades = [];
        const equityCurve = [];

        const startBar = Math.max(period, atrPeriod) + 5;

        for (let i = startBar; i < candles.length; i++) {
            const candle = candles[i];
            const currentATR = atrValues[i] || (candle.close * 0.02);

            // Exit evaluation
            if (position) {
                let shouldExit = false;
                let exitReason = '';
                let rawExitPrice = candle.close;

                if (position.side === 'short') {
                    if (candle.low < position.lowestPrice) {
                        position.lowestPrice = candle.low;
                    }
                    const profitDistance = position.entryPrice - position.lowestPrice;
                    if (profitDistance >= 1.5 * position.entryATR) {
                        const trailedStop = position.lowestPrice + (1.2 * position.entryATR);
                        if (trailedStop < position.stopPrice) {
                            position.stopPrice = trailedStop;
                            position.trailingActivated = true;
                        }
                    }

                    if (candle.high >= position.stopPrice) {
                        shouldExit = true;
                        exitReason = position.trailingActivated ? 'trailing_stop' : 'stop_loss';
                        rawExitPrice = position.stopPrice;
                    } else if (candle.low <= position.targetPrice) {
                        shouldExit = true;
                        exitReason = 'target_take_profit';
                        rawExitPrice = position.targetPrice;
                    }

                    if (shouldExit) {
                        const exitPrice = rawExitPrice * (1 + this.slippage);
                        const coverValue = position.size * exitPrice;
                        const exitFee = coverValue * this.feeRate;
                        const pnl = position.notionalProceeds - coverValue - exitFee - position.entryFee;
                        const pnlPercent = (pnl / position.marginAllocated) * 100;

                        cash += position.marginAllocated + pnl;

                        trades.push({
                            strategy: 'rsi_divergence',
                            side: 'short',
                            entryIndex: position.entryBar,
                            entryTime: position.entryTime,
                            entryPrice: position.entryPrice,
                            exitIndex: i,
                            exitTime: candle.timestamp,
                            exitPrice: exitPrice,
                            size: position.size,
                            pnl: Number(pnl.toFixed(2)),
                            pnlPercent: Number(pnlPercent.toFixed(2)),
                            fee: Number((position.entryFee + exitFee).toFixed(2)),
                            exitReason: exitReason,
                            holdingBars: i - position.entryBar
                        });

                        position = null;
                    }
                } else {
                    if (candle.high > position.highestPrice) {
                        position.highestPrice = candle.high;
                    }

                    const profitDistance = position.highestPrice - position.entryPrice;
                    if (profitDistance >= 1.5 * position.entryATR) {
                        const trailedStop = position.highestPrice - (1.2 * position.entryATR);
                        if (trailedStop > position.stopPrice) {
                            position.stopPrice = trailedStop;
                            position.trailingActivated = true;
                        }
                    }

                    if (candle.low <= position.stopPrice) {
                        shouldExit = true;
                        exitReason = position.trailingActivated ? 'trailing_stop' : 'stop_loss';
                        rawExitPrice = position.stopPrice;
                    } else if (candle.high >= position.targetPrice) {
                        shouldExit = true;
                        exitReason = 'target_take_profit';
                        rawExitPrice = position.targetPrice;
                    }

                    if (shouldExit) {
                        const exitPrice = rawExitPrice * (1 - this.slippage);
                        const grossValue = position.size * exitPrice;
                        const fee = grossValue * this.feeRate;
                        const netProceeds = grossValue - fee;
                        const pnl = netProceeds - position.costBasis;
                        const pnlPercent = (pnl / position.costBasis) * 100;

                        cash += netProceeds;

                        trades.push({
                            strategy: 'rsi_divergence',
                            side: 'long',
                            entryIndex: position.entryBar,
                            entryTime: position.entryTime,
                            entryPrice: position.entryPrice,
                            exitIndex: i,
                            exitTime: candle.timestamp,
                            exitPrice: exitPrice,
                            size: position.size,
                            pnl: Number(pnl.toFixed(2)),
                            pnlPercent: Number(pnlPercent.toFixed(2)),
                            fee: Number((position.entryFee + fee).toFixed(2)),
                            exitReason: exitReason,
                            holdingBars: i - position.entryBar
                        });

                        position = null;
                    }
                }
            }

            // Entry evaluation if flat (bidirectional + conviction gate)
            if (!position && divByBar.has(i)) {
                const signals = divByBar.get(i).filter(d =>
                    (d.conviction || 0.7) >= minConviction &&
                    (d.type === 'bullish_divergence' || (allowShorts && d.type === 'bearish_divergence'))
                );

                if (signals.length > 0) {
                    const signal = signals[0];
                    const allocatable = cash * this.positionSizeRatio;

                    if (allocatable >= 50 && currentATR > 0) {
                        if (signal.type === 'bullish_divergence') {
                            const entryPrice = candle.close * (1 + this.slippage);
                            const size = allocatable / entryPrice;
                            const entryFee = allocatable * this.feeRate;
                            const costBasis = allocatable + entryFee;

                            // Tighter 2.5% max stop floor + ATR stop
                            const stopPrice = Math.max(
                                Math.min(signal.swing2.price - (atrStopMultiplier * currentATR), entryPrice * 0.99),
                                entryPrice * 0.975
                            );
                            const targetPrice = entryPrice + (atrTargetMultiplier * currentATR);

                            cash -= costBasis;
                            position = {
                                side: 'long',
                                entryPrice,
                                size,
                                costBasis,
                                entryFee,
                                entryBar: i,
                                entryTime: candle.timestamp,
                                entryATR: currentATR,
                                stopPrice,
                                targetPrice,
                                highestPrice: candle.high,
                                trailingActivated: false,
                                signalConviction: signal.conviction
                            };
                        } else {
                            const entryPrice = candle.close * (1 - this.slippage);
                            const size = allocatable / entryPrice;
                            const entryFee = allocatable * this.feeRate;

                            const stopPrice = Math.min(
                                Math.max(signal.swing2.price + (atrStopMultiplier * currentATR), entryPrice * 1.01),
                                entryPrice * 1.025
                            );
                            const targetPrice = entryPrice - (atrTargetMultiplier * currentATR);

                            cash -= allocatable;
                            position = {
                                side: 'short',
                                entryPrice,
                                size,
                                marginAllocated: allocatable,
                                notionalProceeds: allocatable,
                                entryFee,
                                entryBar: i,
                                entryTime: candle.timestamp,
                                entryATR: currentATR,
                                stopPrice,
                                targetPrice,
                                lowestPrice: candle.low,
                                trailingActivated: false,
                                signalConviction: signal.conviction
                            };
                        }
                    }
                }
            }

            let openEquity = 0;
            if (position) {
                if (position.side === 'short') {
                    openEquity = position.marginAllocated + (position.notionalProceeds - (position.size * candle.close) - position.entryFee);
                } else {
                    openEquity = position.size * candle.close;
                }
            }
            const currentEquity = cash + openEquity;
            equityCurve.push({
                bar: i,
                timestamp: candle.timestamp,
                equity: Number(currentEquity.toFixed(2))
            });
        }

        if (position) {
            const finalCandle = candles[candles.length - 1];
            if (position.side === 'short') {
                const exitPrice = finalCandle.close * (1 + this.slippage);
                const coverValue = position.size * exitPrice;
                const exitFee = coverValue * this.feeRate;
                const pnl = position.notionalProceeds - coverValue - exitFee - position.entryFee;
                const pnlPercent = (pnl / position.marginAllocated) * 100;
                cash += position.marginAllocated + pnl;

                trades.push({
                    strategy: 'rsi_divergence',
                    side: 'short',
                    entryIndex: position.entryBar,
                    entryTime: position.entryTime,
                    entryPrice: position.entryPrice,
                    exitIndex: candles.length - 1,
                    exitTime: finalCandle.timestamp,
                    exitPrice: exitPrice,
                    size: position.size,
                    pnl: Number(pnl.toFixed(2)),
                    pnlPercent: Number(pnlPercent.toFixed(2)),
                    fee: Number((position.entryFee + exitFee).toFixed(2)),
                    exitReason: 'backtest_end',
                    holdingBars: candles.length - 1 - position.entryBar
                });
            } else {
                const exitPrice = finalCandle.close * (1 - this.slippage);
                const grossValue = position.size * exitPrice;
                const fee = grossValue * this.feeRate;
                const netProceeds = grossValue - fee;
                const pnl = netProceeds - position.costBasis;
                const pnlPercent = (pnl / position.costBasis) * 100;
                cash += netProceeds;

                trades.push({
                    strategy: 'rsi_divergence',
                    side: 'long',
                    entryIndex: position.entryBar,
                    entryTime: position.entryTime,
                    entryPrice: position.entryPrice,
                    exitIndex: candles.length - 1,
                    exitTime: finalCandle.timestamp,
                    exitPrice: exitPrice,
                    size: position.size,
                    pnl: Number(pnl.toFixed(2)),
                    pnlPercent: Number(pnlPercent.toFixed(2)),
                    fee: Number((position.entryFee + fee).toFixed(2)),
                    exitReason: 'backtest_end',
                    holdingBars: candles.length - 1 - position.entryBar
                });
            }
        }

        return this._computeMetrics('rsi_divergence', trades, equityCurve);
    }

    /**
     * Calculates comprehensive performance metrics.
     */
    _computeMetrics(strategy, trades, equityCurve) {
        const totalTrades = trades.length;
        const winningTrades = trades.filter(t => t.pnl > 0);
        const losingTrades = trades.filter(t => t.pnl <= 0);

        const winRate = totalTrades > 0 ? (winningTrades.length / totalTrades) * 100 : 0;

        let grossProfit = 0;
        let grossLoss = 0;
        let totalFees = 0;

        for (const t of trades) {
            if (t.pnl > 0) grossProfit += t.pnl;
            else grossLoss += Math.abs(t.pnl);
            totalFees += t.fee || 0;
        }

        const netProfit = grossProfit - grossLoss;
        const netReturnPct = (netProfit / this.initialCapital) * 100;
        const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : 0);

        // Maximum Drawdown computation
        let peakEquity = this.initialCapital;
        let maxDrawdown = 0;
        let maxDrawdownPct = 0;

        for (const point of equityCurve) {
            if (point.equity > peakEquity) {
                peakEquity = point.equity;
            }
            const dd = peakEquity - point.equity;
            const ddPct = peakEquity > 0 ? (dd / peakEquity) * 100 : 0;
            if (dd > maxDrawdown) maxDrawdown = dd;
            if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
        }

        const avgWin = winningTrades.length > 0 ? grossProfit / winningTrades.length : 0;
        const avgLoss = losingTrades.length > 0 ? grossLoss / losingTrades.length : 0;
        const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : (avgWin > 0 ? Infinity : 0);
        const avgHoldingBars = totalTrades > 0 ? trades.reduce((sum, t) => sum + t.holdingBars, 0) / totalTrades : 0;

        return {
            strategy,
            initialCapital: this.initialCapital,
            finalEquity: Number((this.initialCapital + netProfit).toFixed(2)),
            netProfit: Number(netProfit.toFixed(2)),
            netReturnPct: Number(netReturnPct.toFixed(2)),
            totalTrades,
            winningTrades: winningTrades.length,
            losingTrades: losingTrades.length,
            winRatePct: Number(winRate.toFixed(2)),
            profitFactor: Number(isFinite(profitFactor) ? profitFactor.toFixed(2) : 999),
            maxDrawdown: Number(maxDrawdown.toFixed(2)),
            maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
            grossProfit: Number(grossProfit.toFixed(2)),
            grossLoss: Number(grossLoss.toFixed(2)),
            totalFees: Number(totalFees.toFixed(2)),
            avgWin: Number(avgWin.toFixed(2)),
            avgLoss: Number(avgLoss.toFixed(2)),
            payoffRatio: Number(isFinite(payoffRatio) ? payoffRatio.toFixed(2) : 999),
            avgHoldingBars: Number(avgHoldingBars.toFixed(1)),
            trades,
            equityCurve
        };
    }
}
