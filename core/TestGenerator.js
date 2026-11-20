import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { Linter } from 'eslint';

const execAsync = promisify(exec);

const TEST_GLOBALS = {
    describe: 'readonly',
    test: 'readonly',
    it: 'readonly',
    expect: 'readonly',
    beforeEach: 'readonly',
    afterEach: 'readonly',
    beforeAll: 'readonly',
    afterAll: 'readonly',
    jest: 'readonly',
    console: 'readonly',
    process: 'readonly',
    Buffer: 'readonly',
    setTimeout: 'readonly',
    clearTimeout: 'readonly',
    setInterval: 'readonly',
    clearInterval: 'readonly',
    setImmediate: 'readonly',
    clearImmediate: 'readonly',
    URL: 'readonly',
    URLSearchParams: 'readonly',
    fetch: 'readonly',
    AbortController: 'readonly',
    AbortSignal: 'readonly',
    TextEncoder: 'readonly',
    TextDecoder: 'readonly',
    globalThis: 'readonly',
    crypto: 'readonly'
};

/**
 * TestGenerator — Autonomous unit test writer, static verifier, and runner.
 * Synthesizes verified Jest ESM unit tests inside test/unit/ so MAX can prove
 * baseline behavior before attempting autonomous self-edits.
 */
export class TestGenerator {
    constructor(max, config = {}) {
        this.max = max;
        this.rootDir = path.resolve(config.rootDir || process.cwd());
        this.testDir = path.resolve(config.testDir || path.join(this.rootDir, 'test', 'unit'));
        this.testRunner = config.testRunner || null;
    }

    async initialize() {
        await fs.mkdir(this.testDir, { recursive: true });
    }

    /**
     * Mirror source file paths cleanly into test/unit/ with path traversal protection.
     */
    resolveTestPath(targetFile) {
        if (!targetFile || typeof targetFile !== 'string') {
            throw new Error('targetFile must be a non-empty relative path');
        }

        const rootResolved = path.resolve(this.rootDir);
        const targetAbs = path.resolve(rootResolved, targetFile);
        const relCheck = path.relative(rootResolved, targetAbs);
        if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
            throw new Error(`Path traversal rejected: ${targetFile}`);
        }

        const relTarget = relCheck.replace(/\\/g, '/');
        const testFileName = relTarget.replace(/\.(js|mjs|cjs)$/, '.test.js');
        const testPath = path.join(this.testDir, testFileName);
        const relTestPath = path.relative(rootResolved, testPath).replace(/\\/g, '/');

        let importPath = path.relative(path.dirname(testPath), targetAbs).replace(/\\/g, '/');
        if (!importPath.startsWith('.')) {
            importPath = `./${importPath}`;
        }

