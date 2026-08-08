/**
 * End-to-end check of the live path, which unit tests cannot reach: writing to
 * a session file on disk, tailing it, and pushing the rebuilt view to a
 * websocket subscriber. Runs against a throwaway session, never real data.
 *
 *   npm run check:live
 */
import { mkdir, rm, writeFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { startServer } from '../packages/server/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.tmp-live');
const projects = path.join(root, 'projects', '-tmp-demo');
const file = path.join(projects, 'live-session.jsonl');

const stamp = (offset) => new Date(Date.now() - 60_000 + offset).toISOString();
let n = 0;
const line = (object) => `${JSON.stringify({ sessionId: 'live-session', cwd: '/tmp/demo', uuid: `u${++n}`, ...object })}\n`;

await rm(root, { recursive: true, force: true });
await mkdir(projects, { recursive: true });

await writeFile(
  file,
  line({ type: 'user', timestamp: stamp(0), message: { role: 'user', content: 'Fix the login bug' } }) +
    line({
      type: 'assistant',
      timestamp: stamp(1000),
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/tmp/demo/auth.ts' } }],
      },
    }),
);

const server = await startServer({ port: 4399, root: path.join(root, 'projects') });
const socket = new WebSocket('ws://127.0.0.1:4399/ws');
const views = [];

const done = new Promise((resolve, reject) => {
  setTimeout(() => reject(new Error('timed out waiting for a live update')), 8000);
  socket.on('open', () => socket.send(JSON.stringify({ type: 'watch-session', sessionId: 'live-session' })));
  socket.on('message', async (data) => {
    const message = JSON.parse(String(data));
    if (message.type !== 'session') return;
    views.push(message.view);

    if (views.length === 1) {
      await appendFile(
        file,
        line({
          type: 'user',
          timestamp: stamp(2000),
          toolUseResult: { type: 'text', file: { filePath: '/tmp/demo/auth.ts', content: 'a\nb\n', numLines: 2 } },
          message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] },
        }) +
          line({
            type: 'assistant',
            timestamp: stamp(3000),
            message: {
              role: 'assistant',
              content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'pytest -q' } }],
            },
          }) +
          line({
            type: 'user',
            timestamp: stamp(4000),
            toolUseResult: { stdout: '7 passed in 1.2s', stderr: '', interrupted: false },
            message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: '7 passed in 1.2s' }] },
          }),
      );
    }

    if (views.length >= 2 && message.view.summary.tests.total > 0) resolve();
  });
  socket.on('error', reject);
});

let failure;
try {
  await done;
} catch (error) {
  failure = error;
}

const last = views.at(-1);
socket.close();
await server.close();
await rm(root, { recursive: true, force: true });

if (failure) {
  console.error('FAIL:', failure.message, `(updates received: ${views.length})`);
  process.exit(1);
}

console.log('updates received:', views.length);
console.log('goal            :', last.summary.goal);
console.log('status          :', last.summary.status);
console.log('tests           :', JSON.stringify(last.summary.tests));
console.log('activities      :', last.activities.map((a) => `${a.kind}:${a.title}`).join(' | '));
console.log('files           :', last.files.map((f) => `${f.path}(${f.importance})`).join(', '));
console.log('\nPASS');
