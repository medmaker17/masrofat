import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const RELEASES_DIR = path.join(ROOT, 'releases-2.0');
const OUT_APP = path.join(ROOT, 'out-app');
const OUT_APP_AI = path.join(ROOT, 'out-app-ai');
const OUT_APP_LITE = path.join(ROOT, 'out-app-lite');
const DESKTOP_DIR = path.join(ROOT, 'desktop');
const DESKTOP_WEB = path.join(DESKTOP_DIR, 'app-web');
const MODEL_FILE = 'qwen2.5-1.5b-instruct-q4_k_m.gguf';
const MODEL_SRC = path.join(ROOT, '.models', MODEL_FILE);
const ANDROID_ASSETS_MODELS = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public', 'models');

function run(cmd, args, cwd = ROOT, extraEnv = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

function findSingleFile(dir, ext) {
  const entries = fs.readdirSync(dir);
  const match = entries.find((e) => e.endsWith(ext) && !e.endsWith('.blockmap'));
  if (!match) {
    throw new Error(`No ${ext} artifact found in ${dir}`);
  }
  return path.join(dir, match);
}

function copyOrLink(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.linkSync(src, dest);
  } catch {
    fs.copyFileSync(src, dest);
  }
}

function main() {
  if (!fs.existsSync(MODEL_SRC)) {
    throw new Error(`Missing GGUF model at ${MODEL_SRC}`);
  }

  fs.mkdirSync(RELEASES_DIR, { recursive: true });

  // 1. Build standalone exports (out-app-ai, out-app-lite, dist-website)
  run('node', ['scripts/build-standalone.mjs'], ROOT, {
    NEXT_PUBLIC_CLOUD_URL: '',
    NEXT_PUBLIC_GITHUB_REPO: 'medmaker17/masrofat',
    SKIP_WEBSITE_BINARIES: '1',
  });

  // 2. Android Lite APK
  fs.rmSync(OUT_APP, { recursive: true, force: true });
  fs.rmSync(ANDROID_ASSETS_MODELS, { recursive: true, force: true });
  fs.cpSync(OUT_APP_LITE, OUT_APP, { recursive: true });
  run('npx', ['cap', 'sync', 'android'], ROOT);
  run('node', ['scripts/build-apk.mjs'], ROOT, {
    MASROFAT_APK_OUT: 'releases-2.0/Masrofat-Lite-Android.apk',
  });

  // 3. Android AI APK (bundled Qwen2.5 1.5B GGUF)
  fs.rmSync(OUT_APP, { recursive: true, force: true });
  fs.cpSync(OUT_APP_AI, OUT_APP, { recursive: true });
  copyOrLink(MODEL_SRC, path.join(OUT_APP, 'models', MODEL_FILE));
  run('npx', ['cap', 'sync', 'android'], ROOT);
  run('node', ['scripts/build-apk.mjs'], ROOT, {
    MASROFAT_APK_OUT: 'releases-2.0/Masrofat-AI-Android.apk',
  });
  fs.rmSync(path.join(OUT_APP, 'models'), { recursive: true, force: true });
  fs.rmSync(ANDROID_ASSETS_MODELS, { recursive: true, force: true });

  // 4. Desktop Lite (Linux AppImage + Windows Portable)
  fs.rmSync(DESKTOP_WEB, { recursive: true, force: true });
  fs.rmSync(path.join(DESKTOP_DIR, 'dist-lite'), { recursive: true, force: true });
  fs.cpSync(OUT_APP_LITE, DESKTOP_WEB, { recursive: true });
  const linuxDistArg = fs.existsSync('/tmp/el-linux') ? ['-c.electronDist=/tmp/el-linux'] : [];
  const winDistArg = fs.existsSync('/tmp/el-win') ? ['-c.electronDist=/tmp/el-win'] : [];
  run(
    'npx',
    ['electron-builder', '--config', 'builder-lite.json', '--linux', 'AppImage', ...linuxDistArg],
    DESKTOP_DIR
  );
  run(
    'npx',
    ['electron-builder', '--config', 'builder-lite.json', '--win', 'portable', ...winDistArg],
    DESKTOP_DIR
  );
  fs.copyFileSync(
    findSingleFile(path.join(DESKTOP_DIR, 'dist-lite'), '.AppImage'),
    path.join(RELEASES_DIR, 'Masrofat-Lite-Linux.AppImage')
  );
  fs.copyFileSync(
    findSingleFile(path.join(DESKTOP_DIR, 'dist-lite'), '.exe'),
    path.join(RELEASES_DIR, 'Masrofat-Lite-Windows-Portable.exe')
  );

  // 5. Desktop AI (Linux AppImage + Windows NSIS Setup with bundled GGUF)
  fs.rmSync(DESKTOP_WEB, { recursive: true, force: true });
  fs.rmSync(path.join(DESKTOP_DIR, 'dist-ai'), { recursive: true, force: true });
  fs.cpSync(OUT_APP_AI, DESKTOP_WEB, { recursive: true });
  run(
    'npx',
    ['electron-builder', '--config', 'builder-ai.json', '--linux', 'AppImage', ...linuxDistArg],
    DESKTOP_DIR
  );
  run(
    'npx',
    ['electron-builder', '--config', 'builder-ai.json', '--win', 'nsis', ...winDistArg],
    DESKTOP_DIR
  );
  fs.copyFileSync(
    findSingleFile(path.join(DESKTOP_DIR, 'dist-ai'), '.AppImage'),
    path.join(RELEASES_DIR, 'Masrofat-AI-Linux.AppImage')
  );
  fs.copyFileSync(
    findSingleFile(path.join(DESKTOP_DIR, 'dist-ai'), '.exe'),
    path.join(RELEASES_DIR, 'Masrofat-AI-Windows-Setup.exe')
  );

  // Clean temporary desktop build dirs
  fs.rmSync(DESKTOP_WEB, { recursive: true, force: true });
  fs.rmSync(path.join(DESKTOP_DIR, 'dist-lite'), { recursive: true, force: true });
  fs.rmSync(path.join(DESKTOP_DIR, 'dist-ai'), { recursive: true, force: true });

  // 6. Generate releases.json & SHA256SUMS.txt
  run('node', ['scripts/generate-ios-profiles.mjs'], ROOT);
  run('node', ['scripts/generate-releases-meta.mjs'], ROOT, {
    RELEASES_DIR: 'releases-2.0',
  });
  execSync('sha256sum Masrofat-* > SHA256SUMS.txt', {
    cwd: RELEASES_DIR,
    stdio: 'inherit',
  });
  console.log('\n[build-release] Done! Built all v2.0.0 artifacts in releases-2.0/');
}

main();
