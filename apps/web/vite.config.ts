import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const API_TARGET = process.env.CLAUDE_FLOW_API ?? 'http://127.0.0.1:4319';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // Point at source so the UI hot-reloads on core changes without a build.
      '@debrief/core': path.resolve(here, '../../packages/core/src/index.ts'),
    },
  },
  server: {
    port: 4320,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
      '/ws': { target: API_TARGET, ws: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
