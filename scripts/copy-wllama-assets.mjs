import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_WASM = path.join(ROOT, 'node_modules', '@wllama', 'wllama', 'esm', 'wasm', 'wllama.wasm');
const DEST_DIR = path.join(ROOT, 'public', 'wllama');
const DEST_WASM = path.join(DEST_DIR, 'wllama.wasm');

export function copyWllamaAssets(targetRoot = ROOT) {
  const destDir = path.join(targetRoot, 'public', 'wllama');
  const destWasm = path.join(destDir, 'wllama.wasm');
  if (!fs.existsSync(SRC_WASM)) {
    throw new Error(`Missing wllama.wasm at ${SRC_WASM}. Run npm install first.`);
  }
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(SRC_WASM, destWasm);
  console.log(`[copy-wllama-assets] Copied wllama.wasm -> ${path.relative(ROOT, destWasm)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  copyWllamaAssets();
}
