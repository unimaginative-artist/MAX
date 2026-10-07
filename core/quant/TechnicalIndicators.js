/**
 * TechnicalIndicators.js
 * High-precision quantitative technical indicator library for SOMA & MAX cluster.
 * 
 * Includes:
 * - Simple Moving Average (SMA)
 * - Exponential Moving Average (EMA)
 * - Wilder's Smoothed Relative Strength Index (RSI)
 * - Bollinger Bands (%B and Bandwidth)
 * - Average True Range (ATR)
 * - Non-Lookahead Swing Point Detection
 * - Multi-Peak RSI Divergence Detection (Bullish & Bearish)
 */

/**
 * Calculates Simple Moving Average (SMA).
 * @param {number[]} values 
 * @param {number} period 
 * @returns {(number|null)[]}
 */
export function calculateSMA(values, period) {
    if (!values || values.length === 0 || period <= 0) return [];
    const results = new Array(values.length).fill(null);
    let sum = 0;

    for (let i = 0; i < values.length; i++) {
        sum += values[i];
        if (i >= period) {
            sum -= values[i - period];
        }
        if (i >= period - 1) {
            results[i] = sum / period;
        }
    }
    return results;
}

/**
 * Calculates Exponential Moving Average (EMA).
 * @param {number[]} values 
 * @param {number} period 
 * @returns {(number|null)[]}
 */
export function calculateEMA(values, period) {
    if (!values || values.length === 0 || period <= 0) return [];
    const results = new Array(values.length).fill(null);
    if (values.length < period) return results;

    const k = 2 / (period + 1);

    // Initial SMA
    let initialSum = 0;
    for (let i = 0; i < period; i++) {
        initialSum += values[i];
    }
    results[period - 1] = initialSum / period;

    for (let i = period; i < values.length; i++) {
        results[i] = (values[i] * k) + (results[i - 1] * (1 - k));
    }

    return results;
}

/**
 * Calculates Wilder's Smoothed RSI (standard 14-period RMA).
 * Matches TradingView, OKX, and Binance standard calculation.
 * 
 * @param {number[]} closes 
 * @param {number} period Default is 14
 * @returns {(number|null)[]}
 */
export function calculateRSI(closes, period = 14) {
    if (!closes || closes.length <= period) {
        return new Array(closes ? closes.length : 0).fill(null);
    }

    const results = new Array(closes.length).fill(null);
    const gains = [];
    const losses = [];

    for (let i = 1; i < closes.length; i++) {
        const diff = closes[i] - closes[i - 1];
        gains.push(diff > 0 ? diff : 0);
        losses.push(diff < 0 ? -diff : 0);
    }

    // First average gain and loss (SMA over first 'period' diffs)
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 0; i < period; i++) {
        avgGain += gains[i];
        avgLoss += losses[i];
    }
    avgGain /= period;
    avgLoss /= period;

    const computeRSI = (g, l) => {
        if (l === 0) return 100;
        if (g === 0) return 0;
        const rs = g / l;
        return 100 - (100 / (1 + rs));
    };

    results[period] = computeRSI(avgGain, avgLoss);

    // Wilder's smoothing for subsequent bars
    for (let i = period + 1; i < closes.length; i++) {
        const gain = gains[i - 1];
        const loss = losses[i - 1];

        avgGain = (avgGain * (period - 1) + gain) / period;
        avgLoss = (avgLoss * (period - 1) + loss) / period;

        results[i] = computeRSI(avgGain, avgLoss);
    }

    return results;
}

/**
 * Calculates Bollinger Bands (%B and Bandwidth).
 * 
 * @param {number[]} closes 
 * @param {number} period Default is 20
 * @param {number} multiplier Default is 2
 * @returns {{ middle: (number|null)[], upper: (number|null)[], lower: (number|null)[], percentB: (number|null)[], bandwidth: (number|null)[] }}
 */
