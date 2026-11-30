'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Flame } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { ApiError } from '@/lib/api';

export function AuthScreen() {
  const { loginAsGuest } = useApp();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 20) {
      setError('Есім 2–20 таңба болуы керек.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await loginAsGuest(trimmed);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Кіру мүмкін болмады. Қайта көріңіз.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md"
      >
        {/* Ignis brand */}
        <div className="mb-7 text-center">
          <motion.div
            initial={{ scale: 0.85, rotate: -6 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 280, damping: 18 }}
            className="mx-auto mb-3.5 flex h-16 w-16 items-center justify-center rounded-2xl border-b-4 border-[#B83800] bg-[#FF5E1A] shadow-[0_0_28px_rgba(255,94,26,0.35)]"
          >
            <Flame className="h-9 w-9 fill-[#FFB800] text-white" />
          </motion.div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-white">
            Ignis
          </h1>
          <p className="mt-1 text-sm font-medium text-slate-400">
            Streamlit викторина аренасы
          </p>
        </div>

        {/* Auth matte card */}
        <div className="ignis-card rounded-2xl border-b-4 border-b-white/15 p-6 sm:p-7">
          <h2 className="mb-5 font-display text-xl font-bold text-white">
            Есіміңізді енгізіңіз
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="player-name"
                className="mb-2 block text-xs font-bold tracking-wider text-slate-400"
              >
                ОЙЫНШЫ ЕСІМІ
              </label>
              <input
                id="player-name"
                type="text"
                autoFocus
                autoComplete="nickname"
                maxLength={20}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Мысалы: Алихан"
                className="w-full rounded-xl border-2 border-white/12 bg-[#0D0F14] px-4 py-3 text-base font-semibold text-white placeholder-slate-500 outline-none transition focus:border-[#FF5E1A]"
              />
              <p className="mt-1.5 text-xs text-slate-400">
                2–20 таңба. Жүйе бірегей #тег береді.
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || name.trim().length < 2}
              className="flex w-full items-center justify-center gap-2 rounded-xl border-b-4 border-[#00A854] bg-[#00E676] px-6 py-3.5 font-display text-base font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-1 active:border-b-0 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>{submitting ? 'Кіруде...' : 'Кіру'}</span>
              <ArrowRight className="h-5 w-5" />
            </button>
          </form>
        </div>
      </motion.div>
    </main>
  );
}
