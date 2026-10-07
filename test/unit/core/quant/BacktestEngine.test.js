import { BacktestEngine } from '../../../../core/quant/BacktestEngine.js';

describe('BacktestEngine Quantitative Simulator', () => {
    let engine;

    beforeEach(() => {
        engine = new BacktestEngine({
            initialCapital: 10000,
            feeRate: 0.0005,
            slippage: 0.0002,
            positionSizeRatio: 0.20
        });
    });

    it('rejects candle sets with fewer than 50 bars', () => {
        const shortCandles = Array.from({ length: 30 }, (_, i) => ({
            timestamp: 1700000000000 + i * 3600000,
            open: 100, high: 105, low: 95, close: 100
        }));

        expect(() => engine.run('static_rsi', shortCandles)).toThrow('Insufficient candles');
    });

    it('simulates Static RSI strategy and computes valid performance metrics', () => {
        // Build 100 candles with oscillating prices
        const candles = [];
        for (let i = 0; i < 100; i++) {
            // Sine wave price creating oversold dips and overbought peaks
            const basePrice = 2000 + Math.sin(i / 5) * 200;
            candles.push({
                timestamp: 1700000000000 + i * 3600000,
                open: basePrice,
                high: basePrice + 20,
                low: basePrice - 20,
                close: basePrice
            });
        }

        const result = engine.run('static_rsi', candles, {
            oversold: 35,
            overbought: 65
        });

        expect(result.strategy).toBe('static_rsi');
        expect(result.initialCapital).toBe(10000);
        expect(typeof result.finalEquity).toBe('number');
        expect(typeof result.totalTrades).toBe('number');
        expect(typeof result.winRatePct).toBe('number');
        expect(typeof result.profitFactor).toBe('number');
        expect(result.equityCurve.length).toBeGreaterThan(0);
    });

    it('simulates Boozy Bee with BB %B and loss streak modulation', () => {
        const candles = [];
        for (let i = 0; i < 120; i++) {
            const price = 3000 + (Math.sin(i / 4) * 300);
            candles.push({
                timestamp: 1700000000000 + i * 3600000,
                open: price,
                high: price + 30,
                low: price - 30,
                close: price
            });
        }

        const result = engine.run('boozy_bee', candles);

        expect(result.strategy).toBe('boozy_bee');
        expect(result.totalTrades).toBeGreaterThanOrEqual(1);
        expect(result.winningTrades + result.losingTrades).toBe(result.totalTrades);
        expect(result.maxDrawdownPct).toBeGreaterThanOrEqual(0);
    });

    it('simulates RSI Divergence strategy with dynamic ATR trailing stops', () => {
        // Build 120 candles with intentional bullish divergence swing
        const candles = [];
        for (let i = 0; i < 120; i++) {
            let price = 2500 + Math.cos(i / 6) * 150;

            // Induce a lower low at bar 40 (price 2200) and bar 60 (price 2100)
            if (i >= 38 && i <= 42) price = 2200 - (i === 40 ? 50 : 0);
            if (i >= 58 && i <= 62) price = 2100 - (i === 60 ? 50 : 0);

            candles.push({
                timestamp: 1700000000000 + i * 3600000,
                open: price,
                high: price + 25,
                low: price - 25,
                close: price
            });
        }

        const result = engine.run('rsi_divergence', candles, {
            oversoldThreshold: 45
        });

        expect(result.strategy).toBe('rsi_divergence');
        expect(result.equityCurve.length).toBeGreaterThan(0);
        expect(result.initialCapital).toBe(10000);
    });
});
