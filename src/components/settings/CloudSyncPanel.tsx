'use client';

import React, { useEffect, useState } from 'react';
import {
  CloudOff,
  Copy,
  Info,
  KeyRound,
  Link2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import QRCode from 'qrcode';
import { generateSyncPhrase, normalizeSyncPhrase, validateSyncPhrase } from '@/lib/cloud-sync/chain';
import { CLOUD_URL, isCloudSyncConfigured } from '@/lib/cloud-sync/config';
import {
  claimLinkCode,
  createLinkCode,
  revokeLinkedDevice,
  syncNow,
  type LinkedDeviceInfo,
} from '@/lib/cloud-sync/engine';
import { getSyncServerUrl, setSyncServerUrl } from '@/lib/local-runtime/client';
import { localSetSyncConfig, type CloudSyncConfig } from '@/lib/local-runtime/vault';
import { APP_VERSION } from '@/lib/variant';

type DeviceWithTimestamps = LinkedDeviceInfo & {
  lastUsedAt?: string | null;
  expiresAt?: string | null;
};

interface CloudSyncPanelProps {
  syncCfg: CloudSyncConfig;
  linkedDevices: DeviceWithTimestamps[];
  isOnline: boolean;
  onRefreshSyncConfig: () => Promise<void>;
  onReloadBootstrap?: () => Promise<void>;
}

export function CloudSyncPanel({
  syncCfg,
  linkedDevices,
  isOnline,
  onRefreshSyncConfig,
  onReloadBootstrap,
}: CloudSyncPanelProps) {
  const [joinPhrase, setJoinPhrase] = useState('');
  const [linkCodeInput, setLinkCodeInput] = useState('');
  const [generatedCode, setGeneratedCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [showPhrase, setShowPhrase] = useState(false);
  const [phraseQrSvg, setPhraseQrSvg] = useState<string>('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [syncUrl, setSyncUrl] = useState('');
  const [syncSaved, setSyncSaved] = useState(false);

  useEffect(() => {
    let active = true;
    getSyncServerUrl().then((url) => {
      if (active) setSyncUrl(url);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!showPhrase || !syncCfg.chainPhrase) {
      setPhraseQrSvg('');
      return;
    }
    const qrPayload = `${CLOUD_URL}/app/#sync-chain=${encodeURIComponent(syncCfg.chainPhrase)}`;
    QRCode.toDataURL(qrPayload, { margin: 1, width: 168 })
      .then((url) => setPhraseQrSvg(url))
      .catch(() => setPhraseQrSvg(''));
  }, [showPhrase, syncCfg.chainPhrase]);

  async function handleCreateChain() {
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncBusy(true);
    setSyncError(null);
    setSyncNotice(null);
    try {
      const phrase = generateSyncPhrase();
      await localSetSyncConfig({
        mode: 'chain',
        chainPhrase: phrase,
        cursor: undefined,
        lastPushAt: undefined,
      });
      await syncNow();
      await onRefreshSyncConfig();
      setShowPhrase(true);
      setSyncNotice('تم إنشاء سلسلة المزامنة وتشفير البيانات بنجاح');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر إنشاء سلسلة المزامنة');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleJoinChain(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncError(null);
    setSyncNotice(null);
    const cleaned = normalizeSyncPhrase(joinPhrase);
    if (!validateSyncPhrase(cleaned)) {
      setSyncError('عبارة المزامنة غير صالحة، تأكد من إدخال 24 كلمة صحيحة');
      return;
    }
    setSyncBusy(true);
    try {
      await localSetSyncConfig({
        mode: 'chain',
        chainPhrase: cleaned,
        cursor: undefined,
        lastPushAt: undefined,
      });
      await syncNow();
      await onRefreshSyncConfig();
      await onReloadBootstrap?.();
      setJoinPhrase('');
      setSyncNotice('تم ربط الجهاز ومزامنة البيانات بنجاح');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر ربط السلسلة');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleClaimCode(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncError(null);
    setSyncNotice(null);
    const code = linkCodeInput.trim().toUpperCase();
    if (code.length < 6) {
      setSyncError('أدخل رمز الربط المكوّن من 8 أحرف');
      return;
    }
    setSyncBusy(true);
    try {
      const res = await claimLinkCode(code, 'جهاز مصروفات');
      await localSetSyncConfig({
        mode: 'account',
        deviceToken: res.deviceToken,
        accountEmail: res.email,
        cursor: undefined,
        lastPushAt: undefined,
      });
      await syncNow();
      await onRefreshSyncConfig();
      await onReloadBootstrap?.();
      setLinkCodeInput('');
      setSyncNotice('تم ربط الجهاز بحسابك السحابي بنجاح');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر التحقق من رمز الربط');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleManualSyncNow() {
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncBusy(true);
    setSyncError(null);
    setSyncNotice(null);
    try {
      const res = await syncNow();
      await onRefreshSyncConfig();
      await onReloadBootstrap?.();
      if (res.error) {
        setSyncError(res.error);
      } else {
        setSyncNotice(`تمت المزامنة (سحب ${res.pulled} / رفع ${res.pushed})`);
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذرت المزامنة');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleStopSync() {
    await localSetSyncConfig({
      mode: 'off',
      chainPhrase: undefined,
      deviceToken: undefined,
      accountEmail: undefined,
      cursor: undefined,
      lastPushAt: undefined,
    });
    setShowPhrase(false);
    setGeneratedCode(null);
    await onRefreshSyncConfig();
    setSyncNotice('تم إيقاف المزامنة السحابية، بياناتك محفوظة محلياً');
  }

  async function handleCreateDeviceCode() {
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncBusy(true);
    setSyncError(null);
    try {
      const res = await createLinkCode();
      setGeneratedCode({ code: res.code, expiresAt: res.expiresAt });
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر إنشاء رمز الربط');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleRevokeDevice(id: string) {
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    try {
      await revokeLinkedDevice(id);
      await onRefreshSyncConfig();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر إلغاء ربط الجهاز');
    }
  }

  async function handleSaveSyncUrl(e: React.FormEvent) {
    e.preventDefault();
    await setSyncServerUrl(syncUrl);
    setSyncSaved(true);
    setTimeout(() => setSyncSaved(false), 2500);
  }

  return (
    <div className="space-y-5">
      {!isCloudSyncConfigured() && (
        <section className="ledger-card rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CloudOff size={18} strokeWidth={1.5} className="text-[var(--safe)]" />
              <h2 className="text-base font-medium text-[var(--text-primary)]">
                وضع الأوفلاين الكامل ($0)
              </h2>
            </div>
            <span className="text-xs px-2.5 py-1 rounded-md bg-[var(--safe-soft)] text-[var(--safe)] font-mono-num">
              $0 · محلي 100%
            </span>
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            تم تعطيل الاتصال بالخوادم السحابية نهائياً لحمايتك من أي رسوم أو استهلاك أرصدة. جميع مهامك وعاداتك ومصاريفك محفوظة ومشفّرة محلياً على جهازك.
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            لنقل بياناتك بين الأجهزة مجاناً دون إنترنت، استخدم «نسخة احتياطية مشفّرة (.masrofat.enc)» من تبويب «النسخ والتنبيهات».
          </p>
        </section>
      )}
      {isCloudSyncConfigured() && (
        <section className="ledger-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RefreshCw size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
              <h2 className="text-base font-medium text-[var(--text-primary)]">
                المزامنة بين الأجهزة
              </h2>
            </div>
            <span
              className={`text-xs px-2.5 py-1 rounded-md ${
                syncCfg.mode === 'off'
                  ? 'bg-[var(--bg-raised)] text-[var(--text-muted)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
              }`}
            >
              {syncCfg.mode === 'chain'
                ? 'سلسلة مشفّرة (24 كلمة)'
                : syncCfg.mode === 'account'
                  ? 'حساب سحابي متزامن'
                  : 'محلي فقط على هذا الجهاز'}
            </span>
          </div>

          {!isOnline && (
            <div className="p-3 rounded-xl bg-[var(--warning-soft)] text-[var(--warning)] text-xs flex items-center gap-2">
              <CloudOff size={16} strokeWidth={1.5} className="shrink-0" />
              <span>
                وضع عدم الاتصال نشط — تم إيقاف المزامنة وربط الأجهزة تلقائياً، وبياناتك محفوظة محلياً.
              </span>
            </div>
          )}

          {syncCfg.mode === 'off' ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <ShieldCheck size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
                  <span>سلسلة مزامنة جديدة (بدون حساب)</span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  أنشئ عبارة من 24 كلمة لتشفير بياناتك ومزامنتها مع أجهزتك بأسلوب Brave دون تسجيل بريد.
                </p>
                <button
                  type="button"
                  disabled={!isOnline || syncBusy}
                  onClick={handleCreateChain}
                  className="ledger-btn-primary w-full h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
                >
                  {syncBusy ? 'جاري الإنشاء' : 'إنشاء سلسلة مزامنة (24 كلمة)'}
                </button>
              </div>

              <form
                onSubmit={handleJoinChain}
                className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <KeyRound size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
                  <span>الربط بعبارة 24 كلمة</span>
                </div>
                <textarea
                  rows={2}
                  dir="ltr"
                  disabled={!isOnline || syncBusy}
                  value={joinPhrase}
                  onChange={(e) => setJoinPhrase(e.target.value)}
                  placeholder="word1 word2 ... word24"
                  className="ledger-input w-full p-2.5 rounded-lg text-xs font-mono-num text-end disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isOnline || syncBusy || !joinPhrase.trim()}
                  className="ledger-btn-secondary w-full h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
                >
                  ربط هذا الجهاز بالسلسلة
                </button>
              </form>

              <form
                onSubmit={handleClaimCode}
                className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <Smartphone size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
                  <span>الربط برمز حساب سحابي</span>
                </div>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={10}
                  disabled={!isOnline || syncBusy}
                  value={linkCodeInput}
                  onChange={(e) => setLinkCodeInput(e.target.value.toUpperCase())}
                  placeholder="ABCD1234"
                  className="ledger-input w-full h-9 px-3 rounded-lg text-sm font-mono-num text-center uppercase tracking-widest disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isOnline || syncBusy || !linkCodeInput.trim()}
                  className="ledger-btn-secondary w-full h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
                >
                  تأكيد رمز الربط
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  {syncCfg.accountEmail && (
                    <div className="text-[var(--text-primary)] font-medium">
                      الحساب: <bdi dir="ltr">{syncCfg.accountEmail}</bdi>
                    </div>
                  )}
                  <div className="text-[var(--text-muted)]">
                    آخر مزامنة:{' '}
                    {syncCfg.lastSyncAt
                      ? new Date(syncCfg.lastSyncAt).toLocaleString('ar-DZ')
                      : 'لم تتم بعد'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!isOnline || syncBusy}
                    onClick={handleManualSyncNow}
                    className="ledger-btn-primary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw size={14} strokeWidth={1.5} />
                    <span>{syncBusy ? 'جاري المزامنة' : 'مزامنة الآن'}</span>
                  </button>
                  {syncCfg.mode === 'chain' && (
                    <button
                      type="button"
                      onClick={() => setShowPhrase((v) => !v)}
                      className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
                    >
                      <QrCode size={14} strokeWidth={1.5} />
                      <span>{showPhrase ? 'إخفاء العبارة' : 'عرض العبارة والرمز'}</span>
                    </button>
                  )}
                  {syncCfg.mode === 'account' && (
                    <button
                      type="button"
                      disabled={!isOnline || syncBusy}
                      onClick={handleCreateDeviceCode}
                      className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium disabled:opacity-50"
                    >
                      إنشاء رمز ربط لجهاز جديد
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleStopSync}
                    className="h-9 px-3.5 rounded-lg text-xs font-medium border border-[var(--hairline)] text-[var(--negative)] hover:bg-[var(--negative-soft)] transition-colors"
                  >
                    إيقاف المزامنة
                  </button>
                </div>
              </div>

              {showPhrase && syncCfg.chainPhrase && (
                <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex flex-col sm:flex-row items-center gap-4">
                  {phraseQrSvg && (
                    <img
                      src={phraseQrSvg}
                      alt="رمز QR لسلسلة المزامنة"
                      className="w-36 h-36 rounded-lg bg-white p-1.5 shrink-0"
                    />
                  )}
                  <div className="flex-1 space-y-2 w-full">
                    <div className="text-xs text-[var(--text-secondary)]">
                      احفظ هذه الكلمات الـ 24 في مكان آمن لربط أجهزتك الأخرى:
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--hairline)] text-xs font-mono-num leading-relaxed select-all">
                      <bdi dir="ltr">{syncCfg.chainPhrase}</bdi>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(syncCfg.chainPhrase || '');
                        setSyncNotice('تم نسخ عبارة المزامنة');
                      }}
                      className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Copy size={14} strokeWidth={1.5} />
                      <span>نسخ العبارة</span>
                    </button>
                  </div>
                </div>
              )}

              {generatedCode && syncCfg.mode === 'account' && (
                <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">
                      أدخل هذا الرمز في التطبيق على جهازك الآخر (صالح لمدة 10 دقائق):
                    </div>
                    <div className="text-xl font-mono-num font-semibold tracking-widest mt-1">
                      <bdi dir="ltr">{generatedCode.code}</bdi>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(generatedCode.code);
                      setSyncNotice('تم نسخ رمز الربط');
                    }}
                    className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5"
                  >
                    <Copy size={14} strokeWidth={1.5} />
                    <span>نسخ</span>
                  </button>
                </div>
              )}

              {syncCfg.mode === 'account' && linkedDevices.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs text-[var(--text-muted)]">الأجهزة المرتبطة بالحساب:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {linkedDevices.map((dev) => (
                      <div
                        key={dev.id}
                        className="p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-medium text-[var(--text-primary)] truncate">
                            <bdi>{dev.label}</bdi>
                          </div>
                          <div className="text-[var(--text-muted)] font-mono-num">
                            تاريخ الربط: {new Date(dev.createdAt).toLocaleDateString('ar-DZ')}
                          </div>
                          {dev.lastUsedAt && (
                            <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                              آخر استخدام: {new Date(dev.lastUsedAt).toLocaleDateString('ar-DZ')}
                            </div>
                          )}
                          {dev.expiresAt && (
                            <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                              ينتهي في: {new Date(dev.expiresAt).toLocaleDateString('ar-DZ')}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => handleRevokeDevice(dev.id)}
                          className="text-[var(--negative)] hover:underline shrink-0 disabled:opacity-40"
                        >
                          إلغاء
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {syncNotice && (
            <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
              {syncNotice}
            </div>
          )}
          {syncError && (
            <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
              {syncError}
            </div>
          )}
        </section>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleSaveSyncUrl} className="ledger-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Link2 size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              رابط خادم المزامنة الاختياري
            </h2>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            اتركه فارغاً للعمل محلياً بالكامل على هذا الجهاز، أو أدخل عنوان خادم مصروفات الخاص بك.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              dir="ltr"
              value={syncUrl}
              onChange={(e) => setSyncUrl(e.target.value)}
              placeholder="https://example.com"
              className="ledger-input flex-1 h-9 px-3 rounded-lg text-sm text-end"
            />
            <button
              type="submit"
              className="ledger-btn-secondary h-9 px-4 rounded-lg text-xs font-medium shrink-0"
            >
              حفظ الرابط
            </button>
          </div>
          {syncSaved && (
            <div className="text-xs text-[var(--accent)]">تم حفظ إعداد المزامنة</div>
          )}
        </form>

        <div className="ledger-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Info size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              حول التطبيق
            </h2>
          </div>
          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">الإصدار</span>
              <span className="font-mono-num text-xs text-[var(--text-primary)]">{APP_VERSION}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">الترخيص</span>
              <span className="text-xs text-[var(--text-primary)]">MIT مفتوح المصدر</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
