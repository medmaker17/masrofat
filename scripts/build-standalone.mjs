import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { copyWllamaAssets } from './copy-wllama-assets.mjs';

const ROOT = process.cwd();
const STAGE_DIR = path.join(ROOT, '.standalone-build');
const OUT_APP_AI_DIR = path.join(ROOT, 'out-app-ai');
const OUT_APP_LITE_DIR = path.join(ROOT, 'out-app-lite');
const DIST_WEB_DIR = path.join(ROOT, 'dist-website');

const EXCLUDED_TOP_LEVEL = new Set([
  'node_modules',
  '.next',
  '.standalone-build',
  'out-app',
  'out-app-ai',
  'out-app-lite',
  'dist-website',
  'releases',
  'releases-1.10',
  'android',
  'desktop',
  'data',
  '.git',
  '.swarm',
  '.models',
  '.netlify',
  'netlify',
]);

function copyFiltered(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });

  for (const entry of entries) {
    const rel = path.relative(ROOT, path.join(srcDir, entry.name)).replace(/\\/g, '/');

    if (srcDir === ROOT && EXCLUDED_TOP_LEVEL.has(entry.name)) {
      continue;
    }
    if (rel === 'src/app/api') {
      continue;
    }
    if (
      rel.startsWith('public/downloads/') &&
      /\.(apk|exe|AppImage)$/i.test(entry.name)
    ) {
      continue;
    }

    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      copyFiltered(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

const SKIP_WEBSITE_BINARIES = process.env.SKIP_WEBSITE_BINARIES === '1';
const WEBSITE_ONLY = process.argv.includes('--website-only');
const WEBSITE_BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

function writeExportNextConfig(stageDir, basePath = '') {
  const basePathLine = basePath ? `\n  basePath: ${JSON.stringify(basePath)},` : '';
  const config = `/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  images: { unoptimized: true },
  trailingSlash: true,${basePathLine}
};

export default nextConfig;
`;
  fs.writeFileSync(path.join(stageDir, 'next.config.mjs'), config, 'utf8');
}

function runExportBuild(mode, targetDir, basePath = '', aiVariant = 'ai') {
  writeExportNextConfig(STAGE_DIR, basePath);
  fs.rmSync(path.join(STAGE_DIR, '.next'), { recursive: true, force: true });
  fs.rmSync(path.join(STAGE_DIR, 'out'), { recursive: true, force: true });
  fs.rmSync(path.join(STAGE_DIR, 'public', 'wllama'), { recursive: true, force: true });

  if (aiVariant === 'ai') {
    copyWllamaAssets(STAGE_DIR);
  }

  const cloudUrl = (process.env.NEXT_PUBLIC_CLOUD_URL || 'https://masrofat-dz.netlify.app').trim();
  console.log(
    `\n[build-standalone] Building NEXT_PUBLIC_APP_MODE=${mode} NEXT_PUBLIC_AI_VARIANT=${aiVariant}${basePath ? ` basePath=${basePath}` : ''}...`
  );
  execSync('npx next build', {
    cwd: STAGE_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_PUBLIC_APP_MODE: mode,
      NEXT_PUBLIC_AI_VARIANT: aiVariant,
      NEXT_PUBLIC_CLOUD_URL: cloudUrl,
    },
  });

  const stageOut = path.join(STAGE_DIR, 'out');
  if (!fs.existsSync(stageOut)) {
    throw new Error(`Expected static export output at ${stageOut}`);
  }

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.cpSync(stageOut, targetDir, { recursive: true });
  console.log(`[build-standalone] Exported ${mode} (${aiVariant}) -> ${path.relative(ROOT, targetDir)}/`);
}

function main() {
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });

  try {
    console.log('[build-standalone] Staging project into .standalone-build/...');
    copyFiltered(ROOT, STAGE_DIR);

    const nodeModulesSrc = path.join(ROOT, 'node_modules');
    const nodeModulesDest = path.join(STAGE_DIR, 'node_modules');
    if (fs.existsSync(nodeModulesSrc) && !fs.existsSync(nodeModulesDest)) {
      fs.symlinkSync(nodeModulesSrc, nodeModulesDest, 'dir');
    }

    // 1. Standalone app exports (for Android Capacitor & Electron Desktop — always at root /)
    if (!WEBSITE_ONLY) {
      runExportBuild('standalone', OUT_APP_AI_DIR, '', 'ai');
      runExportBuild('standalone', OUT_APP_LITE_DIR, '', 'lite');
    }

    // 2. Website export (for Landing + Download portal + /app)
    runExportBuild('website', DIST_WEB_DIR, WEBSITE_BASE_PATH, 'ai');

    // Ensure GitHub Pages serves _next/ static assets
    fs.writeFileSync(path.join(DIST_WEB_DIR, '.nojekyll'), '', 'utf8');
    console.log('[build-standalone] Wrote dist-website/.nojekyll');

    // Copy public/downloads/* (or only releases.json when SKIP_WEBSITE_BINARIES=1)
    const publicDownloads = path.join(ROOT, 'public', 'downloads');
    const distDownloads = path.join(DIST_WEB_DIR, 'downloads');
    if (fs.existsSync(publicDownloads)) {
      fs.mkdirSync(distDownloads, { recursive: true });
      if (SKIP_WEBSITE_BINARIES) {
        for (const fileName of fs.readdirSync(publicDownloads)) {
          if (fileName === 'releases.json' || fileName.endsWith('.mobileconfig')) {
            fs.copyFileSync(
              path.join(publicDownloads, fileName),
              path.join(distDownloads, fileName)
            );
          }
        }
        console.log('[build-standalone] Copied releases.json + *.mobileconfig -> dist-website/downloads/ (SKIP_WEBSITE_BINARIES=1)');
      } else {
        fs.cpSync(publicDownloads, distDownloads, { recursive: true });
        console.log('[build-standalone] Copied public/downloads/ -> dist-website/downloads/');
      }
    }
  } finally {
    fs.rmSync(STAGE_DIR, { recursive: true, force: true });
    console.log('[build-standalone] Cleaned .standalone-build/');
  }
}

main();
