// ═══════════════════════════════════════════════════════════════════════════
// AgentFactory.js — Autonomous Multi-Agent Synthesis & Lifecycle Engine
//
// The Manus AI Pillar: Enables MAX to dynamically synthesize, sandbox-test,
// and deploy specialized child micro-agents on the fly with least-privilege
// tool manifests, isolated memory scratchpads, and goal tracking.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ToolRegistry } from '../tools/ToolRegistry.js';
import { FileTools } from '../tools/FileTools.js';
import { ShellTool } from '../tools/ShellTool.js';
import { WebTool } from '../tools/WebTool.js';
import { GitTool } from '../tools/GitTool.js';
import { KnowledgeTool } from '../tools/KnowledgeTool.js';
import { BrowserTool } from '../tools/BrowserTool.js';
import { Brain } from './Brain.js';
import { DriveSystem } from './DriveSystem.js';
import { Heartbeat } from './Heartbeat.js';
import { AgentLoop } from './AgentLoop.js';
import { GoalEngine } from './GoalEngine.js';
import { MaxMemory } from '../memory/MaxMemory.js';
import { KnowledgeBase } from '../memory/KnowledgeBase.js';
import { OutcomeTracker } from './OutcomeTracker.js';
import { SkillLibrary } from './SkillLibrary.js';
import { IdentityCore } from './IdentityCore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TOOL_PROVIDERS = {
    file: FileTools,
    shell: ShellTool,
    web: WebTool,
    git: GitTool,
    knowledge: KnowledgeTool,
    browser: BrowserTool,
};

/**
 * ChildAgent — An autonomous, scoped micro-agent instantiated by AgentFactory.
 */
export class ChildAgent {
    constructor({ blueprint, parent = null, economics = null, baseDir = null }) {
        this.blueprint = blueprint;
        this.parent = parent;
        this.economics = economics || parent?.economics;
        this.name = blueprint.name;
        this.role = blueprint.role || 'Autonomous Sub-Agent';
        this._ready = false;
        this._context = [];

        // Dedicated persistent directory in .max/agents/<name>
        const rootDir = baseDir || path.join(process.cwd(), '.max', 'agents');
        this.dataDir = path.join(rootDir, this.name);
        if (!fs.existsSync(this.dataDir)) {
            fs.mkdirSync(this.dataDir, { recursive: true });
        }

        // Initialize scoped tool registry (least-privilege)
        this.tools = new ToolRegistry();
        this._registerScopedTools(blueprint.tools || ['file', 'web']);

        // Specialized Brain with designated model tier
        this.brain = new Brain(this, {
            tier: blueprint.modelTier || 'fast',
            temperature: blueprint.temperature ?? 0.3
        });

        // Dedicated internal cognitive & autonomous loops
        this.drive = new DriveSystem(blueprint.drive || {});
        this.memory = new MaxMemory({
            dbPath: path.join(this.dataDir, 'memory.db'),
            vectorPath: path.join(this.dataDir, 'vectors.json')
        });
        this.kb = new KnowledgeBase({
            dbPath: path.join(this.dataDir, 'knowledge.db')
        });
        this.outcomes = new OutcomeTracker({
            storageDir: path.join(this.dataDir, 'outcomes')
        });
        this.goals = new GoalEngine(this.brain, this.outcomes, this.memory, {
            storageDir: this.dataDir,
            maxActive: blueprint.maxActiveGoals || 5
        });
        this.skills = new SkillLibrary();
        this.agentLoop = new AgentLoop(this, blueprint.agentLoop || {});
        this.heartbeat = new Heartbeat(this, {
            intervalMs: blueprint.heartbeatMs || 60000
        });

        this.systemPrompt = this._assembleChildPrompt();
    }

    _registerScopedTools(toolNames) {
        const selected = Array.isArray(toolNames) ? toolNames : ['file', 'web'];
        const includeAll = selected.includes('all') || selected.includes('*');

        for (const [key, toolDef] of Object.entries(TOOL_PROVIDERS)) {
            if (includeAll || selected.includes(key)) {
                try {
                    this.tools.register(toolDef);
                } catch (err) {
                    console.warn(`[ChildAgent:${this.name}] Could not register tool ${key}:`, err.message);
                }
            }
        }
    }

    _assembleChildPrompt() {
        const baseIdentity = IdentityCore.getImmutableIdentity();
        const safetyRules = IdentityCore.getSafetyRules();
        const roleInstructions = `
[SPECIALIZED CHILD AGENT ROLE: ${this.name.toUpperCase()}]
Role: ${this.role}
Directives:
${this.blueprint.directives || '- Focus exclusively on your assigned domain and report verified results back to parent MAX.'}
- Follow least-privilege principles and communicate through concrete tool execution.`;

        return `${baseIdentity}\n\n${safetyRules}\n\n${roleInstructions}\n\n[AVAILABLE TOOLS]\n${this.tools.buildManifest()}`;
    }

    async initialize() {
        console.log(`[ChildAgent:${this.name}] 🚀 Initializing child agent (${this.role})...`);
        try {
            await this.memory?.initialize?.();
        } catch {}
        try {
            this.goals.initialize();
        } catch {}
        this._ready = true;
        return this;
    }

    /**
     * Relays execution reports back to parent MAX and appends to local reports ledger.
     */
    say(text, source = '') {
        const report = {
            from: this.name,
            role: this.role,
            text,
            source,
            timestamp: new Date().toISOString()
        };

        const ledgerPath = path.join(this.dataDir, 'reports.jsonl');
        try {
            fs.appendFileSync(ledgerPath, JSON.stringify(report) + '\n');
        } catch {}

        if (this.parent && typeof this.parent.emit === 'function') {
            this.parent.emit('child_agent_message', report);
        }

        this.heartbeat?.emit('message', report);
    }

