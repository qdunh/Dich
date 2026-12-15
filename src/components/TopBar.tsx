import React from 'react';

interface TopBarProps {
  onNewSession: () => void;
  hasContent: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({ onNewSession, hasContent }) => {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-6">
        <span className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Dịch
        </span>

        <button
          type="button"
          onClick={onNewSession}
          disabled={!hasContent}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          Phiên mới
        </button>
      </div>
    </header>
  );
};
