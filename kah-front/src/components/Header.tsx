'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Copy,
  Flame,
  LogOut,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { soundEngine } from '@/lib/sound';

export function Header() {
  const { user, isConnected, logout, pushToast } = useApp();
  const [copied, setCopied] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    setMuted(soundEngine.isMuted());
    return soundEngine.subscribe(() => {
      setMuted(soundEngine.isMuted());
    });
  }, []);

  if (!user) return null;

  const fullTag = `${user.name}#${user.tag}`;

  const handleCopyTag = async () => {
    soundEngine.playClick();
    try {
      await navigator.clipboard.writeText(fullTag);
      setCopied(true);
      pushToast('success', `${fullTag} буферге көшірілді`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('error', 'Көшіру мүмкін болмады.');
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0D0F14]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-4 py-2.5 sm:gap-4 sm:px-6 sm:py-3 lg:px-10">
        <Link href="/" className="group flex items-center gap-2.5 sm:gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border-b-[3px] border-[#B83800] bg-[#FF5E1A] shadow-[0_0_20px_rgba(255,94,26,0.3)] transition group-hover:scale-105 sm:h-10 sm:w-10">
            <Flame className="h-5 w-5 fill-[#FFB800] text-white" />
          </div>
          <div className="leading-none">
            <span className="font-display text-lg font-extrabold tracking-tight text-white sm:text-xl">
              Ignis
            </span>
            <p className="mt-0.5 hidden text-[11px] font-medium text-slate-400 sm:block">
              Streamlit викторина аренасы
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-1.5 sm:gap-2.5">
          {/* Socket connection badge */}
          <div
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold md:flex ${
              isConnected
                ? 'border-[#00E676]/35 bg-[#00E676]/10 text-[#00E676]'
                : 'border-[#FFB800]/35 bg-[#FFB800]/10 text-[#FFB800]'
            }`}
          >
            {isConnected ? (
              <>
                <span className="h-2 w-2 rounded-full bg-[#00E676]" />
                <Wifi className="h-3.5 w-3.5" />
                <span>Желіде</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 animate-pulse" />
                <span>Қосылуда...</span>
              </>
            )}
          </div>

          {/* Leaderboard link */}
          <Link
            href="/leaderboard"
            title="Көшбасшылар тақтасы"
            aria-label="Көшбасшылар тақтасы"
            onClick={() => soundEngine.playClick()}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 border-b-2 border-b-white/15 bg-[#161922] px-2.5 py-2 text-xs font-bold text-[#FFB800] transition hover:border-[#FFB800]/45 active:translate-y-0.5"
          >
            <Trophy className="h-4 w-4" />
            <span className="hidden lg:inline">Көшбасшылар</span>
          </Link>

          {/* Sound toggle */}
          <button
            type="button"
            onClick={() => soundEngine.toggleMute()}
            title={muted ? 'Дыбысты қосу' : 'Дыбысты өшіру'}
            aria-label={muted ? 'Дыбысты қосу' : 'Дыбысты өшіру'}
            className={`flex items-center justify-center rounded-xl border border-b-2 p-2 transition active:translate-y-0.5 ${
              muted
                ? 'border-white/10 border-b-white/15 bg-[#161922] text-slate-400 hover:text-white'
                : 'border-[#00E676]/30 border-b-[#00A854]/60 bg-[#00E676]/10 text-[#00E676] hover:bg-[#00E676]/15'
            }`}
          >
            {muted ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>

          {/* Player profile pill */}
          <button
            type="button"
            onClick={handleCopyTag}
            title="Тегті көшіру"
            className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#161922] py-1.5 pr-2.5 pl-1.5 transition hover:border-[#FFB800]/45 sm:pr-3"
          >
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg text-xs font-extrabold text-white"
              style={{ backgroundColor: user.avatarColor }}
            >
              {user.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="hidden text-left leading-tight sm:block">
              <span className="text-sm font-bold text-white">{user.name}</span>
              <span className="font-mono text-xs font-semibold text-[#FFB800]">
                #{user.tag}
              </span>
            </div>
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#00E676]" />
            ) : (
              <Copy className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
            )}
          </button>

          {/* Logout button */}
          <button
            type="button"
            onClick={logout}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 border-b-2 border-b-white/15 bg-[#161922] px-2.5 py-2 text-xs font-bold text-slate-300 transition hover:border-rose-500/45 hover:bg-rose-500/15 hover:text-rose-200 active:translate-y-0.5 sm:px-3"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Шығу</span>
          </button>
        </div>
      </div>
    </header>
  );
}
