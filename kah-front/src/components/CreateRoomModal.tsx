'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Flame, Globe, Lock, Swords, User, Users, X, Zap } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { soundEngine } from '@/lib/sound';
import { TOPICS, type TopicKey } from '@/lib/topics';
import type { GameMode } from '@/types/api';
import { QuestionTimerSelector } from './QuestionTimerSelector';

interface CreateRoomModalProps {
  open: boolean;
  initialTopic?: TopicKey;
  initialMode?: GameMode;
  onClose: () => void;
}

export function CreateRoomModal({
  open,
  initialTopic = 'all',
  initialMode = 'classic',
  onClose,
}: CreateRoomModalProps) {
  const router = useRouter();
  const { createRoom, pushToast } = useApp();

  const [gameMode, setGameMode] = useState<GameMode>(initialMode);
  const [topic, setTopic] = useState<TopicKey>(initialTopic);
  const [isPublic, setIsPublic] = useState(true);
  const [questionTimeSec, setQuestionTimeSec] = useState(20);
  const [maxPlayers, setMaxPlayers] = useState(12);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setGameMode(initialMode);
      setTopic(initialTopic);
      setError(null);
    }
  }, [open, initialTopic, initialMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.playClick();
    setError(null);
    setSubmitting(true);

    const ack = await createRoom({
      gameMode,
      isPublic,
      topic,
      questionTimeSec,
      maxPlayers,
    });

    setSubmitting(false);

    if (ack.ok) {
      pushToast('success', `Бөлме құрылды! PIN: ${ack.data.pin}`);
      onClose();
      router.push(`/room/${ack.data.pin}`);
    } else {
      setError(ack.error.message || 'Бөлме құрылмады. Қайта көріңіз.');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: 'spring', stiffness: 340, damping: 28 }}
            className="ignis-card relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border-b-4 border-b-white/15 p-5 sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border-b-2 border-[#B83800] bg-[#FF5E1A] text-white">
                  <Flame className="h-5 w-5 fill-[#FFB800]" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-extrabold text-white">
                    Бөлме құру
                  </h2>
                  <p className="text-xs text-slate-400">
                    Ойын баптауларын таңдаңыз
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Жабу"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Game Format Switcher */}
              <div>
                <label className="mb-2 block text-xs font-bold tracking-wider text-slate-400">
                  ОЙЫН ФОРМАТЫ
                </label>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    data-testid="mode-classic"
                    onClick={() => {
                      soundEngine.playClick();
                      setGameMode('classic');
                    }}
                    className={`flex flex-col gap-1.5 rounded-xl border border-b-4 p-3.5 text-left transition-colors duration-150 active:translate-y-0.5 ${
                      gameMode === 'classic'
                        ? 'border-sky-400 border-b-sky-600 bg-sky-500/15 text-white'
                        : 'border-white/10 border-b-white/15 bg-[#0D0F14] text-slate-300 hover:bg-[#1E2330]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Swords className="h-4 w-4 shrink-0 text-sky-400" />
                      <span className="font-display text-sm font-extrabold">
                        Классикалық арена
                      </span>
                    </div>
                    <p className="text-[11px] leading-snug text-slate-400">
                      Кезең-кезеңімен • Барлығы бір уақытта жауап береді
                    </p>
                  </button>

                  <button
                    type="button"
                    data-testid="mode-blitz"
                    onClick={() => {
                      soundEngine.playClick();
                      setGameMode('blitz_survival');
                    }}
                    className={`flex flex-col gap-1.5 rounded-xl border border-b-4 p-3.5 text-left transition-colors duration-150 active:translate-y-0.5 ${
                      gameMode === 'blitz_survival'
                        ? 'border-[#FF5E1A] border-b-[#B83800] bg-[#FF5E1A]/15 text-white'
                        : 'border-white/10 border-b-white/15 bg-[#0D0F14] text-slate-300 hover:bg-[#1E2330]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Zap className="h-4 w-4 shrink-0 fill-[#FFB800] text-[#FFB800]" />
                      <span className="font-display text-sm font-extrabold">
                        Блиц-арена 🔥
                      </span>
                    </div>
                    <p className="text-[11px] leading-snug text-slate-400">
                      60 сек ортақ таймер • Дұрыс жауап +5с • Қате -10с
                    </p>
                  </button>
                </div>
              </div>

              {/* Topic selector */}
              <div>
                <label className="mb-2 block text-xs font-bold tracking-wider text-slate-400">
                  ТАҚЫРЫПТЫ ТАҢДАҢЫЗ
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {TOPICS.map((item) => {
                    const selected = topic === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTopic(item.id)}
                        className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${
                          selected
                            ? 'border-[#FFB800] bg-[#FFB800]/15 text-white'
                            : 'border-white/10 bg-[#0D0F14] text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="leading-snug">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Room visibility */}
              <div>
                <label className="mb-2 block text-xs font-bold tracking-wider text-slate-400">
                  БӨЛМЕ ТҮРІ
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsPublic(true)}
                    className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                      isPublic
                        ? 'border-[#00E676] bg-[#00E676]/12 text-white'
                        : 'border-white/10 bg-[#0D0F14] text-slate-400 hover:border-white/20'
                    }`}
                  >
                    <Globe className="h-4 w-4 shrink-0 text-[#00E676]" />
                    <div>
                      <div className="text-xs font-bold">Ашық бөлме</div>
                      <div className="text-[11px] opacity-75">
                        Лоббиде көрінеді
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsPublic(false)}
                    className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                      !isPublic
                        ? 'border-[#FF5E1A] bg-[#FF5E1A]/12 text-white'
                        : 'border-white/10 bg-[#0D0F14] text-slate-400 hover:border-white/20'
                    }`}
                  >
                    <Lock className="h-4 w-4 shrink-0 text-[#FF5E1A]" />
                    <div>
                      <div className="text-xs font-bold">Жабық бөлме</div>
                      <div className="text-[11px] opacity-75">
                        Тек PIN немесе шақырумен
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Question time (classic only) */}
              {gameMode === 'classic' ? (
                <QuestionTimerSelector
                  value={questionTimeSec}
                  onChange={setQuestionTimeSec}
                  label="СҰРАҚҚА БЕРІЛЕТІН УАҚЫТ"
                />
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#FF5E1A]/35 bg-[#FF5E1A]/10 px-3.5 py-2.5 text-xs">
                  <span className="font-bold text-[#FFB800]">
                    Блиц таймер ережесі:
                  </span>
                  <span className="font-mono font-extrabold text-white">
                    60с банк • +5с / -10с
                  </span>
                </div>
              )}

              {/* Max players */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-400">
                    <Users className="h-3.5 w-3.5 text-[#FF5E1A]" />
                    ЕҢ КӨП ОЙЫНШЫ
                  </label>
                  <span className="font-mono text-sm font-bold text-white">
                    {maxPlayers} ойыншы
                  </span>
                </div>
                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {[12, 30, 50, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      data-testid={`max-players-${preset}`}
                      onClick={() => {
                        soundEngine.playClick();
                        setMaxPlayers(preset);
                      }}
                      className={`rounded-lg border border-b-2 px-2.5 py-1 font-mono text-xs font-extrabold transition-colors duration-150 ${
                        maxPlayers === preset
                          ? 'border-[#FF5E1A] border-b-[#B83800] bg-[#FF5E1A] text-white'
                          : 'border-white/10 border-b-white/15 bg-[#0D0F14] text-slate-300 hover:bg-[#1E2330]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={2}
                  max={100}
                  step={1}
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-[#FFB800]"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-sm text-rose-200">
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    router.push(`/solo?topic=${topic}`);
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-white/12 border-b-4 border-b-white/20 bg-[#0D0F14] px-3.5 py-2.5 text-xs font-bold text-slate-200 transition hover:border-sky-400/50 active:translate-y-0.5"
                >
                  <User className="h-3.5 w-3.5 text-sky-400" />
                  Жеке ойнау
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 rounded-xl border-b-4 border-[#B83800] bg-[#FF5E1A] px-5 py-2.5 font-display text-sm font-extrabold text-white transition hover:brightness-105 active:translate-y-1 active:border-b-0 disabled:opacity-55"
                >
                  {submitting ? 'Құрылуда...' : 'Бөлме құру'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
