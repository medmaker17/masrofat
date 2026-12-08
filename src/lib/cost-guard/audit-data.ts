export type CostRiskLevel = 'danger' | 'warning' | 'safe' | 'unknown';

export type CostGuardMitigationStatus =
  | 'mitigated_in_code'
  | 'user_action_required'
  | 'no_action_needed'
  | 'unknown_until_configured';

export interface CostGuardSource {
  label: string;
  url: string;
}

export interface CostGuardItem {
  id: string;
  title: string;
  provider: string;
  category: 'hosting' | 'code_pattern' | 'distribution' | 'ai' | 'auth' | 'storage' | 'domain';
  riskLevel: CostRiskLevel;
  mitigationStatus: CostGuardMitigationStatus;
  currentCost: string;
  potentialCost: string;
  planLimits: string;
  riskReason: string;
  mitigationNote: string;
  codeRefs?: string[];
  sources: CostGuardSource[];
  verifiedAt: string;
}

export const COST_GUARD_VERIFIED_DATE = '2026-12-08';

export const NETLIFY_FREE_CAP = 300;

export const NETLIFY_CREDIT_RATES = {
  prodDeploy: 15,
  bandwidthPerGb: 20,
  requestsPer10k: 2,
  functionGbHour: 10,
} as const;

export interface NetlifyCreditEstimateInput {
  prodDeploys: number;
  bandwidthGb: number;
  requests: number;
  functionGbHours: number;
}

export interface NetlifyCreditEstimateResult {
  totalCredits: number;
  breakdown: {
    prodDeploys: number;
    bandwidthGb: number;
    requests: number;
    functionGbHours: number;
  };
  exceedsFreeCap: boolean;
  remainingFreeCredits: number;
}

/**
 * Estimates monthly Netlify credit consumption against the 300-credit Free plan hard cap.
 */
export function estimateNetlifyMonthlyCredits(
  input: NetlifyCreditEstimateInput
): NetlifyCreditEstimateResult {
  const prodDeploysCount = Math.max(0, Number.isFinite(input.prodDeploys) ? input.prodDeploys : 0);
  const bandwidthGbAmount = Math.max(0, Number.isFinite(input.bandwidthGb) ? input.bandwidthGb : 0);
  const requestsCount = Math.max(0, Number.isFinite(input.requests) ? input.requests : 0);
  const functionGbHoursAmount = Math.max(
    0,
    Number.isFinite(input.functionGbHours) ? input.functionGbHours : 0
  );

  const breakdown = {
    prodDeploys: Math.round(prodDeploysCount * NETLIFY_CREDIT_RATES.prodDeploy * 100) / 100,
    bandwidthGb: Math.round(bandwidthGbAmount * NETLIFY_CREDIT_RATES.bandwidthPerGb * 100) / 100,
    requests:
      Math.round((requestsCount / 10_000) * NETLIFY_CREDIT_RATES.requestsPer10k * 100) / 100,
    functionGbHours:
      Math.round(functionGbHoursAmount * NETLIFY_CREDIT_RATES.functionGbHour * 100) / 100,
  };

  const totalCredits =
    Math.round(
      (breakdown.prodDeploys +
        breakdown.bandwidthGb +
        breakdown.requests +
        breakdown.functionGbHours) *
        100
    ) / 100;

  return {
    totalCredits,
    breakdown,
    exceedsFreeCap: totalCredits > NETLIFY_FREE_CAP,
    remainingFreeCredits: Math.round((NETLIFY_FREE_CAP - totalCredits) * 100) / 100,
  };
}

