export type LanguageCode = 'vi' | 'en' | 'zh';
export type SourceLanguageOption = 'auto' | LanguageCode;
export type TargetModeOption = 'all' | LanguageCode;
export type ChineseScript = 'simplified' | 'traditional';
export type TranslationRegister = 'natural' | 'casual' | 'formal' | 'literary';
export type PinyinDisplayMode = 'ruby' | 'inline' | 'off';

export interface RubySegment {
  hanzi: string;
  pinyin: string;
  meaning?: string;
}

export interface TranslationAlternative {
  text: string;
  pinyin?: string;
  nuance: string;
}

export interface TargetTranslation {
  language: LanguageCode;
  text: string;
  pinyin?: string;
  rubySegments?: RubySegment[];
  nuanceNote: string;
  alternatives: TranslationAlternative[];
}

export interface TranslationResult {
  id: string;
  sourceLanguage: LanguageCode;
  sourceText: string;
  sourcePinyin?: string;
  sourceRubySegments?: RubySegment[];
  register: TranslationRegister;
  chineseScript: ChineseScript;
  translations: TargetTranslation[];
  createdAt: number;
}

export const MAX_INPUT_CHARS = 3000;

export const LANGUAGE_LABELS: Record<LanguageCode, { vi: string; native: string; code: string }> = {
  vi: { vi: 'Tiếng Việt', native: 'Tiếng Việt', code: 'VI' },
  en: { vi: 'Tiếng Anh', native: 'English', code: 'EN' },
  zh: { vi: 'Tiếng Trung', native: '中文', code: 'ZH' },
};

export const REGISTER_OPTIONS: Array<{
  value: TranslationRegister;
  label: string;
  description: string;
}> = [
  {
    value: 'natural',
    label: 'Tự nhiên bản xứ',
    description: 'Cách nói tự nhiên, đời sống chuẩn người bản địa',
  },
  {
    value: 'casual',
    label: 'Thân mật',
    description: 'Trò chuyện bạn bè, tin nhắn, ngữ khí gần gũi',
  },
  {
    value: 'formal',
    label: 'Trang trọng',
    description: 'Email, đối tác, hội họp chuyên nghiệp',
  },
  {
    value: 'literary',
    label: 'Tinh tế · Văn học',
    description: 'Giàu hình ảnh, thành ngữ, diễn đạt sâu sắc',
  },
];

const VIETNAMESE_DIACRITIC_REGEX =
  /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const CJK_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf]/;

export function detectLanguageHint(text: string): LanguageCode | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  let cjkCount = 0;
  let viCount = 0;
  let latinCount = 0;

  for (const ch of trimmed) {
    if (CJK_REGEX.test(ch)) {
      cjkCount++;
    } else if (VIETNAMESE_DIACRITIC_REGEX.test(ch)) {
      viCount++;
    } else if (/[a-zA-Z]/.test(ch)) {
      latinCount++;
    }
  }

  if (cjkCount > 0 && cjkCount >= latinCount * 0.25) {
    return 'zh';
  }
  if (viCount > 0) {
    return 'vi';
  }
  if (latinCount > 0) {
    return 'en';
  }
  return null;
}

export interface InputValidationResult {
  valid: boolean;
  error?: string;
  normalizedText: string;
}

export function validateTranslationInput(rawText: string): InputValidationResult {
  const normalizedText = rawText.trim();
  if (!normalizedText) {
    return {
      valid: false,
      error: 'Vui lòng nhập nội dung cần dịch trước khi bắt đầu.',
      normalizedText: '',
    };
  }
  if (normalizedText.length > MAX_INPUT_CHARS) {
    return {
      valid: false,
      error: `Nội dung vượt quá giới hạn ${MAX_INPUT_CHARS.toLocaleString('vi-VN')} ký tự. Vui lòng chia nhỏ đoạn văn.`,
      normalizedText,
    };
  }
  return {
    valid: true,
    normalizedText,
  };
}

export function resolveTargetLanguages(
  sourceLang: LanguageCode,
  targetMode: TargetModeOption
): LanguageCode[] {
  const allLangs: LanguageCode[] = ['zh', 'en', 'vi'];
  if (targetMode === 'all') {
    return allLangs.filter((lang) => lang !== sourceLang);
  }
  if (targetMode === sourceLang) {
    return allLangs.filter((lang) => lang !== sourceLang);
  }
  return [targetMode];
}

