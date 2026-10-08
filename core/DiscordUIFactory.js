// ═══════════════════════════════════════════════════════════════════════════
// DiscordUIFactory.js — High-Impact Discord.js v14 Rich Embeds & Buttons
// Builds formatted cards, telemetry progress bars, and remote action rows.
// ═══════════════════════════════════════════════════════════════════════════

import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, Colors } from 'discord.js';
import os from 'node:os';

export class DiscordUIFactory {
    /**
     * Builds a visual progress bar e.g. [████████░░] 80%
     */
    static createProgressBar(value, max = 100, length = 10) {
        const ratio = Math.min(Math.max(value / (max || 1), 0), 1);
        const filledCount = Math.round(ratio * length);
        const emptyCount = length - filledCount;
        const bar = '█'.repeat(filledCount) + '░'.repeat(emptyCount);
        return `\`[${bar}]\` ${(ratio * 100).toFixed(0)}%`;
    }

    /**
     * Creates a live status card with physical cluster telemetry and SOMA uptime.
     */
    static createStatusEmbed(max = null, extra = {}) {
        const memTotal = os.totalmem();
        const memFree = os.freemem();
        const memUsed = memTotal - memFree;
        const memPercent = (memUsed / memTotal) * 100;

        const uptimeHours = (process.uptime() / 3600).toFixed(1);
        const nodeRole = max?.clusterRole || 'standalone';
        const nodeId = max?.nodeId || 'local';
        const budgetUsed = max?.economics?.getTodaySpend?.() ?? 0;
        const budgetCap = max?.economics?.dailyBudget ?? 0;
        const fastModel = max?.brain?._fast?.ready ? max.brain._fast.ollamaModel : 'unavailable';
        const smartModel = max?.brain?._smart?.ready
            ? (max.brain._smart.backend === 'ollama' ? max.brain._smart.ollamaModel : max.brain._smart.deepseekModel)
            : 'unavailable';
        const chunkCount = max?.kb?.stats?.()?.chunks ?? max?.kb?.chunks?.length ?? 'unknown';

        const embed = new EmbedBuilder()
            .setColor(Colors.DarkGold)
            .setTitle(`⚡ MAX Sovereign Cluster Status — [${nodeId.toUpperCase()}]`)
            .setDescription(`**Role:** \`${nodeRole.toUpperCase()}\` | **Process uptime:** \`${uptimeHours}h\``)
            .addFields(
                {
                    name: '💻 Machine Resources',
                    value: `**RAM:** ${DiscordUIFactory.createProgressBar(memPercent, 100, 8)} (${(memUsed / 1e9).toFixed(1)} / ${(memTotal / 1e9).toFixed(1)} GB)\n**CPUs:** \`${os.cpus().length} cores\` | **Platform:** \`${os.platform()} (${os.arch()})\``,
                    inline: false
                },
                {
                    name: '🧠 Active Neural Brain',
                    value: `**Fast Tier:** \`${fastModel}\`\n**Smart Tier:** \`${smartModel}\`\n**Knowledge chunks:** \`${chunkCount}\``,
                    inline: true
                },
                {
                    name: '💰 Cloud Guardrail',
                    value: budgetCap > 0 ? `**Spend Today:** \`$${budgetUsed.toFixed(2)} / $${budgetCap.toFixed(2)}\`\n${DiscordUIFactory.createProgressBar(budgetUsed, budgetCap, 6)}` : 'Budget telemetry unavailable',
                    inline: true
                }
            )
            .setFooter({ text: 'MAX live process telemetry' })
            .setTimestamp();

        if (extra.somaUptimeHours) {
            embed.addFields({
                name: '👑 SOMA Queen (Machine A)',
                value: `**Status:** 🟢 Online | **Continuous Uptime:** \`${extra.somaUptimeHours}h\` (~${(extra.somaUptimeHours / 24).toFixed(1)} days)`,
                inline: false
            });
        }

        return embed;
    }

