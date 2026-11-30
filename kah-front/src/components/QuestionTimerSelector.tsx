'use client';

import React from 'react';
import { Clock } from 'lucide-react';
import { soundEngine } from '@/lib/sound';

export const QUESTION_TIME_OPTIONS: { seconds: number; label: string }[] = [
  { seconds: 20, label: '20 сек' },
  { seconds: 30, label: '30 сек' },
  { seconds: 40, label: '40 сек' },
  { seconds: 50, label: '50 сек' },
  { seconds: 60, label: '1 мин' },
];

interface QuestionTimerSelectorProps {
  value: number;
  onChange: (seconds: number) => void;
  label?: string;
}

export function QuestionTimerSelector({
  value,
  onChange,
  label = 'БІР СҰРАҚҚА БЕРІЛЕТІН УАҚЫТ',
}: QuestionTimerSelectorProps) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-slate-400">
          <Clock className="h-3.5 w-3.5 text-[#FFB800]" />
          {label}
        </span>
        <span className="font-mono text-xs font-extrabold text-[#FFB800]">
          {value === 60 ? '1 мин' : `${value} сек`}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label={label}
        className="grid grid-cols-5 gap-1.5 sm:gap-2"
      >
        {QUESTION_TIME_OPTIONS.map((opt) => {
          const active = value === opt.seconds;
          return (
            <button
              key={opt.seconds}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                soundEngine.playClick();
                onChange(opt.seconds);
              }}
              className={`rounded-xl border border-b-4 px-2 py-2 font-mono text-xs font-extrabold transition-colors duration-150 active:translate-y-0.5 sm:text-xs ${
                active
                  ? 'border-[#FF5E1A] border-b-[#B83800] bg-[#FF5E1A] text-white'
                  : 'border-white/10 border-b-white/15 bg-[#0D0F14] text-slate-300 hover:bg-[#1E2330] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
