'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  Clock,
  Flame,
  Gamepad2,
  LayoutGrid,
  Play,
  PlusCircle,
  RefreshCw,
  SlidersHorizontal,
  Type,
  User,
  Users,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { api, ApiError } from '@/lib/api';
import { getTopicLabel, TOPICS, type TopicKey } from '@/lib/topics';
import type { PublicRoom } from '@/types/api';
import { Header } from './Header';
import { FriendsPanel } from './FriendsPanel';
import { CreateRoomModal } from './CreateRoomModal';

const TOPIC_ICONS: Record<Exclude<TopicKey, 'all'>, React.ComponentType<{ className?: string }>> = {
  text_display: Type,
  input_widgets: SlidersHorizontal,
  data_charts: BarChart3,
  layout: LayoutGrid,
  rerun_model: RefreshCw,
};

export function Lobby() {
  const router = useRouter();
  const { sessionToken, roomState, joinRoom, pushToast } = useApp();

  const [createOpen, setCreateOpen] = useState(false);
  const [modalTopic, setModalTopic] = useState<TopicKey>('all');
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '', '', '']);
  const pinRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [joiningPin, setJoiningPin] = useState<string | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);

  const loadPublicRooms = useCallback(async () => {
    if (!sessionToken) return;
    setLoadingRooms(true);
    try {
      const rooms = await api.getPublicRooms(sessionToken);
      setPublicRooms(rooms);
    } catch (err) {
      if (err instanceof ApiError && err.status !== 401) {
        pushToast('error', err.message);
      }
    } finally {
      setLoadingRooms(false);
    }
  }, [sessionToken, pushToast]);

  useEffect(() => {
    loadPublicRooms();
    const interval = window.setInterval(loadPublicRooms, 12000);
    return () => window.clearInterval(interval);
  }, [loadPublicRooms]);

  const fullPin = pinDigits.join('');

  const handleJoinByPin = async (targetPin: string) => {
    const cleanPin = targetPin.replace(/\D/g, '');
    if (cleanPin.length !== 6) {
      pushToast('error', 'PIN-код 6 саннан тұруы керек.');
      return;
    }

    setJoiningPin(cleanPin);
    const ack = await joinRoom(cleanPin);
    setJoiningPin(null);

    if (ack.ok) {
      router.push(`/room/${ack.data.pin}`);
    } else {
      pushToast('error', ack.error.message || 'Бөлмеге кіру мүмкін болмады.');
    }
  };

  const handleDigitChange = (index: number, rawValue: string) => {
    const digits = rawValue.replace(/\D/g, '');
    if (!digits) {
      const next = [...pinDigits];
      next[index] = '';
      setPinDigits(next);
      return;
    }

    // Handle multi-digit paste or fast typing
    const next = [...pinDigits];
    for (let i = 0; i < digits.length && index + i < 6; i++) {
      next[index + i] = digits[i];
    }
    setPinDigits(next);

    const nextFocus = Math.min(index + digits.length, 5);
    pinRefs.current[nextFocus]?.focus();
  };

  const handleDigitKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === 'Backspace') {
      if (pinDigits[index]) {
        const next = [...pinDigits];
        next[index] = '';
        setPinDigits(next);
      } else if (index > 0) {
        const next = [...pinDigits];
        next[index - 1] = '';
        setPinDigits(next);
        pinRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      pinRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      pinRefs.current[index + 1]?.focus();
    }
  };

  const handlePinPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setPinDigits(next);
    const focusIdx = Math.min(pasted.length, 5);
    pinRefs.current[focusIdx]?.focus();
  };

  const handlePinFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleJoinByPin(fullPin);
  };

  const openCreateWithTopic = (selectedTopic: TopicKey) => {
    setModalTopic(selectedTopic);
    setCreateOpen(true);
  };

  const handleQuickPlay = () => {
    openCreateWithTopic('all');
  };

  return (
    <div className="min-h-screen pb-8">
      <Header />

      <main className="mx-auto max-w-[1440px] px-4 pt-5 sm:px-6 lg:px-10 lg:pt-6">
        {/* Active room restore banner */}
        {roomState && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FFB800]/45 bg-[#FFB800]/10 px-4 py-2.5"
          >
            <div className="flex items-center gap-2.5 text-sm">
              <Flame className="h-4 w-4 text-[#FFB800]" />
              <span className="font-bold text-white">Белсенді бөлме:</span>
              <span className="font-mono font-extrabold text-[#FFB800]">
                PIN {roomState.pin}
              </span>
              <span className="text-slate-300">
                ({getTopicLabel(roomState.topic)})
              </span>
            </div>
            <button
              type="button"
              onClick={() => router.push(`/room/${roomState.pin}`)}
              className="flex items-center gap-1.5 rounded-lg border-b-2 border-[#C48A00] bg-[#FFB800] px-3.5 py-1.5 text-xs font-extrabold text-[#1A1200] transition hover:brightness-105 active:translate-y-0.5"
            >
              Бөлмеге оралу
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}

        {/* 2-column balanced launcher layout (8/4 cols) */}
        <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-12 lg:gap-6">
          {/* LEFT COLUMN (8 cols) */}
          <div className="space-y-4 md:col-span-8 lg:space-y-5">
            {/* Compact Arcade Play Bar */}
            <section className="ignis-card flex flex-col justify-between gap-4 rounded-2xl border-b-4 border-b-white/15 p-4 sm:flex-row sm:items-center sm:p-5 lg:p-6">
              <div className="flex items-center gap-3.5 lg:gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-b-[3px] border-[#B83800] bg-[#FF5E1A] lg:h-14 lg:w-14">
                  <Flame className="h-6 w-6 fill-[#FFB800] text-white lg:h-7 lg:w-7" />
                </div>
                <div>
                  <h1 className="font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl lg:text-[26px]">
                    Ойынды бастау
                  </h1>
                  <p className="mt-0.5 text-xs font-medium text-slate-400 lg:text-sm">
                    Жылдам ойынға кіріңіз немесе режим таңдаңыз
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleQuickPlay}
                className="flex shrink-0 items-center justify-center gap-2.5 rounded-xl border-b-4 border-[#00A854] bg-[#00E676] px-7 py-3.5 font-display text-lg font-extrabold tracking-wide text-[#061A0E] transition hover:brightness-105 active:translate-y-1 active:border-b-0 lg:px-9 lg:py-4 lg:text-xl"
              >
                <Play className="h-5 w-5 fill-[#061A0E] lg:h-6 lg:w-6" />
                <span>Ойнау</span>
              </button>
            </section>

            {/* Tactile Mode Cards: Жеке ойнау & Бөлме құру */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:gap-5">
              <motion.button
                type="button"
                onClick={() => router.push('/solo')}
                whileHover={{ y: -2 }}
                whileTap={{ y: 2 }}
                className="group flex items-center justify-between gap-4 rounded-2xl border border-white/10 border-b-4 border-b-sky-500/70 bg-[#161922] p-4 text-left transition-colors duration-150 hover:bg-[#1E2330] sm:p-5 lg:p-6"
              >
                <div className="flex items-center gap-3.5 lg:gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-b-2 border-sky-700 bg-sky-500/20 text-sky-300 lg:h-12 lg:w-12">
                    <User className="h-5 w-5 lg:h-6 lg:w-6" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-extrabold text-white lg:text-lg">
                      Жеке ойнау
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400 lg:text-sm">
                      Өз қарқыныңызбен жаттығу
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 text-sky-400 transition-transform duration-150 group-hover:translate-x-1" />
              </motion.button>

              <motion.button
                type="button"
                onClick={() => openCreateWithTopic('all')}
                whileHover={{ y: -2 }}
                whileTap={{ y: 2 }}
                className="group flex items-center justify-between gap-4 rounded-2xl border border-white/10 border-b-4 border-b-[#FF5E1A] bg-[#161922] p-4 text-left transition-colors duration-150 hover:bg-[#1E2330] sm:p-5 lg:p-6"
              >
                <div className="flex items-center gap-3.5 lg:gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-b-2 border-[#B83800] bg-[#FF5E1A]/20 text-[#FF7A40] lg:h-12 lg:w-12">
                    <PlusCircle className="h-5 w-5 lg:h-6 lg:w-6" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-extrabold text-white lg:text-lg">
                      Бөлме құру
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400 lg:text-sm">
                      Тақырып, таймер және достар
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 text-[#FF5E1A] transition-transform duration-150 group-hover:translate-x-1" />
              </motion.button>
            </div>

            {/* Clickable 5 Streamlit Topic Arcade Tiles */}
            <section className="ignis-card rounded-2xl p-4 sm:p-5 lg:p-6">
              <div className="mb-3.5 flex items-center justify-between">
                <h2 className="text-xs font-extrabold tracking-wider text-slate-400 lg:text-[13px]">
                  ТАҚЫРЫП БОЙЫНША ОЙНАУ
                </h2>
                <span className="text-[11px] font-medium text-slate-500 lg:text-xs">
                  Бөлме немесе жеке режим
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:gap-3 xl:grid-cols-3">
                {TOPICS.filter((t) => t.id !== 'all').map((topic) => {
                  const Icon = TOPIC_ICONS[topic.id as Exclude<TopicKey, 'all'>];
                  return (
                    <motion.button
                      key={topic.id}
                      type="button"
                      onClick={() => openCreateWithTopic(topic.id)}
                      whileHover={{ y: -2 }}
                      whileTap={{ y: 2 }}
                      className="group flex items-center gap-3 rounded-xl border border-white/10 border-b-4 border-b-white/15 bg-[#0D0F14] px-3.5 py-3 text-left transition-colors duration-150 hover:bg-[#1E2330] lg:px-4 lg:py-3.5"
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg lg:h-9 lg:w-9 ${topic.bgTint}`}
                      >
                        <Icon className="h-4 w-4 lg:h-5 lg:w-5" />
                      </span>
                      <span className="text-xs font-bold leading-snug text-slate-200 group-hover:text-white lg:text-sm">
                        {topic.label}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </section>

            {/* Бөлмеге кіру: 6 Arcade PIN Cells + Compact Open Rooms */}
            <section className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-4 sm:p-5 lg:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border-b-2 border-[#C48A00] bg-[#FFB800]/15 text-[#FFB800] lg:h-11 lg:w-11">
                    <Gamepad2 className="h-5 w-5 lg:h-6 lg:w-6" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-extrabold text-white lg:text-lg">
                      Бөлмеге кіру
                    </h2>
                    <p className="text-xs text-slate-400">
                      6 санды PIN-кодты енгізіңіз
                    </p>
                  </div>
                </div>
              </div>

              {/* 6 square PIN cells + tactile Кіру button */}
              <form
                onSubmit={handlePinFormSubmit}
                className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:gap-4"
              >
                <div
                  className="grid grid-cols-6 gap-1.5 sm:flex sm:items-center sm:gap-2 lg:gap-2.5"
                  aria-label="6 санды PIN-код"
                >
                  {pinDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        pinRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={digit}
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                      onPaste={handlePinPaste}
                      aria-label={`PIN сан ${idx + 1}`}
                      placeholder="•"
                      className={`h-12 w-full rounded-xl border-2 border-b-4 bg-[#0D0F14] text-center font-mono text-xl font-extrabold text-white placeholder-slate-600 outline-none transition-colors duration-150 sm:h-13 sm:w-12 lg:h-14 lg:w-14 lg:text-2xl ${
                        digit
                          ? 'border-[#FFB800] border-b-[#C48A00]'
                          : 'border-white/15 border-b-white/25 focus:border-[#FF5E1A] focus:border-b-[#B83800]'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={fullPin.length !== 6 || joiningPin !== null}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-b-4 border-[#00A854] bg-[#00E676] px-6 font-display text-sm font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-1 active:border-b-0 disabled:cursor-not-allowed disabled:opacity-45 sm:h-13 sm:w-auto lg:h-14 lg:px-8 lg:text-base"
                >
                  <span>{joiningPin === fullPin ? 'Кіруде...' : 'Кіру'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              {/* Compact Public Rooms Strip */}
              <div className="mt-4 border-t border-white/10 pt-3">
                {loadingRooms && publicRooms.length === 0 ? (
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Ашық бөлмелер жүктелуде...</span>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-500" />
                  </div>
                ) : publicRooms.length === 0 ? (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-slate-400">
                      <span className="font-bold tracking-wider text-slate-300">
                        АШЫҚ БӨЛМЕЛЕР (0)
                      </span>
                      <span className="text-slate-600">•</span>
                      <span>Қазір ашық бөлме жоқ</span>
                    </div>
                    <button
                      type="button"
                      onClick={loadPublicRooms}
                      disabled={loadingRooms}
                      className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0D0F14] px-2.5 py-1 text-[11px] font-bold text-slate-300 transition hover:border-white/25 hover:text-white"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${loadingRooms ? 'animate-spin' : ''}`}
                      />
                      Жаңарту
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold tracking-wider text-slate-400">
                        АШЫҚ БӨЛМЕЛЕР ({publicRooms.length})
                      </span>
                      <button
                        type="button"
                        onClick={loadPublicRooms}
                        disabled={loadingRooms}
                        className="flex items-center gap-1 text-[11px] font-bold text-slate-400 transition hover:text-white"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${loadingRooms ? 'animate-spin' : ''}`}
                        />
                        Жаңарту
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {publicRooms.map((room) => (
                        <div
                          key={room.pin}
                          className="flex items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-[#0D0F14] px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-extrabold text-[#FFB800]">
                                #{room.pin}
                              </span>
                              {room.gameMode === 'blitz_survival' ? (
                                <span className="rounded-md border border-[#FF5E1A]/40 bg-[#FF5E1A]/15 px-1.5 py-0.5 text-[10px] font-extrabold text-[#FF8047]">
                                  Блиц 🔥
                                </span>
                              ) : (
                                <span className="rounded-md border border-sky-400/35 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-sky-300">
                                  Классика
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-300">
                                <Users className="h-3 w-3 text-[#FF5E1A]" />
                                {room.playerCount}/{room.maxPlayers}
                              </span>
                              {room.gameMode !== 'blitz_survival' && (
                                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
                                  <Clock className="h-3 w-3" />
                                  {room.questionTimeSec}с
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[11px] font-medium text-slate-300">
                              {getTopicLabel(room.topic)}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={joiningPin === room.pin}
                            onClick={() => handleJoinByPin(room.pin)}
                            className="shrink-0 rounded-lg border-b-2 border-[#00A854] bg-[#00E676] px-3 py-1.5 text-xs font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-0.5 disabled:opacity-50"
                          >
                            {joiningPin === room.pin ? '...' : 'Қосылу'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN (4 cols): Compact Friends Sidebar */}
          <div className="md:col-span-4">
            <FriendsPanel />
          </div>
        </div>
      </main>

      <CreateRoomModal
        open={createOpen}
        initialTopic={modalTopic}
        onClose={() => setCreateOpen(false)}
      />
    </div>
  );
}