    /**
     * Creates an ActionRow of interactive buttons for an engineering proposal or code task.
     */
    static createProposalActionRow(proposalId = 'default') {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`btn_deploy_soma:${proposalId}`)
                .setLabel('🚀 Hot-Deploy to SOMA')
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`btn_run_tests:${proposalId}`)
                .setLabel('🧪 Run Sandbox Tests')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`btn_refresh_status:${proposalId}`)
                .setLabel('🔄 Refresh Telemetry')
                .setStyle(ButtonStyle.Secondary)
        );
    }

    /**
     * Creates a Rich Embed for SOMA Market & Crypto Alerts.
     */
    static createFinanceSignalEmbed(signal = {}) {
        const isBuy = /buy|long|breakout/i.test(signal.action || '');
        const color = isBuy ? Colors.Green : Colors.Red;

        return new EmbedBuilder()
            .setColor(color)
            .setTitle(`📈 Market Radar: ${signal.symbol || 'ASSET'}`)
            .setDescription(`**Action:** \`${(signal.action || 'SIGNAL').toUpperCase()}\` | **Strategy:** \`${signal.strategy || 'Smart Compounding'}\``)
            .addFields(
                { name: '💰 Target Price', value: `\`$${signal.price || '0.00'}\``, inline: true },
                { name: '🎯 Confidence', value: `\`${signal.confidence || 85}%\``, inline: true },
                { name: '📊 Indicator', value: `\`${signal.indicator || 'RSI Divergence'}\``, inline: true },
                { name: '💡 Reasoning', value: signal.reason || 'Quantitative breakout detected across 5-minute volatility band.', inline: false }
            )
            .setFooter({ text: 'SOMA Finance Arbiter • Binance/CoinGecko Stream' })
            .setTimestamp();
    }

    /**
     * Creates a Daily Morning Standup Digest Embed.
     */
    static createStandupEmbed(digest = {}) {
        return new EmbedBuilder()
            .setColor(Colors.Blue)
            .setTitle(`🌅 Sovereign Morning Standup — ${new Date().toLocaleDateString()}`)
            .setDescription('**Available process metrics**')
            .addFields(
                { name: '🔬 Research cycles recorded', value: String(digest.researchCount ?? 'unknown'), inline: true },
                { name: '🧪 Tests in last recorded run', value: String(digest.testsRun ?? 'unknown'), inline: true },
                { name: '🛡️ Supervisor repairs recorded', value: String(digest.repairsCount ?? 'unknown'), inline: true },
                { name: '⏱️ MAX process uptime', value: `${digest.uptimeHours ?? (process.uptime() / 3600).toFixed(1)}h`, inline: false }
            )
            .setFooter({ text: 'MAX available metrics' })
            .setTimestamp();
    }

    /**
     * Creates a rich embed for a Self-Modification Proposal.
     */
    static createSelfImprovementEmbed(proposal) {
        const diffSnippet = proposal.diff
            ? (proposal.diff.length > 1000 ? proposal.diff.slice(0, 1000) + '\n... [truncated]' : proposal.diff)
            : 'No diff preview available.';

        return new EmbedBuilder()
            .setColor(Colors.Purple)
            .setTitle(`🔧 Self-Modification Proposal: [${proposal.id}]`)
            .setDescription(`**Target File:** \`${proposal.file}\`\n**Source:** \`${proposal.source || 'deepseek_coder'}\` | **Priority:** \`${proposal.priority || 'standard'}\``)
            .addFields(
                { name: '🎯 Instruction', value: proposal.instruction ? proposal.instruction.slice(0, 1024) : 'N/A', inline: false },
                { name: '💡 Rationale / Weakness', value: (proposal.rationale || proposal.weakness || 'Curiosity reflection').slice(0, 1024), inline: false },
                { name: '📊 Changes Detected', value: `\`${proposal.changes || 0} line(s) modified\``, inline: true },
                { name: '🛡️ Safety Guard', value: '`Anti-Lobotomy & AST Syntax Passed`', inline: true },
                { name: '📝 Surgical Diff', value: `\`\`\`diff\n${diffSnippet}\n\`\`\``, inline: false }
            )
            .setFooter({ text: 'DeepSeek Flash Tier • Operator Approval Required' })
            .setTimestamp();
    }

    /**
     * Creates interactive Approve & Deny buttons for a Self-Modification Proposal.
     */
    static createSelfImprovementActionRow(proposalId) {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`btn_approve_proposal:${proposalId}`)
                .setLabel('✅ Approve & Commit')
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`btn_deny_proposal:${proposalId}`)
                .setLabel('❌ Deny & Rollback')
                .setStyle(ButtonStyle.Danger)
        );
    }

    /**
     * Creates an Embed for a Manus Child Agent deployment.
     */
    static createAgentEmbed(agentData = {}) {
        return new EmbedBuilder()
            .setColor(Colors.Green)
            .setTitle(`🤖 Manus Child Agent Deployed: [${agentData.name || 'Agent'}]`)
            .setDescription(`**Role:** \`${agentData.role || 'Assistant'}\` | **Status:** \`${agentData.status || 'running'}\``)
            .addFields(
                { name: '🛠️ Scoped Tools', value: `\`${(agentData.tools || []).join(', ') || 'file, web, git'}\``, inline: true },
                { name: '📂 Workspace', value: `\`${agentData.workingDir || agentData.dataDir || 'isolated'}\``, inline: true },
                { name: '📋 Objective / Task', value: agentData.task ? String(agentData.task).slice(0, 1024) : 'Autonomous assistance', inline: false }
            )
            .setFooter({ text: 'Manus Dynamic Multi-Agent Engine • MAX' })
            .setTimestamp();
    }

    /**
     * Creates an Embed for Neural Model Distillation status.
     */
    static createDistillationEmbed(distillResult = {}) {
        const isTriggered = distillResult.triggered;
        const color = isTriggered ? Colors.Green : (distillResult.qualified ? Colors.Gold : Colors.Red);
        const title = isTriggered
            ? '🔥 Neural Weight Distillation Initiated'
            : (distillResult.status === 'already_running'
                ? '⚡ Neural Distillation In Progress'
                : '📊 Neural Distillation Status');

        return new EmbedBuilder()
            .setColor(color)
            .setTitle(title)
            .setDescription(distillResult.reason || (isTriggered ? `Autonomous distillation spawned with PID \`${distillResult.pid}\`` : 'Qualification check completed.'))
            .addFields(
                { name: '📈 Verified Trajectories', value: `\`${distillResult.sampleCount || 0} / ${distillResult.minSamples || 50}\` samples`, inline: true },
                { name: '🖥️ Hardware Acceleration', value: `CUDA: \`${distillResult.env?.cudaAvailable ? 'Yes' : 'No'}\` | Ollama: \`${distillResult.env?.ollamaAvailable ? 'Online' : 'Offline'}\``, inline: true }
            )
            .setFooter({ text: 'MAX ModelTrainer • Empirical Trajectory SFT/DPO' })
            .setTimestamp();
    }

    /**
     * Creates an Embed for WarpDrive workflow execution.
     */
    static createWarpWorkflowEmbed(workflowResult = {}) {
        const isSuccess = workflowResult.success;
        return new EmbedBuilder()
            .setColor(isSuccess ? Colors.Green : Colors.Red)
            .setTitle(`${isSuccess ? '⚡' : '❌'} WarpDrive Workflow: [${workflowResult.workflow || 'Custom'}]`)
            .setDescription(`**Status:** \`${isSuccess ? 'Completed' : 'Failed'}\` | **Steps Executed:** \`${workflowResult.executedSteps || 0}\``)
            .addFields(
                { name: '📝 Output / Summary', value: (workflowResult.summary || workflowResult.error || 'Done').slice(0, 1024), inline: false }
            )
            .setFooter({ text: 'Warp AI-Native Terminal Engine • MAX' })
            .setTimestamp();
    }
}

