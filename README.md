<div dir="rtl">

# مصروفات (Masrofat)

**متتبع مصاريف ذكي بالدارجة الجزائرية — مجاني تمامًا (0 دج)، يعمل بدون إنترنت أولًا (Offline-First)، ومفتوح المصدر.**

- **الموقع الرسمي وتطبيق الويب (Netlify):** https://masrofat-dz.netlify.app
- **موقع التحميل (GitHub Pages):** https://medmaker17.github.io/masrofat/
- **المستودع والإصدارات:** https://github.com/medmaker17/masrofat

[English Documentation Below](#masrofat-english)

---

## ما هو مصروفات؟

**مصروفات** هو تطبيق ويب، أندرويد، وسطح مكتب لتتبع المصاريف والدخل بالعملة الجزائرية (دج / DZD). صُمم ليفهم عبارات الدارجة الجزائرية واللغة العربية والفرنسية الدارجة محليًا على جهازك دون أي اشتراكات أو خدمات مدفوعة أو إرسال بياناتك إلى خوادم خارجية.

## المميزات الرئيسية

- **فهم الدارجة الجزائرية محليًا (Darija NLP + AI):** اكتب جملًا طبيعية مثل «10 دج مية» أو «500 دج بنزين و 1200 قهوة» ليتم تحليلها تلقائيًا. نسخة الذكاء الاصطناعي تتضمن نموذج **Qwen2.5 1.5B** مدمجًا للعمل دون إنترنت مع أفضلية لخادم **Ollama** المحلي عند توفره، بينما تكتفي النسخة الخفيفة (`Lite`) بمحرك الدارجة السريع دون أي خانات ذكاء اصطناعي.
- **مزامنة بين الأجهزة (Cross-Device Sync):** زامن بياناتك بين الهاتف والحاسوب والويب عبر حسابك (بالبريد أو Google عبر Netlify Identity ورمز ربط من 8 أحرف)، أو عبر **سلسلة مزامنة مشفرة من 24 كلمة** بأسلوب Brave دون إنشاء حساب.
- **إدارة الخرجات (Outings):** تتبع ميزانية كل خرجة أو رحلة على حدة مع خيار احتسابها أو استثنائها من الميزانية الشهرية.
- **الميزانيات (Budgets):** ميزانية شهرية عامة وميزانيات مخصصة لكل فئة مع تنبيهات بصرية عند الاقتراب من الحد.
- **المحافظ والتحويلات (Wallets & Transfers):** إدارة الكاش، الحساب البريدي (CCP)، والبطاقات مع تسجيل التحويلات بين المحافظ بدقة.
- **تطبيق ويب تقدمي ومزامنة محلية (PWA & Offline Sync):** يعمل بالكامل بدون اتصال عبر قاعدة بيانات `IndexedDB` مشفرة محليًا، مع مزامنة اختيارية لخادم Next.js + SQLite (`node:sqlite`).
- **نسخ احتياطي مرن:** تصدير واستيراد كامل للبيانات بصيغتي **JSON** و **CSV**.

## التحميل (Downloads — v1.10.0)

يمكنك تحميل النسخة المناسبة لجهازك مباشرة من صفحة [GitHub Releases](../../releases):

| المنصة | مع الذكاء الاصطناعي المدمج (`Qwen2.5 1.5B`) | بدون ذكاء اصطناعي (النسخة الخفيفة `Lite`) |
| --- | --- | --- |
| **Android** | `Masrofat-AI-Android.apk` | `Masrofat-Lite-Android.apk` |
| **Windows** | `Masrofat-AI-Windows-Setup.exe` | `Masrofat-Lite-Windows-Portable.exe` |
| **Linux** | `Masrofat-AI-Linux.AppImage` | `Masrofat-Lite-Linux.AppImage` |

> تحقّق من بصمة `SHA-256` المرفقة في `SHA256SUMS.txt` أو `releases.json`.

### الاستضافة الذاتية للمزامنة على Netlify (اختياري)

يتضمن المستودع إعداد `netlify.toml` و6 دوال في `netlify/functions/cloud-*.mts` مع `@netlify/blobs` و`@netlify/identity`:
1. انشر الموقع على Netlify (`netlify deploy --prod --dir dist-website --functions netlify/functions --no-build`).
2. فعّل **Identity** (و**Google** تحت External providers) من لوحة Netlify.
3. مرّر رابط موقعك في `NEXT_PUBLIC_CLOUD_URL` عند البناء.

## التطوير المحلي والبناء من المصدر

### المتطلبات الأساسية
- **Node.js 22+** (أو إصدار يدعم `node:sqlite`)
- **npm**
- (اختياري) **Ollama** لتشغيل الذكاء الاصطناعي المحلي الإضافي (`OLLAMA_MODEL=qwen2.5:3b`)
- (اختياري لبناء أندرويد) **Java 17+** و **Android SDK**

### 1. تشغيل خادم التطوير

```bash
cp .env.example .env
npm install
npm run dev
```

### 2. تشغيل الاختبارات وفحص الأنواع

```bash
npm test
npx tsc --noEmit
```

### 3. بناء النسخة المستقلة والموقع (`out-app/` و `dist-website/`)

```bash
node scripts/build-standalone.mjs
```

### 4. بناء تطبيق سطح المكتب (Windows EXE / Linux AppImage)

```bash
cd desktop
npm install
npm run build:linux   # أو build:win
```

### 5. بناء تطبيق أندرويد (Android APK)

```bash
cd android
./gradlew assembleRelease
```

## الخصوصية والأمان

- **صفر واجهات مدفوعة (Zero Paid APIs):** لا يستخدم التطبيق OpenAI أو Gemini أو أي خدمة سحابية مدفوعة.
- **صفر تتبع (Zero Telemetry):** لا يتم جمع أي تحليلات أو إحصائيات استخدام.
- **تخزين محلي بالكامل:** تبقى بياناتك المالية على جهازك (`IndexedDB` في النسخة المستقلة، أو SQLite محلي في نسخة الخادم)، مع تجزئة كلمات المرور محليًا.

## الرخصة

مرخص تحت رخصة [MIT](LICENSE) — © 2026 Masrofat Contributors.

</div>

---

<a id="masrofat-english"></a>

# Masrofat (مصروفات)

**An offline-first, open-source Algerian Darija smart expense tracker — 0 DZD cost, zero telemetry, 100% local privacy.**

## What is Masrofat?

**Masrofat** is a personal finance and expense tracking application tailored for Algerian users (DZD). It parses natural Algerian Darija, Arabic, and everyday Franco-Arabic inputs directly on your device—available as a Web App (PWA), Android APK, Windows Portable EXE, and Linux AppImage.

## Key Features

- **Local Darija NLP + Optional Ollama:** Fast, deterministic TypeScript parser for Algerian Darija expressions (e.g., `10 دج مية`, `500 دج بنزين`), with optional local **Ollama** integration (`qwen2.5:3b`) for enhanced parsing and insights.
- **Outings (الخرجات):** Group expenses by trip or outing with dedicated budgets and a toggle to include or exclude them from the monthly budget.
- **Budgets:** Overall monthly and per-category budgets with real-time progress tracking.
- **Wallets & Transfers:** Manage multiple wallets (Cash, CCP, Bank) and record inter-wallet transfers accurately.
- **PWA & Offline-First Sync:** Works completely offline using a local `IndexedDB` vault (`masrofat_vault_v1`), with optional idempotent sync to a self-hosted Next.js + `node:sqlite` backend.
- **JSON & CSV Backup:** Full data portability with one-click export and validated import.

## Downloads

Pre-built binaries are published on [GitHub Releases](../../releases):

- **Android:** `Masrofat-Android.apk`
- **Windows (Portable):** `Masrofat-Windows-Portable.exe`
- **Linux:** `Masrofat-Linux.AppImage`

## Local Development & Building from Source

### Prerequisites
- **Node.js 22+** (with built-in `node:sqlite` support)
- **npm**
- (Optional) **Ollama** for local LLM enhancement
- (Optional for Android builds) **JDK 17+** & **Android SDK**

### 1. Run Development Server

```bash
cp .env.example .env
npm install
npm run dev
```

### 2. Run Tests & Type Check

```bash
npm test
npx tsc --noEmit
```

### 3. Build Standalone App & Website Exports (`out-app/` & `dist-website/`)

```bash
node scripts/build-standalone.mjs
```

### 4. Build Desktop Packages (Electron)

```bash
cd desktop
npm install
npm run build:linux   # or npm run build:win
```

### 5. Build Android APK

```bash
cd android
./gradlew assembleRelease
```

## Privacy & Security

- **Zero Paid APIs:** No OpenAI, Gemini, or external cloud AI keys required.
- **Zero Telemetry:** No analytics, tracking pixels, or hidden network calls.
- **Local Data Storage:** Your financial records stay on your device (`IndexedDB` in standalone/mobile/desktop builds, or local SQLite in server mode) with salted password hashing (`PBKDF2-SHA256` / `scryptSync`).

## License

Licensed under the [MIT License](LICENSE) — © 2026 Masrofat Contributors.
