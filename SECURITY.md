<div dir="rtl">

# سياسة الأمان (Security Policy)

## الإبلاغ عن الثغرات الأمنية

نأخذ أمان بيانات المستخدمين على محمل الجد. إذا اكتشفت ثغرة أمنية في **مصروفات**، يُرجى **عدم فتح Issue عام** يحتوي على تفاصيل الاستغلال.

بدلًا من ذلك:
- استخدم ميزة **GitHub Security Advisories** (تبويب `Security` -> `Report a vulnerability`) في المستودع لإرسال بلاغ خاص.
- أو تواصل مع مشرفي المستودع مباشرة مع تضمين:
  - وصف واضح للثغرة وتأثيرها المحتمل.
  - خطوات إعادة الإنتاج (Steps to Reproduce).
  - النسخة أو الفرع المتأثر.

## مبادئ الأمان في المشروع

- **تخزين محلي:** لا تُرسل البيانات المالية إلى خوادم خارجية.
- **تشفير وتجزئة كلمات المرور:**
  - في نسخة الخادم: `crypto.scryptSync` مع ملح عشوائي وجلسات `HttpOnly` + `SameSite=Lax`.
  - في النسخة المستقلة (`IndexedDB`): `PBKDF2-SHA256` عبر Web Crypto API مع ملح عشوائي بطول 16 بايت.
- **حماية المفاتيح:** تُستبعد ملفات `.env` ومفاتيح التوقيع (`.keystore` / `.jks`) تلقائيًا عبر `.gitignore`.

</div>

---

# Security Policy

## Reporting a Vulnerability

We take user data security seriously. If you discover a security vulnerability in **Masrofat**, please **do not open a public GitHub Issue** with exploit details.

Instead:
- Report it privately via **GitHub Security Advisories** (`Security` tab -> `Report a vulnerability`).
- Include:
  - A clear description of the vulnerability and its potential impact.
  - Step-by-step instructions to reproduce the issue.
  - The affected version or commit.

## Security Architecture

- **Local-First Privacy:** Financial records stay on the user's device with zero third-party telemetry or paid cloud APIs.
- **Authentication & Hashing:**
  - Server mode: `crypto.scryptSync` with per-user salt and `HttpOnly`, `SameSite=Lax` signed session cookies.
  - Standalone/Offline mode: Web Crypto `PBKDF2-SHA256` with 16-byte random salt in `IndexedDB`.
- **Secret Hygiene:** `.env`, databases (`*.db`), and signing keystores (`*.keystore`, `*.jks`) are strictly excluded via `.gitignore`.
