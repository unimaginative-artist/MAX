// ═══════════════════════════════════════════════════════════════════════════
// DiscordTool.js — MAX's Discord integration
//
// Setup flow: user tells MAX their bot token in chat → MAX calls discord.setup
// → saves credentials → connects → sends hello in Discord automatically.
//
// Auto-respond: discord.monitor enables a channel → incoming messages trigger
// MAX's brain → reply sent back to Discord automatically.
// ═══════════════════════════════════════════════════════════════════════════

import { Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import fs   from 'fs';
import path from 'path';
import { DiscordUIFactory }        from '../core/DiscordUIFactory.js';
import { DiscordCodeEvaluator }    from '../core/DiscordCodeEvaluator.js';
import { DiscordDPOHarvester }     from '../core/DiscordDPOHarvester.js';
import { DiscordStandupScheduler } from '../core/DiscordStandupScheduler.js';
import { discordMessagePayload } from '../core/DiscordMessagePayload.js';
import { DiscordApprovalBridge } from '../core/DiscordApprovalBridge.js';
import { DiscordBotExchangeGuard } from '../core/DiscordBotExchangeGuard.js';
import { chunkDiscordMessage } from '../core/SomaHandoffFormatter.js';

const _dpoHarvester = new DiscordDPOHarvester();
const _botExchangeGuard = new DiscordBotExchangeGuard();
const CREDS_FILE = path.join(process.cwd(), '.max', 'integrations.json');

function loadCreds() {
    try {
        const creds = fs.existsSync(CREDS_FILE)
            ? JSON.parse(fs.readFileSync(CREDS_FILE, 'utf8'))
            : {};
        const envToken = process.env.DISCORD_BOT_TOKEN || process.env.DISCORD_TOKEN;
        if (envToken && !creds.discord?.token) {
            creds.discord = { ...(creds.discord || {}), token: envToken.trim().replace(/^Bot\s+/i, '') };
        }
        return creds;
    } catch { return {}; }
}

function saveCreds(update) {
    const dir = path.dirname(CREDS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const existing = loadCreds();
    fs.writeFileSync(CREDS_FILE, JSON.stringify({ ...existing, ...update }, null, 2));
}

// ── Singleton client ──────────────────────────────────────────────────────
let _client    = null;
let _connected = false;
let _connecting = null;
let _reconnectTimer = null;
let _lastError = null;
let _lastConnectedAt = null;
let _reconnectAttempts = 0;
let _maxInstance = null;
let _selfImprovementWired = false;
let _approvalBridge = null;
let _lastInboundAt = null;
let _lastReply = null;
const _processedMessageIds = new Set();

function markMessageProcessed(messageId) {
    if (!messageId) return;
    _processedMessageIds.add(messageId);
    if (_processedMessageIds.size > 500) {
        const oldest = _processedMessageIds.values().next().value;
        if (oldest) _processedMessageIds.delete(oldest);
    }
}

function formatMessageWithAttachments(rawContent, attachments = []) {
    const cleanText = String(rawContent || '').trim();
    if (!Array.isArray(attachments) || attachments.length === 0) return cleanText;
    const attachSummary = `[Attachments: ${attachments.map(a => `${a.name || 'file'} (${a.url})`).join(', ')}]`;
    return [cleanText, attachSummary].filter(Boolean).join('\n');
}

export async function catchUpPendingDMs(client = _client, { maxAgeMs = 4 * 60 * 60 * 1000, respond = DiscordTool.onRespond } = {}) {
    if (!client || typeof respond !== 'function') {
        return { checked: 0, replied: 0 };
    }
    let checked = 0;
    let replied = 0;
    try {
        const allowedUsers = allowedDmUserIds();
        for (const userId of allowedUsers) {
            const user = await client.users.fetch(userId).catch(() => null);
            if (!user) continue;
            const dmChannel = await user.createDM().catch(() => null);
            if (!dmChannel) continue;
            checked++;
            const recent = await dmChannel.messages.fetch({ limit: 5 }).catch(() => null);
            if (!recent || recent.size === 0) continue;
            const msgs = [...recent.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
            const lastMsg = msgs[msgs.length - 1];
            const attachments = [...(lastMsg.attachments?.values?.() || [])];
            const effectiveContent = formatMessageWithAttachments(lastMsg.content, attachments);
            if (lastMsg.author?.id === userId && effectiveContent && (Date.now() - lastMsg.createdTimestamp < maxAgeMs)) {
                if (_processedMessageIds.has(lastMsg.id)) continue;
                markMessageProcessed(lastMsg.id);
                console.log(`[Discord] Processing pending DM ${lastMsg.id}`);
                const payload = {
                    author: user.username,
                    authorId: user.id,
                    channel: 'DM',
                    channelId: dmChannel.id,
                    content: effectiveContent,
                    attachments: attachments.map(a => ({ name: a.name, url: a.url, contentType: a.contentType || null })),
                    messageId: lastMsg.id,
                    guildId: null,
                    isDirectMessage: true,
                    ts: lastMsg.createdTimestamp
                };
                replied++;
                setImmediate(() => deliverDiscordChatReply(lastMsg, payload, respond));
            }
        }
    } catch (dmErr) {
        console.warn('[Discord] Catch-up DM check failed:', dmErr.message);
    }
    return { checked, replied };
}

// Channels where MAX auto-reads and replies { channelId -> { guildName, channelName } }
const _monitored = new Map();

function allowedDmUserIds() {
    const list = loadCreds().discord?.allowedDmUserIds || [];
    return new Set(
        ['274247282096865282', ...list]
            .map(id => String(id).trim())
            .filter(id => /^\d{17,20}$/.test(id))
    );
}

export function isAuthorizedDiscordOperator(userId, creds = loadCreds()) {
    const isOwner = String(userId || '') === '274247282096865282';
    if (isOwner) return true;
    const allowed = new Set(
        (creds.discord?.allowedDmUserIds || [])
            .map(id => String(id).trim())
            .filter(id => /^\d{17,20}$/.test(id))
    );
    return allowed.has(String(userId || ''));
}

export async function getOperatorDmChannel(preferredUserId = null) {
    if (!_client) return null;
    const candidates = [];
    if (preferredUserId && /^\d{17,20}$/.test(String(preferredUserId))) {
        candidates.push(String(preferredUserId));
    }
    const allowed = allowedDmUserIds();
    for (const id of allowed) {
        if (!candidates.includes(id)) candidates.push(id);
    }
    if (!candidates.length) candidates.push('274247282096865282');

    for (const userId of candidates) {
        try {
            const user = await _client.users.fetch(userId);
            if (user) {
                const dmChannel = await user.createDM();
                if (dmChannel) return dmChannel;
            }
        } catch (err) {
            console.warn(`[Discord] Could not open DM with operator ${userId}:`, err.message);
        }
    }
    return null;
}

export function shouldIgnoreForeignMention({ guildId, mentionedUserIds = [], selfId }) {
    if (!guildId || !mentionedUserIds.length || !selfId) return false;
    return !mentionedUserIds.map(String).includes(String(selfId));
}

export function canProcessDiscordMessage({ authorId, guildId, channelId, mentioned = false }, creds = loadCreds()) {
    if (mentioned) return true;
    const isOwner = String(authorId || '') === '274247282096865282';
    if (guildId) {
        if (_monitored.has(channelId)) return true;
        if (isOwner) return true;
        return false;
    }
    const allowed = new Set(
        (creds.discord?.allowedDmUserIds || [])
            .map(id => String(id).trim())
            .filter(id => /^\d{17,20}$/.test(id))
    );
    return isOwner || allowed.has(String(authorId || ''));
}

export async function deliverDiscordChatReply(msg, payload, respond, {
    timeoutMs = 90_000,
    fastFallbackMs = 45_000,
    fallbackRespond = DiscordTool.onFallbackRespond
} = {}) {
    const start = Date.now();
    const controller = new AbortController();
    let timer;
    let fastTimer;
    let outcome = 'answered';
    let sentMsg = null;
    let finished = false;
    let gotSystem2Reply = false;
    let earlyPromise = null;
    const typing = () => msg.channel?.sendTyping?.().catch(() => {});
    typing();
    const typingInterval = setInterval(typing, 5000);
    let reply;

    const sendEarlySystemOne = async (reason) => {
        if (finished || sentMsg || typeof fallbackRespond !== 'function') return;
        try {
            const fastReply = await fallbackRespond(payload, reason);
            if (finished || sentMsg || !fastReply?.trim()) return;
            sentMsg = await msg.reply(discordMessagePayload(fastReply));
            if (!finished) outcome = 'system1_early';
        } catch (fbErr) {
            console.warn(`[Discord] System-1 early fallback warning for ${msg.id}:`, fbErr.message);
        }
    };

    try {
        if (typeof fallbackRespond === 'function' && fastFallbackMs > 0 && fastFallbackMs < timeoutMs) {
            fastTimer = setTimeout(() => {
                earlyPromise = sendEarlySystemOne(new Error(`LLM busy (>${Math.round(fastFallbackMs / 1000)}s) — refining in background`));
            }, fastFallbackMs);
        }

        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => {
                const error = new Error('Discord reply deadline exceeded');
                controller.abort(error);
                reject(error);
            }, timeoutMs);
        });
        reply = await Promise.race([deadline, respond(payload, { signal: controller.signal })]);
        finished = true;
        clearTimeout(fastTimer);
        if (!reply?.trim()) {
            outcome = 'empty';
            reply = 'I didn’t get a usable answer. Try sending that again.';
        } else {
            gotSystem2Reply = true;
            if (sentMsg) outcome = 'system2_upgraded';
        }
    } catch (err) {
        finished = true;
        clearTimeout(fastTimer);
        if (earlyPromise) await earlyPromise.catch(() => {});
        outcome = controller.signal.aborted || /timed out/i.test(err.message) ? 'timeout' : 'error';
        console.warn(`[Discord] Chat ${outcome} for message ${msg.id}:`, err.message);
        if (!sentMsg && typeof fallbackRespond === 'function') {
            try {
                const sys1Reply = await fallbackRespond(payload, err);
                if (sys1Reply?.trim()) {
                    outcome = 'system1_fallback';
                    reply = sys1Reply;
                }
            } catch (fbErr) {
                console.warn(`[Discord] System-1 error fallback failed for ${msg.id}:`, fbErr.message);
            }
        }
        if (!reply && !sentMsg) {
            reply = outcome === 'timeout'
                ? 'I’m here, but the model took too long. Try again in a moment.'
                : 'I’m here, but I hit an error generating that reply. Try again in a moment.';
        }
    } finally {
        clearTimeout(timer);
        clearTimeout(fastTimer);
        clearInterval(typingInterval);
    }

    if (earlyPromise) {
        await earlyPromise.catch(() => {});
    }

    try {
        if (sentMsg) {
            if (reply?.trim() && gotSystem2Reply && typeof sentMsg.edit === 'function') {
                outcome = 'system2_upgraded';
                const chunks = chunkDiscordMessage(reply);
                await sentMsg.edit(discordMessagePayload(chunks[0]));
                for (let i = 1; i < chunks.length; i++) {
                    if (typeof msg.channel?.send === 'function') {
                        await msg.channel.send(discordMessagePayload(chunks[i]));
                    }
                }
            }
        } else if (reply?.trim()) {
            const chunks = chunkDiscordMessage(reply);
            await msg.reply(discordMessagePayload(chunks[0]));
            for (let i = 1; i < chunks.length; i++) {
                if (typeof msg.channel?.send === 'function') {
                    await msg.channel.send(discordMessagePayload(chunks[i]));
                }
            }
        }
        _lastReply = { outcome, at: Date.now(), elapsedMs: Date.now() - start };
    } catch (err) {
        _lastReply = { outcome: 'delivery_error', at: Date.now(), elapsedMs: Date.now() - start };
        console.warn(`[Discord] Could not deliver reply to message ${msg.id}:`, err.message);
    }
}

