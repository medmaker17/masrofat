'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FolderKanban,
  Github,
  Monitor,
  Moon,
  RefreshCw,
  Scale,
  ShieldCheck,
  Smartphone,
  Sun,
  Terminal,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { APP_VERSION } from '@/lib/variant';
import { parseLifeInput } from '@/lib/ai/life-parser';
import { isCloudOrigin } from '@/lib/cloud-sync/config';
import { handleIdentityCallback } from '@/lib/cloud-sync/identity';

type PlatformId = 'android' | 'ios' | 'windows' | 'linux';

interface VariantAsset {
  fileName: string;
  url: string;
  sizeFormatted: string | null;
  sha256: string | null;
}

interface PlatformRelease {
  id: PlatformId;
  label: string;
  extension: string;
  fileName: string;
  url: string;
  sizeBytes: number;
  sizeFormatted: string | null;
  sha256: string | null;
  available: boolean;
  variants: {
    ai: VariantAsset;
    lite: VariantAsset;
  };
}

interface ReleasesMeta {
  version: string;
  date: string;
  platforms: Record<PlatformId, PlatformRelease>;
}

const DEFAULT_GITHUB_REPO = (process.env.NEXT_PUBLIC_GITHUB_REPO || '').trim();
const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

function detectGithubRepo(): string {
  if (DEFAULT_GITHUB_REPO) return DEFAULT_GITHUB_REPO;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.github.io')) {
      const owner = host.slice(0, -'.github.io'.length);
      const firstSegment = window.location.pathname.split('/').filter(Boolean)[0];
      if (owner && firstSegment && firstSegment !== 'app' && firstSegment !== 'downloads') {
        return `${owner}/${firstSegment}`;
      }
      if (owner) {
        return `${owner}/${owner}.github.io`;
      }
    }
  }
  return '';
}

const RELEASE_TAG = `v${APP_VERSION}`;
const GH_RELEASE_BASE = `https://github.com/medmaker17/masrofat/releases/download/${RELEASE_TAG}`;

const FALLBACK_RELEASES: ReleasesMeta = {
  version: APP_VERSION,
  date: '2026-11-29',
  platforms: {
    android: {
      id: 'android',
      label: 'Android',
      extension: '.apk',
      fileName: 'Masrofat-AI-Android.apk',
      url: `${GH_RELEASE_BASE}/Masrofat-AI-Android.apk`,
      sizeBytes: 0,
      sizeFormatted: null,
      sha256: null,
      available: false,
      variants: {
        ai: {
          fileName: 'Masrofat-AI-Android.apk',
          url: `${GH_RELEASE_BASE}/Masrofat-AI-Android.apk`,
          sizeFormatted: null,
          sha256: null,
        },
        lite: {
          fileName: 'Masrofat-Lite-Android.apk',
          url: `${GH_RELEASE_BASE}/Masrofat-Lite-Android.apk`,
          sizeFormatted: null,
          sha256: null,
        },
      },
    },
    ios: {
      id: 'ios',
      label: 'iOS / iPhone',
      extension: '.mobileconfig',
      fileName: 'Masrofat-AI-iOS.mobileconfig',
      url: `${GH_RELEASE_BASE}/Masrofat-AI-iOS.mobileconfig`,
      sizeBytes: 0,
      sizeFormatted: null,
      sha256: null,
      available: false,
      variants: {
        ai: {
          fileName: 'Masrofat-AI-iOS.mobileconfig',
          url: `${GH_RELEASE_BASE}/Masrofat-AI-iOS.mobileconfig`,
          sizeFormatted: null,
          sha256: null,
        },
        lite: {
          fileName: 'Masrofat-Lite-iOS.mobileconfig',
          url: `${GH_RELEASE_BASE}/Masrofat-Lite-iOS.mobileconfig`,
          sizeFormatted: null,
          sha256: null,
        },
      },
    },
    windows: {
      id: 'windows',
      label: 'Windows',
      extension: '.exe',
      fileName: 'Masrofat-AI-Windows-Setup.exe',
      url: `${GH_RELEASE_BASE}/Masrofat-AI-Windows-Setup.exe`,
      sizeBytes: 0,
      sizeFormatted: null,
      sha256: null,
      available: false,
      variants: {
        ai: {
          fileName: 'Masrofat-AI-Windows-Setup.exe',
          url: `${GH_RELEASE_BASE}/Masrofat-AI-Windows-Setup.exe`,
          sizeFormatted: null,
          sha256: null,
        },
        lite: {
          fileName: 'Masrofat-Lite-Windows-Portable.exe',
          url: `${GH_RELEASE_BASE}/Masrofat-Lite-Windows-Portable.exe`,
          sizeFormatted: null,
          sha256: null,
        },
      },
    },
    linux: {
      id: 'linux',
      label: 'Linux',
      extension: '.AppImage',
      fileName: 'Masrofat-AI-Linux.AppImage',
      url: `${GH_RELEASE_BASE}/Masrofat-AI-Linux.AppImage`,
      sizeBytes: 0,
      sizeFormatted: null,
      sha256: null,
      available: false,
      variants: {
        ai: {
          fileName: 'Masrofat-AI-Linux.AppImage',
          url: `${GH_RELEASE_BASE}/Masrofat-AI-Linux.AppImage`,
          sizeFormatted: null,
          sha256: null,
        },
        lite: {
          fileName: 'Masrofat-Lite-Linux.AppImage',
          url: `${GH_RELEASE_BASE}/Masrofat-Lite-Linux.AppImage`,
          sizeFormatted: null,
          sha256: null,
        },
      },
    },
  },
};

