const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const pinned = path.join(root, '.max', 'runtime', 'node-v24.22.2-win-x64', 'node.exe');
const executable = process.platform === 'win32' && fs.existsSync(pinned) ? pinned : process.execPath;
if (process.argv.includes('--runtime-info')) {
    console.log(JSON.stringify({ executable, pinned: executable === pinned }));
} else {
    const child = spawn(executable, [path.join(root, 'start-max-api.mjs'), ...process.argv.slice(2)], {
        cwd: root, env: process.env, stdio: 'inherit', windowsHide: true
    });
    child.once('error', err => { console.error('[MAX launcher]', err.message); process.exitCode = 1; });
    child.once('exit', code => { process.exitCode = code ?? 1; });
}
