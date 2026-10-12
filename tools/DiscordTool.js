// ═══════════════════════════════════════════════════════════════════════════
// DiscordTool.js — MAX's Discord integration
//
// Setup flow: user tells MAX their bot token in chat → MAX calls discord.setup
// → saves credentials → connects → sends hello in Discord automatically.
//
// Auto-respond: discord.monitor enables a channel → incoming messages trigger
// MAX's brain → reply sent back to Discord automatically.
// ═══════════════════════════════════════════════════════════════════════════

import { Client, GatewayIntentBits, Partials } from 'discord.js';
import fs   from 'fs';
import path from 'path';
import { DiscordUIFactory }        from '../core/DiscordUIFactory.js';
import { DiscordCodeEvaluator }    from '../core/DiscordCodeEvaluator.js';
import { DiscordDPOHarvester }     from '../core/DiscordDPOHarvester.js';
import { DiscordStandupScheduler } from '../core/DiscordStandupScheduler.js';
import { discordMessagePayload } from '../core/DiscordMessagePayload.js';
import { DiscordApprovalBridge } from '../core/DiscordApprovalBridge.js';

const _dpoHarvester = new DiscordDPOHarvester();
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

// Channels where MAX auto-reads and replies { channelId -> { guildName, channelName } }
const _monitored = new Map();

function allowedDmUserIds() {
    return new Set(
        (loadCreds().discord?.allowedDmUserIds || [])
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
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages
];
const _BASIC_INTENTS = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages
];
let _intentSet = _FULL_INTENTS;
function _isDisallowedIntents(err) {
    const m = (err?.message || String(err || '')).toLowerCase();
    return m.includes('disallowed intent') || m.includes('privileged') || err?.code === 4014;
}

