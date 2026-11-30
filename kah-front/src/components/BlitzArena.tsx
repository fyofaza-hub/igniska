'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, LayoutGroup, motion, useAnimationControls } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  CheckCircle2,
  Crown,
  Flame,
  Medal,
  Skull,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PythonCodeBlock } from '@/components/PythonCodeBlock';
import { soundEngine } from '@/lib/sound';
import { getTopicLabel } from '@/lib/topics';
import type { PublicQuestion } from '@/types/api';

const OPTION_STYLES = [
  {
    keyLabel: '1',
    base: 'bg-[#DC2626] border-[#991B1B] hover:bg-[#EF4444]',
    shape: 'triangle' as const,
  },
  {
    keyLabel: '2',
    base: 'bg-[#0284C7] border-[#075985] hover:bg-[#0EA5E9]',
    shape: 'diamond' as const,
  },
  {
    keyLabel: '3',
    base: 'bg-[#D97706] border-[#92400E] hover:bg-[#F59E0B]',
    shape: 'circle' as const,
  },
  {
    keyLabel: '4',
    base: 'bg-[#059669] border-[#065F46] hover:bg-[#10B981]',
    shape: 'square' as const,
  },
];

function ShapeIcon({
  shape,
}: {
  shape: 'triangle' | 'diamond' | 'circle' | 'square';
}) {
  switch (shape) {
    case 'triangle':
      return (
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-current sm:h-5 sm:w-5" aria-hidden="true">
          <polygon points="12,3 22,20 2,20" />
        </svg>
      );
    case 'diamond':
      return (
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-current sm:h-5 sm:w-5" aria-hidden="true">
          <polygon points="12,2 22,12 12,22 2,12" />
        </svg>
      );
    case 'circle':
      return (
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-current sm:h-5 sm:w-5" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
        </svg>
      );
    case 'square':
      return (
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-current sm:h-5 sm:w-5" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="2" />
        </svg>
      );
  }
}

function formatTenths(ms: number): string {
  const clamped = Math.max(0, ms);
  return `${(clamped / 1000).toFixed(1)}с`;
}

