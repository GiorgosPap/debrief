#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children = [];

function run(name, args, options = {}) {
  const child = spawn('npm', args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...options.env },
  });
  child.on('exit', (code) => {
    if (code) console.error(`\n${name} exited with code ${code}`);
    shutdown(code ?? 0);
  });
  children.push(child);
  return child;
}

function shutdown(code = 0) {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

// The server imports the core package from its build output, so it has to
// exist before either process starts.
const build = spawn('npm', ['run', 'build', '-w', '@debrief/core'], {
  cwd: root,
  stdio: 'inherit',
});

build.on('exit', (code) => {
  if (code) {
    console.error('\nCore build failed.');
    process.exit(code);
  }
  run('server', ['run', 'dev', '-w', '@debrief/server']);
  run('web', ['run', 'dev', '-w', '@debrief/web']);
  console.log('\n  Debrief dev — UI on http://localhost:4320\n');
});
