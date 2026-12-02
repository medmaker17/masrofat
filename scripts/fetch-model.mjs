import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const MODELS_DIR = path.join(ROOT, '.models');
const MODEL_FILE = 'qwen2.5-1.5b-instruct-q4_k_m.gguf';
const MODEL_PATH = path.join(MODELS_DIR, MODEL_FILE);
const MODEL_URL =
  'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf';
const MIN_VALID_BYTES = 900 * 1024 * 1024; // 900 MB sanity threshold

function main() {
  fs.mkdirSync(MODELS_DIR, { recursive: true });

  if (fs.existsSync(MODEL_PATH)) {
    const stat = fs.statSync(MODEL_PATH);
    if (stat.size >= MIN_VALID_BYTES) {
      console.log(
        `[fetch-model] Already present: ${MODEL_PATH} (${(stat.size / (1024 * 1024)).toFixed(1)} MB)`
      );
      return;
    }
    console.log('[fetch-model] Existing file is incomplete; resuming/re-downloading...');
  }

  console.log(`[fetch-model] Downloading ${MODEL_FILE} from Hugging Face...`);
  execFileSync(
    'curl',
    ['-fL', '--retry', '3', '--continue-at', '-', '-o', MODEL_PATH, MODEL_URL],
    { stdio: 'inherit' }
  );

  const finalStat = fs.statSync(MODEL_PATH);
  if (finalStat.size < MIN_VALID_BYTES) {
    throw new Error(`Downloaded model is too small (${finalStat.size} bytes)`);
  }
  console.log(
    `[fetch-model] Ready: ${MODEL_PATH} (${(finalStat.size / (1024 * 1024)).toFixed(1)} MB)`
  );
}

main();
