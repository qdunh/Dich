import React, { useState } from 'react';
import { ArrowLeftRight, Check, Copy, Loader2, Volume2 } from 'lucide-react';
import {
  LANGUAGE_LABELS,
  type ChineseScript,
  type LanguageCode,
  type PinyinDisplayMode,
  type TargetTranslation,
} from '../utils/translatorLogic';
import { PinyinText } from './PinyinText';

interface TranslationCardProps {
  translation: TargetTranslation;
  pinyinMode: PinyinDisplayMode;
  chineseScript: ChineseScript;
  playingKey: string | null;
  isStreaming?: boolean;
  onSpeak: (text: string, language: LanguageCode, key: string) => void;
  onSwapToSource: (text: string, language: LanguageCode) => void;
}

export const TranslationCard: React.FC<TranslationCardProps> = ({
  translation,
  pinyinMode,
  chineseScript,
  playingKey,
  isStreaming = false,
  onSpeak,
  onSwapToSource,
}) => {
  const [copiedText, setCopiedText] = useState(false);
  const [copiedPinyin, setCopiedPinyin] = useState(false);
  const [copiedAltIndex, setCopiedAltIndex] = useState<number | null>(null);

  const langMeta = LANGUAGE_LABELS[translation.language];
  const isChinese = translation.language === 'zh';
  const mainAudioKey = `target-${translation.language}-main`;
  const isPlayingMain = playingKey === mainAudioKey;

  const handleCopy = async (value: string, type: 'text' | 'pinyin' | number) => {
    try {
      await navigator.clipboard.writeText(value);
      if (type === 'text') {
        setCopiedText(true);
        setTimeout(() => setCopiedText(false), 1600);
      } else if (type === 'pinyin') {
        setCopiedPinyin(true);
        setTimeout(() => setCopiedPinyin(false), 1600);
      } else {
        setCopiedAltIndex(type);
        setTimeout(() => setCopiedAltIndex(null), 1600);
      }
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  return (
    <article
      data-testid={`translation-card-${translation.language}`}
      className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 transition-opacity duration-150"
    >
      {/* Header row with unboxed language metadata and functional actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="text-sm font-semibold text-slate-900">{langMeta.vi}</span>
          <span aria-hidden="true">·</span>
          <span>
            {isChinese
              ? chineseScript === 'traditional'
                ? '繁體中文'
                : '简体中文'
              : langMeta.native}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSpeak(translation.text, translation.language, mainAudioKey)}
            disabled={isPlayingMain || isStreaming}
            aria-label={`Nghe phát âm ${langMeta.vi}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isPlayingMain ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
            <span>Nghe</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopy(translation.text, 'text')}
            aria-label={`Sao chép bản dịch ${langMeta.vi}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {copiedText ? <Check className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedText ? 'Đã chép' : 'Sao chép'}</span>
          </button>

          {isChinese && translation.pinyin && (
            <button
              type="button"
              onClick={() => handleCopy(translation.pinyin ?? '', 'pinyin')}
              aria-label="Sao chép Pinyin"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {copiedPinyin ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPinyin ? 'Đã chép Pinyin' : 'Chép Pinyin'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={isStreaming}
            onClick={() => onSwapToSource(translation.text, translation.language)}
            aria-label={`Dùng bản ${langMeta.vi} làm văn bản nguồn`}
            title="Chuyển sang khung nguồn để dịch tiếp"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Đảo nguồn</span>
          </button>
        </div>
      </div>

      {/* Main translated output */}
      <div>
        {isChinese ? (
          <PinyinText
            text={translation.text}
            pinyin={translation.pinyin}
            rubySegments={translation.rubySegments}
            displayMode={pinyinMode}
            size="lg"
          />
        ) : (
          <p className="text-xl sm:text-[21px] font-medium text-slate-900 leading-relaxed break-words">
            {translation.text}
          </p>
        )}
      </div>

      {/* Native nuance note (or subtle loading bar while streaming) */}
      {translation.nuanceNote ? (
        <div className="pt-4 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-500 mb-1">Sắc thái bản xứ</p>
          <p className="text-sm text-slate-700 leading-relaxed">{translation.nuanceNote}</p>
        </div>
      ) : isStreaming ? (
        <div className="pt-4 border-t border-slate-100 space-y-2 animate-pulse">
          <div className="h-3 w-24 bg-slate-100 rounded" />
          <div className="h-3.5 w-4/5 bg-slate-100 rounded" />
        </div>
      ) : null}

      {/* Natural native alternatives */}
      {translation.alternatives.length > 0 && (
        <div className="pt-4 border-t border-slate-100 space-y-2.5">
          <p className="text-xs font-semibold text-slate-500">Cách diễn đạt khác</p>
          <div className="divide-y divide-slate-100">
            {translation.alternatives.map((alt, index) => {
              const altAudioKey = `target-${translation.language}-alt-${index}`;
              const isPlayingAlt = playingKey === altAudioKey;
              return (
                <div
                  key={`${alt.text}-${index}`}
                  className="py-2.5 first:pt-1 last:pb-0 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <p
                      className={`text-sm sm:text-[15px] font-medium text-slate-900 break-words ${
                        isChinese ? 'font-zh' : ''
                      }`}
                    >
                      {alt.text}
                    </p>
                    {isChinese && alt.pinyin && pinyinMode !== 'off' && (
                      <p className="text-xs font-medium text-teal-800">{alt.pinyin}</p>
                    )}
                    {alt.nuance && (
                      <p className="text-xs text-slate-500 leading-relaxed">{alt.nuance}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSpeak(alt.text, translation.language, altAudioKey)}
                      disabled={isPlayingAlt || isStreaming}
                      aria-label={`Nghe cách nói thay thế ${index + 1}`}
                      className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-50"
                    >
                      {isPlayingAlt ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(alt.text, index)}
                      aria-label={`Sao chép cách nói thay thế ${index + 1}`}
                      className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                    >
                      {copiedAltIndex === index ? (
                        <Check className="w-3.5 h-3.5 text-teal-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
};