export function calculateBollingerBands(closes, period = 20, multiplier = 2) {
    const len = closes ? closes.length : 0;
    const middle = new Array(len).fill(null);
    const upper = new Array(len).fill(null);
    const lower = new Array(len).fill(null);
    const percentB = new Array(len).fill(null);
    const bandwidth = new Array(len).fill(null);

    if (len < period) {
        return { middle, upper, lower, percentB, bandwidth };
    }

    const sma = calculateSMA(closes, period);

    for (let i = period - 1; i < len; i++) {
        const mean = sma[i];
        let varianceSum = 0;
        for (let j = i - period + 1; j <= i; j++) {
            varianceSum += Math.pow(closes[j] - mean, 2);
        }
        const stdDev = Math.sqrt(varianceSum / period);

        const up = mean + (stdDev * multiplier);
        const low = mean - (stdDev * multiplier);
        const bandwidthVal = mean !== 0 ? (up - low) / mean : 0;
        const pb = (up - low) !== 0 ? (closes[i] - low) / (up - low) : 0.5;

        middle[i] = mean;
        upper[i] = up;
        lower[i] = low;
        percentB[i] = pb;
        bandwidth[i] = bandwidthVal;
    }

    return { middle, upper, lower, percentB, bandwidth };
}

/**
 * Calculates Average True Range (ATR) with Wilder's smoothing.
 * 
 * @param {{ high: number, low: number, close: number }[]} candles 
 * @param {number} period Default is 14
 * @returns {(number|null)[]}
 */
export function calculateATR(candles, period = 14) {
    if (!candles || candles.length === 0) return [];
    const len = candles.length;
    const results = new Array(len).fill(null);
    if (len < period) return results;

    const trueRanges = [];
    trueRanges.push(candles[0].high - candles[0].low);

    for (let i = 1; i < len; i++) {
        const h = candles[i].high;
        const l = candles[i].low;
        const prevC = candles[i - 1].close;
        const tr = Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC));
        trueRanges.push(tr);
    }

    // First ATR is simple SMA of initial period TRs
    let sum = 0;
    for (let i = 0; i < period; i++) {
        sum += trueRanges[i];
    }
    let currentATR = sum / period;
    results[period - 1] = currentATR;

    // Wilder's smoothing for subsequent ATRs
    for (let i = period; i < len; i++) {
        currentATR = (currentATR * (period - 1) + trueRanges[i]) / period;
        results[i] = currentATR;
    }

    return results;
}

/**
 * Identifies local swing highs and swing lows without lookahead bias.
 * A swing point at index `i` is only confirmed once `rightBars` subsequent candles complete.
 * 
 * @param {number[]} values 
 * @param {number} leftBars Number of bars to the left that must be lower/higher
 * @param {number} rightBars Number of bars to the right that confirm the pivot
 * @returns {{ highs: { index: number, value: number, confirmedAt: number }[], lows: { index: number, value: number, confirmedAt: number }[] }}
 */
export function findPivots(values, leftBars = 2, rightBars = 2) {
    const highs = [];
    const lows = [];
    if (!values || values.length < leftBars + rightBars + 1) {
        return { highs, lows };
    }

    for (let i = leftBars; i < values.length - rightBars; i++) {
        const val = values[i];
        if (val === null || val === undefined || isNaN(val)) continue;

        let isHigh = true;
        let isLow = true;

        // Check left bars
        for (let l = 1; l <= leftBars; l++) {
            const leftVal = values[i - l];
            if (leftVal === null || leftVal === undefined) {
                isHigh = false;
                isLow = false;
                break;
            }
            if (leftVal >= val) isHigh = false;
            if (leftVal <= val) isLow = false;
        }

        // Check right bars
        if (isHigh || isLow) {
            for (let r = 1; r <= rightBars; r++) {
                const rightVal = values[i + r];
                if (rightVal === null || rightVal === undefined) {
                    isHigh = false;
                    isLow = false;
                    break;
                }
                if (rightVal > val) isHigh = false;
                if (rightVal < val) isLow = false;
            }
        }

        const confirmedAt = i + rightBars;

        if (isHigh) {
            highs.push({ index: i, value: val, confirmedAt });
        }
        if (isLow) {
            lows.push({ index: i, value: val, confirmedAt });
        }
    }

    return { highs, lows };
}

