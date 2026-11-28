// Copies the library's two wasm files into public/models/tasks-vision-<version>/, where the app
// serves them as static files.
//
//   node src/scorer/camera/copyWasm.mjs
//
// Run it again after changing the version of @mediapipe/tasks-vision, commit the new folder and
// remove the old one. A test checks that the committed files are the installed library's.
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const library = resolve(repo, 'node_modules/@mediapipe/tasks-vision');
const { version } = JSON.parse(readFileSync(resolve(library, 'package.json'), 'utf8'));
const target = resolve(repo, `public/models/tasks-vision-${version}`);

mkdirSync(target, { recursive: true });
for (const name of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  copyFileSync(resolve(library, 'wasm', name), resolve(target, name));
  console.log(`${name}  ${statSync(resolve(target, name)).size} bytes  ->  public/models/tasks-vision-${version}/`);
}
