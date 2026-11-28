export interface InsightTransaction {
  type: 'expense' | 'income' | 'transfer';
  amount: number;
  categoryName?: string;
  description?: string;
  date: string;
}

export interface InsightBudget {
  amount: number;
  categoryName?: string | null;
}

export interface AIInsight {
  id: string;
  type: 'top_category' | 'budget_alert' | 'savings' | 'summary' | 'empty';
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'success';
}

export interface InsightsReport {
  month: string;
  totalExpense: number;
  totalIncome: number;
  netBalance: number;
  topCategory: { name: string; amount: number; percentage: number } | null;
  insights: AIInsight[];
}

export function generateArabicInsights(
  transactions: InsightTransaction[],
  budgets: InsightBudget[] = [],
  targetMonth?: string
): InsightsReport {
  const month = targetMonth || new Date().toISOString().slice(0, 7);
  const monthTx = transactions.filter((t) => t.date && t.date.startsWith(month));

  let totalExpense = 0;
  let totalIncome = 0;
  const byCategory = new Map<string, number>();

  for (const tx of monthTx) {
    if (tx.type === 'expense') {
      totalExpense += tx.amount;
      const cat = tx.categoryName || 'أخرى';
      byCategory.set(cat, (byCategory.get(cat) || 0) + tx.amount);
    } else if (tx.type === 'income') {
      totalIncome += tx.amount;
    }
  }

  const netBalance = totalIncome - totalExpense;
  const insights: AIInsight[] = [];

  if (monthTx.length === 0) {
    insights.push({
      id: 'empty-month',
      type: 'empty',
      title: 'لا توجد معاملات هذا الشهر',
      message: 'ابدأ بإضافة مصاريفك أو دخلك اليومي بالدارجة أو العربية لنعرض لك ملخصك المالي.',
      severity: 'info',
    });
    return {
      month,
      totalExpense: 0,
      totalIncome: 0,
      netBalance: 0,
      topCategory: null,
      insights,
    };
  }

  // Top spending category
  let topCategory: { name: string; amount: number; percentage: number } | null = null;
  if (totalExpense > 0 && byCategory.size > 0) {
    let maxName = '';
    let maxAmt = 0;
    for (const [name, amt] of byCategory.entries()) {
      if (amt > maxAmt) {
        maxAmt = amt;
        maxName = name;
      }
    }
    const percentage = Math.round((maxAmt / totalExpense) * 100);
    topCategory = { name: maxName, amount: maxAmt, percentage };

    insights.push({
      id: 'top-category',
      type: 'top_category',
      title: 'أعلى فئة إنفاق',
      message: `أكثر شيء صرفت عليه هذا الشهر هو ${maxName} (${maxAmt.toLocaleString('ar-DZ')} دج — ${percentage}% من مصاريفك).`,
      severity: percentage >= 50 ? 'warning' : 'info',
    });
  }

  // Overall budget check
  const overallBudget = budgets.find((b) => !b.categoryName);
  if (overallBudget && overallBudget.amount > 0) {
    const ratio = Math.round((totalExpense / overallBudget.amount) * 100);
    if (totalExpense > overallBudget.amount) {
      insights.push({
        id: 'overall-budget-exceeded',
        type: 'budget_alert',
        title: 'تجاوز الميزانية الشهرية',
        message: `تنبيه: تجاوزت ميزانيتك الشهرية (${overallBudget.amount.toLocaleString('ar-DZ')} دج) بنسبة ${ratio}%.`,
        severity: 'warning',
      });
    } else if (ratio >= 80) {
      insights.push({
        id: 'overall-budget-near',
        type: 'budget_alert',
        title: 'اقتراب من حد الميزانية',
        message: `استهلكت ${ratio}% من ميزانيتك الشهرية، المتبقي ${(overallBudget.amount - totalExpense).toLocaleString('ar-DZ')} دج.`,
        severity: 'warning',
      });
    } else {
      insights.push({
        id: 'overall-budget-ok',
        type: 'budget_alert',
        title: 'الميزانية تحت السيطرة',
        message: `استهلكت ${ratio}% فقط من ميزانيتك الشهرية المحددة بـ ${overallBudget.amount.toLocaleString('ar-DZ')} دج.`,
        severity: 'success',
      });
    }
  }

  // Income vs Expense summary
  if (totalIncome > 0) {
    if (netBalance >= 0) {
      insights.push({
        id: 'net-positive',
        type: 'savings',
        title: 'فائض إيجابي',
        message: `صافي رصيدك هذا الشهر إيجابي: +${netBalance.toLocaleString('ar-DZ')} دج (الدخل ${totalIncome.toLocaleString('ar-DZ')} دج مقابل مصاريف ${totalExpense.toLocaleString('ar-DZ')} دج).`,
        severity: 'success',
      });
    } else {
      insights.push({
        id: 'net-negative',
        type: 'savings',
        title: 'عجز شهري',
        message: `مصاريفك (${totalExpense.toLocaleString('ar-DZ')} دج) تجاوزت دخلك (${totalIncome.toLocaleString('ar-DZ')} دج) بفارق ${Math.abs(netBalance).toLocaleString('ar-DZ')} دج.`,
        severity: 'warning',
      });
    }
  } else if (totalExpense > 0) {
    insights.push({
      id: 'expense-summary',
      type: 'summary',
      title: 'ملخص المصاريف',
      message: `إجمالي مصاريفك هذا الشهر هو ${totalExpense.toLocaleString('ar-DZ')} دج عبر ${monthTx.filter((t) => t.type === 'expense').length} معاملات.`,
      severity: 'info',
    });
  }

  return {
    month,
    totalExpense,
    totalIncome,
    netBalance,
    topCategory,
    insights,
  };
}
