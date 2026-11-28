import { NextRequest, NextResponse } from 'next/server';
import { checkOllamaStatus, parseWithLocalAI } from '@/lib/ai/ollama-provider';

export async function GET(req: NextRequest) {
  const preferredModel = req.nextUrl.searchParams.get('model') || undefined;
  const status = await checkOllamaStatus(preferredModel, true);
  return NextResponse.json(status);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { model?: string; text?: string };
  const preferredModel = typeof body.model === 'string' ? body.model : undefined;
  const sampleText =
    typeof body.text === 'string' && body.text.trim()
      ? body.text.trim()
      : 'اليوم شريت قهوة بـ 100 دج وخبز بـ 20 دج';

  const status = await checkOllamaStatus(preferredModel, true);
  const parsed = await parseWithLocalAI(sampleText, {
    mode: 'ollama-first',
    preferredModel: status.model,
  });

  return NextResponse.json({
    status,
    sample: {
      input: sampleText,
      provider: parsed.provider,
      modelUsed: parsed.modelUsed || status.model,
      latencyMs: parsed.latencyMs || 0,
      itemsCount: parsed.items.length,
    },
  });
}
