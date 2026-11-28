import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const reader = spawn(process.execPath, ['server/document-reader.mjs'], { stdio: 'inherit', env: process.env, windowsHide: true });
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit', env: process.env, windowsHide: true });
let stopping = false;
function stop(code = 0) { if (stopping) return; stopping = true; reader.kill(); vite.kill(); process.exitCode = code; }
for (const child of [reader, vite]) { child.on('error', () => stop(1)); child.on('exit', code => stop(code || 0)); }
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
