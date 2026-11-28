import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DOWNLOADS_DIR = path.join(ROOT, 'public', 'downloads');
const OUTPUT_FILE = path.join(DOWNLOADS_DIR, 'releases.json');

const ARTIFACTS = [
  {
    id: 'android',
    label: 'Android',
    extension: '.apk',
    fileName: 'Masrofat-Android.apk',
  },
  {
    id: 'windows',
    label: 'Windows',
    extension: '.exe',
    fileName: 'Masrofat-Windows-Portable.exe',
  },
  {
    id: 'linux',
    label: 'Linux',
    extension: '.AppImage',
    fileName: 'Masrofat-Linux.AppImage',
  },
];

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

const platforms = {};

for (const item of ARTIFACTS) {
  const fullPath = path.join(DOWNLOADS_DIR, item.fileName);
  if (fs.existsSync(fullPath)) {
    const stat = fs.statSync(fullPath);
    platforms[item.id] = {
      id: item.id,
      label: item.label,
      extension: item.extension,
      fileName: item.fileName,
      url: `/downloads/${item.fileName}`,
      sizeBytes: stat.size,
      sizeFormatted: formatMB(stat.size),
      sha256: sha256File(fullPath),
      available: true,
    };
  } else {
    platforms[item.id] = {
      id: item.id,
      label: item.label,
      extension: item.extension,
      fileName: item.fileName,
      url: `/downloads/${item.fileName}`,
      sizeBytes: 0,
      sizeFormatted: null,
      sha256: null,
      available: false,
    };
  }
}

const metadata = {
  version: '1.0.0',
  date: new Date().toISOString().slice(0, 10),
  platforms,
};

fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
console.log(`Wrote ${path.relative(ROOT, OUTPUT_FILE)}`);
