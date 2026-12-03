let detectedStaticExport = false;

export function setDetectedStaticExport(value: boolean): void {
  detectedStaticExport = value;
}

export function isStandaloneMode(): boolean {
  if (process.env.NEXT_PUBLIC_APP_MODE === 'standalone') {
    return true;
  }
  if (detectedStaticExport) {
    return true;
  }
  if (typeof window !== 'undefined') {
    if (window.location.protocol === 'masrofat:') {
      return true;
    }
    const win = window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    };
    if (win.Capacitor?.isNativePlatform?.()) {
      return true;
    }
  }
  return false;
}