/**
 * Detects Multi-Peak RSI Divergence across candles.
 * Evaluates strictly at the confirmation bar (`index + rightBars`) to ensure ZERO lookahead bias.
 * 
 * @param {{ timestamp?: number, open: number, high: number, low: number, close: number }[]} candles
 * @param {(number|null)[]} rsiValues
 * @param {object} options
 * @param {number} [options.leftBars=3] Pivot left lookback
 * @param {number} [options.rightBars=2] Pivot right lookback
 * @param {number} [options.minDistance=4] Min bars between swing 1 and swing 2
 * @param {number} [options.maxDistance=35] Max bars between swing 1 and swing 2
 * @param {number} [options.oversoldThreshold=42] Bullish divergence RSI trigger zone
 * @param {number} [options.overboughtThreshold=58] Bearish divergence RSI trigger zone
 * @param {number} [options.minRsiDelta=1.5] Minimum RSI difference to count as meaningful divergence
 * @returns {Array<{ type: 'bullish_divergence'|'bearish_divergence', confirmedAt: number, barIndex: number, price: number, rsi: number, swing1: object, swing2: object, priceDelta: number, rsiDelta: number, conviction: number }>}
 */
export function detectRSIDivergence(candles, rsiValues, options = {}) {
    const {
        leftBars = 3,
        rightBars = 2,
        minDistance = 4,
        maxDistance = 35,
        oversoldThreshold = 42,
        overboughtThreshold = 58,
        minRsiDelta = 1.5
    } = options;

    if (!candles || !rsiValues || candles.length !== rsiValues.length) {
        return [];
    }

    const lows = candles.map(c => c.low);
    const highs = candles.map(c => c.high);

    const pricePivots = findPivots(lows, leftBars, rightBars);
    const priceHighPivots = findPivots(highs, leftBars, rightBars);

    const divergences = [];

    // Map confirmed low pivots by their confirmation bar index
    const confirmedLowsByBar = new Map();
    for (const lowPivot of pricePivots.lows) {
        if (!confirmedLowsByBar.has(lowPivot.confirmedAt)) {
            confirmedLowsByBar.set(lowPivot.confirmedAt, []);
        }
        confirmedLowsByBar.get(lowPivot.confirmedAt).push(lowPivot);
    }

    // Map confirmed high pivots by their confirmation bar index
    const confirmedHighsByBar = new Map();
    for (const highPivot of priceHighPivots.highs) {
        if (!confirmedHighsByBar.has(highPivot.confirmedAt)) {
            confirmedHighsByBar.set(highPivot.confirmedAt, []);
        }
        confirmedHighsByBar.get(highPivot.confirmedAt).push(highPivot);
    }

    // Iterate through bars to detect divergence upon pivot confirmation
    for (let bar = leftBars + rightBars + 1; bar < candles.length; bar++) {
        // --- 1. Check Bullish Divergence (Price Lower Low, RSI Higher Low) ---
        if (confirmedLowsByBar.has(bar)) {
            const currentPivots = confirmedLowsByBar.get(bar);
            for (const swing2 of currentPivots) {
                const s2Idx = swing2.index;
                const rsi2 = rsiValues[s2Idx];

                if (rsi2 === null || isNaN(rsi2)) continue;

                // Look for prior swing low within [minDistance, maxDistance]
                const priorLows = pricePivots.lows.filter(p => {
                    const distance = s2Idx - p.index;
                    return distance >= minDistance && distance <= maxDistance && p.confirmedAt <= bar;
                });

                for (const swing1 of priorLows) {
                    const s1Idx = swing1.index;
                    const rsi1 = rsiValues[s1Idx];

                    if (rsi1 === null || isNaN(rsi1)) continue;

                    const price1 = swing1.value;
                    const price2 = swing2.value;

                    // Condition: Price Lower Low (or equal within 0.1%), RSI Higher Low
                    const priceLower = price2 < price1;
                    const rsiHigher = (rsi2 - rsi1) >= minRsiDelta;
                    const inOversoldZone = rsi1 <= oversoldThreshold || rsi2 <= oversoldThreshold;

                    if (priceLower && rsiHigher && inOversoldZone) {
                        // Conviction score based on delta strength and oversold depth
                        const depthBonus = Math.max(0, (oversoldThreshold - Math.min(rsi1, rsi2)) / 10);
                        const slopeBonus = Math.min(1.0, (rsi2 - rsi1) / 10);
                        const conviction = Math.min(1.0, 0.6 + (0.2 * depthBonus) + (0.2 * slopeBonus));

                        divergences.push({
                            type: 'bullish_divergence',
                            confirmedAt: bar,
                            barIndex: bar,
                            timestamp: candles[bar].timestamp || null,
                            price: candles[bar].close,
                            rsi: rsiValues[bar],
                            swing1: {
                                index: s1Idx,
                                price: price1,
                                rsi: rsi1,
                                timestamp: candles[s1Idx].timestamp || null
                            },
                            swing2: {
                                index: s2Idx,
                                price: price2,
                                rsi: rsi2,
                                timestamp: candles[s2Idx].timestamp || null
                            },
                            priceDelta: price2 - price1,
                            rsiDelta: rsi2 - rsi1,
                            conviction: Number(conviction.toFixed(3))
                        });
                        break; // Trigger only the cleanest/most recent swing pair for this pivot
                    }
                }
            }
        }

        // --- 2. Check Bearish Divergence (Price Higher High, RSI Lower High) ---
        if (confirmedHighsByBar.has(bar)) {
            const currentHighs = confirmedHighsByBar.get(bar);
            for (const swing2 of currentHighs) {
                const s2Idx = swing2.index;
                const rsi2 = rsiValues[s2Idx];

                if (rsi2 === null || isNaN(rsi2)) continue;

                const priorHighs = priceHighPivots.highs.filter(p => {
                    const distance = s2Idx - p.index;
                    return distance >= minDistance && distance <= maxDistance && p.confirmedAt <= bar;
                });

                for (const swing1 of priorHighs) {
                    const s1Idx = swing1.index;
                    const rsi1 = rsiValues[s1Idx];

                    if (rsi1 === null || isNaN(rsi1)) continue;

                    const price1 = swing1.value;
                    const price2 = swing2.value;

                    // Condition: Price Higher High, RSI Lower High
                    const priceHigher = price2 > price1;
                    const rsiLower = (rsi1 - rsi2) >= minRsiDelta;
                    const inOverboughtZone = rsi1 >= overboughtThreshold || rsi2 >= overboughtThreshold;

                    if (priceHigher && rsiLower && inOverboughtZone) {
                        const depthBonus = Math.max(0, (Math.max(rsi1, rsi2) - overboughtThreshold) / 10);
                        const slopeBonus = Math.min(1.0, (rsi1 - rsi2) / 10);
                        const conviction = Math.min(1.0, 0.6 + (0.2 * depthBonus) + (0.2 * slopeBonus));

                        divergences.push({
                            type: 'bearish_divergence',
                            confirmedAt: bar,
                            barIndex: bar,
                            timestamp: candles[bar].timestamp || null,
                            price: candles[bar].close,
                            rsi: rsiValues[bar],
                            swing1: {
                                index: s1Idx,
                                price: price1,
                                rsi: rsi1,
                                timestamp: candles[s1Idx].timestamp || null
                            },
                            swing2: {
                                index: s2Idx,
                                price: price2,
                                rsi: rsi2,
                                timestamp: candles[s2Idx].timestamp || null
                            },
                            priceDelta: price2 - price1,
                            rsiDelta: rsi2 - rsi1,
                            conviction: Number(conviction.toFixed(3))
                        });
                        break;
                    }
                }
            }
        }
    }

    return divergences;
}
