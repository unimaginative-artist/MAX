/**
 * backtest_rsi_divergence.mjs
 * 
 * Quantitative backtest runner comparing:
 * 1. Static RSI (30/70)
 * 2. Boozy Bee (RSI + BB %B with loss streak tightening)
 * 3. Multi-Peak RSI Divergence + Dynamic ATR Trailing Stops
 * 
 * Pulls live public OHLCV candles from OKX REST API (zero keys required)
 * for ETH-USDT-SWAP and SOL-USDT-SWAP.
 */

import fs from 'node:fs';
import path from 'node:path';
import { BacktestEngine } from '../core/quant/BacktestEngine.js';

const OKX_BASE_URL = 'https://www.okx.com';

/**
 * Fetches historical candles from OKX public endpoint with pagination.
 * OKX returns newest candles first; we reverse to chronological order.
 * 
 * @param {string} instId e.g. 'ETH-USDT-SWAP', 'SOL-USDT-SWAP'
 * @param {string} bar e.g. '1H', '15m'
 * @param {number} targetCount e.g. 500
 */
async function fetchOKXCandles(instId, bar = '1H', targetCount = 500) {
    const candles = [];
    let after = null;

    console.log(`[OKX Public Feed] Ingesting historical ${bar} candles for ${instId}...`);

    while (candles.length < targetCount) {
        let url = `${OKX_BASE_URL}/api/v5/market/candles?instId=${instId}&bar=${bar}&limit=100`;
        if (after) {
            url += `&after=${after}`;
        }

        try {
            const res = await fetch(url, {
                headers: { 'Accept': 'application/json' },
                signal: AbortSignal.timeout(10000)
            });

            if (!res.ok) {
                console.warn(`[OKX Feed] HTTP ${res.status} received: ${res.statusText}`);
                break;
            }

            const data = await res.json();
            if (data.code !== '0' || !Array.isArray(data.data) || data.data.length === 0) {
                console.warn(`[OKX Feed] No more candles returned (code: ${data.code}, msg: ${data.msg})`);
                break;
            }

            for (const row of data.data) {
                // OKX format: [ts, open, high, low, close, vol, volCcy, volCcyQuote, confirm]
                candles.push({
                    timestamp: Number(row[0]),
                    open: Number(row[1]),
                    high: Number(row[2]),
                    low: Number(row[3]),
                    close: Number(row[4]),
                    volume: Number(row[5])
                });
            }

            // 'after' parameter in OKX points to the oldest candle timestamp in the batch
            after = data.data[data.data.length - 1][0];

            if (candles.length >= targetCount) break;

            // Polite delay to prevent rate limits
            await new Promise(r => setTimeout(r, 120));
        } catch (err) {
            console.error(`[OKX Feed] Network error during candle fetch: ${err.message}`);
            break;
        }
    }

    // Reverse to chronological order (oldest -> newest)
    candles.reverse();
    console.log(`[OKX Public Feed] Successfully loaded ${candles.length} continuous candles for ${instId}`);
    return candles;
}

/**
 * Formats results into an aligned terminal table.
 */
function formatComparisonTable(results) {
    const headers = [
        'Strategy',
        'Trades',
        'Win Rate',
        'Profit Factor',
        'Net Return %',
        'Net Profit $',
        'Max DD %',
        'Payoff Ratio'
    ];

    const rows = results.map(r => [
        r.strategy.padEnd(16),
        String(r.totalTrades).padStart(7),
        `${r.winRatePct}%`.padStart(9),
        String(r.profitFactor).padStart(13),
        `${r.netReturnPct >= 0 ? '+' : ''}${r.netReturnPct}%`.padStart(13),
        `$${r.netProfit}`.padStart(13),
        `-${r.maxDrawdownPct}%`.padStart(9),
        String(r.payoffRatio).padStart(12)
    ]);

    const colWidths = headers.map((h, i) => Math.max(h.length, ...rows.map(row => row[i].trim().length)));

    const separator = '+' + colWidths.map(w => '-'.repeat(w + 2)).join('+') + '+';
    const headerRow = '| ' + headers.map((h, i) => h.padEnd(colWidths[i])).join(' | ') + ' |';

    const formattedRows = rows.map(r => {
        return '| ' + r.map((cell, i) => cell.trim().padEnd(colWidths[i])).join(' | ') + ' |';
    });

    return [separator, headerRow, separator, ...formattedRows, separator].join('\n');
}

async function main() {
    console.log('='.repeat(78));
    console.log('  MAX CLUSTER QUANTITATIVE BACKTESTER: MULTI-STRATEGY BENCHMARK');
    console.log('  Zero API Keys | Real OKX Historical Swaps | 100% Paper Simulated');
    console.log('='.repeat(78));

    const engine = new BacktestEngine({
        initialCapital: 10000,
        feeRate: 0.0005, // 0.05% taker fee
        slippage: 0.0002, // 0.02% slippage
        positionSizeRatio: 0.25 // 25% risk capital per trade
    });

    const targetPairs = [
        { symbol: 'ETH-USDT-SWAP', name: 'Ethereum (Boozy Bee Benchmark)' },
        { symbol: 'SOL-USDT-SWAP', name: 'Solana (High-Beta Momentum)' }
    ];

    const allReports = {};

    for (const pair of targetPairs) {
        console.log(`\n>>> ANALYZING ASSET: ${pair.name} [${pair.symbol}]`);
        const candles = await fetchOKXCandles(pair.symbol, '1H', 500);

        if (candles.length < 50) {
            console.error(`[Error] Insufficient historical candles obtained for ${pair.symbol}. Skipping.`);
            continue;
        }

        const dateStart = new Date(candles[0].timestamp).toISOString().split('T')[0];
        const dateEnd = new Date(candles[candles.length - 1].timestamp).toISOString().split('T')[0];
        console.log(`[Historical Period] ${dateStart} to ${dateEnd} (${candles.length} 1-Hour Bars)`);

        // Run Strategy 1: Static RSI
        const resStatic = engine.run('static_rsi', candles, {
            period: 14,
            oversold: 30,
            overbought: 70
        });

        // Run Strategy 2: Boozy Bee
        const resBoozy = engine.run('boozy_bee', candles, {
            period: 14,
            bbPeriod: 20
        });

        // Run Strategy 3: Multi-Peak RSI Divergence
        const resDiv = engine.run('rsi_divergence', candles, {
            period: 14,
            atrPeriod: 14,
            atrStopMultiplier: 1.5,
            atrTargetMultiplier: 2.5,
            oversoldThreshold: 42
        });

        const comparison = [resStatic, resBoozy, resDiv];
        console.log('\n' + formatComparisonTable(comparison));

        allReports[pair.symbol] = {
            symbol: pair.symbol,
            period: { start: dateStart, end: dateEnd, totalBars: candles.length },
            benchmark: comparison
        };
    }

    // Persist full backtest results to disk
    const outPath = path.resolve(process.cwd(), 'data/quant/backtest_results.json');
    fs.writeFileSync(outPath, JSON.stringify(allReports, null, 2), 'utf-8');
    console.log(`\n[Persistence] Detailed trade logs & equity curves saved to: ${outPath}`);
    console.log('='.repeat(78));
}

main().catch(err => {
    console.error('[Fatal Backtest Error]', err);
    process.exit(1);
});
