import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { TopBar } from './components/TopBar';
import { PinyinText } from './components/PinyinText';
import { TranslationCard } from './components/TranslationCard';
import {
  LANGUAGE_LABELS,
  MAX_INPUT_CHARS,
  REGISTER_OPTIONS,
  detectLanguageHint,
  parseTaggedStreamResponse,
  validateTranslationInput,
  type ChineseScript,
  type LanguageCode,
  type PinyinDisplayMode,
  type SourceLanguageOption,
  type TargetModeOption,
  type TranslationRegister,
  type TranslationResult,
} from './utils/translatorLogic';

const PREFS_STORAGE_KEY = 'dich_prefs_v1';

function readPrefs(): {
  pinyinMode: PinyinDisplayMode;
  chineseScript: ChineseScript;
  register: TranslationRegister;
  targetMode: TargetModeOption;
  autoTranslate: boolean;
} {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        pinyinMode: 'ruby',
        chineseScript: 'simplified',
        register: 'natural',
        targetMode: 'all',
        autoTranslate: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<{
      pinyinMode: PinyinDisplayMode;
      chineseScript: ChineseScript;
      register: TranslationRegister;
      targetMode: TargetModeOption;
      autoTranslate: boolean;
    }>;
    return {
      pinyinMode: parsed.pinyinMode ?? 'ruby',
      chineseScript: parsed.chineseScript ?? 'simplified',
      register: parsed.register ?? 'natural',
      targetMode: parsed.targetMode ?? 'all',
      autoTranslate: parsed.autoTranslate ?? true,
    };
  } catch {
    return {
      pinyinMode: 'ruby',
      chineseScript: 'simplified',
      register: 'natural',
      targetMode: 'all',
      autoTranslate: true,
    };
  }
}

