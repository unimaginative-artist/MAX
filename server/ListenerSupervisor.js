import http from 'node:http';
import https from 'node:https';

/** Recover a bound HTTP listener that stops serving requests, without replaying jobs. */
export class ListenerSupervisor {
    constructor(server, { listenOptions, headers = {}, path = '/api/health/live', tls = false,
        intervalMs = 3000, timeoutMs = 2000, failureThreshold = 2, cooldownMs = 10000,
        logger = console } = {}) {
        this.server = server;
        this.listenOptions = listenOptions;
        this.headers = headers;
        this.path = path;
        this.tls = tls;
        this.intervalMs = intervalMs;
        this.timeoutMs = timeoutMs;
        this.failureThreshold = failureThreshold;
        this.cooldownMs = cooldownMs;
        this.logger = logger;
        this.sockets = new Set();
        this.pending = null;
        this.timer = null;
        this.stopped = false;
        this.state = { healthy: false, consecutiveFailures: 0, recoveries: 0, recoveryAttempts: 0,
            lastCheckAt: null, lastRecoveryAt: null, lastError: null };
        this.onConnection = socket => {
            this.sockets.add(socket);
            socket.once('close', () => this.sockets.delete(socket));
        };
        server.on('connection', this.onConnection);
    }

    getStatus() { return { ...this.state }; }

    async probe() {
        const address = this.server.address();
        if (!address || typeof address !== 'object') throw Error('API listener is not bound');
        const hostname = address.address === '0.0.0.0' ? '127.0.0.1'
            : address.address === '::' ? '::1' : address.address;
        const transport = this.tls ? https : http;
        return new Promise((resolve, reject) => {
            let timer;
            const req = transport.get({ hostname, port: address.port, path: this.path,
                headers: this.headers, agent: false,
                // This is an authenticated probe of our own local listener, not certificate validation.
                ...(this.tls ? { rejectUnauthorized: false } : {})
            }, res => {
                res.resume();
                res.once('error', reject);
                res.once('end', () => res.statusCode === 204 ? resolve(true)
                    : reject(Error(`API liveness probe returned HTTP ${res.statusCode}`)));
            });
            timer = setTimeout(() => req.destroy(Error(`API liveness probe timed out after ${this.timeoutMs}ms`)), this.timeoutMs);
            req.once('error', reject);
            req.once('close', () => clearTimeout(timer));
        });
    }

    async start() {
        // Never announce readiness solely because listen() fired.
        for (let i = 0; i <= this.failureThreshold && !this.stopped; i++) {
            if (await this.check()) break;
        }
        if (!this.state.healthy) throw Error(`API listener failed its startup probe: ${this.state.lastError}`);
        if (!this.stopped && !this.timer) {
            this.timer = setInterval(() => { this.check().catch(err => this.logger.error('[API transport]', err.message)); }, this.intervalMs);
            this.timer.unref();
        }
    }

    check() {
        if (this.stopped) return Promise.resolve(false);
        if (this.pending) return this.pending;
        this.pending = this._check().finally(() => { this.pending = null; });
        return this.pending;
    }

    async _check() {
        this.state.lastCheckAt = Date.now();
        try {
            await this.probe();
            this.state.healthy = true;
            this.state.consecutiveFailures = 0;
            this.state.lastError = null;
            return true;
        } catch (err) {
            this.state.healthy = false;
            this.state.consecutiveFailures++;
            this.state.lastError = err.message;
        }
        if (this.stopped || this.state.consecutiveFailures < this.failureThreshold
            || (this.state.lastRecoveryAt !== null && Date.now() - this.state.lastRecoveryAt < this.cooldownMs)) return false;
        this.state.lastRecoveryAt = Date.now();
        this.state.recoveryAttempts++;
        try {
            await this.rebind();
            if (this.stopped) return false;
            await this.probe();
            this.state.healthy = true;
            this.state.consecutiveFailures = 0;
            this.state.lastError = null;
            this.state.recoveries++;
            this.logger.warn('[API transport] Recovered stalled listener; durable jobs were not restarted');
            return true;
        } catch (err) {
            this.state.lastError = `Listener recovery failed: ${err.message}`;
            this.logger.error('[API transport]', this.state.lastError);
            return false;
        }
    }

    async rebind() {
        // Existing requests/WS clients disconnect and can reconnect. Jobs and
        // approval state remain in the existing MAX instance and SQLite store.
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('Timed out closing stalled listener')), this.timeoutMs);
            this.server.close(err => { clearTimeout(timer); err && err.code !== 'ERR_SERVER_NOT_RUNNING' ? reject(err) : resolve(); });
            this.server.closeAllConnections?.();
            for (const socket of this.sockets) socket.destroy();
        });
        if (this.stopped) return;
        await new Promise((resolve, reject) => {
            const cleanup = () => { clearTimeout(timer); this.server.removeListener('error', onError); this.server.removeListener('listening', onListening); };
            const onError = err => { cleanup(); reject(err); };
            const onListening = () => { cleanup(); resolve(); };
            const timer = setTimeout(() => { cleanup(); reject(Error('Timed out binding replacement listener')); }, this.timeoutMs);
            this.server.once('error', onError);
            this.server.once('listening', onListening);
            try { this.server.listen({ ...this.listenOptions, exclusive: true }); }
            catch (err) { cleanup(); reject(err); }
        });
    }

    async stop() {
        this.stopped = true;
        clearInterval(this.timer);
        this.timer = null;
        await this.pending;
        this.server.removeListener('connection', this.onConnection);
    }
}
