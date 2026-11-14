/**
 * start_trading_sentinel.mjs
 * 
 * Launcher script for the 24/7 ClusterTradingSentinel on Machine B.
 * Continuously polls public OKX candles, monitors for Multi-Peak RSI Divergence,
 * and streams paper signals to SOMA Core (192.168.1.254:3001).
 * 
 * Usage:
 *   node scripts/start_trading_sentinel.mjs
 *   node scripts/start_trading_sentinel.mjs --once
 */

import { existsSync, readFileSync } from 'fs';
import { ClusterTradingSentinel } from '../core/quant/ClusterTradingSentinel.js';

if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*$/);
        if (match && process.env[match[1]] === undefined) {
            process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
        }
    }
}

const isDryRun = process.argv.includes('--dry-run');
const isOnce = process.argv.includes('--once') || isDryRun;
const pollIntervalMs = 60000; // 60 seconds

console.log('='.repeat(70));
console.log('  MAX CLUSTER QUANT SENTINEL (MACHINE B -> MACHINE A BRIDGE)');
console.log('  Role: 24/7 Multi-Peak RSI Divergence & ATR Risk Guard');
console.log('  Target SOMA Host: http://192.168.1.254:3001');
console.log(`  Mode: ${isDryRun ? 'DRY-RUN PROBE (No Network Dispatch)' : '100% Paper Simulated'} | Zero API Keys`);
console.log('='.repeat(70));

const sentinel = new ClusterTradingSentinel({
    somaCoreUrl: process.env.SOMA_CORE_URL || process.env.SOMA_URL || 'http://192.168.1.254:3001',
    apiKey: process.env.MAX_PRIME_API_KEY || process.env.SOMA_API_KEY || '',
    pollIntervalMs,
    cooldownMs: 3600000, // 1 hour per pair
    dryRun: isDryRun,
    monitoredPairs: [
        { okxInstId: 'BTC-USDT-SWAP', somaSymbol: 'BTC-USD', timeframe: '1H', quantity: 0.003 },
        { okxInstId: 'ETH-USDT-SWAP', somaSymbol: 'ETH-USD', timeframe: '1H', quantity: 0.1 },
        { okxInstId: 'SOL-USDT-SWAP', somaSymbol: 'SOL-USD', timeframe: '1H', quantity: 1.0 }
    ]
});

sentinel.on('signal', (sig) => {
    console.log(`\n🚨 [DIVERGENCE DETECTED] ${sig.metadata.signalType.toUpperCase()} on ${sig.symbol}`);
    console.log(`   Action: ${sig.side.toUpperCase()} ${sig.quantity} @ $${sig.metadata.price}`);
    console.log(`   RSI: ${sig.metadata.rsi} | Conviction: ${(sig.confidence * 100).toFixed(1)}%`);
    console.log(`   Dynamic SL: $${sig.metadata.stopLoss} | Dynamic TP: $${sig.metadata.takeProfit}`);
});

sentinel.on('signal_ack', (ack) => {
    console.log(`\n🎉 [SOMA EXECUTION CONFIRMED] Order ID: ${ack.orderId} | Decision: ${ack.decision}`);
    console.log(`   Fill Price: $${ack.fillPrice} | Fee: $${ack.fee} | Notional: $${ack.notionalValue}`);
});

if (isOnce) {
    console.log(isDryRun ? '[Sentinel] Running dry-run verification probe...' : '[Sentinel] Running single evaluation pass...');
    sentinel.pollCycle()
        .then(() => {
            const status = sentinel.getStatus();
            console.log('\n[Indicator Snapshot]:');
            for (const [pair, data] of Object.entries(status.indicators)) {
                console.log(`  ${pair} (${data.symbol}): Price $${data.price} | RSI: ${data.rsi} | %B: ${data.percentB} | ATR: $${data.atr}`);
            }
            console.log(`\nPoll complete. Signals detected: ${sentinel.stats.signalsDetected}`);
            process.exit(0);
        })
        .catch(err => {
            console.error('[Sentinel Error]', err);
            sentinel.stop();
            process.exit(1);
        });
} else {
    sentinel.start();

    // Pretty status reporting every 5 minutes
    const heartbeatTimer = setInterval(() => {
        const s = sentinel.getStatus();
        console.log(`[Sentinel Heartbeat] Uptime Polls: ${s.stats.totalPolls} | Signals: ${s.stats.signalsDetected} | Dispatched: ${s.stats.signalsDispatched}`);
    }, 300000);

    const shutdown = () => {
        console.log('\n[Sentinel] Received shutdown signal. Stopping...');
        clearInterval(heartbeatTimer);
        sentinel.stop();
        process.exit(0);
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}