export default function App() {
  const initialPrefs = useMemo(() => readPrefs(), []);

  const [sourceLanguage, setSourceLanguage] = useState<SourceLanguageOption>('auto');
  const [targetMode, setTargetMode] = useState<TargetModeOption>(initialPrefs.targetMode);
  const [register, setRegister] = useState<TranslationRegister>(initialPrefs.register);
  const [chineseScript, setChineseScript] = useState<ChineseScript>(initialPrefs.chineseScript);
  const [pinyinMode, setPinyinMode] = useState<PinyinDisplayMode>(initialPrefs.pinyinMode);
  const [autoTranslate, setAutoTranslate] = useState<boolean>(initialPrefs.autoTranslate);

  const [inputText, setInputText] = useState('');
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const lastTranslatedKeyRef = useRef<string | null>(null);
  const sessionCacheRef = useRef<Map<string, TranslationResult>>(new Map());

  // Clean up any legacy storage keys from earlier versions
  useEffect(() => {
    try {
      window.localStorage.removeItem('ngudieu_history_v1');
      window.localStorage.removeItem('ngudieu_saved_v1');
      window.localStorage.removeItem('ngudieu_prefs_v1');
    } catch {
      // Ignore storage access issues
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({ pinyinMode, chineseScript, register, targetMode, autoTranslate })
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [pinyinMode, chineseScript, register, targetMode, autoTranslate]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const detectedHint = useMemo(() => detectLanguageHint(inputText), [inputText]);
  const effectiveSourceLang: LanguageCode | null =
    sourceLanguage === 'auto' ? detectedHint : sourceLanguage;

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingKey(null);
  };

  const handleSpeak = async (text: string, language: LanguageCode, key: string) => {
    setAudioError(null);
    stopAudio();
    setPlayingKey(key);

    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language }),
      });

      const payload = (await response.json()) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };

      if (!response.ok || !payload.audioBase64) {
        throw new Error(payload.error || 'Không thể phát âm thanh lúc này.');
      }

      const audio = new Audio(
        `data:${payload.mimeType || 'audio/wav'};base64,${payload.audioBase64}`
      );
      audioRef.current = audio;
      audio.onended = () => {
        setPlayingKey((prev) => (prev === key ? null : prev));
      };
      audio.onerror = () => {
        setPlayingKey((prev) => (prev === key ? null : prev));
        setAudioError('Trình duyệt không phát được tệp âm thanh.');
      };
      await audio.play();
    } catch (err) {
      setPlayingKey(null);
      setAudioError(err instanceof Error ? err.message : 'Lỗi khi tạo giọng đọc.');
    }
  };

  const clearPendingDebounce = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  const runTranslation = async (overrides?: {
    text?: string;
    sourceLanguage?: SourceLanguageOption;
    targetMode?: TargetModeOption;
    register?: TranslationRegister;
    chineseScript?: ChineseScript;
  }) => {
    clearPendingDebounce();

    const textToTranslate = overrides?.text ?? inputText;
    const validation = validateTranslationInput(textToTranslate);
    if (!validation.valid) {
      setErrorMsg(validation.error ?? 'Nội dung không hợp lệ.');
      return;
    }

    const reqSource = overrides?.sourceLanguage ?? sourceLanguage;
    const reqTarget = overrides?.targetMode ?? targetMode;
    const reqRegister = overrides?.register ?? register;
    const reqScript = overrides?.chineseScript ?? chineseScript;

    const cacheKey = `${reqSource}|${reqTarget}|${reqRegister}|${reqScript}|${validation.normalizedText}`;
    lastTranslatedKeyRef.current = cacheKey;

    const cached = sessionCacheRef.current.get(cacheKey);
    if (cached) {
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
      }
      setErrorMsg(null);
      setAudioError(null);
      setIsLoading(false);
      setIsStreaming(false);
      setResult(cached);
      return;
    }

    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
    }
    const controller = new AbortController();
    streamAbortRef.current = controller;

    setErrorMsg(null);
    setAudioError(null);
    setIsLoading(true);
    setIsStreaming(true);

    const fallbackLang: LanguageCode =
      reqSource === 'auto' ? detectLanguageHint(validation.normalizedText) ?? 'vi' : reqSource;
    const streamId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const createdAt = Date.now();

    try {
      const response = await fetch('/api/translate/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: validation.normalizedText,
          sourceLanguage: reqSource,
          targetMode: reqTarget,
          register: reqRegister,
          chineseScript: reqScript,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || 'Dịch vụ dịch thuật gặp sự cố, vui lòng thử lại.');
      }

      if (!response.body) {
        throw new Error('Trình duyệt không hỗ trợ luồng dữ liệu phản hồi.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let rawBuffer = '';
      let lastRenderTs = 0;

      const processEvents = (events: string[]) => {
        for (const rawEvent of events) {
          const line = rawEvent
            .split(/\r?\n/)
            .find((l) => l.startsWith('data: '));
          if (!line) continue;

          const eventData = JSON.parse(line.slice(6)) as {
            type: 'chunk' | 'complete' | 'error';
            delta?: string;
            result?: TranslationResult;
            error?: string;
          };

          if (eventData.type === 'error') {
            throw new Error(eventData.error || 'Không thể hoàn tất bản dịch.');
          }

          if (eventData.type === 'chunk' && eventData.delta) {
            rawBuffer += eventData.delta;
            const now = performance.now();
            if (now - lastRenderTs >= 40) {
              const partialResult = parseTaggedStreamResponse(rawBuffer, {
                id: streamId,
                sourceText: validation.normalizedText,
                fallbackSourceLanguage: fallbackLang,
                targetMode: reqTarget,
                register: reqRegister,
                chineseScript: reqScript,
                createdAt,
              });
              if (partialResult.translations.length > 0 || partialResult.sourcePinyin) {
                setResult(partialResult);
                setIsLoading(false);
              }
              lastRenderTs = now;
            }
          }

          if (eventData.type === 'complete' && eventData.result) {
            sessionCacheRef.current.set(cacheKey, eventData.result);
            setResult(eventData.result);
            setIsLoading(false);
            setIsStreaming(false);
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          if (sseBuffer.trim()) {
            processEvents([sseBuffer]);
          }
          break;
        }

        sseBuffer += decoder.decode(value, { stream: true });
        const events = sseBuffer.split(/\r?\n\r?\n/);
        sseBuffer = events.pop() ?? '';
        processEvents(events);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Không thể kết nối máy chủ dịch thuật.');
    } finally {
      if (streamAbortRef.current === controller) {
        setIsLoading(false);
        setIsStreaming(false);
      }
    }
  };

  // Auto-translate smoothly after typing pause
  useEffect(() => {
    clearPendingDebounce();
    const trimmed = inputText.trim();
    if (!trimmed) {
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
      }
      lastTranslatedKeyRef.current = null;
      setResult(null);
      setIsLoading(false);
      setIsStreaming(false);
      return;
    }

    if (!autoTranslate || trimmed.length < 2 || trimmed.length > MAX_INPUT_CHARS) {
      return;
    }

    const key = `${sourceLanguage}|${targetMode}|${register}|${chineseScript}|${trimmed}`;
    if (lastTranslatedKeyRef.current === key) {
      return;
    }

    debounceTimerRef.current = window.setTimeout(() => {
      runTranslation({
        text: trimmed,
        sourceLanguage,
        targetMode,
        register,
        chineseScript,
      });
    }, 650);

    return () => clearPendingDebounce();
  }, [inputText, autoTranslate, sourceLanguage, targetMode, register, chineseScript]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runTranslation();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runTranslation();
    }
  };

  const handleNewSession = () => {
    clearPendingDebounce();
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
    }
    stopAudio();
    lastTranslatedKeyRef.current = null;
    setInputText('');
    setResult(null);
    setIsLoading(false);
    setIsStreaming(false);
    setErrorMsg(null);
    setAudioError(null);
    setSourceLanguage('auto');
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleSwapToSource = (text: string, language: LanguageCode) => {
    setInputText(text);
    setSourceLanguage(language);
    setTargetMode('all');
    runTranslation({
      text,
      sourceLanguage: language,
      targetMode: 'all',
    });
  };

  const sourceAudioKey = 'source-audio';
  const isPlayingSource = playingKey === sourceAudioKey;

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] text-slate-900">
      <TopBar
        onNewSession={handleNewSession}
        hasContent={Boolean(inputText.trim() || result)}
      />

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="space-y-6">
          {/* Studio Heading & Display Preferences */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 text-balance">
                Dịch Trung · Anh · Việt chuẩn bản xứ
              </h1>
              <p className="text-sm text-slate-600">
                Hiển thị Pinyin đầy đủ theo từng từ, giải thích sắc thái giao tiếp và gợi ý cách diễn đạt tự nhiên.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label="Chế độ hiển thị Pinyin"
                className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg"
              >
                {(
                  [
                    { id: 'ruby', label: 'Pinyin trên chữ' },
                    { id: 'inline', label: 'Pinyin dòng dưới' },
                    { id: 'off', label: 'Ẩn Pinyin' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPinyinMode(opt.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      pinyinMode === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div
                role="group"
                aria-label="Hệ chữ Tiếng Trung"
                className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg"
              >
                {(
                  [
                    { id: 'simplified', label: 'Giản thể (简)' },
                    { id: 'traditional', label: 'Phồn thể (繁)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setChineseScript(opt.id);
                      if (inputText.trim()) {
                        runTranslation({ chineseScript: opt.id });
                      }
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      chineseScript === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {audioError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" />
                <span>{audioError}</span>
              </div>
              <button
                type="button"
                onClick={() => setAudioError(null)}
                aria-label="Đóng thông báo âm thanh"
                className="p-1 text-amber-700 hover:text-amber-900 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Two-column Translation Workbench */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Composer */}
            <form
              onSubmit={handleSubmit}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
            >
              {/* Source Language Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">Ngôn ngữ nguồn</span>
                  {sourceLanguage === 'auto' && detectedHint && (
                    <span className="text-xs text-teal-800 font-medium">
                      Nhận diện: {LANGUAGE_LABELS[detectedHint].vi}
                    </span>
                  )}
                </div>
                <div
                  role="group"
                  aria-label="Chọn ngôn ngữ nguồn"
                  className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg"
                >
                  {(
                    [
                      { id: 'auto', label: 'Tự động' },
                      { id: 'vi', label: 'Việt' },
                      { id: 'zh', label: 'Trung' },
                      { id: 'en', label: 'Anh' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSourceLanguage(opt.id);
                        if (inputText.trim()) {
                          runTranslation({ sourceLanguage: opt.id });
                        }
                      }}
                      className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        sourceLanguage === opt.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Target Mode Selector */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-500 block">Dịch sang</span>
                <div
                  role="group"
                  aria-label="Chọn ngôn ngữ đích"
                  className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg"
                >
                  {(
                    [
                      { id: 'all', label: 'Cả 2 đích' },
                      { id: 'zh', label: 'Trung' },
                      { id: 'en', label: 'Anh' },
                      { id: 'vi', label: 'Việt' },
                    ] as const
                  ).map((opt) => {
                    const isDisabled =
                      opt.id !== 'all' && effectiveSourceLang === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => {
                          setTargetMode(opt.id);
                          if (inputText.trim()) {
                            runTranslation({ targetMode: opt.id });
                          }
                        }}
                        className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                          targetMode === opt.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Textarea */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="source-text-input" className="text-xs font-semibold text-slate-500">
                    Nội dung cần dịch
                  </label>
                  <div className="flex items-center gap-2">
                    {inputText.trim() && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleSpeak(
                              inputText.trim(),
                              effectiveSourceLang ?? 'vi',
                              sourceAudioKey
                            )
                          }
                          disabled={isPlayingSource}
                          aria-label="Nghe phát âm nội dung nguồn"
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 px-2 py-1 rounded hover:bg-slate-100 transition-colors"
                        >
                          {isPlayingSource ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>Nghe</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleNewSession}
                          aria-label="Xóa nội dung nhập"
                          className="text-xs font-medium text-slate-500 hover:text-slate-900 px-2 py-1 rounded hover:bg-slate-100 transition-colors"
                        >
                          Xóa
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <textarea
                  id="source-text-input"
                  ref={textareaRef}
                  rows={5}
                  value={inputText}
                  onChange={(e) => {
                    setInputText(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="Nhập hoặc dán tiếng Việt, tiếng Anh hoặc tiếng Trung để dịch ngay..."
                  className={`w-full rounded-lg border bg-slate-50/50 px-3.5 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 resize-y min-h-[148px] ${
                    errorMsg ? 'border-red-400' : 'border-slate-200'
                  } ${effectiveSourceLang === 'zh' ? 'font-zh text-lg' : ''}`}
                />

                <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoTranslate}
                      onChange={(e) => setAutoTranslate(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span>Tự động dịch khi gõ</span>
                  </label>
                  <span
                    className={`tabular-nums ${
                      inputText.length > MAX_INPUT_CHARS ? 'text-red-700 font-semibold' : ''
                    }`}
                  >
                    {inputText.length.toLocaleString('vi-VN')} /{' '}
                    {MAX_INPUT_CHARS.toLocaleString('vi-VN')}
                  </span>
                </div>
              </div>

              {/* Register / Style Selector */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-500 block">
                  Văn phong bản xứ
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {REGISTER_OPTIONS.map((opt) => {
                    const active = register === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setRegister(opt.value);
                          if (inputText.trim()) {
                            runTranslation({ register: opt.value });
                          }
                        }}
                        className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                          active
                            ? 'border-blue-700 bg-blue-50/70 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900">{opt.label}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                          {opt.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3.5 py-2.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || isStreaming}
                className="w-full py-3 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-500 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              >
                {isLoading || isStreaming ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang dịch chuẩn bản xứ...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Dịch ngay</span>
                  </>
                )}
              </button>
            </form>

            {/* Right Column: Results / Streaming / Minimal Empty State */}
            <div className="lg:col-span-7 space-y-5">
              {isLoading && !result ? (
                <div
                  aria-busy="true"
                  aria-label="Đang tải bản dịch"
                  className="space-y-5"
                >
                  {[0, 1].map((idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 animate-pulse"
                    >
                      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                        <div className="h-4 w-32 bg-slate-200 rounded" />
                        <div className="h-6 w-28 bg-slate-100 rounded" />
                      </div>
                      <div className="space-y-2.5">
                        <div className="h-7 w-4/5 bg-slate-200 rounded" />
                        <div className="h-4 w-3/5 bg-teal-100/70 rounded" />
                      </div>
                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="h-3 w-24 bg-slate-100 rounded" />
                        <div className="h-4 w-full bg-slate-100 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : result ? (
                <div className="space-y-5">
                  {/* Compact status line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        Nguồn: {LANGUAGE_LABELS[result.sourceLanguage].vi}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {REGISTER_OPTIONS.find((r) => r.value === result.register)?.label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isStreaming ? 'Đang hiển thị...' : `${result.translations.length} ngôn ngữ đích`}
                      </span>
                    </div>
                  </div>

                  {/* If Source itself is Chinese, show Source Pinyin Analysis */}
                  {result.sourceLanguage === 'zh' &&
                    (result.sourcePinyin || result.sourceRubySegments) && (
                      <section
                        data-testid="source-pinyin-card"
                        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                          <span className="text-xs font-semibold text-slate-500">
                            Phiên âm Pinyin văn bản nguồn (Tiếng Trung)
                          </span>
                        </div>
                        <PinyinText
                          text={result.sourceText}
                          pinyin={result.sourcePinyin}
                          rubySegments={result.sourceRubySegments}
                          displayMode={pinyinMode}
                          size="md"
                        />
                      </section>
                    )}

                  {/* Target Translation Cards */}
                  {result.translations.map((translation) => (
                    <TranslationCard
                      key={translation.language}
                      translation={translation}
                      pinyinMode={pinyinMode}
                      chineseScript={result.chineseScript}
                      playingKey={playingKey}
                      isStreaming={isStreaming}
                      onSpeak={handleSpeak}
                      onSwapToSource={handleSwapToSource}
                    />
                  ))}
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-semibold text-slate-900">
                      Khung dịch đã sẵn sàng
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Nhập hoặc dán câu tiếng Việt, tiếng Anh hay tiếng Trung vào khung bên trái để nhận bản dịch chuẩn bản xứ ngay lập tức.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 border-t border-slate-100 text-sm">
                    <div className="py-3 flex items-baseline justify-between gap-4">
                      <span className="font-medium text-slate-900">Hiển thị Pinyin chi tiết</span>
                      <span className="text-xs text-slate-500">Thanh điệu chuẩn · chạm từng từ xem nghĩa</span>
                    </div>
                    <div className="py-3 flex items-baseline justify-between gap-4">
                      <span className="font-medium text-slate-900">Dịch song song 2 ngôn ngữ đích</span>
                      <span className="text-xs text-slate-500">Trung · Anh · Việt theo 4 văn phong</span>
                    </div>
                    <div className="py-3 flex items-baseline justify-between gap-4">
                      <span className="font-medium text-slate-900">Giải thích sắc thái & phát âm</span>
                      <span className="text-xs text-slate-500">Gợi ý cách nói thay thế tự nhiên</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
