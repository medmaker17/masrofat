export type TransactionType = 'expense' | 'income' | 'transfer';

export interface ParsedTransactionItem {
  type: TransactionType;
  amount: number;
  description: string;
  categoryName: string;
  walletName?: string;
  fromWalletName?: string;
  toWalletName?: string;
  confidence: number;
}

export interface ClarificationOption {
  label: string;
  value: string;
  amount?: number;
  description?: string;
}

export interface AIParseResult {
  items: ParsedTransactionItem[];
  needsClarification: boolean;
  clarificationQuestion?: string;
  clarificationOptions?: ClarificationOption[];
  provider: 'local-darija' | 'ollama';
  rawText: string;
}

export interface UserCategoryRuleInput {
  keyword: string;
  categoryName: string;
  type?: 'expense' | 'income';
}

export interface ParseOptions {
  userRules?: UserCategoryRuleInput[];
  knownWallets?: string[];
  knownCategories?: string[];
}

interface KeywordRule {
  keywords: string[];
  categoryName: string;
  type: 'expense' | 'income';
  normalizedDescription?: string;
}

// Normalization helpers for Arabic & Algerian Darija
export function normalizeArabic(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel
    .replace(/\u0640/g, '') // remove tatweel (بـ -> ب)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

// Convert Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩) to Western digits
function normalizeDigits(text: string): string {
  const eastern = '٠١٢٣٤٥٦٧٨٩';
  return text.replace(/[٠-٩]/g, (d) => String(eastern.indexOf(d)));
}

const DEFAULT_WALLETS = ['الكاش', 'CCP', 'بريدي موب', 'البنك', 'البطاقة الذهبية'];

const WALLET_ALIASES: Array<{ aliases: string[]; canonical: string }> = [
  { aliases: ['كاش', 'الكاش', 'جيب', 'جيبي', 'نقدا', 'نقد', 'cash'], canonical: 'الكاش' },
  { aliases: ['ccp', 'سي سي بي', 'سيسيبي', 'البريد', 'بوسطه', 'لبوسطه'], canonical: 'CCP' },
  { aliases: ['بريدي موب', 'باريدي موب', 'baridimob', 'بريدي'], canonical: 'بريدي موب' },
  { aliases: ['بنك', 'البنك', 'بنكه', 'لاكارط', 'كارط', 'كارت', 'البطاقه', 'الذهبيه'], canonical: 'البنك' },
];

function canonicalizeWallet(raw: string, knownWallets: string[] = []): string {
  const norm = normalizeArabic(raw).toLowerCase().trim();
  for (const w of knownWallets) {
    if (normalizeArabic(w).toLowerCase() === norm) return w;
  }
  for (const entry of WALLET_ALIASES) {
    for (const alias of entry.aliases) {
      if (norm === normalizeArabic(alias).toLowerCase()) {
        return entry.canonical;
      }
    }
  }
  return raw.trim();
}

// Ordered from most specific to general
const KEYWORD_RULES: KeywordRule[] = [
  // Food & Drinks (مأكولات ومشروبات)
  { keywords: ['مية', 'ميه', 'ماء', 'قرعه ماء', 'قاروره'], categoryName: 'مأكولات ومشروبات', type: 'expense', normalizedDescription: 'ماء' },
  { keywords: ['خبز', 'مطلوع', 'كسره', 'باغيت'], categoryName: 'مأكولات ومشروبات', type: 'expense', normalizedDescription: 'خبز' },
  { keywords: ['قهوة', 'قهوه', 'كافي', 'اسبريسو', 'نسكافي'], categoryName: 'مأكولات ومشروبات', type: 'expense', normalizedDescription: 'قهوة' },
  { keywords: ['حلوى', 'حلوي', 'قاطو', 'بقلاوه', 'كرواسون', 'شوكولا', 'شوكولاطه'], categoryName: 'مأكولات ومشروبات', type: 'expense', normalizedDescription: 'حلوى' },
  { keywords: ['حليب', 'لبن', 'رايب', 'ياغورت', 'فرماج', 'جبن', 'بيض', 'زبدة', 'زبده'], categoryName: 'مأكولات ومشروبات', type: 'expense' },
  { keywords: ['لحم', 'دجاج', 'حوت', 'سمك', 'خضره', 'خضر', 'فاكهه', 'فواكه', 'طماطم', 'بطاطا', 'بصل'], categoryName: 'مأكولات ومشروبات', type: 'expense' },
  { keywords: ['غداء', 'عشاء', 'فطور', 'فطور الصباح', 'سندويتش', 'شاورما', 'بيتزا', 'طاكوس', 'بورغر', 'ماكله', 'طعام', 'مطعم', 'ريستو', 'قضيان', 'مواد غذائيه', 'سوبيريت', 'حانون', 'حانوت', 'بقاله'], categoryName: 'مأكولات ومشروبات', type: 'expense' },
  { keywords: ['اتاي', 'شاي', 'جوز', 'عصير', 'قازوز', 'مشروب', 'بوزلوف'], categoryName: 'مأكولات ومشروبات', type: 'expense' },

  // Transport & Fuel (النقل والوقود)
  { keywords: ['بنزين', 'ليسونس', 'ايصونص', 'مازوط', 'ديزل', 'وقود', 'سيرغاز', 'كيوسك', 'نفطال'], categoryName: 'النقل والوقود', type: 'expense', normalizedDescription: 'بنزين' },
  { keywords: ['طاكسي', 'تاكسي', 'ياسير', 'ياسر', 'ان درايف', 'indrive', 'yassir', 'بيس', 'كوس', 'حافله', 'ترامواي', 'ميترو', 'قطار', 'تران', 'نقل', 'باركينغ', 'لافاج', 'غسيل السياره', 'ميكانيسيان', 'تصليح السياره', 'فيدونج'], categoryName: 'النقل والوقود', type: 'expense' },

  // Bills (الفواتير)
  { keywords: ['تريسيتي', 'كهرباء', 'الضو', 'سونلغاز', 'غاز', 'الماء', 'سيال', 'الما'], categoryName: 'الفواتير', type: 'expense' },
  { keywords: ['انترنت', 'انترنيت', 'كونيكسيون', 'ايدوم', 'idoom', 'فيبر', 'ادسل', 'adsl', '4g', 'فليكسي', 'تعبئه', 'موبيليس', 'جيزي', 'اوريدو', 'djezzy', 'mobilis', 'ooredoo', 'تليفون', 'هاتف', 'فاتوره', 'فاكتوره', 'كراء', 'كرا', 'ايجار'], categoryName: 'الفواتير', type: 'expense' },

  // Outings & Entertainment (الخرجات والترفيه)
  { keywords: ['خرجت مع صحابي', 'خرجه مع صحابي', 'مع صحابي', 'مع الاصدقاء', 'مع الربع', 'خرجه', 'خرجت', 'تحواس', 'حوست', 'سهره', 'سينما', 'مسرح', 'بارك', 'شاطئ', 'بحر', 'قهوه مع', 'ترفيه', 'سفر', 'فندق'], categoryName: 'الخرجات والترفيه', type: 'expense' },

  // Games & Subscriptions (الألعاب والاشتراكات)
  { keywords: ['العاب', 'لعبه', 'بلايستيشن', 'playstation', 'ps5', 'ps4', 'xbox', 'steam', 'ستيم', 'فورتنايت', 'بابجي', 'pubg', 'فري فاير', 'اشتراك', 'نتفليكس', 'netflix', 'سبوتيفاي', 'spotify', 'iptv', 'ايبي تيفي', 'يوتيوب بريميوم'], categoryName: 'الألعاب والاشتراكات', type: 'expense' },

  // Online Shopping (المشتريات عبر الإنترنت)
  { keywords: ['علي اكسبريس', 'aliexpress', 'امازون', 'amazon', 'شين', 'shein', 'تيمو', 'temu', 'واد كنيس', 'ouedkniss', 'اونلاين', 'عبر الانترنت', 'توصيل', 'ديليفري', 'yalidine', 'ياليدين'], categoryName: 'المشتريات عبر الإنترنت', type: 'expense' },

  // Shopping (التسوق)
  { keywords: ['حوايج', 'ملابس', 'تريكو', 'سروال', 'صباط', 'حذاء', 'كاسكيطه', 'جلباب', 'عبايه', 'عطر', 'ريحه', 'ماكياج', 'ساعه', 'نظارات', 'مول', 'بازار', 'تسوق', 'قش'], categoryName: 'التسوق', type: 'expense' },

  // Health (الصحة)
  { keywords: ['دوا', 'دواء', 'فارماسي', 'صيدليه', 'طبيب', 'دكتور', 'سبيطار', 'مستشفى', 'عياده', 'تحاليل', 'سكانير', 'اسنان', 'دونتيست', 'نظاره طبيه'], categoryName: 'الصحة', type: 'expense' },

  // Education (التعليم)
  { keywords: ['كتاب', 'كتب', 'كراس', 'اقلام', 'ادوات مدرسيه', 'قرايه', 'دروس', 'ليسي', 'جامعه', 'تكوين', 'دوره', 'معهد', 'تعليم', 'مطبوعه', 'فوتوكوبي'], categoryName: 'التعليم', type: 'expense' },

  // Income (الدخل)
  { keywords: ['الخدمه', 'خدمه', 'عمل', 'العمل', 'شهريه', 'الشهريه', 'راتب', 'الراتب', 'لاپاي', 'لاباي', 'salaire', 'بريم', 'منحه'], categoryName: 'الراتب', type: 'income', normalizedDescription: 'دخل من العمل' },
  { keywords: ['فريلانس', 'عمل حر', 'مشروع', 'تصميم', 'برمجه', 'ترجمه', 'خدمه حره'], categoryName: 'العمل الحر', type: 'income' },
  { keywords: ['بيع', 'بعت', 'تجاره', 'ربح', 'ارباح', 'كليون', 'سلعه'], categoryName: 'التجارة', type: 'income' },
  { keywords: ['هديه', 'كادو', 'عيديه', 'عطاوني', 'مدولي'], categoryName: 'هدايا', type: 'income' },
];

const INCOME_VERBS = ['دخلتلي', 'دخلت', 'دخل', 'ربحت', 'شديت', 'خلصوني', 'تحصلت', 'جاني', 'جاتني', 'استلمت', 'قبضت', 'بعت'];
const EXPENSE_VERBS = ['شريت', 'خلصت', 'صرفت', 'دفعت', 'حطيت', 'سلكت', 'خسرت', 'عطيت', 'تغديت', 'تعشيت', 'فطرت', 'تقهويت', 'ركبت', 'عبيت', 'خرجت'];
const TRANSFER_VERBS = ['حولت', 'نقلت', 'بعثت', 'صبيت', 'حطيت من', 'جبدت', 'سحبت'];

interface AmountMatch {
  amount: number;
  matchedText: string;
  isAmbiguous: boolean;
  ambiguousRaw?: string;
}

/**
 * Parses Algerian currency expressions into DZD (دج).
 * Handles:
 * - دج (1x)
 * - سنتيم (0.01x)
 * - مليون / مليون سنتيم (10,000 دج)
 * - ملاين / ملايين (10,000 * N دج)
 * - نص مليون (5,000 دج)
 * - مية ألف / مئة ألف (1,000 دج)
 * - N ألف (flagged as ambiguous if without context)
 */
export function extractAlgerianAmount(segment: string, hasItemContext: boolean): AmountMatch | null {
  const norm = normalizeArabic(normalizeDigits(segment));

  // 1. "نص مليون" => 5000 دج
  const halfMillion = norm.match(/(?:^|\s)(نص|نصف)\s+مليون(?:\s+سنتيم)?(?:\s|$)/);
  if (halfMillion) {
    return { amount: 5000, matchedText: halfMillion[0].trim(), isAmbiguous: false };
  }

  // 2. "مليون ونص" => 15000 دج
  const millionAndHalf = norm.match(/(?:^|\s)مليون\s+و\s*(?:نص|نصف)(?:\s+سنتيم)?(?:\s|$)/);
  if (millionAndHalf) {
    return { amount: 15000, matchedText: millionAndHalf[0].trim(), isAmbiguous: false };
  }

  // 3. "N ملاين" / "N ملايين" / "زوج ملاين"
  const multiMillion = norm.match(/(?:^|\s)(\d+(?:[.,]\d+)?|زوج|زوز|ثلاثه|ربعه|اربعه|خمسه|سته|سبعه|ثمنيه|تسعه|عشره)\s+ملا(?:ين|يين)(?:\s+سنتيم)?(?:\s|$)/);
  if (multiMillion) {
    const wordMap: Record<string, number> = {
      زوج: 2, زوز: 2, ثلاثه: 3, ربعه: 4, اربعه: 4,
      خمسه: 5, سته: 6, سبعه: 7, ثمنيه: 8, تسعه: 9, عشره: 10,
    };
    const rawNum = multiMillion[1].replace(',', '.');
    const count = wordMap[rawNum] ?? parseFloat(rawNum);
    if (!Number.isNaN(count)) {
      return { amount: count * 10000, matchedText: multiMillion[0].trim(), isAmbiguous: false };
    }
  }

  // 4. "مليون" / "مليون سنتيم" => 10000 دج
  const singleMillion = norm.match(/(?:^|\s)(\d+(?:[.,]\d+)?\s+)?مليون(?:\s+سنتيم)?(?:\s|$)/);
  if (singleMillion) {
    const mult = singleMillion[1] ? parseFloat(singleMillion[1].replace(',', '.')) : 1;
    return { amount: mult * 10000, matchedText: singleMillion[0].trim(), isAmbiguous: false };
  }

  // 5. "مية ألف" / "مئة ألف" => 1000 دج
  const hundredKWord = norm.match(/(?:^|\s)(?:ميه|مئه|ميت|مائه)\s+ال[اف](?:\s+سنتيم)?(?:\s|$)/);
  if (hundredKWord) {
    return { amount: 1000, matchedText: hundredKWord[0].trim(), isAmbiguous: false };
  }

  // 6. "<N> ألف" or "<N> آلاف"
  const numThousand = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:الف|الاف)(?:\s+(سنتيم|دج|دينار))?/);
  if (numThousand) {
    const n = parseFloat(numThousand[1].replace(',', '.'));
    const explicitUnit = numThousand[2];
    if (explicitUnit === 'دج' || explicitUnit === 'دينار') {
      return { amount: n * 1000, matchedText: numThousand[0].trim(), isAmbiguous: false };
    }
    if (explicitUnit === 'سنتيم') {
      return { amount: n * 10, matchedText: numThousand[0].trim(), isAmbiguous: false };
    }
    // Without explicit unit AND without item context (e.g., "100 ألف" or "صرفت 100 ألف")
    if (!hasItemContext) {
      return {
        amount: n * 10,
        matchedText: numThousand[0].trim(),
        isAmbiguous: true,
        ambiguousRaw: numThousand[0].trim(),
      };
    }
    // Even with some context, in Algerian Darija "100 ألف" is 1000 DZD (100,000 centimes)
    return { amount: n * 10, matchedText: numThousand[0].trim(), isAmbiguous: false };
  }

  // 7. "<N> سنتيم"
  const centimes = norm.match(/(\d+(?:[.,]\d+)?)\s*سنتيم/);
  if (centimes) {
    const val = parseFloat(centimes[1].replace(',', '.')) / 100;
    return { amount: val, matchedText: centimes[0].trim(), isAmbiguous: false };
  }

  // 8. "<N> دج" or "<N> دينار" or "<N> DA/DZD"
  const dzd = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:دج|دينار|د\.ج|da|dzd)/i);
  if (dzd) {
    const val = parseFloat(dzd[1].replace(',', '.'));
    return { amount: val, matchedText: dzd[0].trim(), isAmbiguous: false };
  }

  // 9. Plain number (e.g. "بـ 100", "ب 80")
  const plainNum = norm.match(/(?:^|\s|ب)(\d+(?:[.,]\d+)?)(?:\s|$)/);
  if (plainNum) {
    const val = parseFloat(plainNum[1].replace(',', '.'));
    if (!Number.isNaN(val) && val > 0) {
      return { amount: val, matchedText: plainNum[1], isAmbiguous: false };
    }
  }

  return null;
}