export function isPunctuationOnly(text: string): boolean {
  return /^[\s\p{P}\p{S}]+$/u.test(text);
}

export function parseRubySegmentString(raw: string): RubySegment[] {
  if (!raw.trim()) return [];
  const segments: RubySegment[] = [];
  for (const token of raw.split(';')) {
    const trimmedToken = token.trim();
    if (!trimmedToken) continue;
    const parts = trimmedToken.split('|');
    const hanzi = (parts[0] ?? '').trim();
    if (!hanzi) continue;
    const rawPinyin = (parts[1] ?? '').trim();
    const rawMeaning = (parts[2] ?? '').trim();
    const isPunct = isPunctuationOnly(hanzi);
    segments.push({
      hanzi,
      pinyin: isPunct ? '' : rawPinyin,
      meaning: isPunct || !rawMeaning ? undefined : rawMeaning,
    });
  }
  return segments;
}

export function parseAlternativesString(raw: string, isChinese: boolean): TranslationAlternative[] {
  if (!raw.trim()) return [];
  const results: TranslationAlternative[] = [];
  for (const item of raw.split(';;')) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('|').map((p) => p.trim());
    const text = parts[0] ?? '';
    if (!text) continue;
    if (isChinese) {
      results.push({
        text,
        pinyin: parts[1] || undefined,
        nuance: parts[2] ?? '',
      });
    } else {
      results.push({
        text,
        nuance: parts[1] ?? '',
      });
    }
  }
  return results.slice(0, 3);
}

const TAGGED_PREFIX_REGEX =
  /^(SRC|SRC_PY|SRC_RUBY|ZH|ZH_PY|ZH_RUBY|ZH_NOTE|ZH_ALT|EN|EN_NOTE|EN_ALT|VI|VI_NOTE|VI_ALT)\s*:\s*(.*)$/;

export function parseTaggedStreamResponse(
  rawStream: string,
  context: {
    id: string;
    sourceText: string;
    fallbackSourceLanguage: LanguageCode;
    targetMode: TargetModeOption;
    register: TranslationRegister;
    chineseScript: ChineseScript;
    createdAt: number;
  }
): TranslationResult {
  const fields: Record<string, string> = {};
  let currentTag: string | null = null;

  for (const rawLine of rawStream.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('```')) continue;
    const match = TAGGED_PREFIX_REGEX.exec(line);
    if (match) {
      currentTag = match[1];
      fields[currentTag] = match[2];
    } else if (currentTag) {
      fields[currentTag] = fields[currentTag] ? `${fields[currentTag]}\n${line}` : line;
    }
  }

  const validLangs: LanguageCode[] = ['vi', 'en', 'zh'];
  const srcRaw = (fields.SRC ?? '').trim().toLowerCase() as LanguageCode;
  const detectedSource: LanguageCode = validLangs.includes(srcRaw)
    ? srcRaw
    : context.fallbackSourceLanguage;

  const expectedTargets = resolveTargetLanguages(detectedSource, context.targetMode);
  const translations: TargetTranslation[] = [];

  for (const lang of expectedTargets) {
    const upper = lang.toUpperCase();
    const text = (fields[upper] ?? '').trim();
    if (!text) continue;

    const isZh = lang === 'zh';
    const pinyin = isZh ? (fields[`${upper}_PY`] ?? '').trim() || undefined : undefined;
    const rubySegments = isZh
      ? parseRubySegmentString(fields[`${upper}_RUBY`] ?? '')
      : undefined;
    const nuanceNote = (fields[`${upper}_NOTE`] ?? '').trim();
    const alternatives = parseAlternativesString(fields[`${upper}_ALT`] ?? '', isZh);

    translations.push({
      language: lang,
      text,
      pinyin,
      rubySegments: rubySegments && rubySegments.length > 0 ? rubySegments : undefined,
      nuanceNote,
      alternatives,
    });
  }

  const sourceRubySegments =
    detectedSource === 'zh' ? parseRubySegmentString(fields.SRC_RUBY ?? '') : undefined;

  return {
    id: context.id,
    sourceLanguage: detectedSource,
    sourceText: context.sourceText,
    sourcePinyin:
      detectedSource === 'zh' ? (fields.SRC_PY ?? '').trim() || undefined : undefined,
    sourceRubySegments:
      sourceRubySegments && sourceRubySegments.length > 0 ? sourceRubySegments : undefined,
    register: context.register,
    chineseScript: context.chineseScript,
    translations,
    createdAt: context.createdAt,
  };
}