export function BlitzArena() {
  const router = useRouter();
  const {
    user,
    roomState,
    blitzState,
    blitzPlayers,
    blitzTickAnchorMs,
    blitzLastFeedback,
    blitzGameOver,
    serverClockOffsetMs,
    blitzSubmitAnswer,
    leaveRoom,
    pushToast,
  } = useApp();

  // Smooth 50ms local clock ticker
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Hold previous question for ~350ms during answer flash before showing next question
  const [displayedQuestion, setDisplayedQuestion] =
    useState<PublicQuestion | null>(blitzState?.question ?? null);
  const [displayedIndex, setDisplayedIndex] = useState<number>(
    blitzState?.questionIndex ?? 0
  );
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [flashState, setFlashState] = useState<{
    id: number;
    isCorrect: boolean;
    correctIndex: number;
    timeDeltaMs: number;
  } | null>(null);
  const shakeControls = useAnimationControls();

  const lockedIdxRef = useRef<number | null>(null);
  const lastProcessedFeedbackIdRef = useRef<number | null>(null);
  const swapTimerRef = useRef<number | null>(null);
  const lastTickSoundMsRef = useRef<number>(0);
  const playedEliminatedRef = useRef(false);
  const firedConfettiRef = useRef(false);

  const meBlitz = useMemo(
    () => blitzPlayers.find((p) => p.userId === user?.id) ?? null,
    [blitzPlayers, user?.id]
  );

  const isGameOver = roomState?.phase === 'game_over' || blitzGameOver !== null;
  const isEliminated =
    !isGameOver &&
    (meBlitz?.status === 'eliminated' ||
      (blitzState !== null && blitzState.question === null));

  // Sync 50ms local tick loop while game is active
  useEffect(() => {
    if (isGameOver) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 50);
    return () => window.clearInterval(interval);
  }, [isGameOver]);

  // Initialize displayed question on start / restore
  useEffect(() => {
    if (!blitzState) return;
    if (!displayedQuestion && blitzState.question) {
      setDisplayedQuestion(blitzState.question);
      setDisplayedIndex(blitzState.questionIndex);
      lockedIdxRef.current = null;
      setSelectedChoice(null);
    } else if (
      blitzState.question &&
      !blitzLastFeedback &&
      blitzState.questionIndex !== displayedIndex
    ) {
      setDisplayedQuestion(blitzState.question);
      setDisplayedIndex(blitzState.questionIndex);
      lockedIdxRef.current = null;
      setSelectedChoice(null);
    }
  }, [blitzState, blitzLastFeedback, displayedQuestion, displayedIndex]);

  // Handle blitz_next_question feedback (+5.0с 🔥 / -10.0с 💥 + 350ms swap)
  useEffect(() => {
    if (
      !blitzLastFeedback ||
      !blitzState ||
      lastProcessedFeedbackIdRef.current === blitzLastFeedback.id
    ) {
      return;
    }
    lastProcessedFeedbackIdRef.current = blitzLastFeedback.id;

    setFlashState(blitzLastFeedback);
    if (blitzLastFeedback.isCorrect) {
      soundEngine.playCorrect();
    } else {
      soundEngine.playWrong();
      void shakeControls.start({
        x: [0, -8, 8, -5, 5, 0],
        transition: { duration: 0.3 },
      });
    }

    if (swapTimerRef.current !== null) {
      window.clearTimeout(swapTimerRef.current);
    }

    const nextQ = blitzState.question;
    const nextIdx = blitzState.questionIndex;

    swapTimerRef.current = window.setTimeout(() => {
      setDisplayedQuestion(nextQ);
      setDisplayedIndex(nextIdx);
      setSelectedChoice(null);
      lockedIdxRef.current = null;
      swapTimerRef.current = null;
    }, 350);

    // Keep floating +5.0с / -10.0с pill visible slightly longer (900ms)
    const clearPill = window.setTimeout(() => {
      setFlashState((curr) =>
        curr?.id === blitzLastFeedback.id ? null : curr
      );
    }, 950);

    return () => {
      window.clearTimeout(clearPill);
    };
  }, [blitzLastFeedback, blitzState]);

  useEffect(() => {
    return () => {
      if (swapTimerRef.current !== null) {
        window.clearTimeout(swapTimerRef.current);
      }
    };
  }, []);

  // Personal remaining ms synced to server endsAt
  const personalRemainingMs = useMemo(() => {
    if (isGameOver) return meBlitz?.remainingMs ?? 0;
    if (isEliminated) return 0;
    if (blitzState && blitzState.endsAt > 0) {
      const estimatedServerNow = nowMs + serverClockOffsetMs;
      return Math.max(0, blitzState.endsAt - estimatedServerNow);
    }
    if (meBlitz && meBlitz.status === 'alive') {
      return Math.max(0, meBlitz.remainingMs - Math.max(0, nowMs - blitzTickAnchorMs));
    }
    return 0;
  }, [
    isGameOver,
    isEliminated,
    blitzState,
    nowMs,
    serverClockOffsetMs,
    meBlitz,
    blitzTickAnchorMs,
  ]);

  const isLowTime =
    !isGameOver &&
    !isEliminated &&
    personalRemainingMs > 0 &&
    personalRemainingMs < 10_000;

  // Tension ticking sound below 10.0s
  useEffect(() => {
    if (!isLowTime) return;
    const intervalMs = personalRemainingMs < 5_000 ? 280 : 520;
    if (nowMs - lastTickSoundMsRef.current >= intervalMs) {
      lastTickSoundMsRef.current = nowMs;
      soundEngine.playTick(personalRemainingMs < 5_000);
    }
  }, [isLowTime, personalRemainingMs, nowMs]);

  // Play elimination sound once when current player burns out
  useEffect(() => {
    if (isEliminated && !playedEliminatedRef.current) {
      playedEliminatedRef.current = true;
      soundEngine.playEliminated();
    } else if (!isEliminated) {
      playedEliminatedRef.current = false;
    }
  }, [isEliminated]);

  // Celebrate blitz_game_over podium with confetti + fanfare
  useEffect(() => {
    if (isGameOver && blitzGameOver && !firedConfettiRef.current) {
      firedConfettiRef.current = true;
      soundEngine.playFinish();
      try {
        confetti({
          particleCount: 100,
          spread: 85,
          origin: { y: 0.55 },
          colors: ['#FF5E1A', '#FFB800', '#00E676', '#38BDF8'],
        });
      } catch {
        // ignore
      }
    } else if (!isGameOver) {
      firedConfettiRef.current = false;
    }
  }, [isGameOver, blitzGameOver]);

  const handleSelectOption = useCallback(
    async (optionIdx: number) => {
      if (
        !roomState ||
        !displayedQuestion ||
        isGameOver ||
        isEliminated ||
        personalRemainingMs <= 0 ||
        lockedIdxRef.current === displayedIndex
      ) {
        return;
      }

      lockedIdxRef.current = displayedIndex;
      setSelectedChoice(optionIdx);
      soundEngine.unlock();
      soundEngine.playClick();

      const ack = await blitzSubmitAnswer(
        roomState.pin,
        displayedIndex,
        optionIdx
      );
      if (!ack.ok) {
        lockedIdxRef.current = null;
        setSelectedChoice(null);
        pushToast('error', ack.error.message || 'Жауап жіберілмеді.');
      }
    },
    [
      roomState,
      displayedQuestion,
      displayedIndex,
      isGameOver,
      isEliminated,
      personalRemainingMs,
      blitzSubmitAnswer,
      pushToast,
    ]
  );

  // Safe keyboard hotkeys 1-4
  useEffect(() => {
    if (isGameOver || isEliminated || !displayedQuestion) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable)
      ) {
        return;
      }

      if (['1', '2', '3', '4'].includes(e.key)) {
        if (lockedIdxRef.current === displayedIndex || personalRemainingMs <= 0)
          return;
        e.preventDefault();
        void handleSelectOption(Number(e.key) - 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isGameOver,
    isEliminated,
    displayedQuestion,
    displayedIndex,
    personalRemainingMs,
    handleSelectOption,
  ]);

  const sortedSurvivalPlayers = useMemo(() => {
    const elapsedSinceTick = Math.max(0, nowMs - blitzTickAnchorMs);
    return [...blitzPlayers]
      .map((p) => {
        const liveMs =
          p.status === 'alive' && !isGameOver
            ? Math.max(0, p.remainingMs - elapsedSinceTick)
            : p.remainingMs;
        return { ...p, liveMs };
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'alive' ? -1 : 1;
        if (a.status === 'alive') {
          if (b.liveMs !== a.liveMs) return b.liveMs - a.liveMs;
        } else {
          if (b.survivalMs !== a.survivalMs) return b.survivalMs - a.survivalMs;
        }
        return b.score - a.score;
      });
  }, [blitzPlayers, nowMs, blitzTickAnchorMs, isGameOver]);

  if (!user || !roomState) return null;

  const handleLeave = async () => {
    soundEngine.playClick();
    await leaveRoom();
    router.push('/');
  };

  // ==================== FINAL BLITZ PODIUM ====================
  if (isGameOver && blitzGameOver) {
    const ranking = blitzGameOver.ranking;
    return (
      <main className="mx-auto max-w-4xl px-4 pt-5 sm:px-6">
        <section className="ignis-card mb-5 rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-7">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl border-b-4 border-[#B83800] bg-[#FF5E1A] text-white">
              <Zap className="h-6 w-6 fill-[#FFB800]" />
            </div>
            <h1 className="font-display text-2xl font-extrabold text-white sm:text-3xl">
              Блиц-арена аяқталды!
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              {getTopicLabel(roomState.topic)} ·{' '}
              {roomState.resultsSaved
                ? 'Нәтижелер сақталды'
                : 'Нәтижелер сақталуда...'}
            </p>
          </div>

          {/* 1-3 Survivors Podium */}
          <div
            data-testid="blitz-podium"
            className="mx-auto mb-7 grid max-w-2xl grid-cols-3 items-end gap-2.5 sm:gap-4"
          >
            {/* 2nd Place */}
            {ranking[1] ? (
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15, type: 'spring', stiffness: 260 }}
                className="flex flex-col items-center"
              >
                <p className="max-w-full truncate text-xs font-bold text-white sm:text-sm">
                  {ranking[1].name}
                </p>
                <p className="mb-2 text-xs font-extrabold text-slate-300">
                  <span className="font-mono">{ranking[1].score}</span> ұпай
                </p>
                <div className="flex h-24 w-full flex-col items-center justify-center rounded-t-2xl border border-slate-300/40 border-b-4 border-b-slate-500 bg-slate-300/15">
                  <Medal className="mb-1 h-5 w-5 text-slate-200" />
                  <span className="font-mono text-2xl font-extrabold text-slate-200">
                    2
                  </span>
                </div>
              </motion.div>
            ) : (
              <div />
            )}

            {/* 1st Place Survivor */}
            {ranking[0] && (
              <motion.div
                initial={{ opacity: 0, y: 30, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: 0.05, type: 'spring', stiffness: 260 }}
                className="flex flex-col items-center"
              >
                <Crown className="mb-1 h-7 w-7 text-[#FFB800] drop-shadow-[0_0_12px_rgba(255,184,0,0.65)]" />
                <p className="max-w-full truncate text-sm font-extrabold text-white sm:text-base">
                  {ranking[0].name}
                </p>
                <p className="mb-2 text-sm font-extrabold text-[#FFB800]">
                  <span className="font-mono">{ranking[0].score}</span> ұпай
                </p>
                <div className="flex h-32 w-full flex-col items-center justify-center rounded-t-2xl border border-[#FFB800]/60 border-b-4 border-b-[#C48A00] bg-[#FFB800]/20 shadow-[0_0_32px_rgba(255,184,0,0.28)]">
                  <Trophy className="mb-1 h-6 w-6 text-[#FFB800]" />
                  <span className="font-mono text-3xl font-extrabold text-[#FFB800]">
                    1
                  </span>
                </div>
              </motion.div>
            )}

            {/* 3rd Place */}
            {ranking[2] ? (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25, type: 'spring', stiffness: 260 }}
                className="flex flex-col items-center"
              >
                <p className="max-w-full truncate text-xs font-bold text-white sm:text-sm">
                  {ranking[2].name}
                </p>
                <p className="mb-2 text-xs font-extrabold text-[#FF8047]">
                  <span className="font-mono">{ranking[2].score}</span> ұпай
                </p>
                <div className="flex h-20 w-full flex-col items-center justify-center rounded-t-2xl border border-[#FF5E1A]/50 border-b-4 border-b-[#B83800] bg-[#FF5E1A]/15">
                  <Medal className="mb-1 h-4 w-4 text-[#FF8047]" />
                  <span className="font-mono text-xl font-extrabold text-[#FF8047]">
                    3
                  </span>
                </div>
              </motion.div>
            ) : (
              <div />
            )}
          </div>

          {/* Full Blitz Standings (scrollable for 50+ players) */}
          <div className="mb-6 max-h-[300px] space-y-2 overflow-y-auto pr-1">
            {ranking.map((player, idx) => {
              const isMe = player.userId === user.id;
              const isWinner = blitzGameOver.winnerId === player.userId;

              return (
                <div
                  key={player.userId}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                    isMe
                      ? 'border-[#00E676]/50 bg-[#00E676]/10'
                      : 'border-white/10 bg-[#0D0F14]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-6 text-center font-mono text-sm font-extrabold text-slate-400">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0 overflow-hidden leading-tight">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-white">
                          {player.name}
                        </span>
                        {isWinner && (
                          <span className="shrink-0 rounded bg-[#FFB800]/20 px-1.5 py-0.5 text-[10px] font-extrabold text-[#FFB800]">
                            Жеңімпаз 👑
                          </span>
                        )}
                        {!isWinner && player.status === 'eliminated' && (
                          <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-400">
                            Жанып кетті 💀
                          </span>
                        )}
                      </div>
                      <span className="block text-[11px] text-slate-400">
                        <span className="font-mono">{player.answeredCount}</span> сұрақ •{' '}
                        <span className="font-mono">{(player.survivalMs / 1000).toFixed(1)}с</span> төзді
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0 text-sm font-extrabold text-[#FFB800] sm:text-base">
                    <span className="font-mono">{player.score}</span> ұпай
                  </div>
                </div>
              );
            })}
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={async () => {
                soundEngine.playClick();
                await leaveRoom();
                router.push('/leaderboard');
              }}
              className="flex items-center gap-2 rounded-xl border-b-4 border-[#C48A00] bg-[#FFB800] px-5 py-3 font-display text-sm font-extrabold text-[#1A1200] transition hover:brightness-105 active:translate-y-0.5 active:border-b-0"
            >
              <Trophy className="h-4 w-4" />
              Көшбасшылар тақтасы
            </button>

            <button
              type="button"
              onClick={handleLeave}
              className="flex items-center gap-2 rounded-xl border-b-4 border-[#00A854] bg-[#00E676] px-5 py-3 font-display text-sm font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-0.5 active:border-b-0"
            >
              <ArrowLeft className="h-4 w-4" />
              Лоббиге оралу
            </button>
          </div>
        </section>
      </main>
    );
  }

  // ==================== ACTIVE BLITZ ARENA & SPECTATOR ====================
  const barPct = Math.max(0, Math.min(100, (personalRemainingMs / 60_000) * 100));
  const buttonsLocked =
    isEliminated ||
    personalRemainingMs <= 0 ||
    lockedIdxRef.current === displayedIndex;

  return (
    <motion.main
      animate={shakeControls}
      className="mx-auto max-w-[1440px] px-3 pt-3 sm:px-6 sm:pt-5 lg:px-10"
    >
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-12 lg:gap-6">
        {/* LEFT 8 COLS: Chess-Clock Stopwatch + Question OR Spectator Banner */}
        <div className="space-y-3.5 md:col-span-8">
          {/* Chess-Clock Stopwatch Card */}
          <section
            data-testid="blitz-stopwatch-card"
            className={`ignis-card relative overflow-hidden rounded-2xl border-2 border-b-4 p-4 sm:p-5 ${
              isEliminated
                ? 'border-rose-500/40 border-b-rose-900 bg-[#1B1115]'
                : isLowTime
                  ? 'animate-pulse border-rose-500 border-b-rose-800 shadow-[0_0_28px_rgba(244,63,94,0.35)]'
                  : 'border-white/10 border-b-[#FF5E1A]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-b-2 border-[#B83800] bg-[#FF5E1A] text-white">
                  <Zap className="h-6 w-6 fill-[#FFB800]" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-xs font-extrabold tracking-wider text-[#FFB800]">
                      БЛИЦ-АРЕНА 🔥
                    </span>
                    <span className="text-xs font-semibold text-slate-400">
                      <span className="font-mono">#{displayedIndex + 1}</span> сұрақ
                    </span>
                  </div>

                  {/* Big Chess-Clock Timer + Floating +5.0с / -10.0с Delta */}
                  <div className="relative mt-0.5 flex items-center gap-3">
                    <span
                      data-testid="blitz-timer"
                      className={`font-mono text-3xl font-extrabold tracking-tight sm:text-4xl ${
                        isEliminated || isLowTime
                          ? 'text-rose-400'
                          : 'text-white'
                      }`}
                    >
                      {formatTenths(personalRemainingMs)}
                    </span>

                    <AnimatePresence>
                      {flashState && (
                        <motion.span
                          key={flashState.id}
                          data-testid="blitz-delta-badge"
                          initial={{ opacity: 0, y: 8, scale: 0.85 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -14, scale: 0.9 }}
                          transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                          className={`rounded-xl border-b-4 px-3 py-1 font-mono text-sm font-extrabold shadow-lg sm:text-base ${
                            flashState.isCorrect
                              ? 'border-[#00A854] bg-[#00E676] text-[#061A0E]'
                              : 'border-rose-900 bg-rose-600 text-white'
                          }`}
                        >
                          {flashState.isCorrect ? '+5.0с 🔥' : '-10.0с 💥'}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>

              {/* Personal Score & Streak */}
              <div className="flex items-center gap-2">
                <div className="rounded-xl border border-white/10 bg-[#0D0F14] px-3 py-1.5 text-center">
                  <div className="text-[10px] font-bold text-slate-400">
                    ҰПАЙ
                  </div>
                  <div className="font-mono text-base font-extrabold text-[#00E676]">
                    {blitzState?.score ?? meBlitz?.score ?? 0}
                  </div>
                </div>
                <div className="rounded-xl border border-[#FF5E1A]/35 bg-[#FF5E1A]/12 px-3 py-1.5 text-center">
                  <div className="text-[10px] font-bold text-[#FFB800]">
                    СЕРИЯ 🔥
                  </div>
                  <div className="font-mono text-base font-extrabold text-white">
                    {blitzState?.streak ?? meBlitz?.streak ?? 0}
                  </div>
                </div>
              </div>
            </div>

            {/* Smooth Time-Bank Progress Bar */}
            <div className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${
                  isLowTime
                    ? 'bg-rose-500'
                    : personalRemainingMs <= 20_000
                      ? 'bg-[#FFB800]'
                      : 'bg-[#00E676]'
                }`}
                style={{ width: `${barPct}%` }}
              />
            </div>
          </section>

          {/* SPECTATOR BANNER WHEN ELIMINATED */}
          {isEliminated ? (
            <motion.section
              data-testid="blitz-spectator-banner"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              className="ignis-card rounded-2xl border border-rose-500/40 border-b-4 border-b-rose-900 bg-[#1B1115] p-6 text-center sm:p-8"
            >
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
                <Skull className="h-8 w-8" />
              </div>
              <h2 className="font-display text-xl font-extrabold text-white sm:text-2xl">
                Уақытыңыз бітті! 💀
              </h2>
              <p className="mt-1.5 text-sm font-semibold text-slate-300">
                Қалған ойыншыларды бақылаңыз...
              </p>
              <p className="mt-3 text-xs text-slate-400">
                Сіздің нәтижеңіз:{' '}
                <span className="font-mono font-bold text-slate-200">
                  {meBlitz?.score ?? 0}
                </span>{' '}
                ұпай •{' '}
                <span className="font-mono font-bold text-slate-200">
                  {meBlitz?.answeredCount ?? 0}
                </span>{' '}
                сұрақ
              </p>
            </motion.section>
          ) : (
            displayedQuestion && (
              <>
                {/* Question Card */}
                <section className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-4 sm:p-5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-md border border-white/10 bg-[#0D0F14] px-2.5 py-0.5 text-[11px] font-bold text-[#FFB800]">
                      {getTopicLabel(displayedQuestion.topic)}
                    </span>
                    <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
                      Пернелер: 1 · 2 · 3 · 4
                    </span>
                  </div>

                  <h2 className="font-display text-base font-extrabold leading-snug text-white sm:text-xl">
                    {displayedQuestion.questionTextKz}
                  </h2>

                  {displayedQuestion.codeSnippet && (
                    <div className="mt-3">
                      <PythonCodeBlock code={displayedQuestion.codeSnippet} />
                    </div>
                  )}
                </section>

                {/* 4 Colored Tactile Option Buttons */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
                  {displayedQuestion.optionsKz.slice(0, 4).map((text, idx) => {
                    const style = OPTION_STYLES[idx] ?? OPTION_STYLES[0];
                    const isSelected = selectedChoice === idx;
                    const showingFeedback =
                      flashState !== null && selectedChoice !== null;
                    const isCorrectFlash =
                      showingFeedback && flashState.correctIndex === idx;
                    const isWrongFlash =
                      showingFeedback && isSelected && !flashState.isCorrect;

                    let stateClass = `${style.base} text-white`;
                    if (showingFeedback) {
                      if (isCorrectFlash) {
                        stateClass =
                          'bg-[#00E676] border-[#00A854] text-[#061A0E] ring-2 ring-white';
                      } else if (isWrongFlash) {
                        stateClass =
                          'bg-rose-600 border-rose-900 text-white ring-2 ring-rose-300';
                      } else {
                        stateClass =
                          'bg-[#161922] border-white/10 text-slate-500 opacity-50';
                      }
                    } else if (buttonsLocked) {
                      stateClass = isSelected
                        ? `${style.base} text-white ring-2 ring-white`
                        : 'bg-[#161922] border-white/10 text-slate-500 opacity-55';
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={buttonsLocked}
                        onClick={() => void handleSelectOption(idx)}
                        className={`flex min-h-[58px] items-center justify-between gap-3 rounded-xl border border-b-4 px-3.5 py-3 text-left transition active:translate-y-0.5 disabled:cursor-default disabled:active:translate-y-0 sm:min-h-[72px] sm:px-4 sm:py-3.5 ${stateClass}`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-black/20">
                            <ShapeIcon shape={style.shape} />
                          </span>
                          <span className="text-sm font-extrabold leading-snug sm:text-base">
                            {text}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {isCorrectFlash && <CheckCircle2 className="h-5 w-5" />}
                          {isWrongFlash && <XCircle className="h-5 w-5" />}
                          <span className="hidden rounded bg-black/20 px-1.5 py-0.5 font-mono text-[11px] font-bold sm:inline">
                            {style.keyLabel}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )
          )}
        </div>

        {/* RIGHT 4 COLS: COMPACT LIVE SURVIVAL BAR (Top-10 + You for 50+ players) */}
        <aside
          data-testid="blitz-survival-bar"
          className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-4 sm:p-5 md:col-span-4"
        >
          {(() => {
            const aliveCount = sortedSurvivalPlayers.filter(
              (p) => p.status === 'alive'
            ).length;
            const eliminatedCount = sortedSurvivalPlayers.length - aliveCount;
            const topTen = sortedSurvivalPlayers.slice(0, 10);
            const meInTopTen = topTen.some((p) => p.userId === user.id);
            const meRankIdx = sortedSurvivalPlayers.findIndex(
              (p) => p.userId === user.id
            );
            const meRow =
              !meInTopTen && meRankIdx >= 0
                ? sortedSurvivalPlayers[meRankIdx]
                : null;
            const hiddenCount = Math.max(
              0,
              sortedSurvivalPlayers.length - topTen.length - (meRow ? 1 : 0)
            );

            return (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-sm font-extrabold text-white sm:text-base">
                    <Flame className="h-4 w-4 fill-[#FFB800] text-[#FF5E1A]" />
                    Тірі: {aliveCount} / {sortedSurvivalPlayers.length}
                  </h2>
                  {eliminatedCount > 0 && (
                    <span className="rounded-md bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-extrabold text-rose-300">
                      💀 {eliminatedCount}
                    </span>
                  )}
                </div>

                {sortedSurvivalPlayers.length > 10 && (
                  <p className="mb-2.5 text-[11px] font-semibold text-slate-400">
                    Үздік 10 көшбасшы (нақты уақытта)
                  </p>
                )}

                <LayoutGroup id="blitz-survivors">
                  <div className="max-h-[460px] space-y-1.5 overflow-y-auto pr-1">
                    {topTen.map((player, idx) => {
                      const isMe = player.userId === user.id;
                      const dead = player.status === 'eliminated';
                      const pPct = Math.max(
                        0,
                        Math.min(100, (player.liveMs / 60_000) * 100)
                      );

                      return (
                        <motion.div
                          key={player.userId}
                          layout
                          transition={{
                            type: 'spring',
                            stiffness: 320,
                            damping: 28,
                          }}
                          className={`rounded-xl border px-3 py-2 transition-opacity duration-300 ${
                            dead
                              ? 'border-white/5 bg-[#0A0C10] opacity-55'
                              : isMe
                                ? 'border-[#00E676]/50 bg-[#00E676]/10'
                                : 'border-white/10 bg-[#0D0F14]'
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="w-4 shrink-0 font-mono text-[11px] font-extrabold text-slate-400">
                                {idx + 1}
                              </span>
                              <span className="truncate text-xs font-bold text-white">
                                {player.name}
                              </span>
                              {isMe && (
                                <span className="shrink-0 whitespace-nowrap rounded bg-[#00E676]/20 px-1.5 py-0.5 text-[10px] font-extrabold text-[#00E676]">
                                  Сіз
                                </span>
                              )}
                            </div>

                            {dead ? (
                              <span className="shrink-0 rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-300">
                                Жанып кетті 💀
                              </span>
                            ) : (
                              <span
                                className={`shrink-0 font-mono text-xs font-extrabold ${
                                  player.liveMs < 10_000
                                    ? 'text-rose-400'
                                    : 'text-[#FFB800]'
                                }`}
                              >
                                {formatTenths(player.liveMs)}
                              </span>
                            )}
                          </div>

                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className={`h-full rounded-full transition-[width] duration-75 ${
                                dead
                                  ? 'bg-slate-600'
                                  : player.liveMs < 10_000
                                    ? 'bg-rose-500'
                                    : 'bg-[#00E676]'
                              }`}
                              style={{ width: `${dead ? 0 : pPct}%` }}
                            />
                          </div>

                          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                            <span>
                              <span className="font-mono">{player.score}</span> ұпай
                            </span>
                            <span>
                              <span className="font-mono">{player.answeredCount}</span> сұрақ
                            </span>
                          </div>
                        </motion.div>
                      );
                    })}

                    {/* Always pin current user if outside Top-10 */}
                    {meRow && (
                      <>
                        <div className="py-0.5 text-center font-mono text-[10px] text-slate-500">
                          • • •
                        </div>
                        <div className="rounded-xl border border-[#00E676]/50 bg-[#00E676]/10 px-3 py-2">
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="shrink-0 font-mono text-[11px] font-extrabold text-[#00E676]">
                                #{meRankIdx + 1}
                              </span>
                              <span className="truncate text-xs font-bold text-white">
                                {meRow.name}
                              </span>
                              <span className="shrink-0 whitespace-nowrap rounded bg-[#00E676]/20 px-1.5 py-0.5 text-[10px] font-extrabold text-[#00E676]">
                                Сіз
                              </span>
                            </div>
                            {meRow.status === 'eliminated' ? (
                              <span className="shrink-0 rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-300">
                                Жанып кетті 💀
                              </span>
                            ) : (
                              <span className="shrink-0 font-mono text-xs font-extrabold text-[#FFB800]">
                                {formatTenths(meRow.liveMs)}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-300">
                            <span>
                              <span className="font-mono">{meRow.score}</span> ұпай
                            </span>
                            <span>
                              <span className="font-mono">{meRow.answeredCount}</span> сұрақ
                            </span>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </LayoutGroup>

                {hiddenCount > 0 && (
                  <div className="mt-2.5 rounded-lg border border-white/10 bg-[#0D0F14] px-3 py-1.5 text-center text-[11px] font-bold text-slate-400">
                    + тағы <span className="font-mono">{hiddenCount}</span> ойыншы аренада
                  </div>
                )}
              </>
            );
          })()}
        </aside>
      </div>
    </motion.main>
  );
}
