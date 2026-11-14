import { parentPort, workerData } from 'worker_threads';
import { Brain } from '../core/Brain.js';
import path from 'path';

/**
 * SwarmNode.js — The individual worker process for a Swarm Agent.
 * Runs in a separate thread to execute brain inference without duplicating full MAX engine.
 */
async function boot() {
    const { id, persona, config, projectRoot } = workerData;

    // In worker threads, process.chdir() throws 'not supported in workers'; the parent cwd is already inherited
    try {
        if (typeof process.chdir === 'function' && projectRoot && process.cwd() !== projectRoot) {
            process.chdir(projectRoot);
        }
    } catch (err) {
        // Safe to ignore in Node.js worker threads
    }

    // Initialize only lightweight Brain — no vector stores, no MCP, no server
    const brain = new Brain(null, config?.brain || {});

    try {
        await brain.initialize();

        parentPort.on('message', async (task) => {
            const { type, payload, taskId } = task;

            if (type === 'run') {
                try {
                    console.log(`[SwarmNode:${id}] 🐝 Executing: ${payload.prompt.slice(0, 50)}...`);

                    // Run the subtask
                    const result = await brain.think(payload.prompt, {
                        systemPrompt: payload.systemPrompt,
                        tier: payload.tier || 'fast'
                    });

                    parentPort.postMessage({
                        type: 'success',
                        taskId,
                        result: result.text,
                        discoveries: result.discoveries || null
                    });
                } catch (err) {
                    parentPort.postMessage({ type: 'error', taskId, error: err.message });
                }
            }
        });

        parentPort.postMessage({ type: 'ready' });

    } catch (err) {
        parentPort.postMessage({ type: 'error', error: `Boot failed: ${err.message}` });
    }
}

boot();
