'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Flame,
  LayoutGrid,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Trophy,
  Type,
  XCircle,
  Zap,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { Header } from '@/components/Header';
import { PythonCodeBlock } from '@/components/PythonCodeBlock';
import { QuestionTimerSelector } from '@/components/QuestionTimerSelector';
import { api, ApiError } from '@/lib/api';
import { soundEngine } from '@/lib/sound';
import { getTopicLabel, TOPICS, type TopicKey } from '@/lib/topics';
import type {
  PublicQuestion,
  ScoreHistory,
  SoloAnswerResponse,
} from '@/types/api';

const DEFAULT_QUESTION_TIME_SEC = 20;

type SoloPhase = 'select' | 'loading' | 'playing' | 'results';

interface AnsweredEntry {
  question: PublicQuestion;
  selectedIndex: number | null; // null if timed out
  isCorrect: boolean;
  correctIndex: number | null;
  explanationKz: string;
  pointsEarned: number;
  timedOut: boolean;
}

const TOPIC_ICONS: Record<
  Exclude<TopicKey, 'all'>,
  React.ComponentType<{ className?: string }>
> = {
  text_display: Type,
  input_widgets: SlidersHorizontal,
  data_charts: BarChart3,
  layout: LayoutGrid,
  rerun_model: RefreshCw,
};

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

