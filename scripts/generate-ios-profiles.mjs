import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ICON_PATH = path.join(ROOT, 'public', 'apple-touch-icon.png');
const DOWNLOADS_DIR = path.join(ROOT, 'public', 'downloads');
const RELEASES_DIR = path.join(ROOT, 'releases-1.10');

const PROFILES = [
  {
    fileName: 'Masrofat-AI-iOS.mobileconfig',
    payloadId: 'dz.masrofat.app.ios.ai',
    payloadUuid: '6D5E1A42-7B91-4E2A-9D08-3F4C1B2A0001',
    clipUuid: '6D5E1A42-7B91-4E2A-9D08-3F4C1B2A0002',
    displayName: 'LifeRegonize — تثبيت آيفون (مع الذكاء الاصطناعي)',
    description: 'يثبّت تطبيق LifeRegonize على الشاشة الرئيسية للآيفون بوضع ملء الشاشة والعمل دون اتصال.',
    label: 'LifeRegonize',
    url: 'https://medmaker17.github.io/masrofat/app/?variant=ai',
  },
  {
    fileName: 'Masrofat-Lite-iOS.mobileconfig',
    payloadId: 'dz.masrofat.app.ios.lite',
    payloadUuid: '6D5E1A42-7B91-4E2A-9D08-3F4C1B2A0011',
    clipUuid: '6D5E1A42-7B91-4E2A-9D08-3F4C1B2A0012',
    displayName: 'LifeRegonize Lite — تثبيت آيفون (بدون ذكاء اصطناعي)',
    description: 'يثبّت نسخة LifeRegonize الخفيفة على الشاشة الرئيسية للآيفون بوضع ملء الشاشة.',
    label: 'LifeRegonize Lite',
    url: 'https://medmaker17.github.io/masrofat/app/?variant=lite',
  },
];

function wrapBase64(b64, width = 68) {
  const lines = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(`\t\t\t\t${b64.slice(i, i + width)}`);
  }
  return lines.join('\n');
}

function buildMobileConfigXml(profile, iconBase64) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>PayloadContent</key>
\t<array>
\t\t<dict>
\t\t\t<key>FullScreen</key>
\t\t\t<true/>
\t\t\t<key>Icon</key>
\t\t\t<data>
${wrapBase64(iconBase64)}
\t\t\t</data>
\t\t\t<key>IgnoreManifestScope</key>
\t\t\t<false/>
\t\t\t<key>IsRemovable</key>
\t\t\t<true/>
\t\t\t<key>Label</key>
\t\t\t<string>${profile.label}</string>
\t\t\t<key>PayloadDescription</key>
\t\t\t<string>${profile.description}</string>
\t\t\t<key>PayloadDisplayName</key>
\t\t\t<string>${profile.label}</string>
\t\t\t<key>PayloadIdentifier</key>
\t\t\t<string>${profile.payloadId}.webclip</string>
\t\t\t<key>PayloadType</key>
\t\t\t<string>com.apple.webClip.managed</string>
\t\t\t<key>PayloadUUID</key>
\t\t\t<string>${profile.clipUuid}</string>
\t\t\t<key>PayloadVersion</key>
\t\t\t<integer>1</integer>
\t\t\t<key>Precomposed</key>
\t\t\t<true/>
\t\t\t<key>URL</key>
\t\t\t<string>${profile.url}</string>
\t\t</dict>
\t</array>
\t<key>PayloadDescription</key>
\t<string>${profile.description}</string>
\t<key>PayloadDisplayName</key>
\t\t<string>${profile.displayName}</string>
\t<key>PayloadIdentifier</key>
\t<string>${profile.payloadId}</string>
\t<key>PayloadOrganization</key>
\t<string>Masrofat</string>
\t<key>PayloadRemovalDisallowed</key>
\t<false/>
\t<key>PayloadType</key>
\t<string>Configuration</string>
\t<key>PayloadUUID</key>
\t<string>${profile.payloadUuid}</string>
\t<key>PayloadVersion</key>
\t<integer>1</integer>
</dict>
</plist>
`;
}

function main() {
  if (!fs.existsSync(ICON_PATH)) {
    throw new Error(`Missing ${ICON_PATH} — run node scripts/generate-icons.mjs first`);
  }
  const iconBase64 = fs.readFileSync(ICON_PATH).toString('base64');
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

  for (const profile of PROFILES) {
    const xml = buildMobileConfigXml(profile, iconBase64);
    const dlTarget = path.join(DOWNLOADS_DIR, profile.fileName);
    fs.writeFileSync(dlTarget, xml, 'utf8');
    console.log(`Wrote ${path.relative(ROOT, dlTarget)} (${Buffer.byteLength(xml)} bytes)`);

    if (fs.existsSync(RELEASES_DIR)) {
      const relTarget = path.join(RELEASES_DIR, profile.fileName);
      fs.writeFileSync(relTarget, xml, 'utf8');
      console.log(`Wrote ${path.relative(ROOT, relTarget)}`);
    }
  }
}

main();
