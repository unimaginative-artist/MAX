
import path from 'path';
import fs from 'fs/promises';

/**
 * DiagnosticsSystem — Runs background scanners to feed the Goal Economy.
 * Section 8 of Architecture Notes.
 */
export class DiagnosticsSystem {
    constructor(max, config = {}) {
        this.max = max;
        this.workspaceRoot = config.workspaceRoot || max?.workspaceRoot || null;
        this.scanners = [
            this._scanPerformance.bind(this),
            this._scanTestCoverage.bind(this),
            this._scanSecurity.bind(this),
            this._scanSomaKernel.bind(this),
            this._scanMemoryPressure.bind(this)
        ];
    }

    /**
     * Section 8: MemoryScanner.
     * Detects high memory pressure.
     */
    async _scanMemoryPressure() {
        const os = await import('os');
        const free = os.freemem() / 1024 / 1024;
        if (free < 500) {
            const freeStr = typeof free === 'number' ? free.toFixed(0) : 'unknown';
            this.max.goals.addGoal({
                title: 'Memory Pressure: Low free RAM — check for leaks',
                description: `System reported ${freeStr}MB free RAM (< 500MB threshold). Inspect Node heap and active processes for memory leaks.`,
                priority: 0.8,
                source: 'memory_scanner',
                type: 'optimization'
            });
        }

    }

    async runAll() {
        console.log('[Diagnostics] 🔍 Running system-wide architectural audit...');
        // Run all scanners in parallel so slow ones don't block the pass
        await Promise.allSettled(this.scanners.map(s => s())).then(results => {
            results.forEach((r, i) => {
                if (r.status === 'rejected') {
                    console.error(`[Diagnostics] Scanner #${i} failed: ${r.reason?.message || r.reason}`);
                }
            });
        });
    }

    /**
     * Section 8: PerformanceScanner.
     * Identifies slow turns and reasoning bottlenecks.
     */
    async _scanPerformance() {
        const outcomes = this.max.outcomes?.getStats();
        if (!outcomes || outcomes.total < 5) return;

        if (outcomes.avgLatency > 15000) {
            const latStr = typeof outcomes.avgLatency === 'number' ? outcomes.avgLatency.toFixed(0) : 'unknown';
            this.max.goals.addGoal({
                title: `Optimize reasoning latency (Current avg: ${latStr}ms)`,
                priority: 0.75,
                source: 'performance_scanner',
                type: 'optimization'
            });
        }
    }

    /**
     * Section 8: TestScanner.
     * Finds mission-critical files without tests.
     */
    async _scanTestCoverage() {
        const rootDir = path.resolve(this.workspaceRoot || process.cwd());
        const coreDir = path.join(rootDir, 'core');
        const searchRoots = [
            path.join(rootDir, 'test', 'unit'),
            path.join(rootDir, 'tests')
        ];

        const existingTestNames = new Set();
        const importedCoreFiles = new Set();

        const walkTests = async (dir) => {
            const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
            for (const entry of entries) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    await walkTests(full);
                } else if (entry.isFile() && /\.(?:test|spec)\.[mc]?[jt]sx?$/i.test(entry.name)) {
                    existingTestNames.add(entry.name.toLowerCase());
                    const src = await fs.readFile(full, 'utf8').catch(() => '');
                    for (const m of src.matchAll(/core\/([\w\-]+\.js)/g)) {
                        importedCoreFiles.add(m[1].toLowerCase());
                    }
                }
            }
        };

        for (const sr of searchRoots) {
            await walkTests(sr);
        }

        const files = await fs.readdir(coreDir).catch(() => []);
        let goalsQueued = 0;
        const MAX_TEST_GOALS = 3;  // cap: don't flood the goal queue

        for (const file of files) {
            if (goalsQueued >= MAX_TEST_GOALS) break;
            // Skip non-JS files, misplaced *.test.js/*.spec.js files, and barrel index files
            if (!file.endsWith('.js') || /\.(?:test|spec)\.js$/i.test(file) || file === 'index.js') continue;

            const testFile = file.replace(/\.js$/i, '.test.js');
            const specFile = file.replace(/\.js$/i, '.spec.js');
            const hasTest = existingTestNames.has(testFile.toLowerCase())
                || existingTestNames.has(specFile.toLowerCase())
                || importedCoreFiles.has(file.toLowerCase());

            if (!hasTest) {
                this.max.goals.addGoal({
                    title: `Improve test coverage: Create unit test for core/${file}`,
                    description: `Write behavioral Jest unit tests in test/unit/core/${testFile} importing ../../../core/${file}. Do NOT modify core/${file}.`,
                    priority: 0.6,
                    source: 'test_scanner',
                    type: 'testing'
                });
                goalsQueued++;
            }
        }
    }

    /**
     * Section 8: SecurityScanner.
     * Scans for secrets or unsafe patterns.
     */
    async _scanSecurity() {
        // Scan for accidentally committed real secrets (not placeholders — those are intentional).
        // Placeholder strings like "your-openai-key-here" are valid config defaults — flagging them
        // as a goal is useless because MAX has no key to substitute without the user providing one.
        // If the user says "here's my key: sk-...", MAX can write it directly via file:write.
        const envPath = path.join(process.cwd(), 'config', 'api-keys.env');
        const content = await fs.readFile(envPath, 'utf8').catch(() => '');

        // Flag lines that look like real exposed keys: sk-... / AIza... / hf_... etc.
        // Skip comment lines and lines that are clearly placeholders.
        const realKeyPattern = /^[A-Z_]+=(?:sk-[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_\-]{30,}|hf_[A-Za-z0-9]{20,})/m;
        const lines = content.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
        const exposedLine = lines.find(l => realKeyPattern.test(l));

        if (exposedLine) {
            this.max.goals.addGoal({
                title: "Security: Real API key detected in config/api-keys.env — consider moving to env var",
                priority: 0.5,  // informational — lower priority, human must decide
                source: 'security_scanner',
                type: 'security'
            });
        }
    }

    /**
     * SOMA Kernel Scanner.
     * MAX reaches out to SOMA to see if the kernel needs engineering work.
     */
    async _scanSomaKernel() {
        if (!this.max.soma?.available) return;

        const discoveries = await this.max.soma.auditSoma();
        if (discoveries && discoveries.length > 0) {
            for (const d of discoveries) {
                this.max.goals.addGoal({
                    ...d,
                    source: 'soma_kernel_scanner'
                });
            }
        }
    }
}
