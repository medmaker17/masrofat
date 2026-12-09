import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const RELEASES_DIR = process.env.RELEASES_DIR
  ? path.resolve(ROOT, process.env.RELEASES_DIR)
  : path.join(ROOT, 'releases-2.0');
const DOWNLOADS_DIR = path.join(ROOT, 'public', 'downloads');
const OUTPUT_FILE = path.join(DOWNLOADS_DIR, 'releases.json');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '2.0.0';
const VERSION = PKG_VERSION;
const GH_BASE = `https://github.com/medmaker17/masrofat/releases/download/v${VERSION}`;

const PLATFORMS = [
  {
    id: 'android',
    label: 'Android',
    extension: '.apk',
    ai: 'Masrofat-AI-Android.apk',
    lite: 'Masrofat-Lite-Android.apk',
  },
  {
    id: 'ios',
    label: 'iOS / iPhone',
    extension: '.mobileconfig',
    ai: 'Masrofat-AI-iOS.mobileconfig',
    lite: 'Masrofat-Lite-iOS.mobileconfig',
  },
  {
    id: 'windows',
    label: 'Windows',
    extension: '.exe',
    ai: 'Masrofat-AI-Windows-Setup.exe',
    lite: 'Masrofat-Lite-Windows-Portable.exe',
  },
  {
    id: 'linux',
    label: 'Linux',
    extension: '.AppImage',
    ai: 'Masrofat-AI-Linux.AppImage',
    lite: 'Masrofat-Lite-Linux.AppImage',
  },
];

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function inspectAsset(fileName) {
  const relPath = path.join(RELEASES_DIR, fileName);
  const dlPath = path.join(DOWNLOADS_DIR, fileName);
  const fullPath = fs.existsSync(relPath) ? relPath : fs.existsSync(dlPath) ? dlPath : null;
  if (!fullPath) {
    return {
      fileName,
      url: `${GH_BASE}/${fileName}`,
      sizeBytes: 0,
      sizeFormatted: null,
      sha256: null,
      available: false,
    };
  }
  const stat = fs.statSync(fullPath);
  return {
    fileName,
    url: `${GH_BASE}/${fileName}`,
    sizeBytes: stat.size,
    sizeFormatted: formatMB(stat.size),
    sha256: await sha256File(fullPath),
    available: true,
  };
}

async function main() {
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  const platforms = {};

  for (const item of PLATFORMS) {
    const ai = await inspectAsset(item.ai);
    const lite = await inspectAsset(item.lite);
    platforms[item.id] = {
      id: item.id,
      label: item.label,
      extension: item.extension,
      fileName: ai.fileName,
      url: ai.url,
      sizeBytes: ai.sizeBytes,
      sizeFormatted: ai.sizeFormatted,
      sha256: ai.sha256,
      available: ai.available || lite.available,
      variants: { ai, lite },
    };
  }

  const metadata = {
    version: VERSION,
    date: new Date().toISOString().slice(0, 10),
    platforms,
  };

  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${path.relative(ROOT, OUTPUT_FILE)}`);

  if (fs.existsSync(RELEASES_DIR)) {
    const sumLines = [];
    for (const pid of Object.keys(platforms)) {
      for (const variant of [platforms[pid].variants.ai, platforms[pid].variants.lite]) {
        if (variant.sha256 && fs.existsSync(path.join(RELEASES_DIR, variant.fileName))) {
          sumLines.push(`${variant.sha256}  ${variant.fileName}`);
        }
      }
    }
    if (sumLines.length > 0) {
      fs.writeFileSync(path.join(RELEASES_DIR, 'SHA256SUMS.txt'), `${sumLines.join('\n')}\n`, 'utf8');
      console.log(`Updated ${path.relative(ROOT, path.join(RELEASES_DIR, 'SHA256SUMS.txt'))}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
