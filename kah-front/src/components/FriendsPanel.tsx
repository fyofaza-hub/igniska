'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { api, ApiError } from '@/lib/api';
import type { FriendsResponse, Presence, Profile } from '@/types/api';

function getPresenceMeta(status: Presence): {
  label: string;
  dotClass: string;
  badgeClass: string;
  order: number;
} {
  switch (status) {
    case 'online':
      return {
        label: 'Желіде',
        dotClass: 'bg-[#00E676]',
        badgeClass: 'text-[#00E676] bg-[#00E676]/12 border-[#00E676]/30',
        order: 0,
      };
    case 'in_game':
      return {
        label: 'Ойында',
        dotClass: 'bg-[#FFB800]',
        badgeClass: 'text-[#FFB800] bg-[#FFB800]/12 border-[#FFB800]/30',
        order: 1,
      };
    default:
      return {
        label: 'Оффлайн',
        dotClass: 'bg-slate-500',
        badgeClass: 'text-slate-400 bg-white/[0.04] border-white/10',
        order: 2,
      };
  }
}

export function FriendsPanel() {
  const { sessionToken, presenceMap, pushToast } = useApp();

  const [friendsData, setFriendsData] = useState<FriendsResponse>({
    friends: [],
    incoming: [],
    outgoing: [],
  });
  const [loadingFriends, setLoadingFriends] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Profile[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});

  const loadFriends = useCallback(async () => {
    if (!sessionToken) return;
    setLoadingFriends(true);
    try {
      const data = await api.getFriends(sessionToken);
      setFriendsData(data);
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast('error', err.message);
      }
    } finally {
      setLoadingFriends(false);
    }
  }, [sessionToken, pushToast]);

  useEffect(() => {
    loadFriends();
  }, [loadFriends]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults(null);
      return;
    }

    setSearching(true);
    try {
      const results = await api.searchUsers(sessionToken, trimmed);
      setSearchResults(results);
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast('error', err.message);
      } else {
        pushToast('error', 'Іздеу сәтсіз аяқталды.');
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async (target: Profile) => {
    if (!sessionToken) return;
    setBusyIds((prev) => ({ ...prev, [target.id]: true }));
    try {
      const friendship = await api.sendFriendRequest(sessionToken, target.id);
      if (friendship.status === 'accepted') {
        pushToast('success', `${target.name}#${target.tag} достарыңызға қосылды!`);
      } else {
        pushToast('success', `${target.name}#${target.tag} ойыншысына өтінім жіберілді.`);
      }
      await loadFriends();
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast('error', err.message);
      }
    } finally {
      setBusyIds((prev) => ({ ...prev, [target.id]: false }));
    }
  };

  const handleAcceptRequest = async (friendshipId: string, requester: Profile) => {
    if (!sessionToken) return;
    setBusyIds((prev) => ({ ...prev, [friendshipId]: true }));
    try {
      await api.acceptFriendRequest(sessionToken, friendshipId);
      pushToast('success', `${requester.name}#${requester.tag} достар тізіміне қосылды!`);
      await loadFriends();
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast('error', err.message);
      }
    } finally {
      setBusyIds((prev) => ({ ...prev, [friendshipId]: false }));
    }
  };

  const friendIds = useMemo(
    () => new Set(friendsData.friends.map((f) => f.id)),
    [friendsData.friends]
  );
  const outgoingIds = useMemo(
    () => new Set(friendsData.outgoing.map((o) => o.addresseeId)),
    [friendsData.outgoing]
  );
  const incomingByRequesterId = useMemo(() => {
    const map = new Map<string, string>();
    for (const req of friendsData.incoming) {
      map.set(req.requesterId, req.id);
    }
    return map;
  }, [friendsData.incoming]);

  const sortedFriends = useMemo(() => {
    return [...friendsData.friends].sort((a, b) => {
      const pa = getPresenceMeta(presenceMap[a.id] ?? 'offline').order;
      const pb = getPresenceMeta(presenceMap[b.id] ?? 'offline').order;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name, 'kk');
    });
  }, [friendsData.friends, presenceMap]);

  const onlineCount = useMemo(
    () =>
      friendsData.friends.filter((f) => {
        const st = presenceMap[f.id] ?? 'offline';
        return st === 'online' || st === 'in_game';
      }).length,
    [friendsData.friends, presenceMap]
  );

  return (
    <aside className="ignis-card flex flex-col rounded-2xl border-b-4 border-b-white/15 p-4 sm:p-5 lg:p-6">
      {/* Compact Header */}
      <div className="mb-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5 lg:gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border-b-2 border-[#C48A00] bg-[#FFB800]/15 text-[#FFB800] lg:h-10 lg:w-10">
            <Users className="h-4 w-4 lg:h-5 lg:w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-extrabold text-white lg:text-lg">
              Достар
            </h2>
            <p className="text-[11px] text-slate-400 lg:text-xs">
              Желіде:{' '}
              <span className="font-bold text-[#00E676]">{onlineCount}</span> /{' '}
              {friendsData.friends.length}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadFriends}
          disabled={loadingFriends}
          title="Жаңарту"
          className="rounded-lg border border-white/10 bg-[#0D0F14] p-2 text-slate-300 transition hover:border-white/25 hover:text-white disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 lg:h-4 lg:w-4 ${loadingFriends ? 'animate-spin' : ''}`}
          />
        </button>
      </div>

      {/* Tactile Search Form */}
      <form onSubmit={handleSearch} className="mb-4 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!e.target.value.trim()) setSearchResults(null);
            }}
            placeholder="Алихан#4821"
            className="w-full rounded-xl border border-white/12 bg-[#0D0F14] py-2 pr-7 pl-9 text-xs font-medium text-white placeholder-slate-500 outline-none transition focus:border-[#FF5E1A] lg:py-2.5 lg:text-sm"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchResults(null);
              }}
              aria-label="Тазалау"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={searching || !searchQuery.trim()}
          className="shrink-0 rounded-xl border-b-4 border-[#B83800] bg-[#FF5E1A] px-3.5 py-2 text-xs font-extrabold text-white transition hover:brightness-105 active:translate-y-0.5 active:border-b-0 disabled:opacity-45 lg:px-4 lg:py-2.5 lg:text-sm"
        >
          {searching ? '...' : 'Іздеу'}
        </button>
      </form>

      {/* Search Results */}
      {searchResults !== null && (
        <div className="mb-3 rounded-xl border border-[#FFB800]/30 bg-[#0D0F14] p-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider text-[#FFB800]">
              ТАБЫЛДЫ ({searchResults.length})
            </span>
            <button
              type="button"
              onClick={() => setSearchResults(null)}
              className="text-[11px] font-medium text-slate-400 hover:text-white"
            >
              Жабу
            </button>
          </div>

          {searchResults.length === 0 ? (
            <p className="py-1.5 text-center text-xs text-slate-400">
              Ойыншы табылмады.
            </p>
          ) : (
            <ul className="max-h-44 space-y-1.5 overflow-y-auto">
              {searchResults.map((profile) => {
                const isFriend = friendIds.has(profile.id);
                const isOutgoing = outgoingIds.has(profile.id);
                const incomingId = incomingByRequesterId.get(profile.id);

                return (
                  <li
                    key={profile.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#161922] px-2.5 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <div
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                        style={{ backgroundColor: profile.avatarColor }}
                      >
                        {profile.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0 leading-tight">
                        <p className="truncate text-xs font-bold text-white">
                          {profile.name}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400">
                          #{profile.tag}
                        </p>
                      </div>
                    </div>

                    {isFriend ? (
                      <span className="flex items-center gap-1 rounded-lg bg-[#00E676]/12 px-2 py-1 text-[11px] font-bold text-[#00E676]">
                        <UserCheck className="h-3 w-3" />
                        Досыңыз
                      </span>
                    ) : incomingId ? (
                      <button
                        type="button"
                        disabled={busyIds[incomingId]}
                        onClick={() => handleAcceptRequest(incomingId, profile)}
                        className="flex items-center gap-1 rounded-lg border-b-4 border-[#00A854] bg-[#00E676] px-2.5 py-1 text-[11px] font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-0.5 disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" />
                        Қабылдау
                      </button>
                    ) : isOutgoing ? (
                      <span className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0D0F14] px-2 py-1 text-[11px] font-semibold text-slate-400">
                        <Clock className="h-3 w-3" />
                        Жіберілді
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyIds[profile.id]}
                        onClick={() => handleSendRequest(profile)}
                        className="flex items-center gap-1 rounded-lg border-b-4 border-[#00A854] bg-[#00E676] px-2.5 py-1 text-[11px] font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-0.5 disabled:opacity-50"
                      >
                        <UserPlus className="h-3 w-3" />
                        Достық жіберу
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Incoming Friend Requests */}
      {friendsData.incoming.length > 0 && (
        <div className="mb-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider text-[#FFB800]">
              КІРІС ӨТІНІМДЕР
            </span>
            <span className="rounded-md bg-[#FFB800]/20 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#FFB800]">
              {friendsData.incoming.length}
            </span>
          </div>
          <ul className="space-y-1.5">
            {friendsData.incoming.map((req) => (
              <li
                key={req.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#FFB800]/30 bg-[#FFB800]/10 px-2.5 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <div
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                    style={{ backgroundColor: req.requester.avatarColor }}
                  >
                    {req.requester.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 leading-tight">
                    <p className="truncate text-xs font-bold text-white">
                      {req.requester.name}
                    </p>
                    <p className="font-mono text-[10px] text-[#FFB800]">
                      #{req.requester.tag}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyIds[req.id]}
                  onClick={() => handleAcceptRequest(req.id, req.requester)}
                  className="flex items-center gap-1 rounded-lg border-b-4 border-[#00A854] bg-[#00E676] px-2.5 py-1 text-[11px] font-extrabold text-[#061A0E] transition hover:brightness-105 active:translate-y-0.5 disabled:opacity-50"
                >
                  <Check className="h-3 w-3" />
                  Қабылдау
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Friends List */}
      <div>
        <h3 className="mb-2 text-[11px] font-bold tracking-wider text-slate-400">
          ДОСТАР ТІЗІМІ
        </h3>

        {loadingFriends && friendsData.friends.length === 0 ? (
          <div className="space-y-1.5">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="h-11 animate-pulse rounded-xl bg-[#0D0F14]"
              />
            ))}
          </div>
        ) : sortedFriends.length === 0 ? (
          <div className="rounded-xl border border-white/8 bg-[#0D0F14] px-3 py-3 text-center">
            <p className="text-xs font-semibold text-slate-300">
              Әзірге достар жоқ
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Есімі не #тегі арқылы табыңыз
            </p>
          </div>
        ) : (
          <ul className="max-h-72 space-y-1.5 overflow-y-auto">
            {sortedFriends.map((friend) => {
              const status = presenceMap[friend.id] ?? 'offline';
              const meta = getPresenceMeta(status);

              return (
                <li
                  key={friend.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0D0F14] px-2.5 py-2 transition hover:border-white/15"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="relative shrink-0">
                      <div
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                        style={{ backgroundColor: friend.avatarColor }}
                      >
                        {friend.name.slice(0, 1).toUpperCase()}
                      </div>
                      <span
                        className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0D0F14] ${meta.dotClass}`}
                      />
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

                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                  >
                    {meta.label}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
