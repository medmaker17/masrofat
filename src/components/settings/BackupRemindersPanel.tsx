'use client';

import React, { useState } from 'react';
import { Bell, Download, Lock, Upload } from 'lucide-react';
import {
  getReminderPrefs,
  requestNotificationPermissionIfNeeded,
  saveReminderPrefs,
} from '@/lib/notifications/reminders';
import {
  downloadBackupFile,
  exportToCsv,
  exportToJson,
  parseAndValidateImport,
} from '@/lib/offline/backup';
import {
  decryptBackupJson,
  encryptBackupJson,
  isEncryptedBackup,
} from '@/lib/offline/backup-crypto';
import type {
  Budget,
  Category,
  Outing,
  RecurringExpense,
  Transaction,
  Wallet,
} from '@/types';
import { getTodayISO } from '../format';

interface BackupRemindersPanelProps {
  wallets: Wallet[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  outings: Outing[];
  recurringExpenses: RecurringExpense[];
  onImportBackup: (rawText: string, format: 'json' | 'csv') => Promise<void>;
}

export function BackupRemindersPanel({
  wallets,
  categories,
  transactions,
  budgets,
  outings,
  recurringExpenses,
  onImportBackup,
}: BackupRemindersPanelProps) {
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupPassword, setBackupPassword] = useState('');
  const [reminderPrefs, setReminderPrefsState] = useState(() => getReminderPrefs());

  function handleExportJson() {
    setBackupError(null);
    const json = exportToJson({
      categories,
      wallets,
      transactions,
      budgets,
      outings,
      recurringExpenses,
    });
    downloadBackupFile(json, `masrofat-backup-${getTodayISO()}.json`, 'application/json;charset=utf-8');
    setBackupMessage('تم تصدير النسخة الاحتياطية JSON');
  }

  function handleExportCsv() {
    setBackupError(null);
    const csv = exportToCsv(transactions, categories, wallets, outings);
    downloadBackupFile(csv, `masrofat-transactions-${getTodayISO()}.csv`, 'text/csv;charset=utf-8');
    setBackupMessage('تم تصدير جدول العمليات CSV');
  }

  async function handleExportEncryptedJson() {
    setBackupError(null);
    setBackupMessage(null);
    try {
      const json = exportToJson({
        categories,
        wallets,
        transactions,
        budgets,
        outings,
        recurringExpenses,
      });
      const encrypted = await encryptBackupJson(json, backupPassword);
      downloadBackupFile(
        encrypted,
        `masrofat-backup-${getTodayISO()}.enc.json`,
        'application/json;charset=utf-8'
      );
      setBackupMessage('تم تصدير النسخة الاحتياطية المشفرة (AES-256-GCM)');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'تعذر تشفير النسخة الاحتياطية');
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupMessage(null);
    setBackupError(null);

    try {
      let content = await file.text();
      if (isEncryptedBackup(content)) {
        content = await decryptBackupJson(content, backupPassword);
      }
      const format = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
      const validation = parseAndValidateImport(content, format);
      if (!validation.valid) {
        setBackupError(validation.errors[0] || 'ملف النسخة الاحتياطية غير صالح');
        return;
      }
      await onImportBackup(content, format);
      setBackupMessage(`تم استيراد ${validation.summary.transactions} عملية بنجاح`);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'تعذر استيراد الملف');
    } finally {
      e.target.value = '';
    }
  }

  return (
    <div className="space-y-5">
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-medium text-[var(--text-primary)]">
            النسخ الاحتياطي والاستيراد
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            تصدير واستيراد بياناتك بصيغة JSON أو CSV حتى دون اتصال بالإنترنت
          </p>
        </div>

        <div className="space-y-2">
          <input
            type="password"
            dir="ltr"
            value={backupPassword}
            onChange={(e) => setBackupPassword(e.target.value)}
            placeholder="كلمة مرور لتشفير/فك تشفير النسخة (6+ أحرف)"
            className="ledger-input w-full h-9 px-3 rounded-lg text-xs text-end"
          />
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleExportEncryptedJson}
            className="ledger-btn-primary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
          >
            <Lock size={15} strokeWidth={1.5} />
            <span>تصدير مشفّر AES-256</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
          >
            <Download size={16} strokeWidth={1.5} />
            <span>تصدير JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
          >
            <Download size={16} strokeWidth={1.5} />
            <span>تصدير CSV</span>
          </button>

          <label className="ledger-btn-primary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer">
            <Upload size={16} strokeWidth={1.5} />
            <span>استيراد JSON / CSV</span>
            <input
              type="file"
              accept=".json,.csv"
              onChange={handleImportFile}
              className="hidden"
            />
          </label>
        </div>

        {backupMessage && (
          <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
            {backupMessage}
          </div>
        )}
        {backupError && (
          <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
            {backupError}
          </div>
        )}
      </section>

      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Bell size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
          <h2 className="text-base font-medium text-[var(--text-primary)]">
            التنبيهات الذكية والتذكير المسائي
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={reminderPrefs.budgetAlertsEnabled}
              onChange={(e) =>
                setReminderPrefsState(
                  saveReminderPrefs({ budgetAlertsEnabled: e.target.checked })
                )
              }
              className="w-4 h-4 accent-[var(--accent)]"
            />
            <div>
              <div className="font-medium text-[var(--text-primary)]">
                تنبيهات تجاوز الميزانية (80% / 100%)
              </div>
              <div className="text-[var(--text-muted)]">
                إظهار تنبيه تلقائي في لوحة التحكم عند اقتراب أي ميزانية من الحد الأقصى
              </div>
            </div>
          </label>

          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center justify-between gap-3">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={reminderPrefs.eveningReminderEnabled}
                onChange={async (e) => {
                  const enabled = e.target.checked;
                  if (enabled) {
                    await requestNotificationPermissionIfNeeded();
                  }
                  setReminderPrefsState(saveReminderPrefs({ eveningReminderEnabled: enabled }));
                }}
                className="w-4 h-4 accent-[var(--accent)]"
              />
              <div>
                <div className="font-medium text-[var(--text-primary)]">تذكير مسائي يومي</div>
                <div className="text-[var(--text-muted)]">يذكّرك بتسجيل مصاريف اليوم</div>
              </div>
            </label>
            <input
              type="time"
              dir="ltr"
              value={reminderPrefs.eveningTime}
              onChange={(e) =>
                setReminderPrefsState(saveReminderPrefs({ eveningTime: e.target.value }))
              }
              className="ledger-input h-8 px-2 rounded-lg text-xs font-mono-num"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