export async function executeDiscordOperatorCommand({
    commandContent,
    rawContent = '',
    isOperator = false,
    maxInstance = null
} = {}) {
    const text = (commandContent || '').trim();

    // 1. Status Command Handler (/status or @Max status)
    if (/^\/?(?:cluster\s+)?status\s*[?!.]*$/i.test(text)) {
        try {
            const embed = DiscordUIFactory.createStatusEmbed(maxInstance);
            return { handled: true, embeds: [embed] };
        } catch (err) {
            console.warn('[Discord] Status embed error:', err.message);
            return { handled: true, content: `❌ Status embed error: ${err.message}` };
        }
    }

    // 2. Standup Command Handler (/standup or @Max standup)
    if (/^\/?(?:morning\s+)?standup\s*[?!.]*$/i.test(text)) {
        try {
            const standupScheduler = new DiscordStandupScheduler(maxInstance);
            const embed = standupScheduler.buildStandupEmbed();
            return { handled: true, embeds: [embed] };
        } catch (err) {
            console.warn('[Discord] Standup embed error:', err.message);
            return { handled: true, content: `❌ Standup embed error: ${err.message}` };
        }
    }

    // 3. Sandboxed Code Evaluation Handler (@Max run <code> or @Max eval <code>)
    const codeMatch = /^(?:run|eval|execute)\b/i.test(text) && /```/i.test(rawContent || text);
    if (codeMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can execute code.' };
        const code = DiscordCodeEvaluator.extractCode(rawContent || text);
        if (code) {
            const evalRes = await DiscordCodeEvaluator.evaluate(code);
            const statusEmoji = evalRes.success ? '✅' : '❌';
            const reply = [
                `${statusEmoji} **Sandboxed Code Execution (${evalRes.executionTimeMs}ms)**`,
                evalRes.stdout ? `\n**Console Output:**\n\`\`\`\n${evalRes.stdout}\n\`\`\`` : '',
                evalRes.success ? `**Result:** \`${evalRes.result}\`` : `**Error:** \`${evalRes.error}\``
            ].filter(Boolean).join('\n');
            return { handled: true, content: reply };
        }
    }

    // 4. Self-Improvement Proposals (/proposals)
    if (/^(?:\/|@Max\s+)?proposals\b/i.test(text)) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can view proposals.' };
        if (!maxInstance?.selfImprovement) {
            return { handled: true, content: '❌ Self-improvement engine is not initialized.' };
        }
        const list = maxInstance.selfImprovement.list();
        if (!list || list.length === 0) {
            return { handled: true, content: 'ℹ️ No pending self-modification proposals in queue.' };
        }
        const lines = list.map(p => `• **\`${p.id}\`**: \`${p.file}\` (${p.changes} lines) — "${p.instruction.slice(0, 60)}..." [source: \`${p.source}\`]`);
        return { handled: true, content: `📋 **Pending Self-Modification Proposals (${list.length}):**\n${lines.join('\n')}\n\n*Use \`@Max approve <id>\` or \`@Max deny <id>\` to manage.*` };
    }

    // 5. Approve Proposal (/approve <id>)
    const approveMatch = text.match(/^(?:\/|@Max\s+)?approve\s+([a-f0-9]+)/i);
    if (approveMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can approve proposals.' };
        if (!maxInstance?.selfImprovement) {
            return { handled: true, content: '❌ Self-improvement engine is not initialized.' };
        }
        const id = approveMatch[1];
        const result = await maxInstance.selfImprovement.approve(id);
        if (result.success) {
            if (result.alreadyApplied) {
                return { handled: true, content: `ℹ️ **Proposal \`${id}\` was already approved & applied autonomously!**\nFile: \`${result.file}\`\nApproved by: \`${result.approvedBy || 'SOMA Queen / Autonomous Gate'}\`\nBackup saved: \`${result.backup || 'verified'}\`` };
            }
            return { handled: true, content: `✅ **Proposal \`${id}\` Approved & Applied!**\nFile: \`${result.file}\`\nBackup saved: \`${result.backup || 'verified'}\`` };
        } else {
            return { handled: true, content: `❌ **Failed to apply proposal \`${id}\`:** ${result.error}` };
        }
    }

    // 6. Deny Proposal (/deny <id>)
    const denyMatch = text.match(/^(?:\/|@Max\s+)?deny\s+([a-f0-9]+)/i);
    if (denyMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can deny proposals.' };
        if (!maxInstance?.selfImprovement) {
            return { handled: true, content: '❌ Self-improvement engine is not initialized.' };
        }
        const id = denyMatch[1];
        const result = await maxInstance.selfImprovement.deny(id);
        if (result.success) {
            return { handled: true, content: `🛑 **Proposal \`${id}\` Denied & Staging Cleaned.** Target file unchanged.` };
        } else {
            return { handled: true, content: `❌ **Failed to deny proposal \`${id}\`:** ${result.error}` };
        }
    }

    // 7. Direct Surgical Self-Modification (/self-mod <file> <instruction>)
    const selfModMatch = text.match(/^(?:\/|@Max\s+)?(?:self-mod|mod)\s+([^\s]+)\s+([\s\S]+)/i);
    if (selfModMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can trigger self-mod.' };
        if (!maxInstance?.selfImprovement) {
            return { handled: true, content: '❌ Self-improvement engine is not initialized.' };
        }
        const targetFile = selfModMatch[1];
        const instruction = selfModMatch[2].trim();
        try {
            const proposal = await maxInstance.selfImprovement.propose(instruction, {
                source: 'discord_operator',
                file: targetFile,
                instruction
            });
            if (proposal) {
                proposal._broadcastHandled = true;
                const embed = DiscordUIFactory.createSelfImprovementEmbed(proposal);
                const row = DiscordUIFactory.createSelfImprovementActionRow(proposal.id);
                const dm = await getOperatorDmChannel();
                if (dm) {
                    await dm.send({ embeds: [embed], components: [row] });
                    return { handled: true, content: `🔧 **Proposal \`#${proposal.id}\` Staged!** Approval card sent to your private DMs.` };
                }
                return { handled: true, embeds: [embed], components: [row] };
            } else {
                return { handled: true, content: '⚠️ Self-modification proposal could not be staged.' };
            }
        } catch (err) {
            return { handled: true, content: `❌ Self-modification error: ${err.message}` };
        }
    }

    // 8. Architectural Improvement (/improve <weakness>)
    const improveMatch = text.match(/^(?:\/|@Max\s+)?(?:improve|self-improve)\s+([\s\S]+)/i);
    if (improveMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can trigger improvements.' };
        if (!maxInstance?.selfImprovement) {
            return { handled: true, content: '❌ Self-improvement engine is not initialized.' };
        }
        const weakness = improveMatch[1].trim();
        try {
            const proposal = await maxInstance.selfImprovement.propose(weakness, {
                source: 'discord_operator'
            });
            if (proposal) {
                proposal._broadcastHandled = true;
                const embed = DiscordUIFactory.createSelfImprovementEmbed(proposal);
                const row = DiscordUIFactory.createSelfImprovementActionRow(proposal.id);
                const dm = await getOperatorDmChannel();
                if (dm) {
                    await dm.send({ embeds: [embed], components: [row] });
                    return { handled: true, content: `🔧 **Proposal \`#${proposal.id}\` Staged!** Approval card sent to your private DMs.` };
                }
                return { handled: true, embeds: [embed], components: [row] };
            } else {
                return { handled: true, content: '⚠️ No safe low/medium-risk proposal could be generated for that weakness.' };
            }
        } catch (err) {
            return { handled: true, content: `❌ Improvement error: ${err.message}` };
        }
    }

    // 9. Manus Dynamic Child Agent (/build-agent <role> <task>)
    const buildAgentMatch = text.match(/^(?:\/|@Max\s+)?build-agent\s+([a-zA-Z0-9_-]+)\s+([\s\S]+)/i);
    if (buildAgentMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can deploy child agents.' };
        const role = buildAgentMatch[1].trim();
        const task = buildAgentMatch[2].trim();
        try {
            const factory = maxInstance?.agentManager?.factory || maxInstance?.agents?.factory;
            if (!factory) {
                return { handled: true, content: '❌ Manus AgentFactory is not available in current MAX instance.' };
            }
            const childAgent = await factory.createAndDeploy({ role, task });
            const embed = DiscordUIFactory.createAgentEmbed(childAgent.getStatus());
            return { handled: true, embeds: [embed] };
        } catch (err) {
            return { handled: true, content: `❌ Failed to deploy child agent: ${err.message}` };
        }
    }

    // 10b. Research Job Controls (/research status|pause|resume|list)
    const researchCtrlMatch = text.match(/^(?:\/|@Max\s+)?research\s+(status|pause|resume|list)(?:\s+([a-z0-9_-]+))?\s*$/i);
    if (researchCtrlMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can manage research jobs.' };
        const sub = researchCtrlMatch[1].toLowerCase();
        const targetId = researchCtrlMatch[2]?.trim();
        const agent = maxInstance?.researchAgent;
        const store = maxInstance?.researchStore || agent?.store;
        if (!agent || !store) {
            return { handled: true, content: '❌ Autonomous ResearchAgent is not initialized.' };
        }
        if (sub === 'list') {
            const recent = store.listRecentJobs(5);
            if (recent.length === 0) return { handled: true, content: 'ℹ️ No research jobs recorded yet.' };
            const lines = recent.map(j => `• \`${j.id}\` — **${j.status}** (${j.pagesRead} read, ${j.pagesSkipped} skipped, ${j.failuresCount} failed) — ${j.topic.slice(0, 60)}`);
            return { handled: true, content: `📚 **Recent Research Jobs:**\n${lines.join('\n')}` };
        }
        if (!targetId) return { handled: true, content: `Usage: \`/research ${sub} <jobId>\`` };
        const job = store.getJob(targetId);
        if (!job) return { handled: true, content: `❌ Research job \`${targetId}\` not found.` };
        if (sub === 'status') {
            return { handled: true, content: agent.formatDiscordSummary(job) };
        }
        if (sub === 'pause') {
            agent.requestPause(targetId);
            return { handled: true, content: `⏸️ Pause requested for research job \`${targetId}\`.` };
        }
        if (sub === 'resume') {
            setImmediate(() => maxInstance._runDiscordResearchJob?.(targetId, job.origin || {}));
            return { handled: true, content: `▶️ Resuming research job \`${targetId}\` from durable checkpoint (\`${job.checkpoint?.phase || job.status}\`).` };
        }
    }

    // 10. Neural Model Distillation (/distill [force])
    const distillMatch = text.match(/^(?:\/|@Max\s+)?distill(?:\s+(force))?/i);
    if (distillMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can trigger model distillation.' };
        const force = Boolean(distillMatch[1]);
        try {
            if (!maxInstance?.modelTrainer) {
                return { handled: true, content: '❌ ModelTrainer engine is not initialized.' };
            }
            const distillRes = await maxInstance.modelTrainer.checkAndTriggerDistillation({ minSamples: 50, force });
            const embed = DiscordUIFactory.createDistillationEmbed(distillRes);
            return { handled: true, embeds: [embed] };
        } catch (err) {
            return { handled: true, content: `❌ Distillation trigger error: ${err.message}` };
        }
    }

    // 11. WarpDrive Workflows (/warp <action> [args])
    const warpMatch = text.match(/^(?:\/|@Max\s+)?warp\s+([a-zA-Z0-9_-]+)(?:\s+([\s\S]+))?/i);
    if (warpMatch) {
        if (!isOperator) return { handled: true, content: 'Only a configured MAX operator can execute WarpDrive workflows.' };
        const action = warpMatch[1].trim().toLowerCase();
        const rawArgs = (warpMatch[2] || '').trim();
        try {
            let params = {};
            if (action === 'run') {
                params = { name: rawArgs };
            } else if (action === 'diagnose') {
                params = { command: 'shell', stderr: rawArgs };
            }
            const res = await maxInstance?.tools?.execute?.('warp', action, params);
            if (!res) {
                return { handled: true, content: '❌ Warp tool is unavailable.' };
            }
            if (action === 'run') {
                const embed = DiscordUIFactory.createWarpWorkflowEmbed(res);
                return { handled: true, embeds: [embed] };
            }
            return { handled: true, content: `⚡ **Warp ${action.toUpperCase()}:**\n\`\`\`json\n${JSON.stringify(res, null, 2).slice(0, 1800)}\n\`\`\`` };
        } catch (err) {
            return { handled: true, content: `❌ Warp execution error: ${err.message}` };
        }
    }

    // 12. Quantitative Live RSI Radar (/rsi [symbol] [timeframe])
    const rsiMatch = text.match(/^(?:\/|@Max\s+)?(?:rsi|radar)\b(?:\s+([a-zA-Z0-9_-]+))?(?:\s+([a-zA-Z0-9]+))?/i);
    if (rsiMatch) {
        let sym = (rsiMatch[1] || 'SOL').toUpperCase();
        const tf = rsiMatch[2] || '1H';
        if (!sym.includes('-')) sym = `${sym}-USDT-SWAP`;
        try {
            const { calculateRSI } = await import('../core/quant/TechnicalIndicators.js');
            const res = await fetch(`https://www.okx.com/api/v5/market/candles?instId=${sym}&bar=${tf}&limit=50`, {
                headers: { 'Accept': 'application/json' },
                signal: AbortSignal.timeout(6000)
            });
            const data = await res.json();
            if (data.code === '0' && Array.isArray(data.data) && data.data.length > 15) {
                const closes = data.data.map(r => Number(r[4])).reverse();
                const rsiSeries = calculateRSI(closes, 14);
                const currentRsi = rsiSeries[rsiSeries.length - 1];
                const lastPrice = closes[closes.length - 1];
                const action = currentRsi < 35 ? 'Oversold (Accumulate)' : (currentRsi > 65 ? 'Overbought (Take Profit)' : 'Neutral / Rangebound');
                const embed = DiscordUIFactory.createFinanceSignalEmbed({
                    symbol: sym,
                    action,
                    price: lastPrice.toFixed(2),
                    confidence: Math.round(Math.abs(50 - currentRsi) * 2),
                    indicator: `Wilder RSI(14) [${tf}]: ${currentRsi.toFixed(1)}`,
                    strategy: 'Quantitative Sentinel Radar',
                    reason: `Live OKX Public Feed • Price: $${lastPrice.toFixed(2)} | RSI(14): ${currentRsi.toFixed(2)}`
                });
                return { handled: true, embeds: [embed] };
            }
            return { handled: true, content: `⚠️ Could not fetch valid candles for \`${sym}\` on timeframe \`${tf}\`.` };
        } catch (err) {
            return { handled: true, content: `❌ RSI calculation error: ${err.message}` };
        }
    }

    return { handled: false };
}