function ShapeIcon({ shape }: { shape: 'triangle' | 'diamond' | 'circle' | 'square' }) {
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

export function SoloGame() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, sessionToken, isAuthLoading, pushToast } = useApp();

  const initialTopicParam = searchParams.get('topic') as TopicKey | null;
  const preselectedTopic = TOPICS.some((t) => t.id === initialTopicParam)
    ? (initialTopicParam as TopicKey)
    : null;

  const [phase, setPhase] = useState<SoloPhase>('select');
  const [questionTimeSec, setQuestionTimeSec] = useState(DEFAULT_QUESTION_TIME_SEC);
  const questionDurationMs = questionTimeSec * 1000;

  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeftMs, setTimeLeftMs] = useState(DEFAULT_QUESTION_TIME_SEC * 1000);

  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [maxStreak, setMaxStreak] = useState(0);

  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [answerResult, setAnswerResult] = useState<SoloAnswerResponse | null>(
    null
  );
  const [timedOut, setTimedOut] = useState(false);
  const [history, setHistory] = useState<AnsweredEntry[]>([]);

  const [savedScore, setSavedScore] = useState<ScoreHistory | null>(null);
  const [savingFinal, setSavingFinal] = useState(false);
  const [selectedModeLabel, setSelectedModeLabel] = useState('');

  const questionStartRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.replace('/');
    }
  }, [isAuthLoading, user, router]);

  const currentQuestion = questions[currentIndex] ?? null;
  const isAnswered = answerResult !== null || timedOut;

  // Start a solo run
  const startRun = useCallback(
    async (topic: TopicKey, limit: number, label: string) => {
      if (!sessionToken) return;
      soundEngine.unlock();
      soundEngine.playClick();

      setPhase('loading');
      setSelectedModeLabel(label);
      setScore(0);
      setStreak(0);
      setMaxStreak(0);
      setCurrentIndex(0);
      setSelectedIndex(null);
      setAnswerResult(null);
      setTimedOut(false);
      setHistory([]);
      setSavedScore(null);

      try {
        const fetched = await api.getSoloQuestions(sessionToken, topic, limit);
        if (fetched.length === 0) {
          pushToast('error', 'Бұл тақырыпта сұрақтар табылмады.');
          setPhase('select');
          return;
        }
        setQuestions(fetched);
        questionStartRef.current = Date.now();
        setTimeLeftMs(questionDurationMs);
        setPhase('playing');
      } catch (err) {
        if (err instanceof ApiError) {
          pushToast('error', err.message);
        } else {
          pushToast('error', 'Сұрақтарды жүктеу мүмкін болмады.');
        }
        setPhase('select');
      }
    },
    [sessionToken, pushToast, questionDurationMs]
  );

  // Per-question dynamic countdown timer
  useEffect(() => {
    if (phase !== 'playing' || !currentQuestion || isAnswered || submittingAnswer) {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    questionStartRef.current = Date.now();
    setTimeLeftMs(questionDurationMs);

    timerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - questionStartRef.current;
      const remaining = Math.max(0, questionDurationMs - elapsed);
      setTimeLeftMs(remaining);

      if (remaining <= 0) {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        soundEngine.playWrong();
        setTimedOut(true);
        setStreak(0);
        setHistory((prev) => [
          ...prev,
          {
            question: currentQuestion,
            selectedIndex: null,
            isCorrect: false,
            correctIndex: null,
            explanationKz: 'Уақыт бітті.',
            pointsEarned: 0,
            timedOut: true,
          },
        ]);
      }
    }, 100);

    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [phase, currentQuestion, currentIndex, isAnswered, submittingAnswer, questionDurationMs]);

  // Select an option (click or hotkey)
  const handleSelectOption = useCallback(
    async (optionIdx: number) => {
      if (
        !sessionToken ||
        !currentQuestion ||
        selectedIndex !== null ||
        submittingAnswer ||
        timedOut ||
        answerResult !== null
      ) {
        return;
      }

      soundEngine.unlock();
      soundEngine.playClick();

      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }

      const elapsed = Date.now() - questionStartRef.current;
      const remainingMs = Math.max(
        0,
        Math.min(60_000, Math.round(questionDurationMs - elapsed))
      );
      setTimeLeftMs(remainingMs);
      setSelectedIndex(optionIdx);
      setSubmittingAnswer(true);

      try {
        const res = await api.submitSoloAnswer(sessionToken, {
          questionId: currentQuestion.id,
          selectedIndex: optionIdx,
          timeLeftMs: remainingMs,
        });

        setAnswerResult(res);
        setScore((prev) => prev + res.pointsEarned);

        if (res.isCorrect) {
          soundEngine.playCorrect();
          setStreak((prev) => {
            const next = prev + 1;
            setMaxStreak((m) => Math.max(m, next));
            return next;
          });
        } else {
          soundEngine.playWrong();
          setStreak(0);
        }

        setHistory((prev) => [
          ...prev,
          {
            question: currentQuestion,
            selectedIndex: optionIdx,
            isCorrect: res.isCorrect,
            correctIndex: res.correctIndex,
            explanationKz: res.explanationKz,
            pointsEarned: res.pointsEarned,
            timedOut: false,
          },
        ]);
      } catch (err) {
        setSelectedIndex(null);
        if (err instanceof ApiError) {
          pushToast('error', err.message);
        } else {
          pushToast('error', 'Жауап жіберілмеді.');
        }
      } finally {
        setSubmittingAnswer(false);
      }
    },
    [
      sessionToken,
      currentQuestion,
      selectedIndex,
      submittingAnswer,
      timedOut,
      answerResult,
      pushToast,
      questionDurationMs,
    ]
  );

  // Finish run & submit via POST /api/solo/submit
  const finishRun = useCallback(async () => {
    setPhase('results');
    soundEngine.playFinish();

    // Launch celebratory confetti
    try {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#FF5E1A', '#FFB800', '#00E676', '#38BDF8'],
      });
    } catch {
      // ignore confetti errors in headless environments
    }

    if (!sessionToken) return;
    setSavingFinal(true);
    try {
      const submitted = await api.submitSoloGame(sessionToken);
      setSavedScore(submitted);
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast('error', err.message);
      }
    } finally {
      setSavingFinal(false);
    }
  }, [sessionToken, pushToast]);

  const handleNextQuestion = useCallback(() => {
    soundEngine.playClick();
    if (currentIndex + 1 >= questions.length) {
      void finishRun();
      return;
    }
    setCurrentIndex((prev) => prev + 1);
    setSelectedIndex(null);
    setAnswerResult(null);
    setTimedOut(false);
  }, [currentIndex, questions.length, finishRun]);

  // Safe keyboard hotkeys: 1, 2, 3, 4 for answers; Enter for Next
  useEffect(() => {
    if (phase !== 'playing') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // Never trigger if a modal/dialog is open
      if (document.querySelector('[role="dialog"]')) return;

      // Never trigger when focus is inside an editable field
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
        if (isAnswered || submittingAnswer) return;
        e.preventDefault();
        const idx = Number(e.key) - 1;
        void handleSelectOption(idx);
      } else if (e.key === 'Enter' && isAnswered) {
        e.preventDefault();
        handleNextQuestion();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, isAnswered, submittingAnswer, handleSelectOption, handleNextQuestion]);

  const mistakes = useMemo(
    () => history.filter((item) => !item.isCorrect),
    [history]
  );

  if (isAuthLoading || !user) return null;

  const totalCount = savedScore?.totalCount ?? questions.length;
  const correctCount =
    savedScore?.correctCount ?? history.filter((h) => h.isCorrect).length;
  const finalScore = savedScore?.score ?? score;
  const accuracyPct =
    totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  const timerSec = Math.ceil(timeLeftMs / 1000);
  const timerPct = Math.max(
    0,
    Math.min(100, (timeLeftMs / questionDurationMs) * 100)
  );
  const progressPct =
    questions.length > 0
      ? Math.round(((currentIndex + (isAnswered ? 1 : 0)) / questions.length) * 100)
      : 0;

  return (
    <div className="min-h-screen pb-6 sm:pb-10">
      <Header />

      {/* PHASE 1: MODE SELECTION */}
      {phase === 'select' && (
        <main className="mx-auto max-w-4xl px-4 pt-5 sm:px-6">
          <div className="mb-4 flex items-center justify-between">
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
          </div>

          <div className="space-y-4">
            {/* Quick Solo Modes: All 50 & Blitz 15 */}
            <section className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-6">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border-b-2 border-[#B83800] bg-[#FF5E1A] text-white">
                  <Flame className="h-5 w-5 fill-[#FFB800]" />
                </div>
                <div>
                  <h1 className="font-display text-xl font-extrabold text-white sm:text-2xl">
                    Жеке ойнау
                  </h1>
                  <p className="text-xs text-slate-400">
                    Уақытты және режимді таңдап, ойынды бастаңыз
                  </p>
                </div>
              </div>

              <div className="mb-4 rounded-xl border border-white/10 bg-[#11141C] p-3.5">
                <QuestionTimerSelector
                  value={questionTimeSec}
                  onChange={setQuestionTimeSec}
                />
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ y: 2 }}
                  onClick={() => startRun('all', 50, 'Барлық сұрақтар (50)')}
                  className="group flex items-center justify-between gap-4 rounded-2xl border border-white/10 border-b-4 border-b-[#00A854] bg-[#0D0F14] p-4 text-left transition-colors duration-150 hover:bg-[#1E2330]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-b-2 border-[#00A854] bg-[#00E676] text-[#061A0E]">
                      <Play className="h-6 w-6 fill-[#061A0E]" />
                    </div>
                    <div>
                      <div className="font-display text-base font-extrabold text-white">
                        Барлық сұрақтар (50)
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Барлық 5 тақырып
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-5 w-5 shrink-0 text-[#00E676] transition-transform duration-150 group-hover:translate-x-1" />
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ y: 2 }}
                  onClick={() => startRun('all', 15, 'Блиц (15 сұрақ)')}
                  className="group flex items-center justify-between gap-4 rounded-2xl border border-white/10 border-b-4 border-b-[#C48A00] bg-[#0D0F14] p-4 text-left transition-colors duration-150 hover:bg-[#1E2330]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-b-2 border-[#C48A00] bg-[#FFB800] text-[#1A1200]">
                      <Zap className="h-6 w-6 fill-[#1A1200]" />
                    </div>
                    <div>
                      <div className="font-display text-base font-extrabold text-white">
                        Блиц (15 сұрақ)
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Жылдам жаттығу
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-5 w-5 shrink-0 text-[#FFB800] transition-transform duration-150 group-hover:translate-x-1" />
                </motion.button>
              </div>
            </section>

            {/* 5 Exact Streamlit Topics */}
            <section className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-6">
              <h2 className="mb-3.5 text-xs font-extrabold tracking-wider text-slate-400">
                ТАҚЫРЫП БОЙЫНША ТАҢДАУ
              </h2>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {TOPICS.filter((t) => t.id !== 'all').map((topic) => {
                  const Icon = TOPIC_ICONS[topic.id as Exclude<TopicKey, 'all'>];
                  const isPreselected = preselectedTopic === topic.id;
                  return (
                    <motion.button
                      key={topic.id}
                      type="button"
                      whileHover={{ y: -2 }}
                      whileTap={{ y: 2 }}
                      onClick={() => startRun(topic.id, 50, topic.label)}
                      className={`group flex items-center justify-between gap-3 rounded-xl border border-b-4 px-3.5 py-3 text-left transition-colors duration-150 hover:bg-[#1E2330] ${
                        isPreselected
                          ? 'border-[#FFB800] border-b-[#C48A00] bg-[#FFB800]/10'
                          : 'border-white/10 border-b-white/15 bg-[#0D0F14]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${topic.bgTint}`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="text-sm font-bold text-slate-100">
                          {topic.label}
                        </span>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-1 group-hover:text-white" />
                    </motion.button>
                  );
                })}
              </div>
            </section>
          </div>
        </main>
      )}

      {/* PHASE 2: LOADING */}
      {phase === 'loading' && (
        <main className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-24 text-center">
          <div className="mb-4 flex h-14 w-14 animate-pulse items-center justify-center rounded-2xl border-b-4 border-[#B83800] bg-[#FF5E1A]">
            <Flame className="h-7 w-7 fill-[#FFB800] text-white" />
          </div>
          <p className="font-display text-lg font-bold text-white">
            Сұрақтар дайындалуда...
          </p>
          <p className="mt-1 text-xs text-slate-400">{selectedModeLabel}</p>
        </main>
      )}

      {/* PHASE 3: PLAYING */}
      {phase === 'playing' && currentQuestion && (
        <main className="mx-auto max-w-4xl px-3 pt-3 sm:px-6 sm:pt-5">
          {/* Compact Arcade HUD */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#161922] px-3 py-2 sm:mb-4 sm:px-4 sm:py-2.5">
            {/* Progress counter */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  if (history.length > 0) {
                    void finishRun();
                  } else {
                    setPhase('select');
                  }
                }}
                title="Аяқтау"
                className="rounded-lg border border-white/10 bg-[#0D0F14] px-2.5 py-1 text-[11px] font-bold text-slate-300 transition hover:border-rose-500/40 hover:text-rose-200"
              >
                Шығу
              </button>
              <span className="font-mono text-xs font-extrabold text-white sm:text-sm">
                {currentIndex + 1} / {questions.length}
              </span>
            </div>

            {/* Timer pill */}
            <div
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1 font-mono text-sm font-extrabold sm:text-base ${
                timerSec <= 5 && !isAnswered
                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-400'
                  : timerSec <= 10 && !isAnswered
                    ? 'border-[#FFB800]/50 bg-[#FFB800]/15 text-[#FFB800]'
                    : 'border-white/10 bg-[#0D0F14] text-white'
              }`}
            >
              <Clock className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span>{timerSec}с</span>
            </div>

            {/* Score & Streak */}
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0D0F14] px-2.5 py-1 text-xs">
                <span className="font-semibold text-slate-400">Ұпай:</span>
                <span className="font-mono font-extrabold text-[#00E676]">
                  {score}
                </span>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-[#FF5E1A]/35 bg-[#FF5E1A]/12 px-2.5 py-1 text-xs">
                <span className="font-semibold text-[#FFB800]">Серия 🔥</span>
                <span className="font-mono font-extrabold text-white">
                  {streak}
                </span>
              </div>
            </div>
          </div>

          {/* Dual Progress + Timer Bar */}
          <div className="mb-3 space-y-1.5 sm:mb-4">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[#00E676] transition-[width] duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-[width] duration-100 ${
                  timerSec <= 5
                    ? 'bg-rose-500'
                    : timerSec <= 10
                      ? 'bg-[#FFB800]'
                      : 'bg-[#FF5E1A]'
                }`}
                style={{ width: `${timerPct}%` }}
              />
            </div>
          </div>

          {/* Question Card */}
          <AnimatePresence mode="wait">
            <motion.section
              key={currentQuestion.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="ignis-card mb-3 rounded-2xl border-b-4 border-b-white/15 p-3.5 sm:mb-4 sm:p-5"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="rounded-md border border-white/10 bg-[#0D0F14] px-2.5 py-0.5 text-[11px] font-bold text-[#FFB800]">
                  {getTopicLabel(currentQuestion.topic)}
                </span>
                <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
                  Пернелер: 1 · 2 · 3 · 4
                </span>
              </div>

              <h2 className="font-display text-base font-extrabold leading-snug text-white sm:text-xl">
                {currentQuestion.questionTextKz}
              </h2>

              {currentQuestion.codeSnippet && (
                <div className="mt-3">
                  <PythonCodeBlock code={currentQuestion.codeSnippet} />
                </div>
              )}
            </motion.section>
          </AnimatePresence>

          {/* 4 Arcade Tactile Option Cards */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
            {currentQuestion.optionsKz.slice(0, 4).map((optionText, idx) => {
              const style = OPTION_STYLES[idx] ?? OPTION_STYLES[0];
              const isSelected = selectedIndex === idx;
              const isCorrectOption =
                answerResult !== null && answerResult.correctIndex === idx;
              const isWrongSelected =
                answerResult !== null && isSelected && !answerResult.isCorrect;

              let stateClasses = `${style.base} text-white`;
              if (isAnswered) {
                if (isCorrectOption) {
                  stateClasses =
                    'bg-[#00E676] border-[#00A854] text-[#061A0E] ring-2 ring-white/80';
                } else if (isWrongSelected) {
                  stateClasses =
                    'bg-rose-600 border-rose-900 text-white ring-2 ring-rose-300';
                } else {
                  stateClasses =
                    'bg-[#161922] border-white/10 text-slate-500 opacity-55';
                }
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={isAnswered || submittingAnswer}
                  onClick={() => void handleSelectOption(idx)}
                  className={`flex min-h-[56px] items-center justify-between gap-3 rounded-xl border border-b-4 px-3.5 py-3 text-left transition active:translate-y-0.5 disabled:cursor-default disabled:active:translate-y-0 sm:min-h-[72px] sm:px-4 sm:py-3.5 ${stateClasses}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-black/20">
                      <ShapeIcon shape={style.shape} />
                    </span>
                    <span className="text-sm font-extrabold leading-snug sm:text-base">
                      {optionText}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isCorrectOption && (
                      <CheckCircle2 className="h-5 w-5 shrink-0" />
                    )}
                    {isWrongSelected && (
                      <XCircle className="h-5 w-5 shrink-0" />
                    )}
                    <span className="hidden rounded bg-black/20 px-1.5 py-0.5 font-mono text-[11px] font-bold sm:inline">
                      {style.keyLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Explanation & Next Button */}
          <AnimatePresence>
            {isAnswered && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className={`mt-3 rounded-2xl border border-b-4 p-3.5 sm:mt-4 sm:p-4 ${
                  answerResult?.isCorrect
                    ? 'border-[#00E676]/45 border-b-[#00A854] bg-[#0F241A]'
                    : 'border-rose-500/45 border-b-rose-800 bg-[#241318]'
                }`}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center gap-2">
                      {answerResult?.isCorrect ? (
                        <span className="flex items-center gap-1.5 text-sm font-extrabold text-[#00E676]">
                          <CheckCircle2 className="h-4 w-4" />
                          Дұрыс! +{answerResult.pointsEarned} ұпай
                        </span>
                      ) : timedOut ? (
                        <span className="flex items-center gap-1.5 text-sm font-extrabold text-[#FFB800]">
                          <Clock className="h-4 w-4" />
                          Уақыт аяқталды!
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-sm font-extrabold text-rose-400">
                          <XCircle className="h-4 w-4" />
                          Қате жауап
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-200 sm:text-sm">
                      <strong className="text-white">Түсіндірме:</strong>{' '}
                      {answerResult?.explanationKz ||
                        'Уақыт бітіп, жауап берілмеді.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleNextQuestion}
                    className="flex shrink-0 items-center justify-center gap-2 rounded-xl border-b-4 border-[#C48A00] bg-[#FFB800] px-5 py-2.5 font-display text-sm font-extrabold text-[#1A1200] transition hover:brightness-105 active:translate-y-0.5 active:border-b-0"
                  >
                    <span>
                      {currentIndex + 1 >= questions.length
                        ? 'Нәтижені көру'
                        : 'Келесі сұрақ'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      )}

      {/* PHASE 4: RESULTS + MISTAKE REVIEW */}
      {phase === 'results' && (
        <main className="mx-auto max-w-4xl px-4 pt-5 sm:px-6">
          <motion.section
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="ignis-card mb-5 rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-7"
          >
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-b-4 border-[#C48A00] bg-[#FFB800] text-[#1A1200]">
                  <Trophy className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="font-display text-2xl font-extrabold text-white">
                    Ойын аяқталды!
                  </h1>
                  <p className="text-xs text-slate-400">
                    {selectedModeLabel}
                    {savingFinal ? ' · Нәтиже сақталуда...' : ' · Нәтиже сақталды'}
                  </p>
                </div>
              </div>
            </div>

            {/* Key stats */}
            <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-white/10 bg-[#0D0F14] p-3.5">
                <div className="text-[11px] font-bold tracking-wider text-slate-400">
                  ЖАЛПЫ ҰПАЙ
                </div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-[#00E676]">
                  {finalScore}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0D0F14] p-3.5">
                <div className="flex items-center gap-1 text-[11px] font-bold tracking-wider text-slate-400">
                  <Target className="h-3.5 w-3.5 text-[#FFB800]" />
                  ДӘЛДІК
                </div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-[#FFB800]">
                  {accuracyPct}%
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0D0F14] p-3.5">
                <div className="text-[11px] font-bold tracking-wider text-slate-400">
                  ДҰРЫС ЖАУАП
                </div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-white">
                  {correctCount} / {totalCount}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0D0F14] p-3.5">
                <div className="text-[11px] font-bold tracking-wider text-slate-400">
                  ҮЗДІК СЕРИЯ 🔥
                </div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-[#FF5E1A]">
                  {maxStreak}
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  router.push('/leaderboard');
                }}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border-b-4 border-[#C48A00] bg-[#FFB800] px-5 py-3 font-display text-sm font-extrabold text-[#1A1200] transition hover:brightness-105 active:translate-y-0.5 active:border-b-0 sm:flex-none"
              >
                <Trophy className="h-4 w-4" />
                Көшбасшылар тақтасы
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setPhase('select');
                }}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border-b-4 border-[#00A854] bg-[#00E676] px-5 py-3 font-display text-sm font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-0.5 active:border-b-0 sm:flex-none"
              >
                <RotateCcw className="h-4 w-4" />
                Қайта ойнау
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  router.push('/');
                }}
                className="flex items-center justify-center gap-2 rounded-xl border border-white/10 border-b-4 border-b-white/15 bg-[#0D0F14] px-4 py-3 text-xs font-bold text-slate-300 transition hover:text-white active:translate-y-0.5"
              >
                <ArrowLeft className="h-4 w-4" />
                Лобби
              </button>
            </div>
          </motion.section>

          {/* Mistake Review */}
          <section className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-2.5">
              <BookOpen className="h-5 w-5 text-[#FF5E1A]" />
              <h2 className="font-display text-lg font-extrabold text-white">
                Қателерді талдау ({mistakes.length})
              </h2>
            </div>

            {mistakes.length === 0 ? (
              <div className="rounded-xl border border-[#00E676]/30 bg-[#00E676]/10 px-4 py-6 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-7 w-7 text-[#00E676]" />
                <p className="text-sm font-extrabold text-[#00E676]">
                  Қатесіз! Тамаша нәтиже!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {mistakes.map((item, idx) => (
                  <div
                    key={`${item.question.id}-${idx}`}
                    className="rounded-xl border border-white/10 bg-[#0D0F14] p-4"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#FFB800]">
                        {getTopicLabel(item.question.topic)}
                      </span>
                      <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-400">
                        {item.timedOut ? 'Уақыт аяқталды' : 'Қате жауап'}
                      </span>
                    </div>

                    <p className="text-sm font-bold text-white">
                      {item.question.questionTextKz}
                    </p>

                    <div className="mt-2.5 space-y-1 text-xs">
                      {item.selectedIndex !== null && (
                        <p className="text-rose-300">
                          <strong>Сіздің жауабыңыз:</strong>{' '}
                          {item.question.optionsKz[item.selectedIndex]}
                        </p>
                      )}
                      {item.correctIndex !== null && (
                        <p className="text-[#00E676]">
                          <strong>Дұрыс жауап:</strong>{' '}
                          {item.question.optionsKz[item.correctIndex]}
                        </p>
                      )}
                      <p className="pt-1 text-slate-300">
                        <strong className="text-slate-100">Түсіндірме:</strong>{' '}
                        {item.explanationKz}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
