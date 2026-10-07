import {
    calculateSMA,
    calculateEMA,
    calculateRSI,
    calculateBollingerBands,
    calculateATR,
    findPivots,
    detectRSIDivergence
} from '../../../../core/quant/TechnicalIndicators.js';

describe('TechnicalIndicators Quantitative Math Engine', () => {
    describe('calculateSMA', () => {
        it('handles empty or invalid inputs', () => {
            expect(calculateSMA([], 5)).toEqual([]);
            expect(calculateSMA([10, 20], 0)).toEqual([]);
        });

        it('computes correct simple moving average with null padding', () => {
            const data = [10, 20, 30, 40, 50];
            const sma = calculateSMA(data, 3);
            expect(sma).toEqual([null, null, 20, 30, 40]);
        });
    });

    describe('calculateEMA', () => {
        it('computes exponential moving average properly', () => {
            const data = [2, 4, 6, 8, 12, 14, 16, 18, 20];
            const ema = calculateEMA(data, 3);
            expect(ema[0]).toBeNull();
            expect(ema[1]).toBeNull();
            expect(ema[2]).toBe(4); // Initial SMA of [2, 4, 6] = 4
            // k = 2 / (3 + 1) = 0.5
            // Next: 8 * 0.5 + 4 * 0.5 = 6
            expect(ema[3]).toBe(6);
            // Next: 12 * 0.5 + 6 * 0.5 = 9
            expect(ema[4]).toBe(9);
        });
    });

    describe('calculateRSI (Wilder Smoothing)', () => {
        it('returns nulls for indices less than period', () => {
            const closes = [44, 44.25, 44.5, 43.75, 44.5, 44.25, 44.5, 44.25, 44.75, 45, 45.25, 45.5, 46, 45.75, 46.25];
            const rsi = calculateRSI(closes, 14);
            expect(rsi.length).toBe(15);
            expect(rsi[0]).toBeNull();
            expect(rsi[13]).toBeNull();
            expect(typeof rsi[14]).toBe('number');
            expect(rsi[14]).toBeGreaterThan(0);
            expect(rsi[14]).toBeLessThan(100);
        });

        it('returns 100 for continuous monotonic gains', () => {
            const closes = Array.from({ length: 25 }, (_, i) => 100 + i * 5);
            const rsi = calculateRSI(closes, 14);
            expect(rsi[14]).toBe(100);
            expect(rsi[20]).toBe(100);
        });

        it('returns 0 for continuous monotonic drops', () => {
            const closes = Array.from({ length: 25 }, (_, i) => 200 - i * 5);
            const rsi = calculateRSI(closes, 14);
            expect(rsi[14]).toBe(0);
            expect(rsi[20]).toBe(0);
        });
    });

    describe('calculateBollingerBands', () => {
        it('calculates middle, upper, lower, percentB, and bandwidth', () => {
            const closes = Array.from({ length: 25 }, () => 100);
            const bb = calculateBollingerBands(closes, 20, 2);
            expect(bb.middle.length).toBe(25);
            expect(bb.middle[19]).toBe(100);
            // Zero variance => stdDev = 0 => upper = 100, lower = 100
            expect(bb.upper[19]).toBe(100);
            expect(bb.lower[19]).toBe(100);
            expect(bb.percentB[19]).toBe(0.5);
            expect(bb.bandwidth[19]).toBe(0);
        });

        it('properly measures %B when price touches upper/lower bands', () => {
            // Fluctuating values around 100
            const closes = [
                95, 105, 95, 105, 95, 105, 95, 105, 95, 105,
                95, 105, 95, 105, 95, 105, 95, 105, 95, 115
            ];
            const bb = calculateBollingerBands(closes, 20, 2);
            expect(bb.middle[19]).toBeGreaterThan(95);
            expect(bb.upper[19]).toBeGreaterThan(bb.middle[19]);
            expect(bb.lower[19]).toBeLessThan(bb.middle[19]);
            expect(bb.percentB[19]).toBeGreaterThan(0.9); // 115 is near the top
        });
    });

    describe('calculateATR (Average True Range)', () => {
        it('handles single bar and empty inputs', () => {
            expect(calculateATR([])).toEqual([]);
            expect(calculateATR([{ high: 10, low: 5, close: 8 }], 14)).toEqual([null]);
        });

        it('correctly calculates ATR with Wilder smoothing', () => {
            const candles = Array.from({ length: 20 }, (_, i) => ({
                high: 105,
                low: 95,
                close: 100
            }));
            const atr = calculateATR(candles, 14);
            expect(atr[13]).toBe(10); // High - Low = 10 for all bars
            expect(atr[19]).toBe(10);
        });
    });

    describe('findPivots (Zero-Lookahead Swing Points)', () => {
        it('identifies swing highs and lows and marks confirmation at index + rightBars', () => {
            // V-bottom at index 4 (value 80), left=2, right=2
            // [100, 95, 90, 85, 80, 85, 90, 95, 100]
            const values = [100, 95, 90, 85, 80, 85, 90, 95, 100];
            const pivots = findPivots(values, 2, 2);

            expect(pivots.lows.length).toBe(1);
            expect(pivots.lows[0].index).toBe(4);
            expect(pivots.lows[0].value).toBe(80);
            expect(pivots.lows[0].confirmedAt).toBe(6); // 4 + 2 = 6
        });
    });

    describe('detectRSIDivergence', () => {
        it('detects Regular Bullish Divergence (Price Lower Low, RSI Higher Low)', () => {
            // Build 30 bars with two swing lows
            // Swing 1 at bar 10: Price Low = 2000, RSI = 28
            // Swing 2 at bar 20: Price Low = 1900 (Lower Low), RSI = 35 (Higher Low)
            const candles = [];
            const rsiValues = [];

            for (let i = 0; i < 30; i++) {
                let low = 2200;
                let rsi = 45;

                // First dip at index 10
                if (i === 8) { low = 2100; rsi = 36; }
                if (i === 9) { low = 2050; rsi = 32; }
                if (i === 10) { low = 2000; rsi = 28; } // Swing 1 Low
                if (i === 11) { low = 2060; rsi = 33; }
                if (i === 12) { low = 2120; rsi = 38; }

                // Second deeper dip in price at index 20, but higher RSI
                if (i === 18) { low = 2050; rsi = 40; }
                if (i === 19) { low = 1980; rsi = 37; }
                if (i === 20) { low = 1900; rsi = 35; } // Swing 2 Low (P2 < P1, R2 > R1)
                if (i === 21) { low = 1960; rsi = 38; }
                if (i === 22) { low = 2020; rsi = 42; }

                candles.push({
                    timestamp: 1700000000000 + i * 3600000,
                    open: low + 20,
                    high: low + 50,
                    low: low,
                    close: low + 30
                });
                rsiValues.push(rsi);
            }

            const divergences = detectRSIDivergence(candles, rsiValues, {
                leftBars: 2,
                rightBars: 2,
                minDistance: 4,
                maxDistance: 20,
                oversoldThreshold: 40,
                minRsiDelta: 2.0
            });

            expect(divergences.length).toBeGreaterThanOrEqual(1);
            const bullDiv = divergences.find(d => d.type === 'bullish_divergence');
            expect(bullDiv).toBeDefined();
            expect(bullDiv.swing1.price).toBe(2000);
            expect(bullDiv.swing2.price).toBe(1900);
            expect(bullDiv.priceDelta).toBe(-100); // Lower Low
            expect(bullDiv.rsiDelta).toBe(7); // 35 - 28 = +7 (Higher Low)
            expect(bullDiv.confirmedAt).toBe(22); // Confirmed at 20 + 2 = 22
            expect(bullDiv.conviction).toBeGreaterThanOrEqual(0.6);
        });

        it('detects Regular Bearish Divergence (Price Higher High, RSI Lower High)', () => {
            // Build 30 bars with two swing highs
            // Swing 1 at bar 10: Price High = 3000, RSI = 75
            // Swing 2 at bar 20: Price High = 3200 (Higher High), RSI = 66 (Lower High)
            const candles = [];
            const rsiValues = [];

            for (let i = 0; i < 30; i++) {
                let high = 2800;
                let rsi = 50;

                // First high at index 10
                if (i === 8) { high = 2900; rsi = 65; }
                if (i === 9) { high = 2950; rsi = 70; }
                if (i === 10) { high = 3000; rsi = 75; } // Swing 1 High
                if (i === 11) { high = 2940; rsi = 69; }
                if (i === 12) { high = 2880; rsi = 62; }

                // Second higher high in price at index 20, but lower RSI
                if (i === 18) { high = 3050; rsi = 60; }
                if (i === 19) { high = 3120; rsi = 63; }
                if (i === 20) { high = 3200; rsi = 66; } // Swing 2 High (P2 > P1, R2 < R1)
                if (i === 21) { high = 3140; rsi = 62; }
                if (i === 22) { high = 3080; rsi = 57; }

                candles.push({
                    timestamp: 1700000000000 + i * 3600000,
                    open: high - 30,
                    high: high,
                    low: high - 50,
                    close: high - 20
                });
                rsiValues.push(rsi);
            }

            const divergences = detectRSIDivergence(candles, rsiValues, {
                leftBars: 2,
                rightBars: 2,
                minDistance: 4,
                maxDistance: 20,
                overboughtThreshold: 60,
                minRsiDelta: 2.0
            });

            expect(divergences.length).toBeGreaterThanOrEqual(1);
            const bearDiv = divergences.find(d => d.type === 'bearish_divergence');
            expect(bearDiv).toBeDefined();
            expect(bearDiv.swing1.price).toBe(3000);
            expect(bearDiv.swing2.price).toBe(3200);
            expect(bearDiv.priceDelta).toBe(200); // Higher High
            expect(bearDiv.rsiDelta).toBe(-9); // 66 - 75 = -9 (Lower High)
            expect(bearDiv.confirmedAt).toBe(22); // Confirmed at 20 + 2 = 22
        });

        it('does not trigger false positive when price and RSI move in tandem', () => {
            // Price Lower Low and RSI Lower Low (normal trend continuation, not divergence)
            const candles = [];
            const rsiValues = [];

            for (let i = 0; i < 30; i++) {
                let low = 2200;
                let rsi = 50;

                if (i === 10) { low = 2000; rsi = 32; }
                if (i === 20) { low = 1900; rsi = 25; } // Price lower, RSI also lower!

                candles.push({
                    timestamp: 1700000000000 + i * 3600000,
                    open: low + 20,
                    high: low + 50,
                    low: low,
                    close: low + 30
                });
                rsiValues.push(rsi);
            }

            const divergences = detectRSIDivergence(candles, rsiValues, {
                leftBars: 2,
                rightBars: 2,
                oversoldThreshold: 40
            });

            const bullDiv = divergences.find(d => d.type === 'bullish_divergence');
            expect(bullDiv).toBeUndefined();
        });
    });
});
