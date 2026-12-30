/**
 * Starts BOTH the persistent SQLite backend (`backend/sqlite-server/server.mjs` on port 8000)
 * AND the Vite frontend (`vite --port 5173`) from a single `npm run dev` command.
 * Zero extra dependencies; works cleanly on Windows, macOS, and Linux.
 */
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const SQLITE_SERVER = path.resolve(FRONTEND_DIR, '..', 'backend', 'sqlite-server', 'server.mjs');
const VITE_BIN = path.resolve(FRONTEND_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
const SQLITE_PORT = Number(process.env.SQLITE_PORT || process.env.PORT || 8000);

function isPortInUse(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(400);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, host);
  });
}

let backendProc = null;
let frontendProc = null;
let shuttingDown = false;

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (frontendProc && !frontendProc.killed) {
    try {
      frontendProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  if (backendProc && !backendProc.killed) {
    try {
      backendProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  setTimeout(() => process.exit(exitCode), 150);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function main() {
  const alreadyUp = await isPortInUse(SQLITE_PORT);
  if (alreadyUp) {
    console.log(`[dev] SQLite backend already running on http://127.0.0.1:${SQLITE_PORT} — reusing it.`);
  } else {
    console.log(`[dev] Starting SQLite backend (${SQLITE_SERVER})...`);
    backendProc = spawn(process.execPath, [SQLITE_SERVER], {
      cwd: FRONTEND_DIR,
      stdio: 'inherit',
      env: process.env,
    });
    backendProc.on('exit', (code) => {
      if (!shuttingDown && code && code !== 0) {
        console.error(`[dev] SQLite backend exited with code ${code}`);
      }
    });
    // Wait briefly so port 8000 is ready before the browser hits the first API call
    await new Promise((r) => setTimeout(r, 350));
  }

  console.log('[dev] Starting Vite frontend on http://localhost:5173 ...');
  frontendProc = spawn(process.execPath, [VITE_BIN, '--port', '5173'], {
    cwd: FRONTEND_DIR,
    stdio: 'inherit',
    env: process.env,
  });

  frontendProc.on('exit', (code) => {
    shutdown(code ?? 0);
  });
}

void main();
