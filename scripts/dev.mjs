import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

const isWindows = process.platform === 'win32';
const npmBin = isWindows ? 'npm.cmd' : 'npm';

const children = [
  spawn(npmBin, ['run', 'dev:server'], {
    stdio: 'inherit',
    shell: isWindows,
    cwd: process.cwd(),
  }),
  spawn(npmBin, ['run', 'dev:client'], {
    stdio: 'inherit',
    shell: isWindows,
    cwd: process.cwd(),
  }),
];

let closing = false;
function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of children) {
    if (!child.killed) {
      if (isWindows && child.pid) {
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
      } else {
        child.kill('SIGTERM');
      }
    }
  }
  setTimeout(() => process.exit(code), 150);
}

for (const child of children) {
  child.on('exit', (code) => {
    if (!closing && code && code !== 0) {
      shutdown(code);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
console.log(
  `PhonePadel dev started from ${path.basename(process.cwd())}: Vite on http://localhost:5173 (proxies /ws and /api to :3000)`,
);