    getStatus() {
        let memStats = { totalMemories: 0, vectorCount: 0 };
        try {
            if (this.memory?._ready) memStats = this.memory.getStats();
        } catch {}

        return {
            name: this.name,
            role: this.role,
            ready: this._ready,
            dataDir: this.dataDir,
            tools: this.tools.list().map(t => t.name),
            brain: this.brain.getStatus(),
            drive: this.drive.getStatus(),
            memory: memStats,
            goals: this.goals.getStatus(),
        };
    }

    async shutdown() {
        this.heartbeat?.stop();
        this._ready = false;
        console.log(`[ChildAgent:${this.name}] 🛑 Shut down.`);
        return true;
    }
}

/**
 * AgentFactory — Synthesizes, verifies, and stores specialized child agents.
 */
export class AgentFactory {
    constructor(max = null, options = {}) {
        this.max = max;
        this.options = options;
        this.baseDir = options.baseDir || path.join(process.cwd(), '.max', 'agents');
        if (!fs.existsSync(this.baseDir)) {
            fs.mkdirSync(this.baseDir, { recursive: true });
        }
    }

    /**
     * Synthesizes a structured child agent blueprint from natural language parameters.
     */
    synthesizeBlueprint({
        name,
        role = 'Specialized Engineering Sub-Agent',
        goal = null,
        tools = ['file', 'web'],
        directives = '',
        modelTier = 'fast',
        temperature = 0.3,
        maxActiveGoals = 5
    } = {}) {
        if (!name || typeof name !== 'string') {
            throw new Error('Child agent blueprint requires a valid name string');
        }

        const sanitizedName = name.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
        if (!sanitizedName) throw new Error('Invalid agent name after sanitization');

        const blueprint = {
            name: sanitizedName,
            role: role.trim(),
            goal: goal ? goal.trim() : null,
            tools: Array.isArray(tools) ? tools : ['file', 'web'],
            directives: directives ? directives.trim() : `- Execute assigned tasks with high fidelity within the ${role} domain.`,
            modelTier: ['fast', 'smart', 'code'].includes(modelTier) ? modelTier : 'fast',
            temperature: Math.min(1.0, Math.max(0.0, temperature)),
            maxActiveGoals: Math.max(1, maxActiveGoals),
            createdAt: Date.now(),
            version: '1.0.0'
        };

        return blueprint;
    }

    /**
     * Instantiates and prepares a ChildAgent from a blueprint.
     */
    async createAgent(blueprint, options = {}) {
        const bp = blueprint.name ? blueprint : this.synthesizeBlueprint(blueprint);
        const agentDir = path.join(this.baseDir, bp.name);
        if (!fs.existsSync(agentDir)) {
            fs.mkdirSync(agentDir, { recursive: true });
        }

        // Persist blueprint on disk
        const bpFile = path.join(agentDir, 'blueprint.json');
        fs.writeFileSync(bpFile, JSON.stringify(bp, null, 2), 'utf8');

        const agent = new ChildAgent({
            blueprint: bp,
            parent: this.max,
            economics: this.max?.economics,
            baseDir: this.baseDir,
            ...options
        });

        await agent.initialize();

        // Inject initial seed goal if specified in the blueprint
        if (bp.goal) {
            agent.goals.addGoal({
                title: bp.goal,
                description: `Primary directive assigned during blueprint instantiation (${bp.role}).`,
                source: 'blueprint',
                priority: 0.9
            });
        }

        console.log(`[AgentFactory] 🏭 Synthesized and deployed ChildAgent: "${bp.name}" [tools: ${bp.tools.join(', ')}]`);
        return agent;
    }

    /**
     * Pre-flight verification: Ensures the child agent boots, registers required tools,
     * and passes an objective sanity check.
     */
    async verifyAgent(agent) {
        if (!agent || !agent._ready) {
            return { success: false, error: 'Agent failed to initialize into ready state.' };
        }

        const registeredTools = agent.tools.list().map(t => t.name);
        const requiredTools = (agent.blueprint.tools || []).filter(t => t !== '*' && t !== 'all');
        const missingTools = requiredTools.filter(t => !registeredTools.includes(t));

        if (missingTools.length > 0) {
            return {
                success: false,
                error: `Agent is missing required tools: ${missingTools.join(', ')}`
            };
        }

        return {
            success: true,
            name: agent.name,
            role: agent.role,
            toolsCount: registeredTools.length,
            tools: registeredTools,
            modelTier: agent.blueprint.modelTier
        };
    }

    /**
     * Rehydrates a child agent from its saved blueprint on disk.
     */
    async bootFromBlueprint(name, options = {}) {
        const bpFile = path.join(this.baseDir, name, 'blueprint.json');
        if (!fs.existsSync(bpFile)) {
            throw new Error(`Blueprint for agent "${name}" not found at ${bpFile}`);
        }

        const bp = JSON.parse(fs.readFileSync(bpFile, 'utf8'));
        return this.createAgent(bp, options);
    }

    /**
     * Lists all saved child agent blueprints in storage.
     */
    listBlueprints() {
        if (!fs.existsSync(this.baseDir)) return [];
        const entries = fs.readdirSync(this.baseDir, { withFileTypes: true });
        const blueprints = [];

        for (const entry of entries) {
            if (entry.isDirectory()) {
                const bpPath = path.join(this.baseDir, entry.name, 'blueprint.json');
                if (fs.existsSync(bpPath)) {
                    try {
                        blueprints.push(JSON.parse(fs.readFileSync(bpPath, 'utf8')));
                    } catch {}
                }
            }
        }

        return blueprints;
    }
}
