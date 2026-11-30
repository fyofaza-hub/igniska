'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Flame,
  Gamepad2,
  Info,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { getTopicLabel } from '@/lib/topics';

export function GlobalOverlays() {
  const router = useRouter();
  const {
    user,
    isConnected,
    hasConnectedOnce,
    incomingInvites,
    dismissInvite,
    joinRoom,
    toasts,
    dismissToast,
    pushToast,
  } = useApp();
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const handleAcceptInvite = async (inviteId: string, pin: string) => {
    setJoiningId(inviteId);
    const ack = await joinRoom(pin);
    setJoiningId(null);

    if (ack.ok) {
      dismissInvite(inviteId);
      router.push(`/room/${ack.data.pin}`);
    } else {
      pushToast('error', ack.error.message || 'Бөлмеге кіре алмадық.');
      dismissInvite(inviteId);
    }
  };

  return (
    <>
      {/* Non-blocking Reconnect Banner */}
      <AnimatePresence>
        {user && hasConnectedOnce && !isConnected && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-4"
          >
            <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-[#FFB800]/50 border-b-4 border-b-[#C48A00] bg-[#1D1708]/95 px-4 py-2 text-xs font-extrabold text-[#FFB800] shadow-2xl backdrop-blur-md sm:text-sm">
              <WifiOff className="h-4 w-4 animate-pulse" />
              <span>Байланыс үзілді, қайта қосылуда...</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-end gap-2.5 px-4 sm:right-5 sm:left-auto sm:max-w-sm">
      {/* Friend room invitations */}
      <AnimatePresence>
        {incomingInvites.map((invite) => (
          <motion.div
            key={invite.id}
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="pointer-events-auto w-full rounded-2xl border border-[#FF5E1A]/45 border-b-4 border-b-[#B83800] bg-[#161922] p-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
                  style={{ backgroundColor: invite.from.avatarColor }}
                >
                  {invite.from.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[#FFB800]">
                    <Flame className="h-3.5 w-3.5 fill-[#FF5E1A] text-[#FF5E1A]" />
                    ОЙЫНҒА ШАҚЫРУ
                  </div>
                  <p className="truncate text-sm font-bold text-white">
                    {invite.from.name}
                    <span className="font-mono text-xs text-slate-400">
                      #{invite.from.tag}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissInvite(invite.id)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Жабу"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl border border-white/10 bg-[#0D0F14] px-3 py-2 text-xs text-slate-300">
              <span className="truncate pr-2">
                Тақырып:{' '}
                <strong className="text-[#FFB800]">
                  {getTopicLabel(invite.topic)}
                </strong>
              </span>
              <span className="shrink-0 font-mono font-bold text-[#FF5E1A]">
                PIN {invite.pin}
              </span>
            </div>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={joiningId === invite.id}
                onClick={() => handleAcceptInvite(invite.id, invite.pin)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border-b-4 border-[#00A854] bg-[#00E676] px-3.5 py-2 text-sm font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-0.5 disabled:opacity-60"
              >
                <Gamepad2 className="h-4 w-4" />
                {joiningId === invite.id ? 'Қосылуда...' : 'Қосылу'}
              </button>
              <button
                type="button"
                onClick={() => dismissInvite(invite.id)}
                className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                Кейін
              </button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {/* General status toasts */}
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            className={`pointer-events-auto flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm shadow-xl ${
              toast.type === 'error'
                ? 'border-rose-500/45 bg-[#241318] text-rose-100'
                : toast.type === 'success'
                  ? 'border-[#00E676]/45 bg-[#0F241A] text-emerald-100'
                  : 'border-[#FFB800]/40 bg-[#161922] text-slate-100'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            ) : toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00E676]" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-[#FFB800]" />
            )}
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="rounded-md p-1 opacity-70 transition hover:bg-white/10 hover:opacity-100"
              aria-label="Жабу"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
    </>
  );
}
