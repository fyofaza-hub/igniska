'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Flame,
  Globe,
  Hourglass,
  Lightbulb,
  Lock,
  Medal,
  Play,
  Send,
  Trophy,
  UserX,
  Users,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { Header } from '@/components/Header';
import { PythonCodeBlock } from '@/components/PythonCodeBlock';
import { BlitzArena } from '@/components/BlitzArena';
import { api } from '@/lib/api';
import { soundEngine } from '@/lib/sound';
import { getTopicLabel } from '@/lib/topics';
import type { Player, Profile } from '@/types/api';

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

function formatMMSS(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface MultiplayerRoomProps {
  pin: string;
}

export function MultiplayerRoom({ pin }: MultiplayerRoomProps) {
  const router = useRouter();
  const {
    user,
    sessionToken,
    isAuthLoading,
    isConnected,
    sessionReadyTick,
    roomState,
    currentQuestion,
    lastResult,
    gameOverData,
    serverClockOffsetMs,
    hasAnsweredCurrent,
    selectedAnswerIndex,
    personalScore,
    personalStreak,
    lastRoundPoints,
    presenceMap,
    joinRoom,
    leaveRoom,
    inviteFriend,
    kickPlayer,
    startGame,
    nextQuestion,
    submitAnswer,
    pushToast,
  } = useApp();

  const [copiedPin, setCopiedPin] = useState(false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});
  const [kickingId, setKickingId] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Synced countdown state for current question
  const [remainingMs, setRemainingMs] = useState<number>(20_000);
  const [localTimedOut, setLocalTimedOut] = useState(false);

  // Live 5-second countdown bar during question_result
  const [resultCountdownMs, setResultCountdownMs] = useState<number>(5_000);

  // Synchronous anti-double-click guard keyed by questionIndex
  const answerLockRef = useRef<number | null>(null);
  const lastSoundResultIdxRef = useRef<number | null>(null);
  const firedPodiumConfettiRef = useRef(false);
  const hadRoomRef = useRef(false);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.replace('/');
    }
  }, [isAuthLoading, user, router]);

  // Track if we were in the room; if roomState becomes null (kicked/closed), return to lobby
  useEffect(() => {
    if (roomState?.pin === pin) {
      hadRoomRef.current = true;
    } else if (hadRoomRef.current && !roomState) {
      hadRoomRef.current = false;
      router.replace('/');
    }
  }, [roomState, pin, router]);

  // Join room if visiting URL directly (after giving session_restored a brief window on F5)
  useEffect(() => {
    if (!pin || !isConnected || !user || sessionReadyTick === 0) return;
    if (roomState?.pin === pin) {
      setJoining(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setJoining(true);
      joinRoom(pin).then((ack) => {
        if (cancelled) return;
        setJoining(false);
        if (!ack.ok) {
          pushToast('error', ack.error.message || 'Бөлме табылмады.');
          router.replace('/');
        }
      });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pin, isConnected, user, sessionReadyTick, roomState?.pin, joinRoom, pushToast, router]);

  // Load friends list for inviting
  useEffect(() => {
    if (!sessionToken) return;
    api
      .getFriends(sessionToken)
      .then((res) => setFriends(res.friends))
      .catch(() => {});
  }, [sessionToken]);

  // Reset anti-double-click & timeout flags when question changes
  useEffect(() => {
    if (!currentQuestion) {
      answerLockRef.current = null;
      setLocalTimedOut(false);
      return;
    }
    if (hasAnsweredCurrent) {
      answerLockRef.current = currentQuestion.questionIndex;
    } else {
      answerLockRef.current = null;
    }
    const estimatedNow = Date.now() + serverClockOffsetMs;
    const initialRem = Math.max(0, currentQuestion.endsAt - estimatedNow);
    setRemainingMs(initialRem);
    setLocalTimedOut(initialRem <= 0);
  }, [currentQuestion, hasAnsweredCurrent, serverClockOffsetMs]);

  // Synchronous 50ms countdown using serverClockOffsetMs & endsAt
  useEffect(() => {
    if (roomState?.phase !== 'question' || !currentQuestion) return;

    const tick = () => {
      const estimatedServerNow = Date.now() + serverClockOffsetMs;
      const rem = Math.max(0, currentQuestion.endsAt - estimatedServerNow);
      setRemainingMs(rem);
      if (rem <= 0) {
        setLocalTimedOut(true);
      }
    };

    tick();
    const interval = window.setInterval(tick, 50);
    return () => window.clearInterval(interval);
  }, [roomState?.phase, currentQuestion, serverClockOffsetMs]);

  // Live 5-second countdown progress bar during question_result
  useEffect(() => {
    if (roomState?.phase !== 'question_result' || !lastResult) {
      setResultCountdownMs(5_000);
      return;
    }

    const resultEndsAt = lastResult.serverNow + 5_000;
    const tick = () => {
      const estimatedNow = Date.now() + serverClockOffsetMs;
      setResultCountdownMs(Math.max(0, resultEndsAt - estimatedNow));
    };

    tick();
    const interval = window.setInterval(tick, 50);
    return () => window.clearInterval(interval);
  }, [roomState?.phase, lastResult, serverClockOffsetMs]);

  // Play sound on question_result
  useEffect(() => {
    if (
      roomState?.phase !== 'question_result' ||
      !lastResult ||
      lastSoundResultIdxRef.current === lastResult.questionIndex
    ) {
      return;
    }
    lastSoundResultIdxRef.current = lastResult.questionIndex;
    if (
      selectedAnswerIndex !== null &&
      selectedAnswerIndex === lastResult.correctIndex
    ) {
      soundEngine.playCorrect();
    } else {
      soundEngine.playWrong();
    }
  }, [roomState?.phase, lastResult, selectedAnswerIndex]);

  // Celebrate game_over podium with confetti + fanfare
  useEffect(() => {
    if (roomState?.phase === 'game_over' && gameOverData) {
      if (!firedPodiumConfettiRef.current) {
        firedPodiumConfettiRef.current = true;
        soundEngine.playFinish();
        try {
          confetti({
            particleCount: 95,
            spread: 80,
            origin: { y: 0.55 },
            colors: ['#FF5E1A', '#FFB800', '#00E676', '#38BDF8'],
          });
        } catch {
          // ignore
        }
      }
    } else {
      firedPodiumConfettiRef.current = false;
    }
  }, [roomState?.phase, gameOverData]);

  const handleSelectOption = useCallback(
    async (optionIdx: number) => {
      if (!currentQuestion || roomState?.phase !== 'question') return;
      // Strict anti-double-click & timeout lock
      if (
        hasAnsweredCurrent ||
        localTimedOut ||
        remainingMs <= 0 ||
        answerLockRef.current === currentQuestion.questionIndex
      ) {
        return;
      }

      answerLockRef.current = currentQuestion.questionIndex;
      soundEngine.unlock();
      soundEngine.playClick();

      const ack = await submitAnswer(currentQuestion.questionIndex, optionIdx);
      if (!ack.ok) {
        answerLockRef.current = null;
        pushToast('error', ack.error.message || 'Жауап жіберілмеді.');
      }
    },
    [
      currentQuestion,
      roomState?.phase,
      hasAnsweredCurrent,
      localTimedOut,
      remainingMs,
      submitAnswer,
      pushToast,
    ]
  );

  // Safe keyboard hotkeys 1-4 during question phase
  useEffect(() => {
    if (roomState?.phase !== 'question' || !currentQuestion) return;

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
        if (hasAnsweredCurrent || localTimedOut || remainingMs <= 0) return;
        e.preventDefault();
        void handleSelectOption(Number(e.key) - 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    roomState?.phase,
    currentQuestion,
    hasAnsweredCurrent,
    localTimedOut,
    remainingMs,
    handleSelectOption,
  ]);

  const handleCopyPin = async () => {
    soundEngine.playClick();
    try {
      await navigator.clipboard.writeText(pin);
      setCopiedPin(true);
      pushToast('success', `PIN ${pin} көшірілді`);
      window.setTimeout(() => setCopiedPin(false), 1800);
    } catch {
      pushToast('error', 'Көшіру мүмкін болмады.');
    }
  };

  const handleLeave = async () => {
    soundEngine.playClick();
    await leaveRoom();
    router.push('/');
  };

  const handleInvite = async (friend: Profile) => {
    soundEngine.playClick();
    const ack = await inviteFriend(friend.id);
    if (ack.ok) {
      setInvitedIds((prev) => ({ ...prev, [friend.id]: true }));
      pushToast('success', `${friend.name}#${friend.tag} шақырылды!`);
    } else {
      pushToast('error', ack.error.message || 'Шақыру жіберілмеді.');
    }
  };

  const handleKick = async (player: Player) => {
    soundEngine.playClick();
    setKickingId(player.id);
    const ack = await kickPlayer(player.id);
    setKickingId(null);
    if (ack.ok) {
      pushToast('info', `${player.name}#${player.tag} бөлмеден шығарылды.`);
    } else {
      pushToast('error', ack.error.message || 'Шығару мүмкін болмады.');
    }
  };

  const handleStart = async () => {
    soundEngine.unlock();
    soundEngine.playClick();
    const ack = await startGame();
    if (!ack.ok) {
      pushToast('error', ack.error.message || 'Ойынды бастау мүмкін болмады.');
    }
  };

  const handleNext = async () => {
    soundEngine.playClick();
    const ack = await nextQuestion();
    if (!ack.ok) {
      pushToast('error', ack.error.message || 'Келесі кезеңге өту мүмкін болмады.');
    }
  };

  const top5Ranking = useMemo(() => {
    if (!lastResult) return [];
    return lastResult.ranking.slice(0, 5);
  }, [lastResult]);

  if (isAuthLoading || !user) return null;

  const isHost = roomState?.hostId === user.id;
  const onlineFriends = friends.filter(
    (f) =>
      presenceMap[f.id] === 'online' &&
      !roomState?.players.some((p) => p.id === f.id)
  );

  const meInRoom = roomState?.players.find((p) => p.id === user.id);
  const displayScore = Math.max(personalScore, meInRoom?.score ?? 0);
  const displayStreak =
    roomState?.phase === 'question'
      ? personalStreak || meInRoom?.streak || 0
      : meInRoom?.streak ?? personalStreak;

  const totalRoundMs = (roomState?.questionTimeSec ?? 20) * 1000;
  const timerPct = Math.max(0, Math.min(100, (remainingMs / totalRoundMs) * 100));
  const timerSecCeil = Math.ceil(remainingMs / 1000);
  const buttonsLocked = hasAnsweredCurrent || localTimedOut || remainingMs <= 0;

  return (
    <div className="min-h-screen pb-10">
      <Header />

      {/* LOADING / JOINING */}
      {(joining || !roomState || roomState.pin !== pin) && (
        <main className="mx-auto max-w-xl px-4 py-24 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 animate-pulse items-center justify-center rounded-2xl border-b-4 border-[#B83800] bg-[#FF5E1A]">
            <Flame className="h-7 w-7 fill-[#FFB800] text-white" />
          </div>
          <p className="font-display text-lg font-extrabold text-white">
            Бөлмеге қосылуда...
          </p>
          <p className="mt-1 font-mono text-xs text-slate-400">PIN {pin}</p>
        </main>
      )}

      {/* PHASE 1: WAITING LOBBY */}
      {roomState && roomState.pin === pin && roomState.phase === 'waiting' && (
        <main className="mx-auto max-w-[1440px] px-4 pt-5 sm:px-6 lg:px-10">
          <div className="mb-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleLeave}
              className="flex items-center gap-2 rounded-xl border border-white/10 border-b-2 border-b-white/15 bg-[#161922] px-4 py-2 text-xs font-bold text-slate-300 transition hover:border-rose-500/45 hover:bg-rose-500/15 hover:text-rose-200 active:translate-y-0.5"
            >
              <ArrowLeft className="h-4 w-4" />
              Бөлмеден шығу
            </button>

            <div className="flex items-center gap-2 text-xs font-bold">
              {roomState.isPublic ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#00E676]/35 bg-[#00E676]/12 px-3 py-1 text-[#00E676]">
                  <Globe className="h-3.5 w-3.5" />
                  Ашық бөлме
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#FF5E1A]/35 bg-[#FF5E1A]/12 px-3 py-1 text-[#FF8047]">
                  <Lock className="h-3.5 w-3.5" />
                  Жабық бөлме
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-12">
            {/* Left 8 cols: PIN + Players + Host Start */}
            <section className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-6 md:col-span-8">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
                <div>
                  <p className="text-[11px] font-bold tracking-wider text-slate-400">
                    БӨЛМЕ PIN КОДЫ
                  </p>
                  <div className="mt-1 flex items-center gap-3">
                    <span
                      data-testid="room-pin"
                      className="font-mono text-4xl font-extrabold tracking-[0.2em] text-[#FFB800] sm:text-5xl"
                    >
                      {roomState.pin}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyPin}
                      className="rounded-xl border border-white/10 border-b-2 border-b-white/20 bg-[#0D0F14] p-2.5 text-slate-300 transition hover:text-white active:translate-y-0.5"
                      title="PIN көшіру"
                    >
                      {copiedPin ? (
                        <Check className="h-5 w-5 text-[#00E676]" />
                      ) : (
                        <Copy className="h-5 w-5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {roomState.gameMode === 'blitz_survival' ? (
                    <span className="rounded-lg border border-[#FF5E1A]/45 bg-[#FF5E1A]/15 px-3 py-1.5 text-xs font-extrabold text-[#FF8047]">
                      Блиц-арена 🔥
                    </span>
                  ) : (
                    <span className="rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-extrabold text-sky-300">
                      Классикалық арена
                    </span>
                  )}
                  <span className="rounded-lg border border-white/10 bg-[#0D0F14] px-3 py-1.5 text-xs font-bold text-white">
                    {getTopicLabel(roomState.topic)}
                  </span>
                  {roomState.gameMode !== 'blitz_survival' && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0D0F14] px-3 py-1.5 font-mono text-xs font-bold text-[#FFB800]">
                      <Clock className="h-3.5 w-3.5" />
                      {roomState.questionTimeSec === 60
                        ? '1 мин'
                        : `${roomState.questionTimeSec} сек`}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-5">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-base font-extrabold text-white">
                    <Users className="h-4 w-4 text-[#FF5E1A]" />
                    Қатысушылар ({roomState.players.length}/{roomState.maxPlayers})
                  </h2>
                  <span className="text-xs font-semibold text-slate-400">
                    Күту бөлмесі
                  </span>
                </div>

                <div className="grid max-h-[340px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {roomState.players.map((player) => {
                    const isPlayerHost = player.id === roomState.hostId;
                    const canKick = isHost && player.id !== user.id;

                    return (
                      <div
                        key={player.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D0F14] px-3 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="relative shrink-0">
                            <div
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                              style={{ backgroundColor: player.avatarColor }}
                            >
                              {player.name.slice(0, 1).toUpperCase()}
                            </div>
                            <span
                              className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0D0F14] ${
                                player.connected ? 'bg-[#00E676]' : 'bg-slate-500'
                              }`}
                            />
                          </div>
                          <div className="min-w-0 leading-tight">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-bold text-white">
                                {player.name}
                              </span>
                              {isPlayerHost && (
                                <Crown
                                  className="h-3.5 w-3.5 shrink-0 text-[#FFB800]"
                                  aria-label="Жүргізуші"
                                />
                              )}
                            </div>
                            <span className="font-mono text-[11px] text-slate-400">
                              #{player.tag}
                            </span>
                          </div>
                        </div>

                        {canKick && (
                          <button
                            type="button"
                            disabled={kickingId === player.id}
                            onClick={() => handleKick(player)}
                            title="Ойыншыны шығару"
                            className="flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[11px] font-bold text-rose-300 transition hover:bg-rose-500/25 disabled:opacity-50"
                          >
                            <UserX className="h-3.5 w-3.5" />
                            <span>Шығару</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-6 border-t border-white/10 pt-5">
                {isHost ? (
                  <button
                    type="button"
                    onClick={handleStart}
                    className="flex w-full items-center justify-center gap-2.5 rounded-xl border-b-4 border-[#00A854] bg-[#00E676] px-6 py-3.5 font-display text-base font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-1 active:border-b-0"
                  >
                    <Play className="h-5 w-5 fill-[#061A0E]" />
                    Ойынды бастау
                  </button>
                ) : (
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-[#FFB800]/30 bg-[#FFB800]/10 px-4 py-3 text-sm font-bold text-[#FFB800]">
                    <Hourglass className="h-4 w-4 animate-pulse" />
                    <span>Жүргізушінің бастауын күтудеміз...</span>
                  </div>
                )}
              </div>
            </section>

            {/* Right 4 cols: Invite online friends */}
            <aside className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-4 md:col-span-4">
              <h3 className="mb-3 font-display text-sm font-extrabold text-white">
                Желідегі достарды шақыру
              </h3>
              {onlineFriends.length === 0 ? (
                <p className="rounded-xl border border-white/10 bg-[#0D0F14] p-4 text-center text-xs text-slate-400">
                  Желіде шақыратын достар жоқ.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {onlineFriends.map((friend) => (
                    <li
                      key={friend.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0D0F14] p-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <div
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                          style={{ backgroundColor: friend.avatarColor }}
                        >
                          {friend.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0 leading-tight">
                          <p className="truncate text-xs font-bold text-white">
                            {friend.name}
                          </p>
                          <p className="font-mono text-[10px] text-slate-400">
                            #{friend.tag}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={invitedIds[friend.id]}
                        onClick={() => handleInvite(friend)}
                        className="flex items-center gap-1 rounded-lg border-b-4 border-[#B83800] bg-[#FF5E1A] px-2.5 py-1 text-[11px] font-extrabold text-white transition hover:brightness-105 active:translate-y-0.5 disabled:border-white/10 disabled:bg-white/10 disabled:text-slate-400"
                      >
                        <Send className="h-3 w-3" />
                        {invitedIds[friend.id] ? 'Жіберілді' : 'Шақыру'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        </main>
      )}

      {/* BLITZ SURVIVAL ACTIVE & GAME OVER */}
      {roomState &&
        roomState.pin === pin &&
        roomState.gameMode === 'blitz_survival' &&
        roomState.phase !== 'waiting' && <BlitzArena />}

      {/* PHASE 2: ACTIVE QUESTION (CLASSIC) */}
      {roomState &&
        roomState.pin === pin &&
        roomState.gameMode !== 'blitz_survival' &&
        roomState.phase === 'question' &&
        currentQuestion && (
          <main className="mx-auto max-w-4xl px-3 pt-3 sm:px-6 sm:pt-5">
            {/* Compact HUD */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#161922] px-3 py-2 sm:mb-4 sm:px-4 sm:py-2.5">
              <div className="flex items-center gap-2.5">
                <span className="rounded-lg border border-white/10 bg-[#0D0F14] px-2.5 py-1 font-mono text-xs font-extrabold text-white">
                  {currentQuestion.questionIndex + 1} /{' '}
                  {currentQuestion.totalQuestions}
                </span>
                <span className="hidden font-mono text-xs font-bold text-[#FFB800] sm:inline">
                  PIN {roomState.pin}
                </span>
              </div>

              {/* Server-synced MM:SS Timer */}
              <div
                data-testid="mp-timer"
                className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-1 font-mono text-sm font-extrabold sm:text-base ${
                  localTimedOut || timerSecCeil <= 5
                    ? 'border-rose-500/60 bg-rose-500/15 text-rose-400'
                    : timerSecCeil <= 10
                      ? 'border-[#FFB800]/50 bg-[#FFB800]/15 text-[#FFB800]'
                      : 'border-white/10 bg-[#0D0F14] text-white'
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>{formatMMSS(remainingMs)}</span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0D0F14] px-2.5 py-1 text-xs">
                  <span className="font-semibold text-slate-400">Ұпай:</span>
                  <span className="font-mono font-extrabold text-[#00E676]">
                    {displayScore}
                  </span>
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-[#FF5E1A]/35 bg-[#FF5E1A]/12 px-2.5 py-1 text-xs">
                  <span className="font-semibold text-[#FFB800]">Серия 🔥</span>
                  <span className="font-mono font-extrabold text-white">
                    {displayStreak}
                  </span>
                </div>
                {isHost && (
                  <button
                    type="button"
                    onClick={handleNext}
                    title="Раундты ерте аяқтау"
                    className="hidden items-center gap-1 rounded-lg border border-white/10 bg-[#0D0F14] px-2.5 py-1 text-[11px] font-bold text-slate-300 transition hover:border-[#FFB800]/50 hover:text-white sm:flex"
                  >
                    <span>Өткізу</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Synced Timer Progress Bar */}
            <div className="mb-3 h-2 w-full overflow-hidden rounded-full bg-white/10 sm:mb-4">
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${
                  timerSecCeil <= 5
                    ? 'bg-rose-500'
                    : timerSecCeil <= 10
                      ? 'bg-[#FFB800]'
                      : 'bg-[#FF5E1A]'
                }`}
                style={{ width: `${timerPct}%` }}
              />
            </div>

            {/* Question Card */}
            <section className="ignis-card mb-3 rounded-2xl border-b-4 border-b-white/15 p-4 sm:mb-4 sm:p-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="rounded-md border border-white/10 bg-[#0D0F14] px-2.5 py-0.5 text-[11px] font-bold text-[#FFB800]">
                  {getTopicLabel(currentQuestion.question.topic)}
                </span>
                <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
                  Пернелер: 1 · 2 · 3 · 4
                </span>
              </div>

              <h2 className="font-display text-base font-extrabold leading-snug text-white sm:text-xl">
                {currentQuestion.question.questionTextKz}
              </h2>

              {currentQuestion.question.codeSnippet && (
                <div className="mt-3">
                  <PythonCodeBlock code={currentQuestion.question.codeSnippet} />
                </div>
              )}
            </section>

            {/* Anti-double-click & Timeout Status Banners */}
            <AnimatePresence>
              {hasAnsweredCurrent && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-3 flex items-center justify-center gap-2 rounded-xl border border-[#00E676]/40 bg-[#00E676]/12 px-4 py-2.5 text-sm font-extrabold text-[#00E676]"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Жауап қабылданды! Басқа ойыншыларды күтудеміз...
                  </span>
                </motion.div>
              )}

              {!hasAnsweredCurrent && localTimedOut && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-3 flex items-center justify-center gap-2 rounded-xl border border-rose-500/45 bg-rose-500/15 px-4 py-2.5 text-sm font-extrabold text-rose-300"
                >
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>Уақыт бітті! ⏳</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 4 Colored Option Cards */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
              {currentQuestion.question.optionsKz.slice(0, 4).map((text, idx) => {
                const style = OPTION_STYLES[idx] ?? OPTION_STYLES[0];
                const isSelected = selectedAnswerIndex === idx;

                let stateClass = `${style.base} text-white`;
                if (buttonsLocked) {
                  if (isSelected) {
                    stateClass = `${style.base} text-white ring-2 ring-white`;
                  } else {
                    stateClass =
                      'bg-[#161922] border-white/10 text-slate-500 opacity-50';
                  }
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
                    <span className="hidden rounded bg-black/20 px-1.5 py-0.5 font-mono text-[11px] font-bold sm:inline">
                      {style.keyLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </main>
        )}

      {/* PHASE 3: QUESTION RESULT + TOP-5 LAYOUT-ID LEADERBOARD (CLASSIC) */}
      {roomState &&
        roomState.pin === pin &&
        roomState.gameMode !== 'blitz_survival' &&
        roomState.phase === 'question_result' &&
        lastResult && (
          <main className="mx-auto max-w-4xl space-y-3.5 px-4 pt-4 sm:px-6 sm:pt-5">
            {/* Compact Ignis Result Card */}
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-4 sm:p-5"
            >
              {/* Status Badge + Round Info + Host Next Button */}
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  {selectedAnswerIndex !== null &&
                  selectedAnswerIndex === lastResult.correctIndex ? (
                    <div
                      data-testid="round-status-badge"
                      className="inline-flex items-center gap-2 rounded-xl border-b-4 border-[#00A854] bg-[#00E676] px-4 py-2 font-display text-sm font-extrabold text-[#061A0E] sm:text-base"
                    >
                      <span>
                        Дұрыс! 🔥
                        {lastRoundPoints > 0 ? ` +${lastRoundPoints}` : ''}
                      </span>
                    </div>
                  ) : selectedAnswerIndex === null ? (
                    <div
                      data-testid="round-status-badge"
                      className="inline-flex items-center gap-2 rounded-xl border-b-4 border-[#C48A00] bg-[#FFB800] px-4 py-2 font-display text-sm font-extrabold text-[#1A1200] sm:text-base"
                    >
                      <span>Уақыт бітті! ⏳</span>
                    </div>
                  ) : (
                    <div
                      data-testid="round-status-badge"
                      className="inline-flex items-center gap-2 rounded-xl border-b-4 border-rose-900 bg-rose-600 px-4 py-2 font-display text-sm font-extrabold text-white sm:text-base"
                    >
                      <span>Қате! ❌</span>
                    </div>
                  )}

                  <span className="rounded-lg border border-white/10 bg-[#0D0F14] px-2.5 py-1.5 text-xs font-bold text-slate-300">
                    Сұрақ{' '}
                    <span className="font-mono">
                      {lastResult.questionIndex + 1} / {roomState.totalQuestions}
                    </span>
                  </span>
                </div>

                {isHost && (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="flex shrink-0 items-center gap-1.5 rounded-xl border-b-4 border-[#B83800] bg-[#FF5E1A] px-4 py-2 font-display text-xs font-extrabold text-white transition hover:brightness-105 active:translate-y-0.5 active:border-b-0 sm:text-sm"
                  >
                    <span>
                      {lastResult.questionIndex + 1 >= roomState.totalQuestions
                        ? 'Қорытынды'
                        : 'Келесі сұрақ'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Correct Answer Capsule */}
              {currentQuestion && (
                <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-[#00E676]/40 bg-[#00E676]/12 px-3.5 py-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#00E676] text-[#061A0E]">
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 text-sm leading-snug">
                    <span className="mr-1.5 text-xs font-extrabold tracking-wider text-[#00E676]">
                      ДҰРЫС ЖАУАП:
                    </span>
                    <span className="font-bold text-white">
                      {currentQuestion.question.optionsKz[lastResult.correctIndex]}
                    </span>
                  </div>
                </div>
              )}

              {/* Explanation Note with Lightbulb */}
              <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#0D0F14] px-3.5 py-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFB800]/15 text-[#FFB800]">
                  <Lightbulb className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="mb-0.5 text-[11px] font-extrabold tracking-wider text-[#FFB800]">
                    ТҮСІНДІРМЕ
                  </div>
                  <p className="text-sm leading-relaxed text-slate-200 sm:text-[15px]">
                    {lastResult.explanationKz}
                  </p>
                </div>
              </div>
            </motion.section>

            {/* Animated Top-5 Mini Leaderboard with Live Countdown Bar */}
            <section className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-4 sm:p-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-base font-extrabold text-white">
                  <Trophy className="h-5 w-5 text-[#FFB800]" />
                  Үздік 5 ойыншы
                </h2>
                <span className="text-xs font-bold text-[#FFB800]">
                  {lastResult.questionIndex + 1 >= roomState.totalQuestions ? (
                    <>
                      Қорытынды{' '}
                      <span className="font-mono">
                        {Math.ceil(resultCountdownMs / 1000)}
                      </span>{' '}
                      сек ішінде...
                    </>
                  ) : (
                    <>
                      Келесі сұрақ{' '}
                      <span className="font-mono">
                        {Math.ceil(resultCountdownMs / 1000)}
                      </span>{' '}
                      сек ішінде...
                    </>
                  )}
                </span>
              </div>

              {/* Live 5-second countdown progress bar */}
              <div
                data-testid="next-question-progress"
                className="mb-3.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
              >
                <div
                  className="h-full rounded-full bg-[#FF5E1A] transition-[width] duration-75"
                  style={{
                    width: `${Math.max(0, Math.min(100, (resultCountdownMs / 5_000) * 100))}%`,
                  }}
                />
              </div>

              <LayoutGroup id="mp-top5-leaderboard">
                <div className="space-y-2">
                  {top5Ranking.map((player, idx) => {
                    const isMe = player.id === user.id;
                    return (
                      <motion.div
                        key={player.id}
                        layout
                        layoutId={`mp-rank-${player.id}`}
                        transition={{
                          type: 'spring',
                          stiffness: 350,
                          damping: 30,
                        }}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                          isMe
                            ? 'border-[#00E676]/50 bg-[#00E676]/12'
                            : idx === 0
                              ? 'border-[#FFB800]/40 bg-[#FFB800]/10'
                              : 'border-white/10 bg-[#0D0F14]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-extrabold ${
                              idx === 0
                                ? 'bg-[#FFB800] text-[#1A1200]'
                                : idx === 1
                                  ? 'bg-slate-300 text-slate-900'
                                  : idx === 2
                                    ? 'bg-[#FF5E1A] text-white'
                                    : 'bg-[#161922] text-slate-400'
                            }`}
                          >
                            {idx + 1}
                          </div>
                          <div
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                            style={{ backgroundColor: player.avatarColor }}
                          >
                            {player.name.slice(0, 1).toUpperCase()}
                          </div>
                          <div className="min-w-0 leading-tight">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-bold text-white">
                                {player.name}
                              </span>
                              {isMe && (
                                <span className="shrink-0 whitespace-nowrap rounded-md bg-[#00E676]/20 px-2 py-0.5 text-[11px] font-extrabold text-[#00E676]">
                                  Сіз
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-[11px] text-slate-400">
                              #{player.tag}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          {player.streak > 0 && (
                            <span className="rounded-md bg-[#FF5E1A]/15 px-2 py-0.5 font-mono text-xs font-bold text-[#FFB800]">
                              🔥 {player.streak}
                            </span>
                          )}
                          <span className="font-mono text-base font-extrabold text-[#FFB800]">
                            {player.score}
                          </span>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </LayoutGroup>
            </section>
          </main>
        )}

      {/* PHASE 4: GAME OVER PODIUM (CLASSIC) */}
      {roomState &&
        roomState.pin === pin &&
        roomState.gameMode !== 'blitz_survival' &&
        roomState.phase === 'game_over' &&
        gameOverData && (
          <main className="mx-auto max-w-4xl px-4 pt-5 sm:px-6">
            <section className="ignis-card mb-5 rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-7">
              <div className="mb-6 text-center">
                <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl border-b-4 border-[#C48A00] bg-[#FFB800] text-[#1A1200]">
                  <Trophy className="h-6 w-6" />
                </div>
                <h1 className="font-display text-2xl font-extrabold text-white sm:text-3xl">
                  Ойын аяқталды!
                </h1>
                <p className="mt-1 text-xs text-slate-400">
                  {getTopicLabel(roomState.topic)} ·{' '}
                  {roomState.resultsSaved
                    ? 'Нәтижелер сақталды'
                    : 'Нәтижелер сақталуда...'}
                </p>
              </div>

              {/* 1-3 Neon-Ignis Arcade Podium */}
              <div
                data-testid="game-over-podium"
                className="mx-auto mb-7 grid max-w-2xl grid-cols-3 items-end gap-2.5 sm:gap-4"
              >
                {/* 2nd Place */}
                {gameOverData.ranking[1] ? (
                  <motion.div
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.15, type: 'spring', stiffness: 260 }}
                    className="flex flex-col items-center"
                  >
                    <div
                      className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl text-base font-extrabold text-white shadow-lg"
                      style={{
                        backgroundColor: gameOverData.ranking[1].avatarColor,
                      }}
                    >
                      {gameOverData.ranking[1].name.slice(0, 1).toUpperCase()}
                    </div>
                    <p className="max-w-full truncate text-xs font-bold text-white sm:text-sm">
                      {gameOverData.ranking[1].name}
                    </p>
                    <p className="mb-2 font-mono text-xs font-extrabold text-slate-300">
                      {gameOverData.ranking[1].score}
                    </p>
                    <div className="flex h-24 w-full flex-col items-center justify-center rounded-t-2xl border border-slate-300/40 border-b-4 border-b-slate-500 bg-slate-300/15 shadow-[0_0_24px_rgba(203,213,225,0.18)]">
                      <Medal className="mb-1 h-5 w-5 text-slate-200" />
                      <span className="font-mono text-2xl font-extrabold text-slate-200">
                        2
                      </span>
                    </div>
                  </motion.div>
                ) : (
                  <div />
                )}

                {/* 1st Place */}
                {gameOverData.ranking[0] && (
                  <motion.div
                    initial={{ opacity: 0, y: 30, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ delay: 0.05, type: 'spring', stiffness: 260 }}
                    className="flex flex-col items-center"
                  >
                    <Crown className="mb-1 h-7 w-7 text-[#FFB800] drop-shadow-[0_0_12px_rgba(255,184,0,0.65)]" />
                    <div
                      className="mb-2 flex h-14 w-14 items-center justify-center rounded-2xl text-lg font-extrabold text-white ring-2 ring-[#FFB800]"
                      style={{
                        backgroundColor: gameOverData.ranking[0].avatarColor,
                      }}
                    >
                      {gameOverData.ranking[0].name.slice(0, 1).toUpperCase()}
                    </div>
                    <p className="max-w-full truncate text-sm font-extrabold text-white sm:text-base">
                      {gameOverData.ranking[0].name}
                    </p>
                    <p className="mb-2 font-mono text-sm font-extrabold text-[#FFB800]">
                      {gameOverData.ranking[0].score}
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
                {gameOverData.ranking[2] ? (
                  <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.25, type: 'spring', stiffness: 260 }}
                    className="flex flex-col items-center"
                  >
                    <div
                      className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl text-sm font-extrabold text-white"
                      style={{
                        backgroundColor: gameOverData.ranking[2].avatarColor,
                      }}
                    >
                      {gameOverData.ranking[2].name.slice(0, 1).toUpperCase()}
                    </div>
                    <p className="max-w-full truncate text-xs font-bold text-white sm:text-sm">
                      {gameOverData.ranking[2].name}
                    </p>
                    <p className="mb-2 font-mono text-xs font-extrabold text-[#FF8047]">
                      {gameOverData.ranking[2].score}
                    </p>
                    <div className="flex h-20 w-full flex-col items-center justify-center rounded-t-2xl border border-[#FF5E1A]/50 border-b-4 border-b-[#B83800] bg-[#FF5E1A]/15 shadow-[0_0_24px_rgba(255,94,26,0.2)]">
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

              {/* Full standings (scrollable for 50+ players) */}
              <div className="mb-6 max-h-[300px] space-y-2 overflow-y-auto pr-1">
                {gameOverData.ranking.map((player, idx) => {
                  const isMe = player.id === user.id;
                  return (
                    <div
                      key={player.id}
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
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                          style={{ backgroundColor: player.avatarColor }}
                        >
                          {player.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0 overflow-hidden leading-tight">
                          <span className="block truncate text-sm font-bold text-white">
                            {player.name}
                          </span>
                          <span className="block font-mono text-[11px] text-slate-400">
                            #{player.tag}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5 sm:gap-4">
                        <span className="font-mono text-xs text-slate-400">
                          {player.correctCount}/{roomState.totalQuestions}
                        </span>
                        <span className="text-sm font-extrabold text-[#FFB800] sm:text-base">
                          <span className="font-mono">{player.score}</span> ұпай
                        </span>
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
        )}
    </div>
  );
}
