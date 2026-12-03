import { Wllama } from '@wllama/wllama';

export const EMBEDDED_MODEL_FILE = 'qwen2.5-1.5b-instruct-q4_k_m.gguf';
export const EMBEDDED_HF_URL =
  'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf';

let wllamaInstance: Wllama | null = null;
let loadedModelFlag = false;
let loadingPromise: Promise<void> | null = null;

function getWasmBasePath(): string {
  const base = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');
  return `${base}/wllama/wllama.wasm`;
}

export function getBundledModelUrl(): string {
  const base = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');
  return `${base}/models/${EMBEDDED_MODEL_FILE}`;
}

export function isEmbeddedModelLoaded(): boolean {
  return loadedModelFlag && Boolean(wllamaInstance?.isModelLoaded());
}

export async function isBundledModelPresent(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const res = await fetch(getBundledModelUrl(), { method: 'HEAD' });
    if (res.ok) {
      const len = Number(res.headers.get('content-length') || '0');
      if (len === 0 || len > 100 * 1024 * 1024) return true;
    }
  } catch {
    // ignore
  }
  try {
    const res = await fetch(getBundledModelUrl(), {
      method: 'GET',
      headers: { Range: 'bytes=0-16' },
    });
    return res.ok || res.status === 206;
  } catch {
    return false;
  }
}

export async function loadEmbeddedModel(
  onProgress?: (pct: number) => void,
  allowRemoteDownload = false
): Promise<void> {
  if (isEmbeddedModelLoaded()) {
    onProgress?.(100);
    return;
  }
  if (loadingPromise) {
    return loadingPromise;
  }

  loadingPromise = (async () => {
    const bundled = await isBundledModelPresent();
    if (!bundled && !allowRemoteDownload) {
      throw new Error('النموذج المدمج غير موجود محلياً');
    }
    if (!bundled && allowRemoteDownload && typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('يتطلب تحميل النموذج اتصالاً بالإنترنت');
    }

    if (!wllamaInstance) {
      wllamaInstance = new Wllama(
        { default: getWasmBasePath() },
        { allowOffline: true, suppressNativeLog: true }
      );
    }

    const url = bundled ? getBundledModelUrl() : EMBEDDED_HF_URL;
    await wllamaInstance.loadModelFromUrl(url, {
      n_ctx: 2048,
      useCache: !bundled,
      progressCallback: ({ loaded, total }) => {
        if (total > 0) {
          onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
        }
      },
    });
    loadedModelFlag = true;
    onProgress?.(100);
  })();

  try {
    await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

export async function unloadEmbeddedModel(): Promise<void> {
  loadedModelFlag = false;
  if (wllamaInstance) {
    await wllamaInstance.exit().catch(() => undefined);
    wllamaInstance = null;
  }
}

export async function embeddedGenerateJson(prompt: string): Promise<string> {
  if (!isEmbeddedModelLoaded()) {
    const bundled = await isBundledModelPresent();
    if (!bundled) {
      throw new Error('Embedded model not loaded');
    }
    await loadEmbeddedModel(undefined, false);
  }
  if (!wllamaInstance) throw new Error('Wllama not initialized');

  const res = await wllamaInstance.createChatCompletion({
    messages: [
      {
        role: 'system',
        content: 'أجب بصيغة JSON صالحة فقط دون أي نص إضافي.',
      },
      { role: 'user', content: prompt },
    ],
    max_tokens: 220,
    temperature: 0.1,
  });
  return res.choices?.[0]?.message?.content || '';
}

export async function embeddedChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
): Promise<string> {
  if (!isEmbeddedModelLoaded()) {
    const bundled = await isBundledModelPresent();
    if (!bundled) {
      throw new Error('Embedded model not loaded');
    }
    await loadEmbeddedModel(undefined, false);
  }
  if (!wllamaInstance) throw new Error('Wllama not initialized');

  const res = await wllamaInstance.createChatCompletion({
    messages,
    max_tokens: 400,
    temperature: 0.3,
  });
  return res.choices?.[0]?.message?.content || '';
}