function detectTransfer(rawText: string, knownWallets: string[] = []): ParsedTransactionItem | null {
  const norm = normalizeArabic(normalizeDigits(rawText));
  const hasTransferVerb = TRANSFER_VERBS.some((v) => norm.includes(normalizeArabic(v)));
  // Pattern: من <wallet1> للـ<wallet2> / لـ <wallet2> / إلى <wallet2>
  const transferPattern = norm.match(/من\s+([^\s]+(?:\s+موب)?)\s+(?:الى\s+|لـ\s*|لل|ل\s+)([^\s]+(?:\s+موب)?)/);
  if (!hasTransferVerb && !transferPattern) return null;
  if (!transferPattern) return null;

  const amountMatch = extractAlgerianAmount(rawText, true);
  if (!amountMatch) return null;

  const fromRaw = transferPattern[1];
  // If "لل" was matched (e.g., للكاش -> لل + كاش), restore "ال" prefix for canonicalization
  const toRaw = transferPattern[0].includes(`لل${transferPattern[2]}`)
    ? `ال${transferPattern[2]}`
    : transferPattern[2];

  const fromWalletName = canonicalizeWallet(fromRaw, knownWallets);
  const toWalletName = canonicalizeWallet(toRaw, knownWallets);

  return {
    type: 'transfer',
    amount: amountMatch.amount,
    description: `تحويل من ${fromWalletName} إلى ${toWalletName}`,
    categoryName: 'أخرى',
    fromWalletName,
    toWalletName,
    confidence: 0.95,
  };
}

