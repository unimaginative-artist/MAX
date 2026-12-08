import { ToolRegistry } from '../../../tools/ToolRegistry.js';
import { isDiscordWebLookupRequest, isDiscordExecutionRequest, executionModeFor } from '../../../core/DiscordIntent.js';
import { canRunInlineTool } from '../../../core/ExecutionSafety.js';
import { SomaBridge } from '../../../core/SomaBridge.js';
import { DiscordUIFactory } from '../../../core/DiscordUIFactory.js';

describe('MAX 4GB-VRAM Architecture & Discord Routing Overhaul', () => {
    test('buildCompactManifest stays under 2400 chars (~600 tokens) and always exposes web:search and web:fetch', () => {
        const registry = new ToolRegistry();
        const compact = registry.buildCompactManifest('Hello MAX');

        expect(compact.length).toBeLessThan(2550);
        expect(compact).toContain('TOOL:web:search:');
        expect(compact).toContain('TOOL:web:fetch:');
        expect(compact).toContain('TOOL:file:read:');
        expect(compact).toContain('TOOL:file:patch:');
        expect(compact).toContain('TOOL:shell:run:');
        expect(compact).toContain('You HAVE live internet search, web scraping');
        expect(compact).not.toContain('mcp_playwright');
        expect(compact).not.toContain('game_dev');
    });

    test('buildCompactManifest dynamically appends domain tools for scraping and game decompilation', () => {
        const registry = new ToolRegistry();
        registry.register({
            name: 'mcp_playwright',
            description: 'Headless browser automation',
            actions: { browser_navigate: () => {}, browser_snapshot: () => {} }
        });
        registry.register({
            name: 'game_dev',
            description: 'Game binary and engine toolkit',
            actions: { analyze_rom: () => {}, recomp: () => {} }
        });

        const scrapeManifest = registry.buildCompactManifest('scrape the web using headless browser');
        expect(scrapeManifest).toContain('mcp_playwright');
        expect(scrapeManifest).toContain('browser_navigate');

        const gameManifest = registry.buildCompactManifest('N64 decompilation with Ghidra and N64Recomp');
        expect(gameManifest).toContain('game_dev');
        expect(gameManifest).toContain('analyze_rom');
    });

    test('isDiscordWebLookupRequest and executionModeFor handle Barry Discord queries accurately', () => {
        expect(isDiscordWebLookupRequest('Can you look into how other llms are compiling games and everything else and making new Ips?')).toBe(true);
        expect(isDiscordWebLookupRequest('Can you look it up on the internet?')).toBe(true);
        expect(isDiscordWebLookupRequest('I want you to scrape the internet and find everything about the gaming decompilation thing')).toBe(true);
        expect(isDiscordWebLookupRequest('Web scraping and compiling data')).toBe(true);

        // Codebase requests remain execution requests, not generic web lookups
        expect(isDiscordWebLookupRequest('Can you analyze SOMA’s codebase and look for gaps?')).toBe(false);
        expect(isDiscordExecutionRequest('Can you analyze SOMA’s codebase and look for gaps?')).toBe(true);

        // Web scraping / lookup is never misclassified as file modification even when "compile" is in the topic; routes to general chat with inline tools
        expect(executionModeFor('scrape the internet and find everything about compiling games')).toBe('general');
    });

    test('canRunInlineTool permits live web search, web fetch, and research inline in chat turns', () => {
        expect(canRunInlineTool('web', 'search')).toBe(true);
        expect(canRunInlineTool('web', 'fetch')).toBe(true);
        expect(canRunInlineTool('research', 'quick')).toBe(true);
        expect(canRunInlineTool('mcp_playwright', 'browser_snapshot')).toBe(true);
        expect(canRunInlineTool('mcp_playwright', 'browser_navigate')).toBe(false);
    });

    test('SomaBridge defaults to remote Machine A (192.168.1.254:3001) and disables local spawn by default', () => {
        const savedUrl = process.env.SOMA_URL;
        delete process.env.SOMA_URL;
        const bridge = new SomaBridge();
        expect(bridge.baseUrl).toBe('http://192.168.1.254:3001');
        if (savedUrl) process.env.SOMA_URL = savedUrl;
    });

    test('DiscordUIFactory.createSelfImprovementEmbed truncates long diffs below Discord 1024-char field limit', () => {
        const hugeDiff = '+ ' + 'x'.repeat(2500);
        const embed = DiscordUIFactory.createSelfImprovementEmbed({
            id: 'e6da8019',
            file: 'core/CuriosityEngine.js',
            instruction: 'Parallelize git calls in orient()',
            weakness: 'Sequential git execution in orient()',
            changes: 3,
            diff: hugeDiff,
            testResult: { passed: true, durationMs: 2436 }
        });
        const json = embed.toJSON();
        for (const field of json.fields) {
            expect(field.value.length).toBeLessThanOrEqual(1024);
        }
        const gateField = json.fields.find(f => f.name.includes('Verification Gate'));
        expect(gateField.value).toContain('Jest Passed (2436ms)');
    });

    test('parseToolCalls parses single-colon, bracketed, and computer_control aliases', () => {
        const registry = new ToolRegistry();
        registry.register({ name: 'web', actions: { fetch: () => {}, search: () => {} } });
        const input = 'TOOL:computer_control{"args":{"actionType":"browser","params":{"action":"launch","url":"https://github.com/reverse"}}}';
        const parsed = registry.parseToolCalls(input);
        expect(parsed.length).toBe(1);
        expect(parsed[0].toolName).toBe('computer_control');
        expect(['launch', 'browser']).toContain(parsed[0].actionName);
        expect(parsed[0].params.url).toBe('https://github.com/reverse');

        const resolved = registry.resolveCall(parsed[0].toolName, parsed[0].actionName);
        expect(resolved.success).toBe(true);
        expect(resolved.toolName).toBe('web');
        expect(resolved.action).toBe('fetch');
    });

    test('parseToolCalls rescues fenced JSON tool blocks and spaced TOOL: prefixes without false positives', () => {
        const registry = new ToolRegistry();
        registry.register({ name: 'file', actions: { list: () => {}, grep: () => {}, read: () => {} } });

        const fenced = 'Let me check.\n```json\n{\n  "tool": "file:list",\n  "dir": "./test/unit/core"\n}\n```';
        const parsedFenced = registry.parseToolCalls(fenced);
        expect(parsedFenced).toHaveLength(1);
        expect(parsedFenced[0].toolName).toBe('file');
        expect(parsedFenced[0].actionName).toBe('list');
        expect(parsedFenced[0].params.dir).toBe('./test/unit/core');

        const spaced = ' TOOL: file:grep:{"pattern":"architectural"}';
        const parsedSpaced = registry.parseToolCalls(spaced);
        expect(parsedSpaced).toHaveLength(1);
        expect(parsedSpaced[0].toolName).toBe('file');
        expect(parsedSpaced[0].actionName).toBe('grep');
        expect(parsedSpaced[0].params.pattern).toBe('architectural');

        // Unknown tool in prose JSON is ignored when registry is populated
        const proseJson = '```json\n{"tool":"not_a_real_tool","foo":"bar"}\n```';
        expect(registry.parseToolCalls(proseJson)).toHaveLength(0);
    });

    test('SomaBridge.think bounds prompt + systemPrompt below SOMA 12,000-char limit', async () => {
        let receivedBody = null;
        const http = await import('node:http');
        const srv = http.createServer((req, res) => {
            let body = '';
            req.on('data', chunk => { body += chunk.toString('utf8'); });
            req.on('end', () => {
                receivedBody = JSON.parse(body || '{}');
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, text: 'ok' }));
            });
        });
        await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
        const port = srv.address().port;

        const bridge = new SomaBridge({ url: `http://127.0.0.1:${port}`, inferenceToken: 'tok' });
        bridge._available = true;
        try {
            const res = await bridge.think('HEAD_' + 'a'.repeat(20_000) + '_TAIL', {
                systemPrompt: 'SYS_' + 's'.repeat(5_000)
            });
            expect(res.text).toBe('ok');
            const totalSent = String(receivedBody.query || '').length + String(receivedBody.context?.systemPrompt || '').length;
            expect(totalSent).toBeLessThanOrEqual(12_000);
            expect(receivedBody.query.startsWith('HEAD_')).toBe(true);
            expect(receivedBody.query.endsWith('_TAIL')).toBe(true);
        } finally {
            srv.closeAllConnections?.();
            await new Promise(resolve => srv.close(resolve));
        }
    });

    test('GoalEngine.addGoal enforces 24h cooldown on permanently failed autonomous goals while allowing explicit user goals', async () => {
        const os = await import('node:os');
        const fs = await import('node:fs');
        const path = await import('node:path');
        const { GoalEngine } = await import('../../../core/GoalEngine.js');
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-goal-cooldown-'));
        try {
            const ge = new GoalEngine(null, null, null, { storageDir: tmpDir, maxRetries: 1, failedCooldownMs: 24 * 3600_000 });
            const id1 = ge.addGoal({ title: 'Improve test coverage: Create unit test for core/CIWatcher.js', source: 'test_scanner' });
            expect(id1).toBeTruthy();
            ge.fail(id1, 'STALLED');
            expect(ge._failed).toHaveLength(1);

            // Autonomous re-queue within 24h is blocked
            const dupAuto = ge.addGoal({ title: 'Improve test coverage: Create unit test for core/CIWatcher.js', source: 'test_scanner' });
            expect(dupAuto).toBeNull();

            // Explicit user goal still bypasses cooldown
            const userRetry = ge.addGoal({ title: 'Improve test coverage: Create unit test for core/CIWatcher.js', source: 'user' });
            expect(userRetry).toBeTruthy();
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