        return { targetAbs, relTarget, testPath, relTestPath, importPath };
    }

    _normalizeJest30Matchers(code) {
        const replacements = [
            [/\.toThrowError\s*\(/g, '.toThrow('],
            [/\.toBeCalled\s*\(/g, '.toHaveBeenCalled('],
            [/\.toBeCalledTimes\s*\(/g, '.toHaveBeenCalledTimes('],
            [/\.toBeCalledWith\s*\(/g, '.toHaveBeenCalledWith('],
            [/\.lastCalledWith\s*\(/g, '.toHaveBeenLastCalledWith('],
            [/\.toReturn\s*\(/g, '.toHaveReturned('],
            [/\.toReturnWith\s*\(/g, '.toHaveReturnedWith(']
        ];
        let out = String(code || '');
        for (const [pattern, repl] of replacements) {
            out = out.replace(pattern, repl);
        }
        return out;
    }

    _lintTestCode(testCode) {
        const linter = new Linter({ configType: 'flat' });
        const messages = linter.verify(testCode, [{
            languageOptions: {
                ecmaVersion: 'latest',
                sourceType: 'module',
                globals: TEST_GLOBALS
            },
            rules: {
                'no-undef': 'error',
                'no-const-assign': 'error',
                'no-dupe-keys': 'error',
                'no-unreachable': 'error'
            }
        }]);

        const errors = messages.filter(m => m.severity === 2);
        if (errors.length > 0) {
            return {
                ok: false,
                error: errors.slice(0, 5).map(e => `L${e.line}:${e.column} [${e.ruleId}] ${e.message}`).join('\n')
            };
        }
        return { ok: true };
    }

    _checkSyntax(testPath) {
        return new Promise(resolve => {
            const proc = spawn(process.execPath, ['--check', testPath], { timeout: 10_000, windowsHide: true });
            let stderr = '';
            proc.stderr.on('data', d => { stderr += d.toString(); });
            proc.on('close', code => resolve({ ok: code === 0, error: stderr.trim() }));
            proc.on('error', err => resolve({ ok: false, error: err.message }));
        });
    }

    async _runJest(testPath, relTestPath) {
        if (typeof this.testRunner === 'function') {
            return await this.testRunner(testPath, relTestPath);
        }

        const repoRoot = existsSync(path.join(this.rootDir, 'node_modules', 'jest', 'bin', 'jest.js'))
            ? this.rootDir
            : process.cwd();
        const jestBin = path.join(repoRoot, 'node_modules', 'jest', 'bin', 'jest.js');
        const pattern = testPath.replace(/\\/g, '/');

        return new Promise(resolve => {
            const proc = spawn(
                process.execPath,
                ['--experimental-vm-modules', jestBin, '--runInBand', '--forceExit', pattern],
                { cwd: repoRoot, timeout: 45_000, windowsHide: true }
            );
            let stdout = '';
            let stderr = '';
            proc.stdout.on('data', d => { stdout += d.toString(); });
            proc.stderr.on('data', d => { stderr += d.toString(); });
            proc.on('close', code => resolve({
                ok: code === 0,
                error: code === 0 ? null : (stderr || stdout).trim().slice(-1200)
            }));
            proc.on('error', err => resolve({ ok: false, error: err.message }));
        });
    }

    /**
     * Generate a Jest ESM unit test into test/unit/, validate syntax + static scope,
     * and verify it passes against the baseline unmodified source file.
     * Cleans up any broken file if all attempts fail.
     */
    async synthesizeAndVerifyTest(targetFile, {
        instruction = 'Write a focused Jest ESM unit test covering core exports and edge cases.',
        maxRetries = 3,
        overwrite = false
    } = {}) {
        if (!this.max?.brain?._ready) {
            return { success: false, error: 'Brain not ready.' };
        }

        const { targetAbs, relTarget, testPath, relTestPath, importPath } = this.resolveTestPath(targetFile);
        if (!overwrite && existsSync(testPath)) {
            return { success: true, existing: true, created: false, testFile: relTestPath, testPath };
        }

        const sourceCode = (await fs.readFile(targetAbs, 'utf8')).slice(0, 8000);
        await fs.mkdir(path.dirname(testPath), { recursive: true });

        let feedback = '';
        let lastStage = 'generation';
        let lastError = 'No valid test generated';
        const startedAt = Date.now();

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            const prompt = [
                'You are an expert JavaScript test engineer writing a Jest ESM unit test.',
                `TARGET FILE: ${relTarget}`,
                `EXACT IMPORT PATH TO USE: ${importPath}`,
                '',
                'SOURCE CODE (truncated to 8KB if large):',
                '```javascript',
                sourceCode,
                '```',
                '',
                `INSTRUCTION: ${instruction}`,
                feedback ? `\nPREVIOUS ATTEMPT FAILED (${lastStage}):\n${feedback}\nFix this exact issue.\n` : '',
                'REQUIREMENTS:',
                `1. Import the target module cleanly using '${importPath}' (or named exports from it).`,
                '2. Use ESM syntax (`import`), global `describe` / `test` / `expect`, and Jest 30 matchers (use `.toThrow(...)`, NEVER `.toThrowError(...)`).',
                '3. Do not leave open handles/timers. Include 2-4 deterministic test cases.',
                '4. Return ONLY valid JavaScript code for the test file. No prose explanation.'
            ].filter(Boolean).join('\n');

            let testCode = '';
            try {
                const res = await this.max.brain.think(prompt, {
                    tier: 'code',
                    temperature: 0.15,
                    maxTokens: 1600
                });
                testCode = String(res?.text || '').trim();
                const match = testCode.match(/```(?:javascript|js|mjs)?\r?\n([\s\S]*?)```/i);
                if (match) testCode = match[1].trim();
                testCode = this._normalizeJest30Matchers(testCode);
            } catch (err) {
                lastStage = 'generation';
                lastError = err.message;
                feedback = err.message;
                continue;
            }

            if (!testCode) {
                lastStage = 'generation';
                lastError = 'Brain returned empty test code';
                feedback = lastError;
                continue;
            }

            await fs.writeFile(testPath, testCode, 'utf8');

            const syntax = await this._checkSyntax(testPath);
            if (!syntax.ok) {
                lastStage = 'syntax';
                lastError = syntax.error || 'node --check failed';
                feedback = lastError;
                continue;
            }

            const lint = this._lintTestCode(testCode);
            if (!lint.ok) {
                lastStage = 'static_analysis';
                lastError = lint.error;
                feedback = lint.error;
                continue;
            }

            const jestRes = await this._runJest(testPath, relTestPath);
            if (!jestRes.ok) {
                lastStage = 'jest';
                lastError = jestRes.error || 'Baseline Jest run failed';
                feedback = lastError;
                continue;
            }

            return {
                success: true,
                created: true,
                existing: false,
                attempts: attempt,
                testFile: relTestPath,
                testPath,
                durationMs: Date.now() - startedAt,
                code: testCode
            };
        }

        // Remove broken test file so failed synthesis never pollutes the repo
        await fs.unlink(testPath).catch(() => {});
        return {
            success: false,
            created: false,
            attempts: maxRetries,
            testFile: relTestPath,
            stage: lastStage,
            error: lastError
        };
    }

    /**
     * Tool Action: Generate and verify a unit test for a specific file.
     */
    async generateTest({ targetFile, instruction = 'Write a focused Jest ESM unit test covering core exports and edge cases.', overwrite = false }) {
        return this.synthesizeAndVerifyTest(targetFile, { instruction, overwrite });
    }

    /**
     * Tool Action: Run a targeted test file or the full test suite.
     */
    async runTests({ testFile = null } = {}) {
        console.log(`[TestGenerator] 🏃 Running ${testFile ? testFile : 'test suite'}...`);
        try {
            if (testFile) {
                const { testPath, relTestPath } = testFile.endsWith('.test.js')
                    ? { testPath: path.resolve(this.rootDir, testFile), relTestPath: testFile }
                    : this.resolveTestPath(testFile);
                const res = await this._runJest(testPath, relTestPath);
                return { success: res.ok, testFile: relTestPath, error: res.error || null };
            }
            const { stdout, stderr } = await execAsync('npm test', { windowsHide: true });
            return { success: true, output: stdout + stderr };
        } catch (err) {
            return { success: false, output: (err.stdout || '') + (err.stderr || ''), error: err.message };
        }
    }

    asTool() {
        return {
            name: 'lab',
            description: 'The testing lab. Use this to generate, verify, and run unit tests for your code.',
            actions: {
                generate: async (params) => await this.generateTest(params),
                run:      async (params = {}) => await this.runTests(params)
            }
        };
    }
}