function detectUserRule(
  normSegment: string,
  userRules: UserCategoryRuleInput[] = []
): UserCategoryRuleInput | null {
  for (const rule of userRules) {
    const normKw = normalizeArabic(rule.keyword).toLowerCase();
    if (normKw && normSegment.toLowerCase().includes(normKw)) {
      return rule;
    }
  }
  return null;
}

function detectCategoryAndDescription(
  rawSegment: string,
  normSegment: string,
  amountMatchedText: string,
  userRules: UserCategoryRuleInput[] = []
): {
  type: 'expense' | 'income';
  categoryName: string;
  description: string;
  hasMeaningfulDescription: boolean;
  confidence: number;
} {
  const isIncomeVerb = INCOME_VERBS.some((v) => normSegment.includes(normalizeArabic(v)));
  const isExpenseVerb = EXPENSE_VERBS.some((v) => normSegment.includes(normalizeArabic(v)));

  // 1. Check user-learned rules FIRST
  const userRule = detectUserRule(normSegment, userRules);

  // 2. Check built-in Darija keyword dictionary
  let matchedRule: KeywordRule | null = null;
  for (const rule of KEYWORD_RULES) {
    for (const kw of rule.keywords) {
      const normKw = normalizeArabic(kw).toLowerCase();
      if (normSegment.toLowerCase().includes(normKw)) {
        matchedRule = rule;
        break;
      }
    }
    if (matchedRule) break;
  }

  // Special case: "خرجت مع صحابي"
  let customDescription: string | null = null;
  if (normSegment.includes('خرجت مع صحابي') || normSegment.includes('خرجه مع صحابي') || normSegment.includes('مع صحابي')) {
    customDescription = 'خرجة مع الأصدقاء';
  }

  // Determine transaction type
  let type: 'expense' | 'income' = 'expense';
  if (userRule?.type) {
    type = userRule.type;
  } else if (isIncomeVerb && !isExpenseVerb) {
    type = 'income';
  } else if (matchedRule?.type === 'income' && !isExpenseVerb) {
    type = 'income';
  }

  // Determine category
  let categoryName = type === 'income' ? 'مصادر دخل أخرى' : 'أخرى';
  if (userRule) {
    categoryName = userRule.categoryName;
  } else if (matchedRule) {
    categoryName = matchedRule.categoryName;
  } else if (type === 'income') {
    categoryName = 'الراتب';
  }

  // Clean description from raw segment
  const cleaned = cleanDescription(rawSegment, amountMatchedText);
  const hasMeaningfulDescription = Boolean(
    customDescription ||
      matchedRule?.normalizedDescription ||
      (cleaned.length >= 2 && !isOnlyStopwords(cleaned))
  );

  const description =
    customDescription ||
    matchedRule?.normalizedDescription ||
    (cleaned.length >= 2 ? cleaned : categoryName);

  const confidence = userRule ? 0.98 : matchedRule ? 0.92 : hasMeaningfulDescription ? 0.75 : 0.4;

  return {
    type,
    categoryName,
    description,
    hasMeaningfulDescription,
    confidence,
  };
}