async function connectClient(token) {
    if (_connected && _client) return _client;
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

        _client.once('ready', () => {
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
                            await interaction.editReply({ content: `✅ **Proposal \`${targetId}\` Approved & Applied!**\nFile: \`${result.file}\`\nBackup saved: \`${result.backup || 'verified'}\`` });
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
                if (msg.author.bot && !msg.mentions.has(_client.user.id)) return;
                if (msg.author.id === _client.user.id) return;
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

                console.log(`[Discord] 📩 Inbound from ${msg.author.username} (${msg.author.id}) in ${msg.guild ? '#' + (msg.channel?.name || msg.channelId) : 'DM'}: "${msg.content}" [auth=${authorized}, dm=${isDirectMessage}, mention=${isMentioned}]`);

                if (isDirectMessage && !authorized) {
                    console.log(`[Discord] ⏭️ Skipping unauthorized DM from ${msg.author.username}`);
                    return;
                }
                if (!isDirectMessage && !authorized) {
                    console.log(`[Discord] ⏭️ Skipping unmonitored channel #${msg.channel?.name || msg.channelId} (not mentioned)`);
                    return;
                }

                // ── Operator Command Dispatcher (/status, /build-agent, /distill, /warp, /eval, /proposals, etc.) ──
                const commandContent = msg.content.replace(/<@!?\d+>/g, '').trim();
                const isOperator = isAuthorizedDiscordOperator(msg.author.id);
                try {
                    const opCmdRes = await executeDiscordOperatorCommand({
                        commandContent,
                        rawContent: msg.content,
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
                    content:   msg.content,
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
                if (authorized && DiscordTool.onRespond) {
                    let typingInterval = null;
                    try {
                        msg.channel?.sendTyping?.().catch(() => {});
                        typingInterval = setInterval(() => {
                            msg.channel?.sendTyping?.().catch(() => {});
                        }, 5000);
                        console.log(`[Discord] 🧠 Generating reply for ${msg.author.username}...`);
                        const reply = await DiscordTool.onRespond(payload);
                        if (reply) {
                            await msg.reply(discordMessagePayload(reply));
                            console.log(`[Discord] 📤 Sent reply to ${msg.author.username} (${reply.length} chars)`);
                        } else {
                            console.log(`[Discord] ⚠️ onRespond returned empty reply for ${msg.author.username}`);
                        }
                    } catch (err) {
                        console.warn('[Discord] Auto-respond failed:', err.message);
                    } finally {
                        if (typingInterval) clearInterval(typingInterval);
                    }
                }
            });

            resolve(_client);
        });

        _client.on('shardReady', () => {
            _connected = true;
            _lastError = null;
            _lastConnectedAt = Date.now();
        });

        _client.on('shardDisconnect', (_event, shardId) => {
            _connected = false;
            _lastError = `Discord shard ${shardId} disconnected`;
            scheduleReconnect();
        });

        _client.on('invalidated', () => {
            _connected = false;
            _lastError = 'Discord session invalidated';
            scheduleReconnect(5_000);
        });

        _client.on('error', (err) => {
            _connected = false;
            _lastError = err.message;
            if (!settled) fail(err);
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
        return _connected && !!_client;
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
        async send({ channelId, channelName, message }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected — run setup first' };
            if (!message) return { success: false, error: 'message required' };
            try {
                const ch = await resolveChannel(channelId, channelName);
                const sent = await ch.send(discordMessagePayload(message));
                return { success: true, messageId: sent.id, channel: ch.name };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        // ── Reply to a specific message (threaded) ────────────────────────
        async reply({ messageId, channelId, channelName, message }) {
            if (!_connected || !_client) return { success: false, error: 'Not connected' };
            if (!message) return { success: false, error: 'message required' };
            try {
                const ch  = await resolveChannel(channelId, channelName);
                const msg = await ch.messages.fetch(messageId);
                const sent = await msg.reply(discordMessagePayload(message));
                return { success: true, messageId: sent.id, channel: ch.name };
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
        }
    }
};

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
                    const targetChannelId = loadCreds().discord?.channelId || '279381115805106176';
                    let ch = null;
                    try {
                        ch = await _client.channels.fetch(targetChannelId);
                    } catch {
                        for (const cId of _monitored.keys()) {
                            ch = await _client.channels.fetch(cId).catch(() => null);
                            if (ch) break;
                        }
                    }
                    if (!ch) return;
                    const embed = DiscordUIFactory.createSelfImprovementEmbed(proposal);
                    const row = DiscordUIFactory.createSelfImprovementActionRow(proposal.id);
                    await ch.send({ embeds: [embed], components: [row] });
                    console.log(`[Discord] 📢 Broadcasted self-improvement proposal ${proposal.id} to #${ch.name || ch.id}`);
                } catch (err) {
                    console.warn('[Discord] Failed to broadcast self-improvement proposal:', err.message);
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
        try {
            const allowedUsers = allowedDmUserIds();
            for (const userId of allowedUsers) {
                const user = await _client.users.fetch(userId).catch(() => null);
                if (!user) continue;
                const dmChannel = await user.createDM().catch(() => null);
                if (!dmChannel) continue;
                const recent = await dmChannel.messages.fetch({ limit: 5 }).catch(() => null);
                if (!recent || recent.size === 0) continue;
                const msgs = [...recent.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
                const lastMsg = msgs[msgs.length - 1];
                if (lastMsg.author.id === userId && (Date.now() - lastMsg.createdTimestamp < 30 * 60 * 1000)) {
                    console.log(`[Discord] 📬 Processing pending DM from ${user.username} received during offline window: "${lastMsg.content}"`);
                    const payload = {
                        author: user.username,
                        authorId: user.id,
                        channel: 'DM',
                        channelId: dmChannel.id,
                        content: lastMsg.content,
                        messageId: lastMsg.id,
                        guildId: null,
                        isDirectMessage: true,
                        ts: lastMsg.createdTimestamp
                    };
                    if (DiscordTool.onRespond) {
                        setImmediate(async () => {
                            try {
                                const reply = await DiscordTool.onRespond(payload);
                                if (reply) await lastMsg.reply(discordMessagePayload(reply));
                            } catch (e) {
                                console.warn('[Discord] Catch-up DM reply error:', e.message);
                            }
                        });
                    }
                }
            }
        } catch (dmErr) {
            console.warn('[Discord] Catch-up DM check failed:', dmErr.message);
        }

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