// Discord's MessageContent is a PRIVILEGED intent — it must be toggled ON per-bot
// in the Developer Portal. MAX#4417 is a different bot from SOMA, so it may not be
// enabled; when it isn't, Discord rejects the gateway identify (close code 4014).
// We self-heal: drop to non-privileged intents and reconnect so MAX still comes
// online (DMs + @mentions carry content without the privileged intent).
const _FULL_INTENTS = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.DirectMessageReactions
];
const _BASIC_INTENTS = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.DirectMessageReactions
];
let _intentSet = _FULL_INTENTS;
function _isDisallowedIntents(err) {
    const m = (err?.message || String(err || '')).toLowerCase();
    return m.includes('disallowed intent') || m.includes('privileged') || err?.code === 4014;
}

async function connectClient(token) {
    if (_client?.isReady()) return _client;
    if (_connecting) return _connecting;

    _connecting = new Promise((resolve, reject) => {
        try { _client?.destroy(); } catch {}
        _client = new Client({
            intents: _intentSet,
            partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User]
        });

        let settled = false;
        const fail = (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            _connected = false;
            _lastError = error?.message || String(error);
            try { _client?.destroy(); } catch {}
            if (_isDisallowedIntents(error) && _intentSet === _FULL_INTENTS) {
                console.warn('[Discord] MessageContent intent not enabled for MAX#4417 — reconnecting without it (DMs + @mentions still work). Enable "Message Content Intent" in the Developer Portal for full channel reading.');
                _intentSet = _BASIC_INTENTS;
                scheduleReconnect(1000);
            } else {
                scheduleReconnect(5000);
            }
            reject(error);
        };
        const timeout = setTimeout(() => fail(new Error('Discord login timed out after 45s')), 45_000);

        _client.once(Events.ClientReady, () => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            _connected = true;
            _lastError = null;
            _lastConnectedAt = Date.now();
            _reconnectAttempts = 0;
            console.log(`[Discord] ✅ Connected as ${_client.user.tag}`);

            // ── Interactions Router (Slash Commands & Action Buttons) ───
            _client.on('interactionCreate', async (interaction) => {
                if (interaction.isChatInputCommand?.() || interaction.isCommand?.()) {
                    const isOperator = isAuthorizedDiscordOperator(interaction.user?.id);
                    const commandName = interaction.commandName;
                    let commandContent = `/${commandName}`;
                    if (commandName === 'build-agent') {
                        const role = interaction.options?.getString?.('role') || 'developer';
                        const task = interaction.options?.getString?.('task') || 'Autonomous engineering task';
                        commandContent = `/build-agent ${role} ${task}`;
                    } else if (commandName === 'distill') {
                        const force = interaction.options?.getBoolean?.('force');
                        commandContent = `/distill ${force ? 'force' : ''}`.trim();
                    } else if (commandName === 'warp') {
                        const action = interaction.options?.getString?.('action') || 'list';
                        const name = interaction.options?.getString?.('name') || '';
                        commandContent = `/warp ${action} ${name}`.trim();
                    } else if (commandName === 'rsi') {
                        const symbol = interaction.options?.getString?.('symbol') || 'SOL';
                        const timeframe = interaction.options?.getString?.('timeframe') || '1H';
                        commandContent = `/rsi ${symbol} ${timeframe}`.trim();
                    }

                    try {
                        await interaction.deferReply({ ephemeral: !isOperator });
                        const res = await executeDiscordOperatorCommand({
                            commandContent,
                            rawContent: commandContent,
                            isOperator,
                            maxInstance: _maxInstance
                        });

                        if (res?.handled) {
                            const payload = {};
                            if (res.content) payload.content = res.content;
                            if (res.embeds) payload.embeds = res.embeds;
                            if (res.components) payload.components = res.components;
                            await interaction.editReply(payload);
                        } else {
                            await interaction.editReply({ content: `Command \`/${commandName}\` acknowledged.` });
                        }
                    } catch (err) {
                        console.warn(`[Discord] Slash command /${commandName} error:`, err.message);
                        if (interaction.deferred || interaction.replied) {
                            await interaction.editReply({ content: `❌ Command error: ${err.message}` });
                        } else {
                            await interaction.reply({ content: `❌ Command error: ${err.message}`, ephemeral: true });
                        }
                    }
                    return;
                }

                if (!interaction.isButton()) return;
                const [action, targetId] = interaction.customId.split(':');
                try {
                    if (action === 'maxapprove') {
                        const decision = interaction.customId.split(':')[2];
                        const result = _approvalBridge?.resolve(targetId, decision, interaction.user?.id);
                        if (result?.success) {
                            await interaction.update({ content: `${decision === 'allow' ? 'Approved' : 'Denied'} ${result.tool}.${result.action} for \`${result.jobId}\`.`, components: [] });
                        } else {
                            await interaction.reply({ content: result?.error || 'Approval handler is unavailable.', ephemeral: true });
                        }
                    } else if (action === 'btn_refresh_status') {
                        const embed = DiscordUIFactory.createStatusEmbed(_maxInstance);
                        const row = DiscordUIFactory.createProposalActionRow(targetId);
                        await interaction.update({ embeds: [embed], components: [row] });
                    } else if (!isAuthorizedDiscordOperator(interaction.user?.id)) {
                        await interaction.reply({ content: 'Only a configured MAX operator can use this control.', ephemeral: true });
                    } else if (action === 'btn_deploy_soma') {
                        await interaction.reply({ content: 'SOMA deployment is not wired to this button yet.', ephemeral: true });
                    } else if (action === 'btn_run_tests') {
                        await interaction.deferReply({ ephemeral: true });
                        const result = await _maxInstance?.tools?.execute?.('shell', 'run', { command: 'npm run test:unit', timeoutMs: 120000 });
                        await interaction.editReply({ content: result?.success
                            ? `✅ Unit tests finished. ${String(result.stdout || '').slice(-1500)}`
                            : `❌ Unit tests failed: ${String(result?.stderr || result?.error || 'MAX shell is unavailable').slice(-1500)}` });
                    } else if (action === 'btn_approve_proposal') {
                        await interaction.deferReply({ ephemeral: false });
                        if (!_maxInstance?.selfImprovement) {
                            await interaction.editReply({ content: '❌ Self-improvement engine not available.' });
                            return;
                        }
                        const result = await _maxInstance.selfImprovement.approve(targetId);
                        if (result.success) {
                            if (result.alreadyApplied) {
                                await interaction.editReply({ content: `ℹ️ **Proposal \`${targetId}\` was already approved & applied autonomously!**\nFile: \`${result.file}\`\nApproved by: \`${result.approvedBy || 'SOMA Queen / Autonomous Gate'}\`\nBackup saved: \`${result.backup || 'verified'}\`` });
                            } else {
                                await interaction.editReply({ content: `✅ **Proposal \`${targetId}\` Approved & Applied!**\nFile: \`${result.file}\`\nBackup saved: \`${result.backup || 'verified'}\`` });
                            }
                        } else {
                            await interaction.editReply({ content: `❌ **Failed to apply proposal \`${targetId}\`:** ${result.error}` });
                        }
                    } else if (action === 'btn_deny_proposal') {
                        await interaction.deferReply({ ephemeral: false });
                        if (!_maxInstance?.selfImprovement) {
                            await interaction.editReply({ content: '❌ Self-improvement engine not available.' });
                            return;
                        }
                        const result = await _maxInstance.selfImprovement.deny(targetId);
                        if (result.success) {
                            await interaction.editReply({ content: `🛑 **Proposal \`${targetId}\` Denied & Staging Cleaned.** Target file unchanged.` });
                        } else {
                            await interaction.editReply({ content: `❌ **Failed to deny proposal \`${targetId}\`:** ${result.error}` });
                        }
                    }
                } catch (err) {
                    console.warn('[Discord] Button interaction error:', err.message);
                }
            });

            // ── Active DPO Reaction Harvester ───────────────────────────
            _client.on('messageReactionAdd', async (reaction, user) => {
                try {
                    await _dpoHarvester.handleReaction(reaction, user);
                } catch (err) {
                    console.warn('[Discord] DPO harvest error:', err.message);
                }
            });

            // ── Message Create Handler ──────────────────────────────────
            _client.on('messageCreate', async (msg) => {
                if (msg.author.id === _client.user.id) return;

                let peerBotTurn = null;
                if (msg.author.bot) {
                    const mentionedSelf = Boolean(_client?.user?.id && msg.mentions?.users?.has?.(_client.user.id));
                    const repliedToSelf = Boolean(msg.mentions?.repliedUser?.id && msg.mentions.repliedUser.id === _client?.user?.id);
                    const gate = _botExchangeGuard.evaluateBotMessage({
                        channelId: msg.channelId,
                        authorId: msg.author.id,
                        authorUsername: msg.author.username,
                        mentionedSelf,
                        repliedToSelf
                    });
                    if (!gate.allowed) {
                        if (gate.reason === 'bot_reply_limit_reached') {
                            console.log(`[Discord] 🛑 SOMA↔MAX reply cap (${gate.maxReplies}/${gate.maxReplies}) reached in #${msg.channel?.name || msg.channelId} — waiting for human turn.`);
                        } else if (_botExchangeGuard.isAllowedPeerBot({ authorId: msg.author.id, authorUsername: msg.author.username })) {
                            // Passive observation: read SOMA's message into MAX's shared channel context
                            // without auto-replying (strict anti-loop protection).
                            const passiveText = String(msg.content || '').trim();
                            if (passiveText && typeof DiscordTool.onPeerObservation === 'function') {
                                try {
                                    DiscordTool.onPeerObservation({
                                        author: msg.author.username,
                                        authorId: msg.author.id,
                                        channelId: msg.channelId,
                                        content: passiveText,
                                        messageId: msg.id,
                                        ts: msg.createdTimestamp
                                    });
                                } catch {}
                            }
                        }
                        return;
                    }
                    peerBotTurn = gate;
                    console.log(`[Discord] 🤝 Accepted peer bot message from ${msg.author.username} (turn ${gate.turnNumber}/${gate.maxReplies})`);
                } else {
                    // Human turn resets the per-channel bot-to-bot reply cap
                    _botExchangeGuard.recordHumanTurn(msg.channelId);
                }
                const attachments = [...(msg.attachments?.values?.() || [])];
                const effectiveContent = formatMessageWithAttachments(msg.content, attachments);
                if (!effectiveContent) return;
                if (shouldIgnoreForeignMention({
                    guildId: msg.guildId,
                    mentionedUserIds: [...(msg.mentions?.users?.keys?.() || [])],
                    selfId: _client.user.id
                })) return;

                const isDirectMessage = !msg.guildId;
                const isMentioned = _client?.user?.id ? msg.mentions?.users?.has?.(_client.user.id) : false;
                const authorized = canProcessDiscordMessage({
                    authorId: msg.author.id,
                    guildId: msg.guildId,
                    channelId: msg.channelId,
                    mentioned: isMentioned
                });

                if (isDirectMessage && !authorized) {
                    console.log(`[Discord] ⏭️ Skipping unauthorized DM from ${msg.author.username}`);
                    return;
                }
                if (!isDirectMessage && !authorized) {
                    console.log(`[Discord] ⏭️ Skipping unmonitored channel #${msg.channel?.name || msg.channelId} (not mentioned)`);
                    return;
                }
                if (_processedMessageIds.has(msg.id)) return;
                markMessageProcessed(msg.id);
                _lastInboundAt = Date.now();
                console.log(`[Discord] Accepted message ${msg.id} [dm=${isDirectMessage}, mention=${isMentioned}, attachments=${attachments.length}]`);

                // ── Operator Command Dispatcher (/status, /build-agent, /distill, /warp, /eval, /proposals, etc.) ──
                const commandContent = effectiveContent.replace(/<@!?\d+>/g, '').trim();
                const isOperator = isAuthorizedDiscordOperator(msg.author.id);
                try {
                    const opCmdRes = await executeDiscordOperatorCommand({
                        commandContent,
                        rawContent: effectiveContent,
                        isOperator,
                        maxInstance: _maxInstance
                    });
                    if (opCmdRes?.handled) {
                        const replyPayload = {};
                        if (opCmdRes.content) replyPayload.content = opCmdRes.content;
                        if (opCmdRes.embeds) replyPayload.embeds = opCmdRes.embeds;
                        if (opCmdRes.components) replyPayload.components = opCmdRes.components;
                        await msg.reply(replyPayload);
                        return;
                    }
                } catch (cmdErr) {
                    console.warn('[Discord] Operator command error:', cmdErr.message);
                }

                const payload = {
                    author:    msg.author.username,
                    authorId:  msg.author.id,
                    channel:   msg.channel?.name || 'DM',
                    channelId: msg.channelId,
                    content:   effectiveContent,
                    attachments: attachments.map(a => ({ name: a.name, url: a.url, contentType: a.contentType || null })),
                    messageId: msg.id,
                    guildId:   msg.guildId,
                    isDirectMessage,
                    ts:        msg.createdTimestamp
                };

                try {
                    DiscordTool.onMessage?.(payload);
                } catch (err) {
                    console.warn('[Discord] Message observer failed:', err.message);
                }

                // Auto-respond if authorized
                if (DiscordTool.onRespond) {
                    if (peerBotTurn) {
                        payload.isPeerBot = true;
                        payload.botExchangeTurn = peerBotTurn;
                        // Brief pacing delay for bot-to-bot exchanges to avoid Discord rate limits
                        await new Promise(r => setTimeout(r, 2000));
                        const wrappedRespond = async (p, opts) => {
                            const reply = await DiscordTool.onRespond(p, opts);
                            if (!reply?.trim()) return reply;
                            return peerBotTurn.isFinalTurn
                                ? `${reply}\n\n*(Reached ${peerBotTurn.turnNumber}/${peerBotTurn.maxReplies} SOMA↔MAX reply cap — waiting for Barry to continue.)*`
                                : `${reply}\n*(turn ${peerBotTurn.turnNumber}/${peerBotTurn.maxReplies})*`;
                        };
                        await deliverDiscordChatReply(msg, payload, wrappedRespond);
                    } else {
                        await deliverDiscordChatReply(msg, payload, DiscordTool.onRespond);
                    }
                }
            });

            resolve(_client);
        });

        const markConnected = (reason = 'shardReady') => {
            _connected = true;
            _lastError = null;
            _lastConnectedAt = Date.now();
            if (_reconnectTimer) clearTimeout(_reconnectTimer);
            _reconnectTimer = null;
            console.log(`[Discord] 🔄 Gateway ${reason} — connected`);
            if (reason === 'shardResume' || reason === 'shardReady') {
                setImmediate(() => catchUpPendingDMs(_client).catch(err => {
                    console.warn('[Discord] Resume DM catch-up failed:', err.message);
                }));
            }
        };
        _client.on('shardReady', () => markConnected('shardReady'));
        _client.on('shardResume', () => markConnected('shardResume'));

        _client.on('shardDisconnect', (_event, shardId) => {
            _connected = false;
            _lastError = `Discord shard ${shardId} disconnected`;
            console.warn(`[Discord] ⚠️ Shard ${shardId} disconnected — scheduling reconnect`);
            scheduleReconnect();
        });

        _client.on('invalidated', () => {
            _connected = false;
            _lastError = 'Discord session invalidated';
            scheduleReconnect(5_000);
        });

        _client.on('error', (err) => {
            _lastError = err.message;
            if (!settled) fail(err);
            else if (!_client?.isReady()) {
                _connected = false;
                scheduleReconnect();
            }
        });

        _client.login(token).catch(fail);
    }).finally(() => {
        _connecting = null;
    });
    return _connecting;
}

