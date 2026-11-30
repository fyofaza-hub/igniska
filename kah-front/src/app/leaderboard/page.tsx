'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Crown, Medal, RefreshCw, Trophy } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { Header } from '@/components/Header';
import { api, ApiError } from '@/lib/api';
import { soundEngine } from '@/lib/sound';
import type { LeaderboardEntry } from '@/types/api';

type LeaderboardMode = 'all' | 'solo' | 'multiplayer' | 'blitz_survival';

const MODE_TABS: { id: LeaderboardMode; label: string }[] = [
  { id: 'all', label: 'Барлығы' },
  { id: 'solo', label: 'Жеке ойын' },
  { id: 'multiplayer', label: 'Классика' },
  { id: 'blitz_survival', label: 'Блиц 🔥' },
];

export default function LeaderboardPage() {
  const router = useRouter();
  const { user, sessionToken, isAuthLoading, pushToast } = useApp();

  const [mode, setMode] = useState<LeaderboardMode>('solo');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.replace('/');
    }
  }, [isAuthLoading, user, router]);

  const loadLeaderboard = useCallback(async () => {
    if (!sessionToken) return;
    setLoading(true);
    try {
      const data = await api.getLeaderboard(sessionToken, mode, 50);
      setEntries(data);
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast('error', err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [sessionToken, mode, pushToast]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  if (isAuthLoading || !user) return null;

  return (
    <div className="min-h-screen pb-10">
      <Header />

      <main className="mx-auto max-w-4xl px-4 pt-5 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              router.push('/');
            }}
            className="flex items-center gap-2 rounded-xl border border-white/10 border-b-2 border-b-white/15 bg-[#161922] px-4 py-2 text-xs font-bold text-slate-300 transition hover:border-white/25 hover:text-white active:translate-y-0.5"
          >
            <ArrowLeft className="h-4 w-4" />
            Лоббиге оралу
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              loadLeaderboard();
            }}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#161922] px-3.5 py-2 text-xs font-bold text-slate-300 transition hover:border-white/25 hover:text-white disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            />
            Жаңарту
          </button>
        </div>

        <section className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border-b-2 border-[#C48A00] bg-[#FFB800]/20 text-[#FFB800]">
                <Trophy className="h-6 w-6" />
              </div>
              <div>
                <h1 className="font-display text-2xl font-extrabold text-white">
                  Көшбасшылар тақтасы
                </h1>
                <p className="text-xs text-slate-400">
                  Әр ойыншының ең үздік нәтижесі
                </p>
              </div>
            </div>

            {/* Mode filter tabs */}
            <div className="flex rounded-xl border border-white/10 bg-[#0D0F14] p-1">
              {MODE_TABS.map((tab) => {
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setMode(tab.id);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-[#FF5E1A] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {loading && entries.length === 0 ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-14 animate-pulse rounded-xl bg-[#0D0F14]"
                />
              ))}
            </div>
          ) : entries.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#0D0F14] px-4 py-10 text-center">
              <Trophy className="mx-auto mb-2 h-8 w-8 text-slate-500" />
              <p className="text-sm font-bold text-slate-300">
                Әзірге нәтижелер жоқ
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Бірінші болып ойын ойнап, көш бастаңыз!
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {entries.map((entry) => {
                const isMe = entry.user.id === user.id;
                const isFirst = entry.rank === 1;
                const isSecond = entry.rank === 2;
                const isThird = entry.rank === 3;

                return (
                  <li
                    key={entry.user.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition ${
                      isMe
                        ? 'border-[#00E676]/50 bg-[#00E676]/10'
                        : isFirst
                          ? 'border-[#FFB800]/40 bg-[#FFB800]/10'
                          : 'border-white/[0.07] bg-[#0D0F14]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-sm font-extrabold ${
                          isFirst
                            ? 'bg-[#FFB800] text-[#1A1200]'
                            : isSecond
                              ? 'bg-slate-300 text-slate-900'
                              : isThird
                                ? 'bg-[#FF5E1A] text-white'
                                : 'bg-[#161922] text-slate-400'
                        }`}
                      >
                        {isFirst ? (
                          <Crown className="h-4 w-4" />
                        ) : isSecond || isThird ? (
                          <Medal className="h-4 w-4" />
                        ) : (
                          entry.rank
                        )}
                      </div>

                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                        style={{ backgroundColor: entry.user.avatarColor }}
                      >
                        {entry.user.name.slice(0, 1).toUpperCase()}
                      </div>

                      <div className="min-w-0 leading-tight">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-white">
                            {entry.user.name}
                          </span>
                          {isMe && (
                            <span className="rounded bg-[#00E676]/20 px-1.5 py-0.5 text-[10px] font-extrabold text-[#00E676]">
                              Сіз
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-xs text-slate-400">
                          #{entry.user.tag}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <span className="font-mono text-lg font-extrabold text-[#FFB800]">
                        {entry.score}
                      </span>
                      <span className="ml-1 text-xs font-semibold text-slate-400">
                        ұпай
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
