<div dir="rtl">

# المساهمة في مصروفات (Contributing to Masrofat)

نرحب بمساهماتكم لتحسين **مصروفات**! سواء بإصلاح الأخطاء، إضافة مفردات جديدة للدارجة الجزائرية، تحسين الواجهة، أو تطوير التوثيق.

## خطوات المساهمة

1. **انسخ المستودع (Fork)** وأنشئ فرعًا جديدًا من `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. **ثبّت الاعتماديات وأنشئ ملف البيئة:**
   ```bash
   cp .env.example .env
   npm install
   ```
3. **التزم بمعايير المشروع:**
   - لا تُضف أي خدمات أو واجهات برمجة مدفوعة (Zero Paid APIs).
   - حافظ على دعم الاتجاه من اليمين إلى اليسار (`RTL`) وتجاوب الشاشات الصغيرة (`360px`–`430px`).
   - لا ترفع أي ملفات حساسة (`.env`، قواعد البيانات `*.db`، مفاتيح التوقيع `*.keystore` / `*.jks`).
4. **شغّل الاختبارات وفحص الأنواع قبل إرسال الطلب:**
   ```bash
   npm test
   npx tsc --noEmit
   ```
5. **أرسل طلب سحب (Pull Request)** مع وصف واضح للتغيير والسبب.

</div>

---

# Contributing to Masrofat

Thank you for your interest in contributing to **Masrofat**! Contributions are welcome—whether bug fixes, Algerian Darija vocabulary improvements, UI/RTL refinements, or documentation updates.

## How to Contribute

1. **Fork the repository** and create a branch from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. **Set up your local environment:**
   ```bash
   cp .env.example .env
   npm install
   ```
3. **Follow project principles:**
   - **Zero Paid APIs & Zero Telemetry:** All core features and AI parsing must work locally at 0 DZD cost.
   - **RTL & Mobile-First:** Ensure Arabic RTL layout and `360px`–`430px` mobile responsiveness remain intact.
   - **No Secrets or Artifacts:** Never commit `.env`, `*.db`, `*.keystore`, `*.jks`, or build outputs.
4. **Verify before opening a Pull Request:**
   ```bash
   npm test
   npx tsc --noEmit
   ```
5. **Open a Pull Request** with a clear summary of your changes and test results.
