import { flushSyncQueue, getPendingCount } from '../../offline/sync-queue';
import {
  localGetSyncServerUrl,
  localImportBackup,
  localSetSyncServerUrl,
} from '../vault';
import { isStandaloneMode } from './transport';

export async function importBackup(rawText: string, format: 'json' | 'csv'): Promise<void> {
  if (isStandaloneMode()) {
    await localImportBackup(rawText, format);
    return;
  }

  if (format === 'json' && (typeof navigator === 'undefined' || navigator.onLine)) {
    const parsed = JSON.parse(rawText);
    const res = await fetch('/api/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'تعذر استيراد النسخة الاحتياطية');
    }
    return;
  }

  await localImportBackup(rawText, format);
}

export async function syncPendingMutations(): Promise<number> {
  if (isStandaloneMode()) return 0;
  await flushSyncQueue();
  return getPendingCount();
}

export async function getPendingSyncCount(): Promise<number> {
  if (isStandaloneMode()) return 0;
  return getPendingCount();
}

export async function getSyncServerUrl(): Promise<string> {
  return localGetSyncServerUrl();
}

export async function setSyncServerUrl(url: string): Promise<void> {
  return localSetSyncServerUrl(url);
}
