'use client';

import React from 'react';
import { Flame } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { AuthScreen } from '@/components/AuthScreen';
import { Lobby } from '@/components/Lobby';

export default function HomePage() {
  const { user, isAuthLoading } = useApp();

  if (isAuthLoading) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4">
        <div className="flex h-14 w-14 animate-pulse items-center justify-center rounded-2xl border-b-4 border-[#B83800] bg-[#FF5E1A]">
          <Flame className="h-7 w-7 fill-[#FFB800] text-white" />
        </div>
        <p className="text-sm font-semibold text-slate-300">
          Сессия тексерілуде...
        </p>
      </main>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return <Lobby />;
}
