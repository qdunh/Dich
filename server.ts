import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { createServer as createViteServer } from 'vite';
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
  type TranslationResult,
} from './src/utils/translatorLogic.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const REGISTER_INSTRUCTIONS: Record<TranslationRegister, string> = {
  natural:
    'Tự nhiên chuẩn bản xứ (Natural everyday native speech): dùng từ ngữ thông dụng, nhịp câu tự nhiên, ngữ khí đúng người bản địa, tránh dịch từng chữ.',
  casual:
    'Thân mật, đời thường (Casual): khẩu ngữ tự nhiên, rút gọn tự nhiên trong tiếng Anh, ngữ khí từ (吧/呀/嘛, nhé/nha/đấy) gần gũi như bạn bè.',
  formal:
    'Trang trọng, công việc (Formal): lịch sự, chuẩn mực, mạch lạc, phù hợp email công việc, họp hành, đối tác.',
  literary:
    'Tinh tế, văn chương (Literary): câu chữ uyển chuyển, giàu hình ảnh, thành ngữ/tục ngữ tương đương tự nhiên.',
};

const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  vi: 'Vietnamese (Tiếng Việt)',
  en: 'English (Tiếng Anh)',
  zh: 'Chinese (Tiếng Trung)',
};

// Ephemeral in-memory speed cache (not user history)
const fastResponseCache = new Map<string, TranslationResult>();
const MAX_CACHE_ENTRIES = 80;

function getCacheKey(
  text: string,
  sourceOption: SourceLanguageOption,
  targetMode: TargetModeOption,
  register: TranslationRegister,
  chineseScript: ChineseScript
): string {
  return `${sourceOption}|${targetMode}|${register}|${chineseScript}|${text}`;
}

function setFastCache(key: string, value: TranslationResult): void {
  if (fastResponseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = fastResponseCache.keys().next().value;
    if (oldestKey) fastResponseCache.delete(oldestKey);
  }
  fastResponseCache.set(key, value);
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const isTransient = status === 429 || status === 503 || status === 500;
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw lastError;
}

function buildTaggedPrompt(params: {
  normalizedText: string;
  sourceOption: SourceLanguageOption;
  targetMode: TargetModeOption;
  register: TranslationRegister;
  chineseScript: ChineseScript;
  targets: LanguageCode[];
}) {
  const scriptLabel =
    params.chineseScript === 'traditional'
      ? 'Traditional Chinese (繁體中文)'
      : 'Simplified Chinese (简体中文)';

  const targetList = params.targets.map((l) => `${l.toUpperCase()} (${LANGUAGE_NAMES[l]})`).join(', ');

  const systemInstruction = `You are an elite native trilingual linguist for Mandarin Chinese, English, and Vietnamese.
Translate with 100% native authenticity—natural rhythm, idiomatic phrasing, zero literalism.

Output ONLY clean tagged lines in the exact order below (no markdown fences, no extra commentary):
1. Always start with:
SRC: <detected source code: vi | en | zh> (respect "${params.sourceOption}" if not "auto")
2. If source language is "zh", ALSO include:
SRC_PY: <full sentence Hanyu Pinyin with Unicode tone marks, no hyphens inside words>
SRC_RUBY: <word|pinyin|short_vi_gloss separated by ; — punctuation gets empty pinyin e.g. ，||>
3. For each target language in [${targetList}] (NEVER include the source language itself):
   - If target is ZH (write in ${scriptLabel}):
ZH: <natural native Chinese translation>
ZH_PY: <standard tone-marked Hanyu Pinyin, no hyphens between syllables, e.g. Jīntiān tiānqì zhēn hǎo>
ZH_RUBY: <word|pinyin|1-3 word Vietnamese gloss separated by ; — punctuation gets empty pinyin e.g. ，||>
ZH_NOTE: <1 concise Vietnamese sentence explaining native tone/phrasing>
ZH_ALT: <alt1> | <pinyin1> | <short Vietnamese nuance> ;; <alt2> | <pinyin2> | <short Vietnamese nuance>
   - If target is EN:
EN: <natural native English translation>
EN_NOTE: <1 concise Vietnamese sentence explaining native tone/phrasing>
EN_ALT: <alt1> | <short Vietnamese nuance> ;; <alt2> | <short Vietnamese nuance>
   - If target is VI:
VI: <natural native Vietnamese translation>
VI_NOTE: <1 concise Vietnamese sentence explaining native tone/phrasing>
VI_ALT: <alt1> | <short Vietnamese nuance> ;; <alt2> | <short Vietnamese nuance>

Style / Register: ${REGISTER_INSTRUCTIONS[params.register]}`;

  const userPrompt = `Source preference: ${params.sourceOption}
Text:
${params.normalizedText}`;

  return { systemInstruction, userPrompt };
}

