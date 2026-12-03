const pdfNumberFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
});

function formatDZD(amount: number, opts?: { showPlus?: boolean }): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : opts?.showPlus && safe > 0 ? '+' : '';
  return `${sign}${pdfNumberFormatter.format(Math.abs(safe))} دج`;
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface PrintableReportParams {
  periodLabel: string;
  monthLabel: string;
  userName: string;
  totalBalanceDzd: number;
  totalIncome: number;
  totalExpense: number;
  topCategories: Array<{ name: string; amount: number }>;
  budgets: Array<{ label: string; limit: number; spent: number }>;
  transactions: Array<{
    date: string;
    type: string;
    description: string;
    category: string;
    wallet: string;
    amount: number;
  }>;
}

export function openPrintableMonthlyReport(params: PrintableReportParams): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const net = params.totalIncome - params.totalExpense;
  const catRows = params.topCategories
    .map(
      (c) =>
        `<tr><td>${escapeHtml(c.name)}</td><td class="num">${escapeHtml(formatDZD(c.amount))}</td></tr>`
    )
    .join('');

  const budgetRows = params.budgets
    .map((b) => {
      const pct = b.limit > 0 ? Math.round((b.spent / b.limit) * 100) : 0;
      return `<tr><td>${escapeHtml(b.label)}</td><td class="num">${escapeHtml(formatDZD(b.spent))}</td><td class="num">${escapeHtml(formatDZD(b.limit))}</td><td class="num">${pct}%</td></tr>`;
    })
    .join('');

  const txRows = params.transactions
    .slice(0, 120)
    .map((tx) => {
      const typeAr = tx.type === 'income' ? 'دخل' : tx.type === 'transfer' ? 'تحويل' : 'مصروف';
      return `<tr>
        <td class="num">${escapeHtml(tx.date)}</td>
        <td>${typeAr}</td>
        <td>${escapeHtml(tx.description)}</td>
        <td>${escapeHtml(tx.category)}</td>
        <td>${escapeHtml(tx.wallet)}</td>
        <td class="num">${escapeHtml(formatDZD(tx.amount))}</td>
      </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>تقرير مصروفات — ${escapeHtml(params.monthLabel)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, Arial, sans-serif; color: #1a1815; background: #ffffff; margin: 24px; line-height: 1.5; }
  h1, h2 { margin: 0 0 8px; }
  .header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #15803d; padding-bottom: 12px; margin-bottom: 18px; }
  .meta { color: #5f584e; font-size: 13px; }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
  .card { border: 1px solid #ddd6ca; border-radius: 8px; padding: 10px 12px; background: #faf8f4; }
  .card-label { font-size: 12px; color: #5f584e; }
  .card-val { font-size: 16px; font-weight: 600; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0 22px; font-size: 12px; }
  th, td { border: 1px solid #e4ded3; padding: 7px 9px; text-align: right; }
  th { background: #f3efe7; font-weight: 600; }
  .num { font-family: ui-monospace, monospace; direction: ltr; text-align: left; }
  @media print { body { margin: 10mm; } }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>مصروفات — كشف مالي شهري</h1>
      <div class="meta">الحساب: ${escapeHtml(params.userName)} · الفترة: ${escapeHtml(params.periodLabel)} (${escapeHtml(params.monthLabel)})</div>
    </div>
    <div class="meta">${escapeHtml(new Date().toISOString().slice(0, 10))}</div>
  </div>

  <div class="cards">
    <div class="card"><div class="card-label">إجمالي الرصيد</div><div class="card-val num">${escapeHtml(formatDZD(params.totalBalanceDzd))}</div></div>
    <div class="card"><div class="card-label">مجموع الدخل</div><div class="card-val num">${escapeHtml(formatDZD(params.totalIncome))}</div></div>
    <div class="card"><div class="card-label">مجموع المصاريف</div><div class="card-val num">${escapeHtml(formatDZD(params.totalExpense))}</div></div>
    <div class="card"><div class="card-label">الصافي</div><div class="card-val num">${escapeHtml(formatDZD(net, { showPlus: true }))}</div></div>
  </div>

  ${catRows ? `<h2>أعلى التصنيفات</h2><table><thead><tr><th>التصنيف</th><th>المبلغ</th></tr></thead><tbody>${catRows}</tbody></table>` : ''}
  ${budgetRows ? `<h2>حالة الميزانيات</h2><table><thead><tr><th>الميزانية</th><th>المصروف</th><th>الحد</th><th>النسبة</th></tr></thead><tbody>${budgetRows}</tbody></table>` : ''}
  <h2>العمليات (${params.transactions.length})</h2>
  <table><thead><tr><th>التاريخ</th><th>النوع</th><th>الوصف</th><th>التصنيف</th><th>المحفظة</th><th>المبلغ</th></tr></thead><tbody>${txRows || '<tr><td colspan="6">لا توجد عمليات في هذه الفترة</td></tr>'}</tbody></table>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 1500);
    }, 250);
  } else {
    iframe.remove();
  }
}
