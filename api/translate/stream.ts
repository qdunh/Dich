import {
  detectLanguageHint,
  parseTaggedStreamResponse,
  resolveTargetLanguages,
  validateTranslationInput,
  type ChineseScript,
  type LanguageCode,
  type SourceLanguageOption,
  type TargetModeOption,
  type TranslationRegister,
} from '../../src/utils/translatorLogic';
import {
  buildTaggedPrompt,
  formatGeminiError,
  MISSING_API_KEY_ERROR,
  streamWithFallback,
} from '../_lib/gemini';

interface TranslateRequestBody {
  text?: string;
  sourceLanguage?: SourceLanguageOption;
  targetMode?: TargetModeOption;
  register?: TranslationRegister;
  chineseScript?: ChineseScript;
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: MISSING_API_KEY_ERROR }, { status: 500 });
  }

  let body: TranslateRequestBody;
  try {
    body = (await request.json()) as TranslateRequestBody;
  } catch {
    return Response.json({ error: 'Dữ liệu yêu cầu không hợp lệ.' }, { status: 400 });
  }

  const validation = validateTranslationInput(body?.text ?? '');
  if (!validation.valid) {
    return Response.json({ error: validation.error }, { status: 400 });
  }

  const sourceOption: SourceLanguageOption = body?.sourceLanguage ?? 'auto';
  const targetMode: TargetModeOption = body?.targetMode ?? 'all';
  const register: TranslationRegister = body?.register ?? 'natural';
  const chineseScript: ChineseScript = body?.chineseScript ?? 'simplified';

  const inferredSource: LanguageCode =
    sourceOption === 'auto' ? detectLanguageHint(validation.normalizedText) ?? 'vi' : sourceOption;

  const targets =
    sourceOption === 'auto' && targetMode === 'all'
      ? (['zh', 'en', 'vi'] as LanguageCode[])
      : resolveTargetLanguages(inferredSource, targetMode);

  const { systemInstruction, userPrompt } = buildTaggedPrompt({
    normalizedText: validation.normalizedText,
    sourceOption,
    targetMode,
    register,
    chineseScript,
    targets,
  });

  const encoder = new TextEncoder();
  const abortController = new AbortController();

  const onRequestAbort = () => {
    abortController.abort();
  };
  if (request.signal.aborted) {
    abortController.abort();
  } else {
    request.signal.addEventListener('abort', onRequestAbort, { once: true });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enqueueEvent = (payload: unknown) => {
        if (abortController.signal.aborted) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      try {
        const fullBuffer = await streamWithFallback({
          apiKey,
          systemInstruction,
          userPrompt,
          abortSignal: abortController.signal,
          onDelta: (delta) => {
            enqueueEvent({ type: 'chunk', delta });
          },
        });

        if (abortController.signal.aborted) {
          controller.close();
          return;
        }

        const result = parseTaggedStreamResponse(fullBuffer, {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          sourceText: validation.normalizedText,
          fallbackSourceLanguage: inferredSource,
          targetMode,
          register,
          chineseScript,
          createdAt: Date.now(),
        });

        if (result.translations.length === 0) {
          enqueueEvent({
            type: 'error',
            error: 'Không phân tích được bản dịch. Vui lòng thử lại.',
          });
          controller.close();
          return;
        }

        enqueueEvent({ type: 'complete', result });
        controller.close();
      } catch (error) {
        if (!abortController.signal.aborted) {
          const formatted = formatGeminiError(error);
          enqueueEvent({ type: 'error', error: formatted.message });
        }
        controller.close();
      } finally {
        request.signal.removeEventListener('abort', onRequestAbort);
      }
    },
    cancel() {
      abortController.abort();
      request.signal.removeEventListener('abort', onRequestAbort);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
