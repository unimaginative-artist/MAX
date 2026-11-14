import http from 'node:http';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { ListenerSupervisor } from '../../../server/ListenerSupervisor.js';

const logger = { warn() {}, error() {} };
let server, supervisor, wss;
let stalled, binds, jobs;

async function setup(options = {}) {
    stalled = false; binds = 0; jobs = 0;
    server = http.createServer((req, res) => {
        if (req.url === '/live') {
            if (stalled) return;
            res.writeHead(req.headers['x-test-key'] === 'fixture' ? 204 : 401).end();
        } else if (req.url === '/job') {
            jobs++;
            res.writeHead(202).end('queued');
        } else res.end(String(jobs));
    });
    server.on('listening', () => { binds++; });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    supervisor = new ListenerSupervisor(server, {
        listenOptions: { port, host: '127.0.0.1' }, headers: { 'X-Test-Key': 'fixture' },
        path: '/live', timeoutMs: 100, intervalMs: 100000, failureThreshold: 2,
        logger, ...options
    });
    await supervisor.start();
    return port;
}

afterEach(async () => {
    await supervisor?.stop();
    if (wss) {
        for (const client of wss.clients) client.terminate();
        await new Promise(resolve => wss.close(resolve));
        wss = null;
    }
    if (server?.listening) {
        const closed = new Promise(resolve => server.close(resolve));
        server.closeAllConnections();
        await closed;
    }
});

test('healthy listeners pass authenticated probes without rebinding', async () => {
    await setup();
    expect(await supervisor.check()).toBe(true);
    expect(supervisor.getStatus().healthy).toBe(true);
    expect(supervisor.getStatus().recoveryAttempts).toBe(0);
    expect(binds).toBe(1);
});

test('two failed probes recover the same port without replaying an accepted job', async () => {
    const port = await setup();
    await fetch(`http://127.0.0.1:${port}/job`, { method: 'POST' }).then(r => r.text());
    stalled = true;
    server.on('listening', () => { stalled = false; });
    expect(await supervisor.check()).toBe(false);
    expect(binds).toBe(1);
    expect(await supervisor.check()).toBe(true);
    expect(server.address().port).toBe(port);
    expect(binds).toBe(2);
    expect(jobs).toBe(1);
    expect(supervisor.getStatus().recoveries).toBe(1);
    expect(await fetch(`http://127.0.0.1:${port}/count`).then(r => r.text())).toBe('1');
});

test('concurrent checks share one probe/recovery operation', async () => {
    await setup({ failureThreshold: 1 });
    stalled = true;
    server.on('listening', () => { stalled = false; });
    const first = supervisor.check();
    const second = supervisor.check();
    expect(second).toBe(first);
    expect(await first).toBe(true);
    expect(supervisor.getStatus().recoveryAttempts).toBe(1);
});

test('persistent failure is rate limited instead of continuously rebinding', async () => {
    await setup({ failureThreshold: 1 });
    stalled = true;
    expect(await supervisor.check()).toBe(false);
    expect(await supervisor.check()).toBe(false);
    expect(supervisor.getStatus().healthy).toBe(false);
    expect(supervisor.getStatus().recoveryAttempts).toBe(1);
    expect(binds).toBe(2);
});

test('shutdown during an outstanding probe cannot reopen the server', async () => {
    await setup({ failureThreshold: 1 });
    stalled = true;
    const check = supervisor.check();
    await supervisor.stop();
    expect(await check).toBe(false);
    expect(await supervisor.check()).toBe(false);
    expect(binds).toBe(1);
});

test('a replacement listen that never completes is bounded and releases the check', async () => {
    await setup({ failureThreshold: 1 });
    stalled = true;
    const originalListen = server.listen;
    server.listen = () => server;
    try {
        expect(await supervisor.check()).toBe(false);
        expect(supervisor.getStatus().lastError).toMatch(/Timed out binding replacement listener/);
        expect(supervisor.pending).toBeNull();
    } finally {
        server.listen = originalListen;
    }
});

test('recovery disconnects stale WebSockets and accepts reconnects on the same server', async () => {
    const port = await setup({ failureThreshold: 1 });
    wss = new WebSocketServer({ server });
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    await once(client, 'open');
    const disconnected = once(client, 'close');
    stalled = true;
    server.on('listening', () => { stalled = false; });
    expect(await supervisor.check()).toBe(true);
    await disconnected;
    const replacement = new WebSocket(`ws://127.0.0.1:${port}`);
    await once(replacement, 'open');
    const closed = once(replacement, 'close');
    replacement.close();
    await closed;
});
