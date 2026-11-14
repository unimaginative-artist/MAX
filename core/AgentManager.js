// ═══════════════════════════════════════════════════════════════════════════
// AgentManager.js — MAX's orchestration layer for child agents
// 
// Tracks and manages instances of child agents (like Agent0). 
// Prevents redundant boots and allows for shared resource management.
// ═══════════════════════════════════════════════════════════════════════════

import path from 'path';
import { fileURLToPath } from 'url';
import { Choko } from '../Choko/Agent.js';
import { AgentFactory } from './AgentFactory.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export class AgentManager {
    constructor(max) {
        this.max = max;
        this.agents = new Map(); // name -> agent instance
        this.factory = new AgentFactory(max);
    }

    /**
     * Boot up a child agent by name or blueprint.
     */
    async boot(name = 'Choko', config = {}) {
        if (this.agents.has(name)) {
            console.log(`[AgentManager] 🤖 Agent "${name}" is already online.`);
            return this.agents.get(name);
        }

        console.log(`[AgentManager] 🤖 Booting child agent: ${name}...`);

        let agent;
        if (name === 'Choko') {
            agent = new Choko({
                ...config,
                userName: this.max.profile?.getName() || 'User',
                economics: this.max.economics
            });
        } else if (config.blueprint) {
            agent = await this.factory.createAgent(config.blueprint, config);
        } else {
            try {
                agent = await this.factory.bootFromBlueprint(name, config);
            } catch (err) {
                throw new Error(`Unknown agent type or missing blueprint for: ${name} (${err.message})`);
            }
        }

        await agent.initialize();
        this.agents.set(name, agent);
        
        return agent;
    }

    /**
     * Synthesize, verify, and deploy a new child agent from specification in one step.
     */
    async createAndDeploy(spec) {
        const blueprint = this.factory.synthesizeBlueprint(spec);
        const agent = await this.factory.createAgent(blueprint);
        const verification = await this.factory.verifyAgent(agent);
        if (!verification.success) {
            await agent.shutdown();
            throw new Error(`Child agent "${blueprint.name}" failed verification: ${verification.error}`);
        }
        this.agents.set(blueprint.name, agent);
        console.log(`[AgentManager] ✅ Deployed child agent "${blueprint.name}" (${blueprint.role})`);
        return agent;
    }

    /**
     * List all saved agent blueprints.
     */
    listBlueprints() {
        return this.factory.listBlueprints();
    }

    /**
     * Orchestrate an end-to-end task execution using a dynamically forged team of child agents (Manus-style).
     * 1. Decomposes the high-level goal into specialized roles (scout, coder, auditor, verifier, synthesizer, etc.).
     * 2. Forges child agent instances with specialized system prompts and tools.
     * 3. Orchestrates execution across teammates, passing context and accumulating findings/artifacts.
     * 4. Synthesizes final team deliverables and safely cleans up temporary agents.
     *
     * @param {string} goalPrompt - High level goal to accomplish.
     * @param {Object} options - Configuration overrides (useSandbox, maxStepsPerAgent, etc.)
     * @returns {Promise<Object>} Execution report with team breakdown, subtask outputs, and final artifacts.
     */
    async executeTaskWithTeam(goalPrompt, options = {}) {
        const teamBlueprints = await this.factory.decomposeTaskToTeam(goalPrompt, options);
        const teamMap = await this.factory.forgeTeam(teamBlueprints, {
            ...options,
            sandboxDir: options.sandboxDir || options.cwd
        });
        const team = Array.from(teamMap.values());

        const startTime = Date.now();
        const results = [];
        let accumulatedContext = `Overall Goal: ${goalPrompt}\n`;

        console.log(`[AgentManager] 🚀 Executing team mission for goal: "${goalPrompt.substring(0, 60)}..." with ${team.length} agents`);

        try {
            for (let i = 0; i < team.length; i++) {
                const member = team[i];
                const subtaskPrompt = member.blueprint?.goal || goalPrompt;
                console.log(`[AgentManager] 👥 Step ${i + 1}/${team.length}: ${member.name} (${member.role}) starting subtask...`);
                
                const taskInput = `Assigned Subtask: ${subtaskPrompt}\n\nAccumulated Context From Previous Steps:\n${accumulatedContext}`;
                let runResult;

                if (options.useSandbox) {
                    runResult = await member.executeInSandbox(taskInput, {
                        ...options,
                        candidateId: options.candidateId || `team_${member.name.toLowerCase()}`
                    });
                } else {
                    runResult = await member.executeTask(taskInput, options);
                }

                results.push({
                    name: member.name,
                    role: member.role,
                    goal: subtaskPrompt,
                    result: runResult
                });

                accumulatedContext += `\n--- Output from ${member.name} (${member.role}) ---\n${runResult.summary || runResult.output || runResult.error || 'Done'}\n`;
            }

            const durationMs = Date.now() - startTime;
            const allSuccess = results.every(r => r.result?.success !== false);

            return {
                success: allSuccess,
                goalPrompt,
                teamSize: team.length,
                durationMs,
                results,
                finalSummary: results.length > 0 ? (results[results.length - 1].result.summary || results[results.length - 1].result.output || 'No output') : 'No output',
                accumulatedContext
            };
        } finally {
            if (options.autoCleanup !== false) {
                for (const member of team) {
                    try {
                        await member.shutdown();
                    } catch (_) {}
                }
            }
        }
    }

    /**
     * Inject a goal directly into a child agent's queue.
     */
    async injectGoal(name, goal) {
        const agent = this.agents.get(name);
        if (!agent) throw new Error(`Agent "${name}" not found or not online.`);

        console.log(`[AgentManager] 💉 Injecting goal into ${name}: "${goal.title}"`);
        
        // Add to child's goal engine
        const id = agent.goals.addGoal({
            ...goal,
            source: 'parent'
        });

        // Trigger child's loop immediately
        setImmediate(() => agent.agentLoop?.runCycle().catch(() => {}));

        return id;
    }

    /**
     * Get an active agent instance.
     */
    get(name) {
        return this.agents.get(name);
    }

    /**
     * List all active agents.
     */
    list() {
        return Array.from(this.agents.keys()).map(name => {
            const agent = this.agents.get(name);
            return {
                name,
                status: agent.getStatus(),
                activeGoals: agent.goals?.listActive() || []
            };
        });
    }

    /**
     * Shut down an agent.
     */
    async shutdown(name) {
        const agent = this.agents.get(name);
        if (agent) {
            agent.heartbeat?.stop();
            this.agents.delete(name);
            console.log(`[AgentManager] 🤖 Agent "${name}" shut down.`);
            return true;
        }
        return false;
    }

    getStatus() {
        return {
            activeCount: this.agents.size,
            agents: this.list()
        };
    }
}
