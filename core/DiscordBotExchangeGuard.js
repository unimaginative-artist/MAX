// ═══════════════════════════════════════════════════════════════════════════
// DiscordBotExchangeGuard.js — Bounded bot-to-bot Discord conversation guard
// Allows MAX to converse with SOMA in Discord while strictly preventing
// infinite ping-pong loops via a per-channel reply cap (default: 10 replies)
// that resets whenever a human posts in the channel or the window expires.
// ═══════════════════════════════════════════════════════════════════════════

export const DEFAULT_MAX_BOT_REPLIES = 10;
export const DEFAULT_BOT_WINDOW_MS = 30 * 60 * 1000; // 30 minutes

export class DiscordBotExchangeGuard {
    constructor({
        maxReplies = Number(process.env.DISCORD_MAX_BOT_REPLIES) || DEFAULT_MAX_BOT_REPLIES,
        windowMs = DEFAULT_BOT_WINDOW_MS,
        allowedBotIds = null,
        nowFn = () => Date.now()
    } = {}) {
        this.maxReplies = Math.max(1, Math.min(50, Number(maxReplies) || DEFAULT_MAX_BOT_REPLIES));
        this.windowMs = Math.max(1000, Number(windowMs) || DEFAULT_BOT_WINDOW_MS);
        this.nowFn = nowFn;
        this._explicitIds = new Set(
            (allowedBotIds ?? String(process.env.SOMA_DISCORD_BOT_ID || '').split(','))
                .map(s => String(s || '').trim())
                .filter(Boolean)
        );
        this._channels = new Map(); // channelId -> { count, windowStart, lastReplyAt }
    }

    isAllowedPeerBot({ authorId = '', authorUsername = '' } = {}) {
        const id = String(authorId || '').trim();
        if (id && this._explicitIds.has(id)) return true;
        // If explicit IDs are configured, require exact ID match
        if (this._explicitIds.size > 0) return false;
        // Otherwise allow only a bot whose username clearly identifies SOMA
        return /\bsoma\b/i.test(String(authorUsername || ''));
    }

    recordHumanTurn(channelId) {
        if (!channelId) return;
        this._channels.delete(String(channelId));
    }

    getChannelState(channelId) {
        const key = String(channelId || '');
        const state = this._channels.get(key);
        if (!state) return { count: 0, remaining: this.maxReplies };
        if (this.nowFn() - state.windowStart > this.windowMs) {
            this._channels.delete(key);
            return { count: 0, remaining: this.maxReplies };
        }
        return {
            count: state.count,
            remaining: Math.max(0, this.maxReplies - state.count),
            lastReplyAt: state.lastReplyAt
        };
    }

    /**
     * Evaluate whether MAX may reply to an inbound bot message in `channelId`.
     * Atomically reserves a turn slot when allowed.
     */
    evaluateBotMessage({ channelId, authorId, authorUsername, mentionedSelf = false, repliedToSelf = false } = {}) {
        if (!this.isAllowedPeerBot({ authorId, authorUsername })) {
            return { allowed: false, reason: 'unrecognized_bot', turnNumber: 0, maxReplies: this.maxReplies, isFinalTurn: false };
        }
        if (!mentionedSelf && !repliedToSelf) {
            return { allowed: false, reason: 'not_addressed_to_max', turnNumber: 0, maxReplies: this.maxReplies, isFinalTurn: false };
        }

        const key = String(channelId || 'default');
        const now = this.nowFn();
        let state = this._channels.get(key);
        if (!state || (now - state.windowStart > this.windowMs)) {
            state = { count: 0, windowStart: now, lastReplyAt: 0 };
        }

        if (state.count >= this.maxReplies) {
            return {
                allowed: false,
                reason: 'bot_reply_limit_reached',
                turnNumber: state.count,
                maxReplies: this.maxReplies,
                isFinalTurn: false
            };
        }

        state.count += 1;
        state.lastReplyAt = now;
        this._channels.set(key, state);

        return {
            allowed: true,
            reason: 'peer_bot_allowed',
            turnNumber: state.count,
            maxReplies: this.maxReplies,
            isFinalTurn: state.count >= this.maxReplies
        };
    }
}
