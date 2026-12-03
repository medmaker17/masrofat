'use client';

import { useEffect } from 'react';

const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const proto = window.location.protocol;
    const isLocalhost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (proto !== 'https:' && !(proto === 'http:' && isLocalhost)) {
      return;
    }
    const win = window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    };
    if (win.Capacitor?.isNativePlatform?.()) {
      return;
    }

    const swUrl = `${BASE_PATH}/sw.js`;
    navigator.serviceWorker.register(swUrl).catch(() => undefined);
  }, []);

  return null;
}