const PLATFORM_COPY: Record<
  PlatformId,
  {
    primaryCta: string;
    extLabel: string;
    cardTitle: string;
    cardSubtitle: string;
    installNote: string;
  }
> = {
  android: {
    primaryCta: 'تحميل للأندرويد',
    extLabel: '.apk',
    cardTitle: 'Android',
    cardSubtitle: 'حزمة تثبيت مباشرة للهواتف والأجهزة اللوحية',
    installNote: 'افتح الملف بعد التحميل وفعّل التثبيت من هذا المصدر عند الطلب.',
  },
  ios: {
    primaryCta: 'تثبيت للآيفون (مجاناً)',
    extLabel: '.mobileconfig',
    cardTitle: 'iOS / iPhone',
    cardSubtitle: 'تثبيت مجاني 0 دج دون حساب مطوّر آبل (بوضع التطبيق المستقل)',
    installNote: 'حمّل الملف عبر Safari ثم افتح الإعدادات ← تم تنزيل ملف التعريف ← تثبيت.',
  },
  windows: {
    primaryCta: 'تحميل لويندوز',
    extLabel: '.exe',
    cardTitle: 'Windows',
    cardSubtitle: 'نسخة محمولة تعمل مباشرة دون تثبيت',
    installNote: 'شغّل الملف مباشرة؛ لا يحتاج صلاحيات مدير أو تثبيت مسبق.',
  },
  linux: {
    primaryCta: 'تحميل للينكس',
    extLabel: '.AppImage',
    cardTitle: 'Linux',
    cardSubtitle: 'ملف تنفيذي مستقل لجميع التوزيعات',
    installNote: 'امنحه صلاحية التنفيذ عبر chmod +x ثم شغّله مباشرة.',
  },
};

function detectOS(ua: string): PlatformId {
  const lower = ua.toLowerCase();
  if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ipod')) {
    return 'ios';
  }
  if (
    typeof navigator !== 'undefined' &&
    navigator.platform === 'MacIntel' &&
    navigator.maxTouchPoints > 1
  ) {
    return 'ios';
  }
  if (lower.includes('android')) return 'android';
  if (lower.includes('windows') || lower.includes('win64') || lower.includes('win32')) {
    return 'windows';
  }
  return 'linux';
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function PlatformIcon({ id }: { id: PlatformId }) {
  if (id === 'android' || id === 'ios') {
    return <Smartphone size={18} strokeWidth={1.5} aria-hidden="true" />;
  }
  if (id === 'windows') return <Monitor size={18} strokeWidth={1.5} aria-hidden="true" />;
  return <Terminal size={18} strokeWidth={1.5} aria-hidden="true" />;
}

