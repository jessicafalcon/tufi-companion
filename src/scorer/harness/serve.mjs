// Serves the scorer's standalone pages on http://localhost:3003, until Ctrl+C.
//
//   node src/scorer/harness/serve.mjs
//   SCORER_HARNESS_PORT=3004 node src/scorer/harness/serve.mjs   (another port)
//
//   /            the scorer harness: skeleton, rep counter, cue, measurements
//   /spike.html  task 3.0: frame rates and head-tilt steadiness
//   /panel.html  the camera panel mounted with React, as the session screen will mount it
//
// It uses Vite, which Vitest already brings, to bundle the TypeScript. The model and wasm files
// come from public/models/, the same static files the app serves. Loopback only: nothing on the
// network can reach it, and a camera needs localhost or HTTPS.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const port = Number(process.env.SCORER_HARNESS_PORT ?? 3003);

const server = await createServer({
  configFile: false,
  root: here,
  publicDir: resolve(repo, 'public'),
  cacheDir: resolve(repo, 'node_modules/.vite-scorer-harness'),
  resolve: { alias: { '@': resolve(repo, 'src') } },
  server: {
    host: '127.0.0.1',
    port,
    strictPort: true,
    fs: { allow: [repo] },
  },
  clearScreen: false,
});

await server.listen();
console.log(`Scorer harness: http://localhost:${port}/`);
console.log(`Spike (3.0):    http://localhost:${port}/spike.html`);