export const COST_GUARD_ITEMS: CostGuardItem[] = [
  {
    id: 'netlify-credit-billing',
    title: 'فوترة Netlify المعتمدة على الرصيد وإعادة الشحن التلقائي',
    provider: 'Netlify (معطّل افتراضياً)',
    category: 'hosting',
    riskLevel: 'safe',
    mitigationStatus: 'mitigated_in_code',
    currentCost: '$0/شهر — معطّل بالكامل (التطبيق يعمل أوفلاين 100%)',
    potentialCost: 'فقط إذا أعدت تفعيل السحابة وترقيت لخطة مدفوعة: Personal $9/شهر + $5 لكل 500 رصيد | Pro $20/شهر + $10 لكل 1,500 رصيد',
    planLimits:
      'Free: 300 رصيد/شهر (يتوقف الموقع عند 0 بدون رسوم). الأسعار: 15 رصيد/نشر إنتاج، 20 رصيد/GB نطاق ترددي، 2 رصيد/10 آلاف طلب، 10 رصيد/GB-ساعة حوسبة.',
    riskReason:
      'الترقية إلى خطة Personal أو Pro تفعّل Auto-Recharge اختيارياً، مما قد يولّد رسوماً عند ارتفاع الاستهلاك.',
    mitigationNote:
      'تم تعطيل خادم Netlify السحابي افتراضياً (DEFAULT_CLOUD_URL = "")، ويعمل التطبيق محلياً 100% بتكلفة $0 دون أي بطاقة دفع.',
    codeRefs: ['src/lib/cloud-sync/config.ts', 'src/lib/cloud-sync/engine.ts'],
    sources: [
      { label: 'أسعار Netlify الرسمية', url: 'https://www.netlify.com/pricing/' },
      {
        label: 'آلية احتساب أرصدة Netlify',
        url: 'https://docs.netlify.com/manage/accounts-and-billing/billing-for-credit-based-plans/how-credits-work/',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'code-sync-polling-blobs',
    title: 'نمط برمجي — المزامنة السحابية وقراءة Blobs',
    provider: 'LifeRegonize (معطّل افتراضياً)',
    category: 'code_pattern',
    riskLevel: 'safe',
    mitigationStatus: 'mitigated_in_code',
    currentCost: '$0 — صفر طلبات سحابية (الوضع المحلي الكامل)',
    potentialCost: 'صفر طالما الوضع المحلي الكامل مفعّل؛ السحابة معطّلة افتراضياً في engine.ts',
    planLimits:
      'كل طلب دالة كان يستهلك 2 رصيد/10 آلاف طلب + 10 رصيد/GB-ساعة حوسبة؛ النشر المتكرر يستهلك 15 رصيد/نشر.',
    riskReason:
      'المؤقت الدوري كل 60 ثانية وحلقات store.get المتسلسلة (N+1) كانت ترفع استهلاك Functions في حال تفعيل السحابة.',
    mitigationNote:
      'تم تعطيل المزامنة السحابية افتراضياً في cloud-sync/config.ts وengine.ts، كما تم إزالة مؤقت 60 ثانية وتجميع قراءات Blobs عبر Promise.all.',
    codeRefs: [
      'src/lib/cloud-sync/config.ts',
      'src/lib/cloud-sync/engine.ts',
      'src/components/MasrofatApp.tsx',
      'netlify/functions/cloud-sync-pull.mts',
      'netlify/functions/cloud-devices.mts',
    ],
    sources: [
      {
        label: 'آلية احتساب أرصدة Netlify',
        url: 'https://docs.netlify.com/manage/accounts-and-billing/billing-for-credit-based-plans/how-credits-work/',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'code-large-binaries-bandwidth',
    title: 'نمط برمجي — استهلاك النطاق الترددي للملفات التنفيذية ونماذج GGUF (~1 GB)',
    provider: 'GitHub Releases (بدلاً من Netlify CDN)',
    category: 'code_pattern',
    riskLevel: 'safe',
    mitigationStatus: 'mitigated_in_code',
    currentCost: '$0 (الملفات الكبيرة مستبعدة افتراضياً)',
    potentialCost: 'على Netlify فقط: 15 تحميلاً بحجم 1 GB تستهلك كامل رصيد Free (300 رصيد = 20 رصيد/GB)',
    planLimits: '20 رصيد لكل 1 GB نطاق ترددي على Netlify؛ التحميل عبر GitHub Releases مجاني.',
    riskReason:
      'تضمين ملفات APK أو EXE أو AppImage أو نماذج GGUF داخل مخرجات Netlify كان يستنفد الرصيد فوراً.',
    mitigationNote:
      'تم تحصين scripts/build-standalone.mjs لمنع نسخ أي ملف أكبر من 5 MB إلى downloads/ إلا عند ضبط INCLUDE_WEBSITE_BINARIES=1، مع توجيه التحميلات إلى GitHub Releases.',
    codeRefs: ['scripts/build-standalone.mjs', 'src/components/LandingDownloadPage.tsx'],
    sources: [
      {
        label: 'آلية احتساب أرصدة Netlify',
        url: 'https://docs.netlify.com/manage/accounts-and-billing/billing-for-credit-based-plans/how-credits-work/',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'apple-developer-program',
    title: 'برنامج Apple Developer لنشر تطبيق .ipa على App Store',
    provider: 'Apple (غير مستخدم)',
    category: 'distribution',
    riskLevel: 'safe',
    mitigationStatus: 'no_action_needed',
    currentCost: '$0 (تثبيت iOS عبر ملف .mobileconfig PWA مجاناً على GitHub Pages)',
    potentialCost: 'فقط إذا قررت مستقبلاً النشر على App Store: $99/سنة بتجديد تلقائي سنوي',
    planLimits: 'عضوية Apple Developer Program مدفوعة سنوياً ($99/سنة) ولازمة فقط لتوقيع .ipa الرسمي.',
    riskReason:
      'رسوم سنوية متكررة وتجديد تلقائي فقط إذا تم الاشتراك لنشر تطبيق iOS على App Store.',
    mitigationNote:
      'غير مستخدمة؛ التثبيت على iOS يعمل مجاناً بتكلفة $0 عبر PWA وملف .mobileconfig على GitHub Pages.',
    sources: [
      {
        label: 'آلية عمل برنامج Apple Developer',
        url: 'https://developer.apple.com/programs/how-it-works/',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'netlify-identity-features',
    title: 'خدمة Netlify Identity وتخصيص البريد وسجلات التدقيق',
    provider: 'Netlify (معطّل افتراضياً)',
    category: 'auth',
    riskLevel: 'safe',
    mitigationStatus: 'mitigated_in_code',
    currentCost: '$0 — معطّل بالكامل في الوضع المحلي',
    potentialCost: 'فقط إذا أُعيد تفعيل السحابة وطُلبت مزايا Pro ($20/شهر) لمرسل بريد مخصص أو Audit Logs',
    planLimits: 'المصادقة السحابية معطّلة افتراضياً؛ المصادقة المحلية وحساب الضيف تعمل محلياً بتكلفة $0.',
    riskReason:
      'مزايا القوالب المخصصة وسجلات التدقيق في Netlify Identity تتطلب خطة Pro.',
    mitigationNote:
      'التطبيق يعتمد على المصادقة المحلية المشفرة في IndexedDB دون استدعاء Netlify Identity.',
    sources: [
      {
        label: 'توثيق Netlify Identity',
        url: 'https://docs.netlify.com/manage/security/secure-access-to-sites/identity/',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'netlify-blobs-limits',
    title: 'تخزين Netlify Blobs عبر الدوال',
    provider: 'Netlify (معطّل افتراضياً)',
    category: 'storage',
    riskLevel: 'safe',
    mitigationStatus: 'mitigated_in_code',
    currentCost: '$0 — معطّل بالكامل (التخزين محلي في IndexedDB)',
    potentialCost: 'صفر في الوضع المحلي؛ يُحتسب في أرصدة Netlify فقط عند تفعيل السحابة',
    planLimits: '5 GB max/object و2 KB metadata على Netlify؛ محلياً التخزين على جهازك بلا رسوم.',
    riskReason:
      'استدعاء Blobs عن بُعد يستهلك من حوسبة Functions.',
    mitigationNote:
      'تم إيقاف المزامنة السحابية افتراضياً، والتخزين يتم محلياً بالكامل مع نسخ احتياطي مشفّر (.masrofat.enc).',
    codeRefs: ['src/lib/cloud-sync/config.ts', 'src/lib/cloud-sync/engine.ts'],
    sources: [
      {
        label: 'توثيق Netlify Blobs',
        url: 'https://docs.netlify.com/build/data-and-storage/netlify-blobs/',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'github-pages-api-actions',
    title: 'GitHub Pages وREST API وActions للمستودعات الخاصة',
    provider: 'GitHub',
    category: 'hosting',
    riskLevel: 'warning',
    mitigationStatus: 'mitigated_in_code',
    currentCost: '$0 (مجاني بدون بطاقة دفع)',
    potentialCost: '$0 رسوم مالية على الخطة المجانية؛ التقييد تقني فقط (429 / 403) عند تجاوز الحدود',
    planLimits:
      'Pages مجاني للمستودع العام: 100 GB/شهر (ناعم)، 1 GB حجم الموقع (صارم)، 10 عمليات بناء/ساعة (ناعم)، استخدام شخصي/غير تجاري؛ REST API بدون توثيق: 60 طلب/ساعة لكل IP؛ المستودع الخاص: 2,000 دقيقة Actions/شهر مجاناً.',
    riskReason:
      'تجاوز الحدود التقنية لـ GitHub Pages أو معدل 60 طلب/ساعة للـ API يوقف الطلبات مؤقتاً، لكنه لا يفرض أي رسوم تلقائية على Free.',
    mitigationNote:
      'تم تحميل بيانات الإصدار من releases.json المحلي وتخزين API مؤقتاً لمدة 30 دقيقة في LandingDownloadPage.tsx.',
    codeRefs: ['src/components/LandingDownloadPage.tsx'],
    sources: [
      {
        label: 'حدود GitHub Pages',
        url: 'https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits',
      },
      {
        label: 'حدود معدل GitHub REST API',
        url: 'https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'ollama-local-vs-cloud',
    title: 'Ollama المحلي مقابل Ollama Cloud (:cloud)',
    provider: 'Ollama (محلي فقط — محظور سحابياً)',
    category: 'ai',
    riskLevel: 'safe',
    mitigationStatus: 'mitigated_in_code',
    currentCost: '$0 (تشغيل محلي على 127.0.0.1:11434 برخصة MIT)',
    potentialCost: 'صفر برمجياً — نقاط النهاية البعيدة ووسوم :cloud محظورة في الكود قبل أي اتصال شبكة',
    planLimits: 'الخادم المحلي مجاني بلا حدود؛ نقاط النهاية السحابية أو وسوم :cloud مرفوضة تلقائياً في ollama-provider.ts.',
    riskReason:
      'إرسال الطلبات إلى خادم بعيد أو نموذج :cloud قد يستهلك رصيد Ollama Cloud ($20/$100/شهر).',
    mitigationNote:
      'تم حظر أي رابط غير محلي أو نموذج :cloud برمجياً داخل checkOllamaStatus وparseWithLocalAI وchatWithFinancialAI.',
    codeRefs: ['src/lib/ai/ollama-provider.ts', 'src/components/settings/AiPanel.tsx'],
    sources: [{ label: 'أسعار Ollama الرسمية', url: 'https://ollama.com/pricing' }],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'google-play-console',
    title: 'حساب Google Play Developer لنشر تطبيق Android',
    provider: 'Google Play (غير مستخدم)',
    category: 'distribution',
    riskLevel: 'safe',
    mitigationStatus: 'no_action_needed',
    currentCost: '$0 (التوزيع المباشر لملف APK عبر GitHub Releases)',
    potentialCost: 'فقط في حال اختيار النشر على Google Play مستقبلاً: $25 رسم تسجيل لمرة واحدة',
    planLimits: 'رسم تسجيل لمرة واحدة ($25) دون اشتراك سنوي.',
    riskReason:
      'يتطلب دفع $25 لمرة واحدة فقط إذا رغبت بالنشر على متجر Google Play.',
    mitigationNote:
      'غير مطلوب؛ التوزيع يتم مجاناً عبر APK مباشر أو PWA.',
    sources: [
      {
        label: 'رسوم تسجيل Google Play Developer',
        url: 'https://support.google.com/googleplay/android-developer/answer/6112435',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'custom-domain-renewal',
    title: 'تسجيل نطاق مخصص (Custom Domain) والتجديد السنوي',
    provider: 'مسجّل النطاقات (غير محدد بعد)',
    category: 'domain',
    riskLevel: 'unknown',
    mitigationStatus: 'unknown_until_configured',
    currentCost: '$0 (الاعتماد الحالي على .netlify.app و .github.io)',
    potentialCost: 'غير معروف — يعتمد على المسجّل وامتداد النطاق (TLD) وشروط Auto-Renew',
    planLimits: 'غير معروف حتى يتم اختيار المسجّل وامتداد النطاق.',
    riskReason:
      'قد تختلف أسعار التجديد السنوي كثيراً عن سعر السنة الأولى، وقد يُفعّل التجديد التلقائي افتراضياً.',
    mitigationNote:
      'اترك النطاقات الفرعية المجانية الحالية حتى تقرر شراء نطاق مخصص وتراجع تسعير التجديد وشروط الإلغاء.',
    sources: [],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'huggingface-hub-gguf',
    title: 'تحميل نماذج GGUF العامة من Hugging Face Hub',
    provider: 'Hugging Face',
    category: 'ai',
    riskLevel: 'safe',
    mitigationStatus: 'no_action_needed',
    currentCost: '$0 (نقل بيانات/Egress مجاني للملفات العامة)',
    potentialCost: '$0',
    planLimits: '3,000 طلب resolver كل 5 دقائق للزوار المجهولين (5,000 للحساب المجاني).',
    riskReason:
      'لا توجد رسوم نقل بيانات للتحميلات العامة، والحدود مخصصة فقط لمنع الإسراف في طلبات resolver.',
    mitigationNote: 'التحميل يتم مباشرة من جهاز المستخدم دون المرور بخوادم التطبيق.',
    sources: [
      {
        label: 'حدود معدل Hugging Face Hub',
        url: 'https://huggingface.co/docs/hub/en/rate-limits',
      },
      { label: 'أسعار Hugging Face', url: 'https://huggingface.co/pricing' },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'google-oauth-fonts-speech',
    title: 'Google OAuth 2.0 وGoogle Fonts وWeb Speech API',
    provider: 'Google / المتصفح',
    category: 'auth',
    riskLevel: 'safe',
    mitigationStatus: 'no_action_needed',
    currentCost: '$0',
    potentialCost: '$0 (مصادقة OAuth 2.0 القياسية بدون فوترة MAU)',
    planLimits:
      'Google OAuth 2.0 القياسي مجاني بلا فوترة لكل مستخدم نشط شهرياً، بخلاف Google Cloud Identity Platform الذي يبدأ بالفوترة بعد 50 ألف MAU.',
    riskReason: 'آمن تماماً ما دام التطبيق يستخدم OAuth 2.0 القياسي ولا يفعّل Identity Platform المدفوع.',
    mitigationNote: 'لا يلزم أي إجراء؛ تأكد من عدم تفعيل Identity Platform في Google Cloud Console.',
    sources: [
      {
        label: 'أسعار Google Cloud Identity Platform (للمقارنة)',
        url: 'https://cloud.google.com/identity-platform/pricing',
      },
    ],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
  {
    id: 'local-storage-oss-deps',
    title: 'التخزين المحلي IndexedDB/SQLite و22 حزمة مفتوحة المصدر (MIT/ISC/Apache-2.0)',
    provider: 'محلي + مجتمع المصادر المفتوحة',
    category: 'storage',
    riskLevel: 'safe',
    mitigationStatus: 'no_action_needed',
    currentCost: '$0 (تشغيل محلي وتراخيص مفتوحة المصدر)',
    potentialCost: '$0',
    planLimits: 'لا توجد رسوم ترخيص أو اشتراكات في أي من الحزم الـ 22 الموثقة في package.json.',
    riskReason: 'جميع التبعيات والتخزين المحلي تعمل دون تكلفة سحابية أو التزامات مالية.',
    mitigationNote: 'تم التحقق من ملف package.json؛ لا يلزم أي إجراء.',
    codeRefs: ['package.json'],
    sources: [{ label: 'تراخيص المصادر المفتوحة OSI', url: 'https://opensource.org/licenses' }],
    verifiedAt: COST_GUARD_VERIFIED_DATE,
  },
];