export function LandingDownloadPage() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [detectedOs, setDetectedOs] = useState<PlatformId>('android');
  const [releases, setReleases] = useState<ReleasesMeta>(FALLBACK_RELEASES);
  const [copiedId, setCopiedId] = useState<PlatformId | null>(null);
  const [githubRepo, setGithubRepo] = useState<string>(DEFAULT_GITHUB_REPO);
  const [demoInput, setDemoInput] = useState('راجع عرض المشروع غدوة !عاجل 45د #عمل');

  const demoParsed = useMemo(() => {
    const clean = demoInput.trim();
    if (!clean) return null;
    return parseLifeInput(clean);
  }, [demoInput]);

  useEffect(() => {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') {
      setTheme(attr);
    }
    if (typeof navigator !== 'undefined') {
      setDetectedOs(detectOS(navigator.userAgent));
    }
    const detectedRepo = detectGithubRepo();
    if (detectedRepo) {
      setGithubRepo(detectedRepo);
    }

    if (typeof window !== 'undefined' && isCloudOrigin()) {
      const hash = window.location.hash || '';
      if (/(access_token|confirmation_token|recovery_token|invite_token)=/.test(hash)) {
        handleIdentityCallback()
          .then((res) => {
            if (res?.user) {
              let dest = '/app/';
              try {
                const savedDest = sessionStorage.getItem('masrofat_oauth_return');
                if (
                  savedDest &&
                  (savedDest === '/app/' ||
                    savedDest === '/app/link/' ||
                    (savedDest.startsWith('/') && !savedDest.startsWith('//')))
                ) {
                  dest = savedDest;
                }
                sessionStorage.removeItem('masrofat_oauth_return');
              } catch {
                // ignore
              }
              window.location.href = dest;
            }
          })
          .catch(() => undefined);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadMeta() {
      const repo = detectGithubRepo();
      const isGithubPages =
        typeof window !== 'undefined' &&
        window.location.hostname.toLowerCase().endsWith('.github.io');

      let nextMeta: ReleasesMeta = {
        ...FALLBACK_RELEASES,
        platforms: {
          android: {
            ...FALLBACK_RELEASES.platforms.android,
            url:
              isGithubPages && repo
                ? `https://github.com/${repo}/releases/latest/download/${FALLBACK_RELEASES.platforms.android.fileName}`
                : `${BASE_PATH}/downloads/${FALLBACK_RELEASES.platforms.android.fileName}`,
          },
          ios: {
            ...FALLBACK_RELEASES.platforms.ios,
            url:
              isGithubPages && repo
                ? `https://github.com/${repo}/releases/latest/download/${FALLBACK_RELEASES.platforms.ios.fileName}`
                : `${BASE_PATH}/downloads/${FALLBACK_RELEASES.platforms.ios.fileName}`,
          },
          windows: {
            ...FALLBACK_RELEASES.platforms.windows,
            url:
              isGithubPages && repo
                ? `https://github.com/${repo}/releases/latest/download/${FALLBACK_RELEASES.platforms.windows.fileName}`
                : `${BASE_PATH}/downloads/${FALLBACK_RELEASES.platforms.windows.fileName}`,
          },
          linux: {
            ...FALLBACK_RELEASES.platforms.linux,
            url:
              isGithubPages && repo
                ? `https://github.com/${repo}/releases/latest/download/${FALLBACK_RELEASES.platforms.linux.fileName}`
                : `${BASE_PATH}/downloads/${FALLBACK_RELEASES.platforms.linux.fileName}`,
          },
        },
      };

      let loadedLocalMeta = false;
      try {
        const res = await fetch(`${BASE_PATH}/downloads/releases.json`, { cache: 'no-store' });
        if (res.ok) {
          loadedLocalMeta = true;
          const data = (await res.json()) as Partial<ReleasesMeta>;
          if (data.platforms) {
            const mergePlatform = (pid: PlatformId) => {
              const localUrl =
                isGithubPages && repo
                  ? `https://github.com/${repo}/releases/latest/download/${nextMeta.platforms[pid].fileName}`
                  : `${BASE_PATH}${data.platforms?.[pid]?.url || `/downloads/${nextMeta.platforms[pid].fileName}`}`;
              return {
                ...nextMeta.platforms[pid],
                ...data.platforms?.[pid],
                url: localUrl,
              };
            };
            nextMeta = {
              version: data.version || nextMeta.version,
              date: data.date || nextMeta.date,
              platforms: {
                android: mergePlatform('android'),
                ios: mergePlatform('ios'),
                windows: mergePlatform('windows'),
                linux: mergePlatform('linux'),
              },
            };
          }
        }
      } catch {
        // Fallback silently to local defaults
      }

      if (repo && !loadedLocalMeta) {
        try {
          interface GhLatestPayload {
            tag_name?: string;
            published_at?: string;
            assets?: Array<{
              name: string;
              browser_download_url: string;
              size: number;
            }>;
          }
          const cacheKey = `liferegonize_gh_release_cache_${repo}`;
          let ghData: GhLatestPayload | null = null;

          try {
            const rawCache = sessionStorage.getItem(cacheKey);
            if (rawCache) {
              const parsedCache = JSON.parse(rawCache) as {
                fetchedAt: number;
                data: GhLatestPayload | null;
              };
              if (Date.now() - parsedCache.fetchedAt < 30 * 60 * 1000 && parsedCache.data) {
                ghData = parsedCache.data;
              }
            }
          } catch {
            // ignore sessionStorage errors
          }

          if (!ghData) {
            const ghRes = await fetch(
              `https://api.github.com/repos/${repo}/releases/latest`,
              { headers: { Accept: 'application/vnd.github+json' } }
            );
            if (ghRes.ok) {
              ghData = (await ghRes.json()) as GhLatestPayload;
              try {
                sessionStorage.setItem(
                  cacheKey,
                  JSON.stringify({ fetchedAt: Date.now(), data: ghData })
                );
              } catch {
                // ignore quota errors
              }
            }
          }

          if (ghData) {
            if (ghData.tag_name) {
              nextMeta.version = ghData.tag_name.replace(/^v/, '');
            }
            if (ghData.published_at) {
              nextMeta.date = ghData.published_at.slice(0, 10);
            }
            if (Array.isArray(ghData.assets)) {
              for (const asset of ghData.assets) {
                for (const pid of ['android', 'ios', 'windows', 'linux'] as PlatformId[]) {
                  const plat = nextMeta.platforms[pid];
                  if (plat.variants.ai.fileName === asset.name) {
                    plat.variants.ai = {
                      ...plat.variants.ai,
                      url: asset.browser_download_url,
                      sizeFormatted: formatMB(asset.size),
                    };
                    plat.url = asset.browser_download_url;
                    plat.sizeBytes = asset.size;
                    plat.sizeFormatted = formatMB(asset.size);
                    plat.available = true;
                  } else if (plat.variants.lite.fileName === asset.name) {
                    plat.variants.lite = {
                      ...plat.variants.lite,
                      url: asset.browser_download_url,
                      sizeFormatted: formatMB(asset.size),
                    };
                    plat.available = true;
                  }
                }
              }
            }
          }
        } catch {
          // Fallback silently to /downloads/Masrofat-* or /releases/latest/download/*
        }
      }

      if (active) {
        setReleases(nextMeta);
      }
    }

    loadMeta();
    return () => {
      active = false;
    };
  }, []);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('masrofat_theme', next);
    } catch {
      // ignore
    }
  }

  async function handleCopySha(id: PlatformId, sha: string) {
    try {
      await navigator.clipboard.writeText(sha);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // ignore
    }
  }

  const primaryPlatform = releases.platforms[detectedOs];
  const primaryCopy = PLATFORM_COPY[detectedOs];

  const githubUrl = useMemo(() => {
    if (githubRepo) {
      return `https://github.com/${githubRepo}`;
    }
    return 'https://github.com/medmaker17/masrofat';
  }, [githubRepo]);

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] overflow-x-hidden">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-16 border-b border-[var(--hairline)] bg-[var(--bg-page)]/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 border border-[var(--hairline-strong)] bg-[var(--bg-card)] text-[var(--accent)]"
              aria-hidden="true"
            >
              <Wallet size={18} strokeWidth={1.5} />
            </span>
            <span className="text-base font-semibold tracking-normal truncate">
              <bdi dir="ltr">LifeRegonize</bdi>
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm text-[var(--text-secondary)]">
            <a
              href="#downloads"
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              التحميل
            </a>
            <a
              href="#features"
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              المميزات
            </a>
            <a
              href="#opensource"
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              المصدر المفتوح
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
              className="w-9 h-9 rounded-[8px] ledger-btn-secondary flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {theme === 'dark' ? (
                <Sun size={18} strokeWidth={1.5} />
              ) : (
                <Moon size={18} strokeWidth={1.5} />
              )}
            </button>

            <Link
              href="/app"
              className="h-9 px-4 rounded-[8px] ledger-btn-secondary text-sm font-medium inline-flex items-center gap-2"
            >
              <span>تطبيق الويب</span>
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
            {/* Hero Copy */}
            <div className="lg:col-span-7 space-y-6 text-start">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] bg-[var(--bg-raised)] border border-[var(--hairline)] text-xs text-[var(--text-secondary)]">
                <span className="w-2 h-2 rounded-full bg-[var(--accent)]" aria-hidden="true" />
                <span>إصدار</span>
                <bdi dir="ltr" className="font-mono-num text-[var(--text-primary)]">
                  v{releases.version}
                </bdi>
                <span className="text-[var(--text-muted)]">·</span>
                <span>مجاني ومفتوح المصدر</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-medium leading-[1.3] text-[var(--text-primary)]">
                نظام ترتيب الحياة والمهام اليومية وحارس التكاليف
              </h1>

              <p className="text-base sm:text-lg leading-[1.75] text-[var(--text-secondary)] max-w-xl">
                نظّم مهامك وعاداتك ومشاريعك وجلسات التركيز والميزانية بالدارجة الجزائرية والعربية
                مباشرة على جهازك، مع طرفية سريعة <bdi dir="ltr" className="font-mono-num">npm run life</bdi> وحماية تكاليف صفرية.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <a
                  href={primaryPlatform.url}
                  download={primaryPlatform.fileName}
                  className="h-12 px-5 rounded-[10px] ledger-btn-primary text-sm sm:text-base font-medium inline-flex items-center justify-center gap-2.5"
                >
                  <Download size={18} strokeWidth={1.5} aria-hidden="true" />
                  <span>{primaryCopy.primaryCta}</span>
                  <bdi dir="ltr" className="font-mono-num text-xs opacity-90">
                    ({primaryCopy.extLabel})
                  </bdi>
                </a>

                <Link
                  href="/app"
                  className="h-12 px-5 rounded-[10px] ledger-btn-secondary text-sm sm:text-base font-medium inline-flex items-center justify-center gap-2"
                >
                  <span>افتح تطبيق الويب</span>
                  <ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" />
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs text-[var(--text-muted)]">
                <span>التكلفة: 0 دج</span>
                <span>الخصوصية: تخزين محلي كامل</span>
                <span>المنصات: Android · iOS (iPhone) · Windows · Linux</span>
              </div>
            </div>

            {/* Hero Phone Frame Preview (320px wide) */}
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <div
                className="w-[320px] max-w-full rounded-[28px] p-3 bg-[var(--bg-raised)] border border-[var(--hairline-strong)]"
                style={{ boxShadow: 'var(--shadow-md)' }}
                aria-label="معاينة تطبيق مصروفات على الهاتف"
              >
                <div className="rounded-[20px] bg-[var(--bg-page)] border border-[var(--hairline)] overflow-hidden">
                  {/* Phone Status / Header */}
                  <div className="px-4 pt-3 pb-3 border-b border-[var(--hairline)] bg-[var(--bg-card)] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                        <Wallet size={16} strokeWidth={1.5} aria-hidden="true" />
                      </span>
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        <bdi dir="ltr">LifeRegonize</bdi>
                      </span>
                    </div>
                    <span className="text-xs text-[var(--text-muted)]">ديسمبر 2026</span>
                  </div>

                  {/* Phone Body */}
                  <div className="p-4 space-y-4">
                    {/* Quick Darija Input Box */}
                    <div className="rounded-[10px] p-3 bg-[var(--bg-card)] border border-[var(--hairline-strong)] space-y-1.5">
                      <div className="text-[11px] text-[var(--text-muted)]">إدخال سريع للمهام والعادات</div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">
                        راجع الفاتورة غدوة !عاجل 30د #عمل
                      </div>
                    </div>

                    {/* Daily Progress RTL */}
                    <div className="rounded-[12px] p-3.5 bg-[var(--bg-card)] border border-[var(--hairline)] space-y-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-[var(--text-secondary)]">إنجاز اليوم</span>
                        <span className="text-xs font-mono-num text-[var(--text-muted)]">
                          6 / 8 مهام وعادات
                        </span>
                      </div>
                      <div
                        className="w-full h-2 rounded-[4px] bg-[var(--bg-raised)] overflow-hidden"
                        dir="rtl"
                      >
                        <div
                          className="h-full rounded-[4px] bg-[var(--accent)]"
                          style={{ width: '75%' }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>حارس التكاليف</span>
                        <span className="font-mono-num text-[var(--safe)] font-medium">
                          $0 محلياً
                        </span>
                      </div>
                    </div>

                    {/* Parsed Life Entries */}
                    <div className="space-y-2">
                      <div className="text-xs text-[var(--text-muted)]">أولويات اليوم</div>

                      <div className="rounded-[10px] p-3 bg-[var(--bg-card)] border border-[var(--hairline)] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                            مراجعة عرض المشروع
                          </div>
                          <div className="text-xs text-[var(--text-muted)] truncate">
                            عاجل · 45 دقيقة · #عمل
                          </div>
                        </div>
                        <span className="text-xs font-mono-num px-2 py-0.5 rounded bg-[var(--negative-soft)] text-[var(--negative)] shrink-0">
                          عاجل
                        </span>
                      </div>

                      <div className="rounded-[10px] p-3 bg-[var(--bg-card)] border border-[var(--hairline)] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                            قراءة 20 دقيقة
                          </div>
                          <div className="text-xs text-[var(--text-muted)] truncate">
                            عادة يومية · سلسلة 12 يوماً
                          </div>
                        </div>
                        <span className="text-xs font-mono-num px-2 py-0.5 rounded bg-[var(--safe-soft)] text-[var(--safe)] shrink-0">
                          مكتمل
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Interactive Darija Life Demo */}
        <section
          id="live-demo"
          className="border-t border-[var(--hairline)] bg-[var(--bg-page)] py-12 lg:py-16"
        >
          <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-5">
            <div className="space-y-1.5 text-center">
              <h2 className="text-2xl sm:text-3xl font-medium text-[var(--text-primary)]">
                جرّب محلل المهام والعادات بالدارجة مباشرة
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                اكتب مهمة أو عادة بالدارجة أو العربية أو الإنجليزية وشاهد التحليل الفوري دون اتصال
              </p>
            </div>

            <div className="ledger-card rounded-2xl p-5 sm:p-6 space-y-4">
              <input
                type="text"
                value={demoInput}
                onChange={(e) => setDemoInput(e.target.value)}
                aria-label="جرّب جملة مهمة أو عادة بالدارجة"
                placeholder="مثال: راجع عرض المشروع غدوة !عاجل 45د #عمل"
                className="ledger-input w-full h-11 px-4 rounded-xl text-sm sm:text-base"
              />

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[var(--text-muted)]">أمثلة سريعة:</span>
                {[
                  ['مهمة عاجلة للعمل', 'راجع عرض المشروع غدوة !عاجل 45د #عمل'],
                  ['عادة يومية صحية', 'كل يوم مشي 30د #صحة'],
                  ['دراسة وتركيز', 'تحضير درس الخوارزميات اليوم !عالي 1س #دراسة'],
                ].map(([label, text]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setDemoInput(text)}
                    className="ledger-btn-secondary h-7 px-3 rounded-lg text-xs"
                  >
                    {label}
                  </button>
                ))}
              </div>

              {demoParsed ? (
                <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <div className="text-[var(--text-muted)]">النوع</div>
                    <div className="font-medium text-[var(--accent)] mt-0.5">
                      {demoParsed.kind === 'habit' ? 'عادة يومية' : 'مهمة'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">العنوان المستخرج</div>
                    <div className="font-medium text-[var(--text-primary)] mt-0.5 truncate">
                      {demoParsed.title}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">الأولوية / المجال</div>
                    <div className="font-medium text-[var(--text-primary)] mt-0.5">
                      {demoParsed.kind === 'habit' ? demoParsed.area : demoParsed.priority}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">الموعد والمدة</div>
                    <div className="font-mono-num tabular-nums text-[var(--text-primary)] mt-0.5">
                      {demoParsed.dueDate || 'غير محدد'}
                      {demoParsed.estimateMinutes ? ` · ${demoParsed.estimateMinutes} د` : ''}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center text-xs text-[var(--text-muted)] py-3">
                  اكتب مهمة أو عادة مثل «كل يوم قراءة 20د» لعرض التحليل الفوري
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/app"
                  className="ledger-btn-primary h-10 px-5 rounded-xl text-sm font-medium inline-flex items-center gap-2"
                >
                  <span>افتح التطبيق وابدأ يومك</span>
                  <ArrowLeft size={16} strokeWidth={1.5} />
                </Link>
                <code
                  dir="ltr"
                  className="font-mono-num text-xs px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--hairline)] text-[var(--text-secondary)]"
                >
                  npm run life -- add &quot;{demoInput.slice(0, 28)}&quot;
                </code>
              </div>
            </div>
          </div>
        </section>

        {/* Downloads Section */}
        <section
          id="downloads"
          className="border-t border-[var(--hairline)] bg-[var(--bg-card)] py-16 lg:py-20"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-medium text-[var(--text-primary)]">
                التحميل المباشر لجميع الأنظمة
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)]">
                اختر النسخة المناسبة لجهازك. جميع الحزم مبنية من نفس الشيفرة المصدرية وتعمل محلياً دون الحاجة لاتصال دائم.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {(['android', 'ios', 'windows', 'linux'] as PlatformId[]).map((pid) => {
                const item = releases.platforms[pid];
                const copy = PLATFORM_COPY[pid];
                const isDetected = detectedOs === pid;
                const isCopied = copiedId === pid;

                return (
                  <article
                    key={pid}
                    className={`rounded-[14px] p-6 bg-[var(--bg-page)] border flex flex-col justify-between gap-6 ${
                      isDetected
                        ? 'border-[var(--accent)]'
                        : 'border-[var(--hairline)]'
                    }`}
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className="w-10 h-10 rounded-[10px] bg-[var(--bg-raised)] border border-[var(--hairline)] flex items-center justify-center text-[var(--text-primary)]">
                            <PlatformIcon id={pid} />
                          </span>
                          <div>
                            <h3 className="text-base font-semibold text-[var(--text-primary)]">
                              <bdi dir="ltr">{copy.cardTitle}</bdi>{' '}
                              <span className="text-xs font-normal text-[var(--text-muted)]">
                                <bdi dir="ltr">
                                  ({pid === 'windows' ? '.exe محمول' : copy.extLabel})
                                </bdi>
                              </span>
                            </h3>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {copy.cardSubtitle}
                            </p>
                          </div>
                        </div>

                        {isDetected && (
                          <span className="text-[11px] font-medium text-[var(--accent)] bg-[var(--accent-soft)] px-2 py-1 rounded-[6px] shrink-0">
                            جهازك الحالي
                          </span>
                        )}
                      </div>

                      <div className="rounded-[10px] p-3 bg-[var(--bg-card)] border border-[var(--hairline)] space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--text-muted)]">الحجم</span>
                          <bdi dir="ltr" className="font-mono-num text-[var(--text-primary)]">
                            {item.sizeFormatted || 'قيد التجهيز'}
                          </bdi>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--hairline)]">
                          <span className="text-[var(--text-muted)] shrink-0">SHA-256</span>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <bdi
                              dir="ltr"
                              className="font-mono-num text-[11px] text-[var(--text-secondary)] truncate"
                            >
                              {item.sha256 ? `${item.sha256.slice(0, 14)}…` : 'غير متوفر بعد'}
                            </bdi>
                            {item.sha256 && (
                              <button
                                type="button"
                                onClick={() => handleCopySha(pid, item.sha256!)}
                                aria-label={`نسخ بصمة SHA-256 لنسخة ${copy.cardTitle}`}
                                className="p-1 rounded-[6px] hover:bg-[var(--bg-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
                              >
                                {isCopied ? (
                                  <Check size={14} strokeWidth={1.5} />
                                ) : (
                                  <Copy size={14} strokeWidth={1.5} />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <p className="text-xs leading-[1.6] text-[var(--text-muted)]">
                        {copy.installNote}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <a
                        href={item.variants.ai.url}
                        download={item.variants.ai.fileName}
                        className={`w-full h-10 px-4 rounded-[8px] text-sm font-medium inline-flex items-center justify-between gap-2 ${
                          isDetected ? 'ledger-btn-primary' : 'ledger-btn-secondary'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                          <span>مع الذكاء الاصطناعي</span>
                        </span>
                        {item.variants.ai.sizeFormatted && (
                          <bdi dir="ltr" className="font-mono-num text-[11px] opacity-80">
                            {item.variants.ai.sizeFormatted}
                          </bdi>
                        )}
                      </a>

                      <a
                        href={item.variants.lite.url}
                        download={item.variants.lite.fileName}
                        className="w-full h-10 px-4 rounded-[8px] text-sm font-medium inline-flex items-center justify-between gap-2 ledger-btn-secondary"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                          <span>بدون ذكاء اصطناعي</span>
                        </span>
                        {item.variants.lite.sizeFormatted && (
                          <bdi dir="ltr" className="font-mono-num text-[11px] opacity-80">
                            {item.variants.lite.sizeFormatted}
                          </bdi>
                        )}
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="rounded-[14px] p-5 bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                <Smartphone size={17} strokeWidth={1.5} className="text-[var(--accent)]" />
                <span>طرق تثبيت مصروفات على آيفون (iPhone / iPad) مجاناً (0 دج)</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-[var(--text-secondary)] leading-relaxed">
                <div className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--hairline)] space-y-1">
                  <div className="font-medium text-[var(--text-primary)]">1. ملف التثبيت المباشر (.mobileconfig)</div>
                  <p>اضغط على تحميل iOS أعلاه من Safari، ثم افتح الإعدادات ← تم تنزيل ملف التعريف ← تثبيت ليظهر التطبيق بأيقونته المستقلة دون انتهاء صلاحية.</p>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--hairline)] space-y-1">
                  <div className="font-medium text-[var(--text-primary)]">2. الإضافة للشاشة الرئيسية (PWA أوفلاين)</div>
                  <p>افتح <bdi dir="ltr">/app/</bdi> في Safari واضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية» للعمل دون اتصال مع قفل PIN وFace ID.</p>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--hairline)] space-y-1">
                  <div className="font-medium text-[var(--text-primary)]">3. ملف IPA غير موقّع (Sideloadly / AltStore)</div>
                  <p>مشروع Xcode جاهز في <bdi dir="ltr">ios/</bdi> مع السكربت <bdi dir="ltr">scripts/build-ipa.mjs</bdi> لبناء ملف <bdi dir="ltr">.ipa</bdi> مجاني والتثبيت عبر AltStore أو SideStore أو Sideloadly.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="border-t border-[var(--hairline)] py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-medium text-[var(--text-primary)]">
                مصمم للواقع اليومي في الجزائر
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)]">
                بنية خفيفة تحترم خصوصيتك وتلغي التعقيد المحاسبي المعتاد.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="ledger-card rounded-[14px] p-6 space-y-3">
                <div className="w-9 h-9 rounded-[8px] bg-[var(--bg-raised)] border border-[var(--hairline)] flex items-center justify-center text-[var(--accent)]">
                  <ShieldCheck size={18} strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3 className="text-base font-medium text-[var(--text-primary)]">
                  حارس التكاليف (<bdi dir="ltr">Cost Guard</bdi>)
                </h3>
                <p className="text-sm text-[var(--text-secondary)] leading-[1.65]">
                  مراقبة شفافة للتكاليف المحتملة ($0 مضمون محلياً) مع حاسبة رصيد Netlify ومنع المزامنة الصامتة.
                </p>
              </div>

              <div className="ledger-card rounded-[14px] p-6 space-y-3">
                <div className="w-9 h-9 rounded-[8px] bg-[var(--bg-raised)] border border-[var(--hairline)] flex items-center justify-center text-[var(--accent)]">
                  <Terminal size={18} strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3 className="text-base font-medium text-[var(--text-primary)]">
                  طرفية <bdi dir="ltr">CLI</bdi> و <bdi dir="ltr">Ctrl+K</bdi>
                </h3>
                <p className="text-sm text-[var(--text-secondary)] leading-[1.65]">
                  أدر مهامك وعاداتك من الطرفية عبر <bdi dir="ltr" className="font-mono-num">npm run life</bdi> أو شريط الأوامر السريع داخل الويب.
                </p>
              </div>

              <div className="ledger-card rounded-[14px] p-6 space-y-3">
                <div className="w-9 h-9 rounded-[8px] bg-[var(--bg-raised)] border border-[var(--hairline)] flex items-center justify-center text-[var(--accent)]">
                  <Cpu size={18} strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3 className="text-base font-medium text-[var(--text-primary)]">
                  ذكاء محلي للدارجة
                </h3>
                <p className="text-sm text-[var(--text-secondary)] leading-[1.65]">
                  تحليل فوري للمهام والعادات والمصاريف بالدارجة والعربية محلياً دون إرسال بياناتك للخارج.
                </p>
              </div>

              <div className="ledger-card rounded-[14px] p-6 space-y-3">
                <div className="w-9 h-9 rounded-[8px] bg-[var(--bg-raised)] border border-[var(--hairline)] flex items-center justify-center text-[var(--accent)]">
                  <Wallet size={18} strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3 className="text-base font-medium text-[var(--text-primary)]">
                  وحدة التوازن المالي المدمجة
                </h3>
                <p className="text-sm text-[var(--text-secondary)] leading-[1.65]">
                  كامل نظام مصروفات للمحافظ والميزانيات والخرجات والديون والحصالة مدمج في مكان واحد.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Open Source Section */}
        <section
          id="opensource"
          className="border-t border-[var(--hairline)] bg-[var(--bg-card)] py-16"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-xl sm:text-2xl font-medium text-[var(--text-primary)]">
                مفتوح المصدر برخصة MIT
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)]">
                يمكنك مراجعة الشيفرة المصدرية، بناء الحزم بنفسك، أو المساهمة في تطوير القاموس الجزائري والميزات الجديدة على GitHub.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <a
                href={githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-4 rounded-[8px] ledger-btn-secondary text-sm font-medium inline-flex items-center gap-2"
              >
                <Github size={18} strokeWidth={1.5} aria-hidden="true" />
                <span>المستودع على GitHub</span>
                <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
              </a>

              <Link
                href="/app"
                className="h-10 px-4 rounded-[8px] ledger-btn-primary text-sm font-medium inline-flex items-center gap-2"
              >
                <span>تشغيل تطبيق الويب</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--hairline)] py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
          <span>LifeRegonize — نظام ترتيب الحياة والمهام اليومية وحارس التكاليف</span>
          <span>رخصة MIT · 2026</span>
        </div>
      </footer>
    </div>
  );
}