const STOPWORDS = new Set([
  'شريت', 'خلصت', 'صرفت', 'دفعت', 'حطيت', 'سلكت', 'خسرت', 'عطيت',
  'دخلتلي', 'دخلت', 'دخل', 'ربحت', 'شديت', 'استلمت', 'قبضت',
  'ب', 'بـ', 'من', 'في', 'على', 'الي', 'إلى', 'مع', 'و', 'دج', 'سنتيم', 'دينار', 'الف', 'الاف',
]);

function isOnlyStopwords(text: string): boolean {
  const tokens = normalizeArabic(text)
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((t) => STOPWORDS.has(t));
}

function cleanDescription(rawSegment: string, amountMatchedText: string): string {
  let s = normalizeDigits(rawSegment);
  // Remove amount & currency tokens
  if (amountMatchedText) {
    const escaped = amountMatchedText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(escaped, 'gi'), ' ');
  }
  s = s
    .replace(/\b\d+(?:[.,]\d+)?\b/g, ' ')
    .replace(/(?:دج|دينار|سنتيم|د\.ج|dzd|da)/gi, ' ')
    .replace(/بـ/g, ' ')
    .replace(/(?:^|\s)ب(?=\s|$)/g, ' ')
    .replace(/(?:^|\s)(?:شريت|خلصت|صرفت|دفعت|سلكت|دخلتلي|دخلت|ربحت|استلمت|قبضت|من|في|على|و)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

/**
 * Splits compound Darija sentences like:
 * "شريت قهوة بـ 100 وحلوى بـ 80"
 * into ["شريت قهوة بـ 100", "حلوى بـ 80"]
 */
function splitCompoundSegments(rawText: string): string[] {
  const normDigits = normalizeDigits(rawText);
  // Split on " و " or "،" or "," or "+" when followed by a clause that has its own item or amount
  // Specifically handle "و<word>" after a number, e.g. "100 وحلوى بـ 80"
  const parts = normDigits
    .split(/(?:\s*[،,+]\s*|\s+و(?=\S)|(?<=\d)\s+و(?=\S))/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length <= 1) return [rawText.trim()];

  // Merge parts that don't have a number with the adjacent part (e.g. "خرجت مع صحابي" + "وصرفت 1200 دج")
  const merged: string[] = [];
  for (const part of parts) {
    const hasNum = /\d|مليون|ملاين|ملايين|ميه|مئه|الف|الاف/.test(normalizeArabic(part));
    if (merged.length === 0) {
      merged.push(part);
    } else {
      const prevHasNum = /\d|مليون|ملاين|ملايين|ميه|مئه|الف|الاف/.test(normalizeArabic(merged[merged.length - 1]));
      if (prevHasNum && hasNum) {
        merged.push(part);
      } else {
        merged[merged.length - 1] = `${merged[merged.length - 1]} و${part}`;
      }
    }
  }

  return merged;
}

export function parseDarijaTransaction(rawText: string, options: ParseOptions = {}): AIParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      items: [],
      needsClarification: true,
      clarificationQuestion: 'اكتب المعاملة المالية، مثال: شريت قهوة بـ 100 دج',
      provider: 'local-darija',
      rawText,
    };
  }

  const knownWallets = options.knownWallets ?? DEFAULT_WALLETS;
  const userRules = options.userRules ?? [];

  // 1. Check for wallet-to-wallet transfer
  const transfer = detectTransfer(trimmed, knownWallets);
  if (transfer) {
    return {
      items: [transfer],
      needsClarification: false,
      provider: 'local-darija',
      rawText,
    };
  }

  // 2. Split compound sentences
  const segments = splitCompoundSegments(trimmed);
  const items: ParsedTransactionItem[] = [];

  for (const seg of segments) {
    const normSeg = normalizeArabic(normalizeDigits(seg));

    // Check if segment has meaningful item/context before extracting amount
    const preCleaned = cleanDescription(seg, '');
    const hasItemContext = preCleaned.length >= 2 && !isOnlyStopwords(preCleaned);

    const amountMatch = extractAlgerianAmount(seg, hasItemContext);

    // Ambiguity 1: Missing amount (e.g., "شريت خبز")
    if (!amountMatch) {
      return {
        items: [],
        needsClarification: true,
        clarificationQuestion: `شحال خلصت على «${preCleaned || trimmed}»؟`,
        clarificationOptions: [
          { label: '50 دج', value: `${trimmed} بـ 50 دج`, amount: 50 },
          { label: '100 دج', value: `${trimmed} بـ 100 دج`, amount: 100 },
          { label: '200 دج', value: `${trimmed} بـ 200 دج`, amount: 200 },
          { label: '500 دج', value: `${trimmed} بـ 500 دج`, amount: 500 },
        ],
        provider: 'local-darija',
        rawText,
      };
    }

    // Ambiguity 2: Ambiguous unit like "100 ألف" without context
    if (amountMatch.isAmbiguous) {
      const baseNum = parseFloat(normalizeDigits(amountMatch.ambiguousRaw || '100')) || 100;
      const centimesInDzd = baseNum * 10;
      const directDzd = baseNum * 1000;
      return {
        items: [],
        needsClarification: true,
        clarificationQuestion: `واش تقصد بـ «${amountMatch.ambiguousRaw}»؟`,
        clarificationOptions: [
          { label: `${centimesInDzd} دج (${baseNum} ألف سنتيم)`, value: `${centimesInDzd} دج`, amount: centimesInDzd },
          { label: `${directDzd} دج`, value: `${directDzd} دج`, amount: directDzd },
        ],
        provider: 'local-darija',
        rawText,
      };
    }

    const analysis = detectCategoryAndDescription(seg, normSeg, amountMatch.matchedText, userRules);

    // Ambiguity 3: Missing description for expenses (e.g., "صرفت 500 دج")
    if (!analysis.hasMeaningfulDescription && analysis.type === 'expense') {
      return {
        items: [],
        needsClarification: true,
        clarificationQuestion: `فاش صرفت ${amountMatch.amount} دج؟`,
        clarificationOptions: [
          { label: 'مأكولات ومشروبات', value: `شريت ماكلة بـ ${amountMatch.amount} دج`, description: 'مأكولات' },
          { label: 'النقل والوقود', value: `خلصت ${amountMatch.amount} دج نقل`, description: 'نقل' },
          { label: 'الخرجات والترفيه', value: `خرجة بـ ${amountMatch.amount} دج`, description: 'خرجة' },
          { label: 'أخرى', value: `مصاريف متنوعة بـ ${amountMatch.amount} دج`, description: 'مصاريف متنوعة' },
        ],
        provider: 'local-darija',
        rawText,
      };
    }

    const finalDescription =
      analysis.type === 'income' && !analysis.hasMeaningfulDescription ? 'دخل' : analysis.description;
    const finalCategoryName =
      analysis.type === 'income' && !analysis.hasMeaningfulDescription && analysis.categoryName === 'الراتب'
        ? 'مصادر دخل أخرى'
        : analysis.categoryName;

    items.push({
      type: analysis.type,
      amount: amountMatch.amount,
      description: finalDescription,
      categoryName: finalCategoryName,
      confidence: analysis.type === 'income' && !analysis.hasMeaningfulDescription ? 0.88 : analysis.confidence,
    });
  }

  return {
    items,
    needsClarification: false,
    provider: 'local-darija',
    rawText,
  };
}
