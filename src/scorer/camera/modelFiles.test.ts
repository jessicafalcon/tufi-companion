import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODEL_FILES, TASKS_VISION_VERSION } from './modelFiles';

const publicDir = resolve(__dirname, '../../../public');
const sha8 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 8);

describe('model files', () => {
  it.each([MODEL_FILES.pose, MODEL_FILES.face])('%s is in public/ and its name carries its own hash', (url) => {
    const path = resolve(publicDir, `.${url}`);
    expect(existsSync(path)).toBe(true);
    expect(url).toContain(`-${sha8(path)}.task`);
  });

  it('the wasm folder is named after the installed library version', () => {
    const installed = JSON.parse(readFileSync(resolve(publicDir, '../node_modules/@mediapipe/tasks-vision/package.json'), 'utf8'));
    expect(installed.version).toBe(TASKS_VISION_VERSION);
    expect(MODEL_FILES.wasmDir).toBe(`/models/tasks-vision-${installed.version}`);
  });

  it('the wasm files in public/ are the ones of the installed library', () => {
    for (const name of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
      const served = resolve(publicDir, `.${MODEL_FILES.wasmDir}`, name);
      expect(existsSync(served)).toBe(true);
      const packaged = resolve(publicDir, '../node_modules/@mediapipe/tasks-vision/wasm', name);
      expect(sha8(served)).toBe(sha8(packaged));
    }
  });
});