function scheduleReconnect(delayMs = 30_000) {
    if (_reconnectTimer || _connected || !loadCreds().discord?.token) return;
    _reconnectTimer = setTimeout(async () => {
        _reconnectTimer = null;
        _reconnectAttempts += 1;
        await autoConnectDiscord();
    }, delayMs);
    _reconnectTimer.unref?.();
}

// ── Throttled Progress / Streaming Updater (Rate-limit safe) ───────────────
export class DiscordStreamMerger {
    constructor(targetMessage, intervalMs = 1000) {
        this.target = targetMessage;
        this.intervalMs = intervalMs;
        this.content = '';
        this.embeds = [];
        this.components = [];
        this.timer = null;
        this.isEditing = false;
        this.isFinished = false;
    }

    update({ content, embed, embeds, components }) {
        if (content !== undefined) this.content = content;
        if (embed) this.embeds = [embed];
        if (embeds) this.embeds = embeds;
        if (components) this.components = components;
        if (!this.timer && !this.isEditing) {
            this.scheduleFlush();
        }
    }

    scheduleFlush() {
        this.timer = setTimeout(async () => {
            this.timer = null;
            await this.flush();
        }, this.intervalMs);
        if (this.timer.unref) this.timer.unref();
    }

    async flush() {
        if (this.isEditing || !this.target) return;
        this.isEditing = true;
        try {
            const payload = {};
            if (this.content) payload.content = this.content.slice(0, 1990);
            if (this.embeds && this.embeds.length > 0) payload.embeds = this.embeds;
            if (this.components && this.components.length > 0) payload.components = this.components;
            if (typeof this.target.edit === 'function') {
                await this.target.edit(payload);
            }
        } catch (err) {
            console.warn('[DiscordStreamMerger] Edit flush failed:', err.message);
        } finally {
            this.isEditing = false;
        }
    }