function formatGeminiError(error: unknown): { status: number; message: string } {
  const errObj = error as { status?: number; message?: string };
  const status = typeof errObj?.status === 'number' ? errObj.status : 500;
  const rawMessage = errObj?.message ?? 'Lỗi không xác định khi gọi dịch vụ dịch thuật.';

  if (status === 403 || status === 400 || rawMessage.includes('API_KEY')) {
    return {
      status,
      message: 'API key chưa hợp lệ hoặc thiếu quyền truy cập. Vui lòng kiểm tra trong Settings > Secrets.',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message: 'Hệ thống đang nhận nhiều yêu cầu. Vui lòng thử lại sau vài giây.',
    };
  }
  return {
    status,
    message: rawMessage,
  };
}

async function streamWithFallback(params: {
  systemInstruction: string;
  userPrompt: string;
  abortSignal: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<string> {
  const candidates: Array<{ model: string; thinkingLevel: ThinkingLevel }> = [
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
  ];

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const { model, thinkingLevel } = candidates[i];
    let emittedAny = false;
    let buffer = '';
    try {
      const stream = await ai.models.generateContentStream({
        model,
        contents: params.userPrompt,
        config: {
          systemInstruction: params.systemInstruction,
          thinkingConfig: { thinkingLevel },
          abortSignal: params.abortSignal,
        },
      });
      for await (const chunk of stream) {
        if (params.abortSignal.aborted) break;
        const delta = chunk.text ?? '';
        if (delta) {
          emittedAny = true;
          buffer += delta;
          params.onDelta(delta);
        }
      }
      if (buffer.trim()) return buffer;
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const canFallback = !emittedAny && !params.abortSignal.aborted && i < candidates.length - 1 && (status === 503 || status === 429 || status === 500 || status === 404);
      if (!canFallback) {
        throw err;
      }
    }
  }
  throw lastError ?? new Error('Không thể tạo bản dịch.');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/translate/stream', async (req, res) => {
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng kiểm tra trong Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        text?: string;
        sourceLanguage?: SourceLanguageOption;
        targetMode?: TargetModeOption;
        register?: TranslationRegister;
        chineseScript?: ChineseScript;
      };

      const validation = validateTranslationInput(body?.text ?? '');
      if (!validation.valid) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const sourceOption: SourceLanguageOption = body?.sourceLanguage ?? 'auto';
      const targetMode: TargetModeOption = body?.targetMode ?? 'all';
      const register: TranslationRegister = body?.register ?? 'natural';
      const chineseScript: ChineseScript = body?.chineseScript ?? 'simplified';

      const cacheKey = getCacheKey(
        validation.normalizedText,
        sourceOption,
        targetMode,
        register,
        chineseScript
      );

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const cached = fastResponseCache.get(cacheKey);
      if (cached) {
        res.write(`data: ${JSON.stringify({ type: 'complete', result: cached })}\n\n`);
        res.end();
        return;
      }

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

      const fullBuffer = await streamWithFallback({
        systemInstruction,
        userPrompt,
        abortSignal: abortController.signal,
        onDelta: (delta) => {
          res.write(`data: ${JSON.stringify({ type: 'chunk', delta })}\n\n`);
        },
      });

      if (abortController.signal.aborted) {
        res.end();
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
        res.write(
          `data: ${JSON.stringify({ type: 'error', error: 'Không phân tích được bản dịch. Vui lòng thử lại.' })}\n\n`
        );
        res.end();
        return;
      }

      setFastCache(cacheKey, result);
      res.write(`data: ${JSON.stringify({ type: 'complete', result })}\n\n`);
      res.end();
    } catch (error) {
      if (abortController.signal.aborted) {
        res.end();
        return;
      }
      const formatted = formatGeminiError(error);
      if (!res.headersSent) {
        res.status(formatted.status).json({ error: formatted.message });
      } else {
        res.write(`data: ${JSON.stringify({ type: 'error', error: formatted.message })}\n\n`);
        res.end();
      }
    }
  });

  app.post('/api/tts', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.',
        });
        return;
      }

      const { text, language } = req.body as { text?: string; language?: LanguageCode };
      const cleanText = (text ?? '').trim();
      if (!cleanText) {
        res.status(400).json({ error: 'Không có văn bản để phát âm.' });
        return;
      }

      const langStyleMap: Record<LanguageCode, { voice: string; style: string }> = {
        zh: {
          voice: 'Kore',
          style: 'Native Mandarin Chinese speaker, clear standard Beijing pronunciation, natural cadence',
        },
        en: {
          voice: 'Zephyr',
          style: 'Native American English speaker, natural conversational tone, clear articulation',
        },
        vi: {
          voice: 'Puck',
          style: 'Native Vietnamese speaker, standard natural pronunciation and clear tones',
        },
      };

      const cfg = langStyleMap[language ?? 'zh'] ?? langStyleMap.zh;

      const response = await withRetry(() =>
        ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText.slice(0, 600),
                  speechMetadata: {
                    style: cfg.style,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: cfg.voice },
              },
            },
          },
        })
      );

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'Không tạo được âm thanh phát âm.' });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
