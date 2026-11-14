// ═══════════════════════════════════════════════════════════════════════════
// run_marionette_copilot_live.mjs — Live Marionette Copilot Execution (Phase 2)
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs';
import path from 'path';
import { BrowserTool } from '../tools/BrowserTool.js';

async function main() {
    console.log('🎭 [PHASE 2] Initializing SOMA Marionette Browser Copilot Live-Drive...\n');

    const somaQueenUrl = 'http://192.168.1.254:3001';
    const streamReceipts = [];
    const capturedActions = [];

    // 1. Enable dual-channel copilot streaming to SOMA Queen
    console.log(`📡 Connecting Marionette event stream to SOMA Queen at ${somaQueenUrl}...`);
    BrowserTool.enableCopilotStreaming(somaQueenUrl);

    // Track local events
    const unsub = BrowserTool.onAction((action) => {
        capturedActions.push(action);
        console.log(`[Marionette Stream] 🕹️ Emitted action: ${action.action}`, {
            url: action.url || null,
            x: action.x ?? null,
            y: action.y ?? null,
            ts: action.ts
        });
    });

    const startTime = Date.now();

    try {
        // Step 1: Live Navigation
        console.log('\n🌐 [Step 1] Navigating to research target: https://example.com ...');
        const navRes = await BrowserTool.actions.goto({ url: 'https://example.com' });
        console.log('   Title:', navRes.title);
        console.log('   HTTP Status:', navRes.status);

        // Step 2: High-fidelity DOM Content Extraction
        console.log('\n📄 [Step 2] Extracting clean DOM markdown payload...');
        const extractRes = await BrowserTool.actions.extract();
        console.log('   Extracted Bytes:', extractRes.content.length);
        console.log('   Preview:', extractRes.content.slice(0, 120).replace(/\n/g, ' '));

        // Step 3: Interactive Cursor Navigation & Action Orbs
        console.log('\n🎯 [Step 3] Simulating interactive user cursor coordinates & presence orbs...');
        const orb1 = BrowserTool.emitAction('click', { selector: 'a[href]', text: 'More information...', x: 38.5, y: 42.0 });
        const orb2 = BrowserTool.emitAction('navigate', { url: 'https://www.iana.org/help/example-domains', title: 'IANA Domains', x: 50.0, y: 15.0 });
        const orb3 = BrowserTool.emitAction('read', { selector: 'article', text: 'Documenting example domains', x: 62.0, y: 70.0 });

        // Step 4: High-Resolution Visual Screenshot Capture
        console.log('\n📸 [Step 4] Capturing full visual screenshot...');
        const shotRes = await BrowserTool.actions.screenshot({ name: 'marionette_live_phase2' });
        console.log('   File saved to:', shotRes.path);
        console.log('   File exists:', fs.existsSync(shotRes.path));

        // Step 5: Direct SOMA Queen Broadcast Verification
        console.log('\n🛰️ [Step 5] Pushing verified action stream directly to SOMA Queen...');
        const streamRes1 = await BrowserTool.streamToSoma({
            action: { type: 'marionette_mission', name: 'Live Copilot Phase 2', status: 'active', url: 'https://example.com' }
        }, somaQueenUrl);
        console.log('   Stream Dispatch 1 (Mission):', streamRes1);

        const streamRes2 = await BrowserTool.streamToSoma({
            action: { type: 'cursor_presence', x: 50.0, y: 35.0, label: 'MAX Marionette Copilot Active' }
        }, somaQueenUrl);
        console.log('   Stream Dispatch 2 (Cursor):', streamRes2);

        // Clean up browser
        await BrowserTool.actions.close();
        BrowserTool.disableCopilotStreaming();
        unsub();

        const durationMs = Date.now() - startTime;

        console.log('\n═══════════════════════════════════════════════════════════════');
        console.log('📊 SOMA MARIONETTE BROWSER COPILOT SCORECARD (PHASE 2)');
        console.log('═══════════════════════════════════════════════════════════════');
        console.log(`Total Actions Emitted:  ${capturedActions.length}`);
        console.log(`Visual Frames Saved:    ${fs.existsSync(shotRes.path) ? 1 : 0}`);
        console.log(`SOMA Queen Connected:   ${streamRes1.success ? 'YES (Active)' : 'NO'}`);
        console.log(`WebSocket Dispatched:   ${streamRes1.wsDispatched ? 'YES (Port 3001)' : 'NO'}`);
        console.log(`Execution Duration:     ${(durationMs / 1000).toFixed(2)}s`);
        console.log('═══════════════════════════════════════════════════════════════\n');

        const receiptsDir = path.join(process.cwd(), '.max', 'marionette');
        if (!fs.existsSync(receiptsDir)) fs.mkdirSync(receiptsDir, { recursive: true });

        const receiptPath = path.join(receiptsDir, `marionette_live_phase2_receipt.json`);
        const receipt = {
            phase: 2,
            session: 'marionette_live_phase2',
            resolved: true,
            somaQueenUrl,
            durationMs,
            totalActions: capturedActions.length,
            capturedActions,
            screenshot: shotRes,
            somaDelivery: { streamRes1, streamRes2 },
            timestamp: new Date().toISOString()
        };

        fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
        console.log(`💾 Marionette execution receipt saved to: ${receiptPath}`);

    } catch (err) {
        console.error('Fatal Marionette error:', err);
        await BrowserTool.actions.close().catch(() => {});
        BrowserTool.disableCopilotStreaming();
        unsub();
        process.exit(1);
    }
}

main().catch(err => {
    console.error('Execution failure:', err);
    process.exit(1);
});
