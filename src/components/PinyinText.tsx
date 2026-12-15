import React, { useState } from 'react';
import { isPunctuationOnly, type PinyinDisplayMode, type RubySegment } from '../utils/translatorLogic';

interface PinyinTextProps {
  text: string;
  pinyin?: string;
  rubySegments?: RubySegment[];
  displayMode: PinyinDisplayMode;
  size?: 'lg' | 'md';
}

export const PinyinText: React.FC<PinyinTextProps> = ({
  text,
  pinyin,
  rubySegments,
  displayMode,
  size = 'lg',
}) => {
  const [selectedSegment, setSelectedSegment] = useState<RubySegment | null>(null);

  const hanziSizeClass =
    size === 'lg' ? 'text-[24px] sm:text-[26px] leading-snug' : 'text-[19px] sm:text-[20px] leading-snug';

  const hasRuby = displayMode === 'ruby' && Array.isArray(rubySegments) && rubySegments.length > 0;

  return (
    <div className="space-y-3">
      {hasRuby ? (
        <div className="flex flex-wrap items-end gap-y-2.5">
          {rubySegments.map((seg, idx) => {
            const isPunct = !seg.pinyin || isPunctuationOnly(seg.hanzi);
            if (isPunct) {
              return (
                <span
                  key={`${seg.hanzi}-${idx}`}
                  className={`font-zh font-medium text-slate-700 mr-1.5 self-end pb-0.5 ${hanziSizeClass}`}
                >
                  {seg.hanzi}
                </span>
              );
            }
            const isSelected =
              selectedSegment?.hanzi === seg.hanzi && selectedSegment?.pinyin === seg.pinyin;
            return (
              <button
                key={`${seg.hanzi}-${idx}`}
                type="button"
                onClick={() => setSelectedSegment(isSelected ? null : seg)}
                title={seg.meaning ? `${seg.pinyin} — ${seg.meaning}` : seg.pinyin}
                aria-label={`${seg.hanzi}, phiên âm ${seg.pinyin}${seg.meaning ? `, nghĩa ${seg.meaning}` : ''}`}
                className={`mr-2.5 px-1 py-0.5 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isSelected
                    ? 'bg-teal-50 text-teal-950 ring-1 ring-teal-300'
                    : 'hover:bg-slate-100 text-slate-900'
                }`}
              >
                <ruby className={`pinyin-ruby font-zh font-medium ${hanziSizeClass}`}>
                  {seg.hanzi}
                  <rp>(</rp>
                  <rt>{seg.pinyin}</rt>
                  <rp>)</rp>
                </ruby>
              </button>
            );
          })}
        </div>
      ) : (
        <p className={`font-zh font-medium text-slate-900 break-words leading-relaxed ${hanziSizeClass}`}>
          {text}
        </p>
      )}

      {selectedSegment && hasRuby && (
        <div
          data-testid="ruby-gloss-detail"
          className="flex flex-wrap items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2"
        >
          <span className="font-zh font-semibold text-slate-900 text-sm">{selectedSegment.hanzi}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-teal-700">{selectedSegment.pinyin}</span>
          {selectedSegment.meaning && (
            <>
              <span aria-hidden="true">·</span>
              <span>{selectedSegment.meaning}</span>
            </>
          )}
        </div>
      )}

      {displayMode !== 'off' && pinyin && (
        <div className="text-sm text-teal-800 leading-relaxed font-medium select-all">
          <span className="text-xs font-semibold text-slate-500 mr-2 select-none">Pinyin:</span>
          {pinyin}
        </div>
      )}
    </div>
  );
};
