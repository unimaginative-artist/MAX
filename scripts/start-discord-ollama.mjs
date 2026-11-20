import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { existsSync, mkdirSync, openSync, closeSync } from 'node:fs';

const url = 'http://127.0.0.1:11435';

export async function startDiscordOllama() {
    const exe = path.join(process.env.LOCALAPPDATA || os.homedir(), 'Programs', 'Ollama', 'ollama.exe');
    if (process.platform !== 'win32' || !existsSync(exe) || process.env.MAX_DISCORD_OLLAMA_URL) return;

    process.env.MAX_DISCORD_OLLAMA_URL = url;
    let child;
    let checking = false;
    async function ensureRunning() {
        if (checking || child) return;
        checking = true;
        try {
            const probe = await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(1500) }).catch(() => null);
            if (probe?.ok) return;
            mkdirSync('logs', { recursive: true });
            const log = openSync('logs/discord-ollama-service.log', 'a');
            try {
                child = spawn(exe, ['serve'], {
                    windowsHide: true, stdio: ['ignore', log, log],
                    env: {
                        ...process.env,
                        OLLAMA_HOST: '127.0.0.1:11435',
                        OLLAMA_NO_CLOUD: '1',
                        CUDA_VISIBLE_DEVICES: '-1',
                        GGML_VK_VISIBLE_DEVICES: '-1',
                        OLLAMA_VULKAN: 'false',
                        OLLAMA_MAX_LOADED_MODELS: '1',
                        OLLAMA_NUM_PARALLEL: '1'
                    }
                });
                child.once('exit', () => { child = null; });
                child.once('error', error => {
                    child = null;
                    console.warn('[Discord Ollama] Service startup failed:', error.message);
                });
            } finally {
                closeSync(log);
            }

            // Wait briefly for the freshly spawned Ollama sidecar to bind 127.0.0.1:11435 before Brain probes it
            for (let i = 0; i < 15; i++) {
                await new Promise(r => setTimeout(r, 400));
                if (!child) break;
                const readyProbe = await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(1000) }).catch(() => null);
                if (readyProbe?.ok) break;
            }
        } catch (error) {
            console.warn('[Discord Ollama] Could not check the model service:', error.message);
        } finally {
            checking = false;
        }
    }
    await ensureRunning();
    setInterval(ensureRunning, 15_000).unref();
}
