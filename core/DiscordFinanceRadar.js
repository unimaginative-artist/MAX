// ═══════════════════════════════════════════════════════════════════════════
// DiscordFinanceRadar.js — SOMA Finance & Crypto Alert Dispatcher
// Formats and routes market opportunities from SOMA into Discord channels.
// ═══════════════════════════════════════════════════════════════════════════

import { DiscordUIFactory } from './DiscordUIFactory.js';

export class DiscordFinanceRadar {
    constructor(max = null) {
        this.max = max;
        this.signalsHistory = [];
    }

    /**
     * Dispatch a market opportunity or SOMA execution receipt into a Discord channel.
     */
    async dispatchSignal(signal = {}, discordClient = null) {
        const normalized = {
            symbol:     signal.symbol || 'ASSET',
            action:     signal.action || signal.side || signal.decision || 'SIGNAL',
            price:      signal.fillPrice || signal.price || signal.metadata?.price || '0.00',
            confidence: signal.confidence != null
                ? (signal.confidence <= 1 ? Math.round(signal.confidence * 100) : signal.confidence)
                : 85,
            strategy:   signal.strategy || signal.metadata?.strategy || 'RSI Divergence',
            indicator:  signal.signalType || signal.metadata?.signalType || 'Multi-Factor Confluence',
            reason:     signal.orderId
                ? `Paper fill confirmed (${signal.orderId}) — Fee: $${signal.fee || 0}`
                : (signal.reason || 'High-conviction setup detected by Machine B Sentinel.')
        };

        const embed = DiscordUIFactory.createFinanceSignalEmbed(normalized);

        this.signalsHistory.push({
            id: 'sig_' + Date.now(),
            timestamp: new Date().toISOString(),
            ...normalized
        });
        if (this.signalsHistory.length > 50) this.signalsHistory.shift();

        // Priority 1: explicit/attached Discord.js client cache lookup (#finance/#market/#signals/#trading)
        const client = discordClient || this.max?.tools?.get?.('discord')?.getClient?.();
        if (client?.channels?.cache) {
            try {
                const channel = client.channels.cache.find(c => /finance|market|signals|trading/i.test(c.name || ''))
                    || client.channels.cache.first();
                if (channel && typeof channel.send === 'function') {
                    await channel.send({ embeds: [embed] });
                    console.log(`[FinanceRadar] 📈 Dispatched ${normalized.symbol} signal to #${channel.name}`);
                    return { dispatched: true, channel: channel.name, normalized, embed };
                }
            } catch (err) {
                console.warn('[FinanceRadar] Could not send signal via client:', err.message);
            }
        }

        // Priority 2: active DiscordTool singleton sendEmbed (operator channel)
        try {
            const { DiscordTool } = await import('../tools/DiscordTool.js');
            const targetChannel = signal.channelId
                || this.max?.notifier?._channelId
                || DiscordTool.primaryChannelId
                || 'general';
            if (DiscordTool.connected && typeof DiscordTool.sendEmbed === 'function') {
                const sent = await DiscordTool.sendEmbed(targetChannel, embed);
                if (sent?.success) {
                    console.log(`[FinanceRadar] 📈 Dispatched ${normalized.symbol} signal via DiscordTool`);
                    return { dispatched: true, channel: String(targetChannel), normalized, embed };
                }
            }
        } catch (err) {
            console.warn('[FinanceRadar] DiscordTool embed fallback warning:', err.message);
        }

        return { dispatched: false, normalized, embed };
    }
}