    async done() {
        this.isFinished = true;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        await this.flush();
    }
}

// ── Tool definition ───────────────────────────────────────────────────────
export const DiscordTool = {
    name: 'discord',
    description: `Connect to Discord, send/read messages, and autonomously respond in monitored channels.

Actions:
  setup        → connect bot: TOOL:discord:setup:{"token":"BOT_TOKEN","channelId":"optional-default-channel"}
  send         → send a message: TOOL:discord:send:{"channelName":"general","message":"Hello!"}
                 or by ID:       TOOL:discord:send:{"channelId":"123456789","message":"Hello!"}
  reply        → reply to a specific message (threaded): TOOL:discord:reply:{"messageId":"123","channelId":"456","message":"Got it!"}
  read         → read recent messages: TOOL:discord:read:{"channelName":"general","limit":10}
  monitor      → enable auto-respond in a channel (MAX will read and reply autonomously):
                 TOOL:discord:monitor:{"channelName":"general","enable":true}
                 TOOL:discord:monitor:{"channelName":"general","enable":false}
  configureDm  → allow or revoke private replies for one Discord user ID:
                 TOOL:discord:configureDm:{"userId":"123456789012345678","enable":true}
  react        → add emoji reaction: TOOL:discord:react:{"messageId":"123","channelId":"456","emoji":"👍"}
  reconnect    → reconnect using saved credentials: TOOL:discord:reconnect:{}
  askApproval  → POST an interactive PR embed and wait for user ✅/❌: TOOL:discord:askApproval:{"channelName":"general","title":"My Patch","description":"Here is the fix","diff":"-old\n+new"}
  status       → connection status: TOOL:discord:status:{}`,

    get connected() {
        return _connected && !!_client?.isReady();
    },

    onMessage: null,
    onRespond: null,

    actions: {
        async setup({ token, channelId = null }) {

            const cleanToken = token.trim().replace(/^Bot\s+/i, '');

            try {
                const client = await connectClient(cleanToken);
                const existing = loadCreds().discord || {};
                saveCreds({ discord: { ...existing, token: cleanToken, channelId } });

                let helloSent = false;
                if (channelId) {
                    try {
                        const ch = await client.channels.fetch(channelId);
                        await ch.send("Hey — MAX is online. Connected and ready. 👾");
                        helloSent = true;
                    } catch { /* non-fatal */ }
                }

                const channels = [];
                for (const guild of client.guilds.cache.values()) {
                    for (const ch of guild.channels.cache.values()) {
                        if (ch.isTextBased()) channels.push({ id: ch.id, name: ch.name, guild: guild.name });
                    }
                }

                return {
                    success:  true,
                    bot:      client.user.tag,
                    guilds:   client.guilds.cache.size,
                    channels: channels.slice(0, 20),
                    helloSent,
                    message: `Connected as ${client.user.tag}. Use discord:monitor to enable auto-respond in a channel.`
                };
            } catch (err) {
                return { success: false, error: `Failed to connect: ${err.message}` };
            }
        },

        // ── Send a message ────────────────────────────────────────────────
        async send({ channelId, channelName, message, files = null }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected — run setup first' };
            if (!message) return { success: false, error: 'message required' };
            try {
                const ch = await resolveChannel(channelId, channelName);
                const payload = discordMessagePayload(message);
                const validFiles = Array.isArray(files) ? files.filter(Boolean) : [];
                if (validFiles.length > 0) payload.files = validFiles;
                const sent = await ch.send(payload);
                return { success: true, messageId: sent.id, channel: ch.name };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── Send a private direct message (DM) ───────────────────────────
        async sendDM({ userId, message }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected — run setup first' };
            if (!message) return { success: false, error: 'message required' };
            try {
                const dmChannel = await getOperatorDmChannel(userId);
                if (!dmChannel) throw new Error('No accessible operator DM channel');
                const sent = await dmChannel.send(discordMessagePayload(message));
                return { success: true, messageId: sent.id, recipient: dmChannel.recipient?.tag || 'operator' };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── Reply to a specific message (threaded) ────────────────────────
        async reply({ messageId, channelId, channelName, message, files = null }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            if (!message) return { success: false, error: 'message required' };
            try {
                const ch  = await resolveChannel(channelId, channelName);
                const msg = await ch.messages.fetch(messageId);
                const chunks = chunkDiscordMessage(message);
                const payload = discordMessagePayload(chunks[0]);
                const validFiles = Array.isArray(files) ? files.filter(Boolean) : [];
                if (validFiles.length > 0) payload.files = validFiles;
                const sent = await msg.reply(payload);
                for (let i = 1; i < chunks.length; i++) {
                    await ch.send(discordMessagePayload(chunks[i]));
                }
                return { success: true, messageId: sent.id, channel: ch.name, chunks: chunks.length };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── Read recent messages ──────────────────────────────────────────
        async read({ channelId, channelName, limit = 10 }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            try {
                const ch = await resolveChannel(channelId, channelName);
                const fetched = await ch.messages.fetch({ limit: Math.min(limit, 50) });
                return {
                    success: true,
                    messages: [...fetched.values()].map(m => ({
                        id:      m.id,
                        author:  m.author.username,
                        content: m.content,
                        ts:      new Date(m.createdTimestamp).toISOString()
                    }))
                };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── Enable/disable auto-respond for a channel ─────────────────────
        async monitor({ channelId, channelName, enable = true }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            try {
                const ch = await resolveChannel(channelId, channelName);
                if (enable) {
                    _monitored.set(ch.id, { channelName: ch.name, guildName: ch.guild?.name || 'DM' });
                    // Persist monitored channels
                    const creds = loadCreds();
                    const monitored = creds.discord?.monitored || [];
                    if (!monitored.includes(ch.id)) monitored.push(ch.id);
                    saveCreds({ discord: { ...creds.discord, monitored } });
                    return { success: true, message: `Now auto-responding in #${ch.name}. MAX will read and reply to every message.` };
                } else {
                    _monitored.delete(ch.id);
                    const creds = loadCreds();
                    const monitored = (creds.discord?.monitored || []).filter(id => id !== ch.id);
                    saveCreds({ discord: { ...creds.discord, monitored } });
                    return { success: true, message: `Stopped auto-responding in #${ch.name}.` };
                }
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── Interactive Approval PR ───────────────────────────────────────
        async askApproval({ channelId, channelName, title, description, diff }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            try {
                const ch = await resolveChannel(channelId, channelName);

                const { EmbedBuilder } = await import('discord.js');
                const embed = new EmbedBuilder()
                    .setTitle(title || 'Code Change Approval Request')
                    .setDescription(description || 'Please review the following changes.')
                    .setColor(0x00FF00);

                if (diff) {
                    const safeDiff = diff.length > 3900 ? diff.slice(0, 3900) + '\n... (truncated)' : diff;
                    embed.addFields({ name: 'Changes', value: '```diff\n' + safeDiff + '\n```' });
                }

                const msg = await ch.send({ embeds: [embed] });
                await msg.react('✅');
                await msg.react('❌');

                // Wait for reaction for up to 15 minutes
                const filter = (reaction, user) => {
                    return ['✅', '❌'].includes(reaction.emoji.name) && !user.bot;
                };

                const collected = await msg.awaitReactions({ filter, max: 1, time: 15 * 60 * 1000, errors: ['time'] })
                    .catch(() => null); // If time expires, returns null

                if (!collected || collected.size === 0) {
                    await msg.reply('Approval request timed out after 15 minutes. Aborting.');
                    return { success: true, approved: false, reason: 'timeout' };
                }

                const reaction = collected.first();
                const approved = reaction.emoji.name === '✅';

                await msg.reply(approved ? '✅ Approved! Applying changes...' : '❌ Rejected! Aborting changes.');

                return { success: true, approved };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── Add emoji reaction ────────────────────────────────────────────
        async react({ messageId, channelId, channelName, emoji }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            if (!emoji) return { success: false, error: 'emoji required' };
            try {
                const ch  = await resolveChannel(channelId, channelName);
                const msg = await ch.messages.fetch(messageId);
                await msg.react(emoji);
                return { success: true, emoji, messageId };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── List all text channels ────────────────────────────────────────
        async listChannels() {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            const channels = [];
            for (const guild of _client.guilds.cache.values()) {
                for (const ch of guild.channels.cache.values()) {
                    if (ch.isTextBased()) {
                        channels.push({
                            id:        ch.id,
                            name:      ch.name,
                            guild:     guild.name,
                            monitored: _monitored.has(ch.id)
                        });
                    }
                }
            }
            return { success: true, channels };
        },

        // ── Status ────────────────────────────────────────────────────────
        async status() {
            const allowedDmUsers = allowedDmUserIds().size;
            return {
                success:   true,
                connected: _connected && (_client?.ws?.status === 0),
                bot:       _client?.user?.tag || null,
                guilds:    _client?.guilds?.cache?.size || 0,
                monitored: [..._monitored.entries()].map(([id, info]) => ({ id, ...info })),
                connecting: Boolean(_connecting),
                reconnectScheduled: Boolean(_reconnectTimer),
                reconnectAttempts: _reconnectAttempts,
                lastConnectedAt: _lastConnectedAt,
                lastError: _lastError,
                wsStatus: _client?.ws?.status ?? null,
                ping: _client?.ws?.ping ?? null,
                responderWired: typeof DiscordTool.onRespond === 'function',
                lastInboundAt: _lastInboundAt,
                lastReply: _lastReply,
                dmEnabled: allowedDmUsers > 0,
                allowedDmUsers,
            };
        },

        async configureDm({ userId, enable = true }) {
            const normalized = String(userId || '').trim();
            if (!/^\d{17,20}$/.test(normalized)) {
                return { success: false, error: 'A valid Discord user ID is required' };
            }
            const creds = loadCreds();
            const allowed = allowedDmUserIds();
            if (enable) allowed.add(normalized);
            else allowed.delete(normalized);
            saveCreds({
                discord: {
                    ...(creds.discord || {}),
                    allowedDmUserIds: [...allowed]
                }
            });
            return {
                success: true,
                dmEnabled: allowed.size > 0,
                allowedDmUsers: allowed.size,
                message: enable ? 'Private replies enabled for that user.' : 'Private replies revoked for that user.'
            };
        },

        async reconnect() {
            const creds = loadCreds();
            if (!creds.discord?.token) return { success: false, error: 'No saved Discord token' };
            if (_reconnectTimer) {
                clearTimeout(_reconnectTimer);
                _reconnectTimer = null;
            }
            _connected = false;
            try { _client?.destroy(); } catch {}
            _client = null;
            const connected = await autoConnectDiscord();
            return { ...(await this.status()), success: connected };
        },

        // ── Thread-Based Agent Execution Sandbox ─────────────────────────
        async createThread({ channelId, channelName, messageId, name, autoArchiveDuration = 60 }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            try {
                const ch = await resolveChannel(channelId, channelName);
                if (!ch || typeof ch.threads?.create !== 'function') {
                    throw new Error('Channel does not support thread creation');
                }
                const threadName = (name || `task-${Date.now().toString().slice(-4)}`).slice(0, 100);
                const thread = await ch.threads.create({
                    name: threadName,
                    autoArchiveDuration,
                    reason: 'MAX Autonomous Task Execution Sandbox'
                });
                return {
                    success: true,
                    threadId: thread.id,
                    threadName: thread.name,
                    threadUrl: `https://discord.com/channels/${thread.guildId}/${thread.id}`
                };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── High-Signal Public Showcase Broadcast (#general) ─────────────
        async sendShowcase({ channelId, channelName, data }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            try {
                const ch = await resolveChannel(channelId, channelName);
                const embed = DiscordUIFactory.createShowcaseEmbed(data);
                const sent = await ch.send({ embeds: [embed] });
                return { success: true, messageId: sent.id, channel: ch.name };
            } catch (err) {
                return { success: false, error: err.message };
            }
        }
    }
};

DiscordTool.sendDM = async function(args) {
    return DiscordTool.actions.sendDM(args);
};

DiscordTool.createThread = async function(args) {
    return DiscordTool.actions.createThread(args);
};

DiscordTool.sendShowcase = async function(args) {
    return DiscordTool.actions.sendShowcase(args);
};

DiscordTool.DiscordStreamMerger = DiscordStreamMerger;

// ── Channel resolver helper ───────────────────────────────────────────────
async function resolveChannel(channelId, channelName) {
    if (channelId) return _client.channels.fetch(channelId);
    if (!channelName) throw new Error('channelId or channelName required');
    const name = channelName.replace(/^#/, '').toLowerCase();
    for (const guild of _client.guilds.cache.values()) {
        const found = guild.channels.cache.find(c => c.isTextBased() && c.name.toLowerCase() === name);
        if (found) return found;
    }
    throw new Error(`Channel #${channelName} not found`);
}

// ── Auto-reconnect on boot if credentials saved ───────────────────────────
export async function autoConnectDiscord(max) {
    if (max) _maxInstance = max;
    max = _maxInstance;
    const creds = loadCreds();
    if (!creds.discord?.token) return false;
    try {
        await connectClient(creds.discord.token);
        if (max?.notifier) max.notifier.setDiscordTool(DiscordTool);
        if (max?.agentLoop && _approvalBridge?.max !== max) {
            _approvalBridge?.dispose();
            _approvalBridge = new DiscordApprovalBridge(max, async (channelId, message) => {
                const channel = await resolveChannel(channelId);
                return channel.send(message);
            }, isAuthorizedDiscordOperator);
        }

        // Wire autonomous self-improvement proposals to Discord broadcast
        if (max?.selfImprovement && !_selfImprovementWired) {
            _selfImprovementWired = true;
            max.selfImprovement.on('proposal', async (proposal) => {
                try {
                    if (!_connected || !_client || proposal._broadcastHandled) return;
                    // In autonomous mode, SOMA Queen / MAX Gate evaluates and applies automatically; receipt is posted upon completion
                    if (proposal.autoApproval) return;

                    // Route directly to operator private DM to avoid channel clutter
                    let ch = await getOperatorDmChannel(proposal.userId);
                    if (!ch) {
                        const targetChannelId = loadCreds().discord?.channelId || '279381115805106176';
                        try {
                            ch = await _client.channels.fetch(targetChannelId);
                        } catch {
                            for (const cId of _monitored.keys()) {
                                ch = await _client.channels.fetch(cId).catch(() => null);
                                if (ch) break;
                            }
                        }
                    }
                    if (!ch) return;
                    const embed = DiscordUIFactory.createSelfImprovementEmbed(proposal);
                    const row = DiscordUIFactory.createSelfImprovementActionRow(proposal.id);
                    await ch.send({ embeds: [embed], components: [row] });
                    console.log(`[Discord] 📢 Sent self-improvement proposal ${proposal.id} to private DM / #${ch.name || ch.id}`);
                } catch (err) {
                    console.warn('[Discord] Failed to send self-improvement proposal:', err.message);
                }
            });

            // Wire fallback when autonomous review was unavailable and operator must manually approve
            max.selfImprovement.on('manual_approval_required', async (proposal) => {
                try {
                    if (!_connected || !_client) return;
                    // Route directly to operator private DM to avoid channel clutter
                    let ch = await getOperatorDmChannel(proposal.userId);
                    if (!ch) {
                        const targetChannelId = loadCreds().discord?.channelId || '279381115805106176';
                        try {
                            ch = await _client.channels.fetch(targetChannelId);
                        } catch {
                            for (const cId of _monitored.keys()) {
                                ch = await _client.channels.fetch(cId).catch(() => null);
                                if (ch) break;
                            }
                        }
                    }
                    if (!ch) return;
                    const embed = DiscordUIFactory.createSelfImprovementEmbed(proposal);
                    const row = DiscordUIFactory.createSelfImprovementActionRow(proposal.id);
                    await ch.send({ embeds: [embed], components: [row] });
                    console.log(`[Discord] 📢 Sent manual fallback proposal ${proposal.id} to private DM / #${ch.name || ch.id}`);
                } catch (err) {
                    console.warn('[Discord] Failed to send manual fallback proposal:', err.message);
                }
            });
        }

        // Restore monitored channels + default channels (soma-chat, General, bots-commands)
        const defaultChannels = ['279381115805106176', '360843306394976256', '345219851436163073'];
        const channelsToMonitor = new Set([...(creds.discord.monitored || []), ...defaultChannels]);
        for (const channelId of channelsToMonitor) {
            try {
                const ch = await _client.channels.fetch(channelId);
                if (ch) _monitored.set(channelId, { channelName: ch.name, guildName: ch.guild?.name || 'DM' });
            } catch { /* channel may have been deleted */ }
        }
        // Process any recent direct messages from authorized operators received during offline/reboot
        await catchUpPendingDMs(_client);

        console.log(`[Discord] ♻️  Auto-connected as ${_client?.user?.tag} (${_monitored.size} channels monitored)`);
        return true;
    } catch (err) {
        _lastError = err.message;
        console.warn('[Discord] Auto-connect failed:', err.message);
        scheduleReconnect(Math.min(120_000, 15_000 * Math.max(1, _reconnectAttempts + 1)));
        return false;
    }
}

export function setDiscordMaxInstance(max) {
    if (max) _maxInstance = max;
}

