import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const JAVA_HOME = process.env.JAVA_HOME || '/usr/lib/jvm/java-17-openjdk';
const DEFAULT_SDK = join(homedir(), 'Android', 'Sdk');
const ENV_SDK = process.env.ANDROID_HOME;
const ANDROID_HOME =
  ENV_SDK && existsSync(join(ENV_SDK, 'platforms', 'android-34')) ? ENV_SDK : DEFAULT_SDK;
const ANDROID_SDK_ROOT = ANDROID_HOME;
const BUILD_TOOLS_DIR = join(ANDROID_SDK_ROOT, 'build-tools', '34.0.0');

const ZIPALIGN = join(BUILD_TOOLS_DIR, 'zipalign');
const APKSIGNER = join(BUILD_TOOLS_DIR, 'apksigner');
const KEYTOOL = join(JAVA_HOME, 'bin', 'keytool');

const ANDROID_DIR = join(ROOT, 'android');
const RELEASE_DIR = join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release');
const UNSIGNED_APK = join(RELEASE_DIR, 'app-release-unsigned.apk');
const ALIGNED_APK = join(RELEASE_DIR, 'app-release-aligned.apk');
const SIGNED_APK = join(RELEASE_DIR, 'app-release-signed.apk');

const SIGNING_DIR = join(ROOT, '.local-signing');
const KEYSTORE_PATH = join(SIGNING_DIR, 'masrofat-release.keystore');
const KEY_ALIAS = 'masrofat';
const STORE_PASS = 'masrofat-local';
const KEY_PASS = 'masrofat-local';

const OUTPUT_TARGETS = process.env.MASROFAT_APK_OUT
  ? [resolve(ROOT, process.env.MASROFAT_APK_OUT)]
  : [
      join(ROOT, 'public', 'downloads', 'Masrofat-Android.apk'),
      join(ROOT, 'releases', 'Masrofat-Android.apk'),
    ];

const env = {
  ...process.env,
  JAVA_HOME,
  ANDROID_HOME,
  ANDROID_SDK_ROOT,
  PATH: `${join(JAVA_HOME, 'bin')}:${process.env.PATH || ''}`,
};

function run(cmd, args, cwd = ROOT) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  return execFileSync(cmd, args, {
    cwd,
    env,
    stdio: 'inherit',
  });
}

function ensureKeystore() {
  if (existsSync(KEYSTORE_PATH)) {
    console.log(`Using existing keystore at ${KEYSTORE_PATH}`);
    return;
  }
  mkdirSync(SIGNING_DIR, { recursive: true });
  run(KEYTOOL, [
    '-genkeypair',
    '-v',
    '-keystore', KEYSTORE_PATH,
    '-alias', KEY_ALIAS,
    '-keyalg', 'RSA',
    '-keysize', '2048',
    '-validity', '10000',
    '-storepass', STORE_PASS,
    '-keypass', KEY_PASS,
    '-dname', 'CN=Masrofat, OU=Mobile, O=Masrofat, L=Algiers, ST=Algiers, C=DZ',
  ]);
}

function main() {
  if (!existsSync(ANDROID_DIR)) {
    throw new Error('android/ directory not found. Run `npx cap add android` first.');
  }

  run(join(ANDROID_DIR, 'gradlew'), ['assembleRelease'], ANDROID_DIR);

  if (!existsSync(UNSIGNED_APK)) {
    throw new Error(`Expected unsigned APK not found at ${UNSIGNED_APK}`);
  }

  run(ZIPALIGN, ['-f', '-p', '4', UNSIGNED_APK, ALIGNED_APK]);

  ensureKeystore();

  run(APKSIGNER, [
    'sign',
    '--ks', KEYSTORE_PATH,
    '--ks-key-alias', KEY_ALIAS,
    '--ks-pass', `pass:${STORE_PASS}`,
    '--key-pass', `pass:${KEY_PASS}`,
    '--out', SIGNED_APK,
    ALIGNED_APK,
  ]);

  run(APKSIGNER, ['verify', '--verbose', SIGNED_APK]);

  for (const target of OUTPUT_TARGETS) {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(SIGNED_APK, target);
    const size = statSync(target).size;
    console.log(`Copied signed APK to ${target} (${size} bytes)`);
  }
}

main();
