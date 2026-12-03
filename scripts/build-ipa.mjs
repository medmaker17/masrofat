import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const IOS_APP_DIR = path.join(ROOT, 'ios', 'App');
const OUT_APP_AI = path.join(ROOT, 'out-app-ai');
const OUT_APP_LITE = path.join(ROOT, 'out-app-lite');
const OUT_APP = path.join(ROOT, 'out-app');
const RELEASES_DIR = path.join(ROOT, 'releases-1.10');

function buildUnsignedIpa(variant, sourceWebDir, ipaName) {
  if (!fs.existsSync(path.join(sourceWebDir, 'index.html'))) {
    throw new Error(`Missing ${sourceWebDir}/index.html — run node scripts/build-standalone.mjs first`);
  }

  fs.rmSync(OUT_APP, { recursive: true, force: true });
  fs.cpSync(sourceWebDir, OUT_APP, { recursive: true });
  execSync('npx cap sync ios', { cwd: ROOT, stdio: 'inherit' });

  const buildDir = path.join(IOS_APP_DIR, 'build', variant);
  const archivePath = path.join(buildDir, 'App.xcarchive');
  const payloadDir = path.join(buildDir, 'Payload');
  fs.rmSync(buildDir, { recursive: true, force: true });
  fs.mkdirSync(payloadDir, { recursive: true });

  const workspacePath = path.join(IOS_APP_DIR, 'App.xcworkspace');
  const containerFlag = fs.existsSync(workspacePath)
    ? '-workspace App.xcworkspace'
    : '-project App.xcodeproj';

  execSync(
    `xcodebuild archive ${containerFlag} -scheme App -configuration Release -sdk iphoneos -archivePath "${archivePath}" CODE_SIGN_IDENTITY="" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO`,
    { cwd: IOS_APP_DIR, stdio: 'inherit' }
  );

  const appBundle = path.join(archivePath, 'Products', 'Applications', 'App.app');
  if (!fs.existsSync(appBundle)) {
    throw new Error(`Expected built App.app at ${appBundle}`);
  }

  fs.cpSync(appBundle, path.join(payloadDir, 'App.app'), { recursive: true });
  fs.mkdirSync(RELEASES_DIR, { recursive: true });
  const outIpa = path.join(RELEASES_DIR, ipaName);
  fs.rmSync(outIpa, { force: true });
  execSync(`zip -qry "${outIpa}" Payload`, { cwd: buildDir, stdio: 'inherit' });
  console.log(`[build-ipa] Created unsigned IPA -> ${path.relative(ROOT, outIpa)}`);
}

function main() {
  if (process.platform !== 'darwin') {
    console.error('[build-ipa] Building native .ipa requires macOS + Xcode (CODE_SIGNING_ALLOWED=NO).');
    console.error('[build-ipa] On Linux/Windows, use GitHub Actions macos-latest or the free .mobileconfig / Safari PWA options.');
    process.exit(1);
  }
  buildUnsignedIpa('ai', OUT_APP_AI, 'Masrofat-AI-iOS.ipa');
  buildUnsignedIpa('lite', OUT_APP_LITE, 'Masrofat-Lite-iOS.ipa');
}

main();
