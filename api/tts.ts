import type { LanguageCode } from '../src/utils/translatorLogic';
import {
  formatGeminiError,
  MISSING_API_KEY_ERROR,
  synthesizeSpeech,
} from './_lib/gemini';

interface TtsRequestBody {
  text?: string;
  language?: LanguageCode;
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: MISSING_API_KEY_ERROR }, { status: 500 });
  }

  let body: TtsRequestBody;
  try {
    body = (await request.json()) as TtsRequestBody;
  } catch {
    return Response.json({ error: 'Dữ liệu yêu cầu không hợp lệ.' }, { status: 400 });
  }

  const cleanText = (body?.text ?? '').trim();
  if (!cleanText) {
    return Response.json({ error: 'Không có văn bản để phát âm.' }, { status: 400 });
  }

  const language: LanguageCode =
    body?.language === 'en' || body?.language === 'vi' || body?.language === 'zh'
      ? body.language
      : 'zh';

  try {
    const audioBase64 = await synthesizeSpeech({
      apiKey,
      text: cleanText,
      language,
    });

    return Response.json({
      audioBase64,
      mimeType: 'audio/wav',
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return Response.json({ error: formatted.message }, { status: formatted.status });
  }
}
