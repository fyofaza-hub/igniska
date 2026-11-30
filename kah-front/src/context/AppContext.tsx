'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { api, ApiError } from '@/lib/api';
import {
  disconnectSingletonSocket,
  getActiveSocket,
  getOrCreateSocket,
  type AppSocket,
} from '@/lib/socket';
import type {
  Ack,
  ActionError,
  BlitzNext,
  BlitzOver,
  BlitzPersonal,
  BlitzPlayer,
  CreateRoomRequest,
  FriendInviteEvent,
  Player,
  Presence,
  PresenceEvent,
  Profile,
  QuestionEvent,
  ResultEvent,
  RoomState,
  SessionSnapshot,
} from '@/types/api';

const SESSION_TOKEN_KEY = 'ignis_session_token';

export interface AppToast {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface IncomingInvite extends FriendInviteEvent {
  id: string;
}

export interface GameOverData {
  roomState: RoomState;
  ranking: Player[];
  serverNow: number;
}

export interface BlitzFeedback {
  id: number;
  isCorrect: boolean;
  correctIndex: number;
  timeDeltaMs: number;
}

interface AppContextValue {
  user: Profile | null;
  sessionToken: string | null;
  isAuthLoading: boolean;
  isConnected: boolean;
  hasConnectedOnce: boolean;
  sessionReadyTick: number;
  socket: AppSocket | null;
  presenceMap: Record<string, Presence>;
  roomState: RoomState | null;
  currentQuestion: QuestionEvent | null;
  lastResult: ResultEvent | null;
  gameOverData: GameOverData | null;
  blitzState: BlitzPersonal | null;
  blitzPlayers: BlitzPlayer[];
  blitzTickAnchorMs: number;
  blitzLastFeedback: BlitzFeedback | null;
  blitzGameOver: BlitzOver | null;
  sessionSnapshot: SessionSnapshot | null;
  serverClockOffsetMs: number;
  hasAnsweredCurrent: boolean;
  selectedAnswerIndex: number | null;
  personalScore: number;
  personalStreak: number;
  lastRoundPoints: number;
  incomingInvites: IncomingInvite[];
  toasts: AppToast[];
  loginAsGuest: (name: string) => Promise<void>;
  logout: () => void;
  dismissInvite: (inviteId: string) => void;
  pushToast: (type: AppToast['type'], message: string) => void;
  dismissToast: (id: string) => void;
  createRoom: (payload: CreateRoomRequest) => Promise<Ack<RoomState>>;
  joinRoom: (pin: string) => Promise<Ack<RoomState>>;
  leaveRoom: () => Promise<Ack<null>>;
  inviteFriend: (friendId: string) => Promise<Ack<null>>;
  kickPlayer: (userId: string) => Promise<Ack<null>>;
  startGame: () => Promise<Ack<null>>;
  nextQuestion: () => Promise<Ack<null>>;
  submitAnswer: (
    questionIndex: number,
    selectedIndex: number
  ) => Promise<Ack<{ accepted: boolean }>>;
  blitzSubmitAnswer: (
    roomPin: string,
    questionIndex: number,
    selectedIndex: number
  ) => Promise<Ack<{ accepted: boolean }>>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const [hasConnectedOnce, setHasConnectedOnce] = useState(false);
  const [sessionReadyTick, setSessionReadyTick] = useState(0);
  const [socketInstance, setSocketInstance] = useState<AppSocket | null>(null);
  const [presenceMap, setPresenceMap] = useState<Record<string, Presence>>({});

  // Multiplayer room & round state
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<QuestionEvent | null>(
    null
  );
  const [lastResult, setLastResult] = useState<ResultEvent | null>(null);
  const [gameOverData, setGameOverData] = useState<GameOverData | null>(null);
  const [blitzState, setBlitzState] = useState<BlitzPersonal | null>(null);
  const [blitzPlayers, setBlitzPlayers] = useState<BlitzPlayer[]>([]);
  const [blitzTickAnchorMs, setBlitzTickAnchorMs] = useState<number>(Date.now());
  const [blitzLastFeedback, setBlitzLastFeedback] =
    useState<BlitzFeedback | null>(null);
  const [blitzGameOver, setBlitzGameOver] = useState<BlitzOver | null>(null);
  const [sessionSnapshot, setSessionSnapshot] =
    useState<SessionSnapshot | null>(null);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [hasAnsweredCurrent, setHasAnsweredCurrent] = useState(false);
  const [selectedAnswerIndex, setSelectedAnswerIndex] = useState<number | null>(
    null
  );
  const [personalScore, setPersonalScore] = useState(0);
  const [personalStreak, setPersonalStreak] = useState(0);
  const [lastRoundPoints, setLastRoundPoints] = useState(0);

  const [incomingInvites, setIncomingInvites] = useState<IncomingInvite[]>([]);
  const [toasts, setToasts] = useState<AppToast[]>([]);
  const userIdRef = React.useRef<string | null>(null);
  userIdRef.current = user?.id ?? null;
  const lastElimToastAtRef = React.useRef<number>(0);

  const clearRoomMemory = useCallback(() => {
    setRoomState(null);
    setCurrentQuestion(null);
    setLastResult(null);
    setGameOverData(null);
    setBlitzState(null);
    setBlitzPlayers([]);
    setBlitzLastFeedback(null);
    setBlitzGameOver(null);
    setSessionSnapshot(null);
    setHasAnsweredCurrent(false);
    setSelectedAnswerIndex(null);
    setPersonalScore(0);
    setPersonalStreak(0);
    setLastRoundPoints(0);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: AppToast['type'], message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissInvite = useCallback((inviteId: string) => {
    setIncomingInvites((prev) => prev.filter((i) => i.id !== inviteId));
  }, []);

  const logout = useCallback(() => {
    disconnectSingletonSocket();
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
    }
    setUser(null);
    setSessionToken(null);
    setSocketInstance(null);
    setIsConnected(false);
    setHasConnectedOnce(false);
    setPresenceMap({});
    clearRoomMemory();
    setIncomingInvites([]);
  }, [clearRoomMemory]);

  // Auto-restore session on initial mount via GET /api/auth/me
  useEffect(() => {
    let cancelled = false;

    async function restoreSession() {
      if (typeof window === 'undefined') {
        setIsAuthLoading(false);
        return;
      }

      const savedToken = window.localStorage.getItem(SESSION_TOKEN_KEY);
      if (!savedToken) {
        if (!cancelled) setIsAuthLoading(false);
        return;
      }

      try {
        const profile = await api.getMe(savedToken);
        if (!cancelled) {
          setUser(profile);
          setSessionToken(savedToken);
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof ApiError && err.status === 401) {
            window.localStorage.removeItem(SESSION_TOKEN_KEY);
          }
          setUser(null);
          setSessionToken(null);
        }
      } finally {
        if (!cancelled) setIsAuthLoading(false);
      }
    }

    restoreSession();
    return () => {
      cancelled = true;
    };
  }, []);

  // Connect and bind listeners to the module-level singleton socket
  useEffect(() => {
    if (!sessionToken) {
      return;
    }

    const socket = getOrCreateSocket(sessionToken);
    setSocketInstance(socket);
    setIsConnected(socket.connected);
    if (socket.connected) {
      setHasConnectedOnce(true);
    }

    const onConnect = () => {
      setIsConnected(true);
      setHasConnectedOnce(true);
    };

    const onDisconnect = () => {
      setIsConnected(false);
    };

    const onConnectError = (err: Error) => {
      setIsConnected(false);
      if (err.message === 'UNAUTHORIZED') {
        logout();
        pushToast('error', 'Сессия аяқталды. Қайта кіріңіз.');
      }
    };

    const onSessionReady = (payload: {
      user: Profile;
      status: Presence;
      serverNow: number;
    }) => {
      setUser(payload.user);
      setServerClockOffsetMs(payload.serverNow - Date.now());
      setIsConnected(true);
      setHasConnectedOnce(true);
      setSessionReadyTick((t) => t + 1);
    };

    const onFriendsPresence = (events: PresenceEvent[]) => {
      setPresenceMap((prev) => {
        const next = { ...prev };
        for (const ev of events) {
          next[ev.userId] = ev.status;
        }
        return next;
      });
    };

    const onFriendStatus = (ev: PresenceEvent) => {
      setPresenceMap((prev) => ({
        ...prev,
        [ev.userId]: ev.status,
      }));
    };

    const onFriendInvite = (ev: FriendInviteEvent) => {
      const id = `${ev.pin}-${ev.from.id}-${ev.serverNow}`;
      setIncomingInvites((prev) => {
        const filtered = prev.filter(
          (item) => !(item.pin === ev.pin && item.from.id === ev.from.id)
        );
        return [...filtered, { ...ev, id }];
      });
    };

    const onRoomState = (state: RoomState) => {
      setRoomState(state);
      if (state.phase === 'waiting') {
        setCurrentQuestion(null);
        setLastResult(null);
        setGameOverData(null);
        setBlitzState(null);
        setBlitzPlayers([]);
        setBlitzLastFeedback(null);
        setBlitzGameOver(null);
      } else if (state.phase === 'game_over') {
        setGameOverData((prev) =>
          prev ? { ...prev, roomState: state } : prev
        );
      }
    };

    const onBlitzGameStarted = (payload: BlitzPersonal) => {
      setServerClockOffsetMs(payload.serverNow - Date.now());
      setBlitzState(payload);
      setBlitzPlayers(payload.players);
      setBlitzTickAnchorMs(Date.now());
      setBlitzLastFeedback(null);
      setBlitzGameOver(null);
      setRoomState((prev) =>
        prev
          ? { ...prev, phase: 'question', gameMode: 'blitz_survival' }
          : prev
      );
    };

    const onBlitzNextQuestion = (payload: BlitzNext) => {
      setServerClockOffsetMs(payload.serverNow - Date.now());
      setBlitzState(payload);
      setBlitzPlayers(payload.players);
      setBlitzTickAnchorMs(Date.now());
      setBlitzLastFeedback({
        id: Date.now() + Math.random(),
        isCorrect: payload.isCorrect,
        correctIndex: payload.correctIndex,
        timeDeltaMs: payload.timeDeltaMs,
      });
    };

    const onBlitzStateTick = (payload: {
      roomPin: string;
      players: BlitzPlayer[];
      serverNow: number;
    }) => {
      setServerClockOffsetMs(payload.serverNow - Date.now());
      setBlitzPlayers(payload.players);
      setBlitzTickAnchorMs(Date.now());
    };

    const onBlitzPlayerEliminated = (payload: {
      userId: string;
      name: string;
      score: number;
      answeredCount: number;
    }) => {
      setBlitzPlayers((prev) =>
        prev.map((p) =>
          p.userId === payload.userId
            ? {
                ...p,
                status: 'eliminated',
                remainingMs: 0,
                score: payload.score,
                answeredCount: payload.answeredCount,
              }
            : p
        )
      );
      const now = Date.now();
      if (
        userIdRef.current &&
        userIdRef.current !== payload.userId &&
        now - lastElimToastAtRef.current >= 1500
      ) {
        lastElimToastAtRef.current = now;
        pushToast('info', `${payload.name} жанып кетті 💀`);
      }
    };

    const onBlitzGameOver = (payload: BlitzOver) => {
      setServerClockOffsetMs(payload.serverNow - Date.now());
      setBlitzGameOver(payload);
      setBlitzPlayers(payload.ranking);
      setRoomState((prev) => (prev ? { ...prev, phase: 'game_over' } : prev));
    };

    const onQuestion = (ev: QuestionEvent) => {
      setServerClockOffsetMs(ev.serverNow - Date.now());
      setCurrentQuestion(ev);
      setLastResult(null);
      setGameOverData(null);
      setHasAnsweredCurrent(false);
      setSelectedAnswerIndex(null);
      setLastRoundPoints(0);
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              phase: 'question',
              questionIndex: ev.questionIndex,
              totalQuestions: ev.totalQuestions,
            }
          : prev
      );
    };

    const onQuestionResult = (ev: ResultEvent) => {
      setServerClockOffsetMs(ev.serverNow - Date.now());
      setLastResult(ev);
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              phase: 'question_result',
              questionIndex: ev.questionIndex,
              players: ev.ranking,
            }
          : prev
      );
      setUser((currentUser) => {
        if (currentUser) {
          const me = ev.ranking.find((p) => p.id === currentUser.id);
          if (me) {
            setPersonalScore((prevScore) => {
              setLastRoundPoints(Math.max(0, me.score - prevScore));
              return me.score;
            });
            setPersonalStreak(me.streak);
          }
        }
        return currentUser;
      });
    };

    const onGameOver = (ev: GameOverData) => {
      setServerClockOffsetMs(ev.serverNow - Date.now());
      setRoomState(ev.roomState);
      setGameOverData(ev);
      setCurrentQuestion(null);
    };

    const onSessionRestored = (snapshot: SessionSnapshot) => {
      setServerClockOffsetMs(snapshot.serverNow - Date.now());
      setSessionSnapshot(snapshot);
      setRoomState(snapshot.roomState);
      setCurrentQuestion(snapshot.currentQuestion);
      setLastResult(snapshot.result);
      setHasAnsweredCurrent(snapshot.hasAnsweredCurrent);
      setPersonalScore(snapshot.score);
      setPersonalStreak(snapshot.streak);

      if (snapshot.blitz) {
        setBlitzState(snapshot.blitz);
        setBlitzPlayers(snapshot.blitz.players);
        setBlitzTickAnchorMs(Date.now());
        if (snapshot.roomState.phase === 'game_over') {
          const aliveWinner = snapshot.blitz.players.find(
            (p) => p.status === 'alive'
          );
          setBlitzGameOver({
            roomPin: snapshot.roomState.pin,
            winnerId: aliveWinner?.userId ?? null,
            ranking: snapshot.blitz.players,
            serverNow: snapshot.serverNow,
          });
        } else {
          setBlitzGameOver(null);
        }
      } else {
        setBlitzState(null);
        setBlitzPlayers([]);
        setBlitzGameOver(null);
      }

      if (snapshot.roomState.phase === 'game_over' && !snapshot.blitz) {
        setGameOverData({
          roomState: snapshot.roomState,
          ranking: snapshot.players,
          serverNow: snapshot.serverNow,
        });
      } else {
        setGameOverData(null);
      }
    };

    const onRoomLeft = (payload: {
      pin: string;
      reason: 'left' | 'kicked' | 'reconnect_timeout';
    }) => {
      clearRoomMemory();
      if (payload.reason === 'kicked') {
        pushToast('info', 'Сіз бөлмеден шығарылдыңыз.');
      } else if (payload.reason === 'reconnect_timeout') {
        pushToast('info', 'Қайта қосылу уақыты аяқталды.');
      }
    };

    const onRoomClosed = () => {
      clearRoomMemory();
      pushToast('info', 'Бөлме жабылды.');
    };

    const onResultsSaveError = (payload: {
      pin: string;
      code: 'SAVE_FAILED';
      message: string;
    }) => {
      pushToast('error', payload.message || 'Нәтиже сақталмады.');
    };

    const onActionError = (err: ActionError) => {
      pushToast('error', err.message || 'Әрекет орындалмады.');
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('session_ready', onSessionReady);
    socket.on('friends_presence', onFriendsPresence);
    socket.on('friend_status', onFriendStatus);
    socket.on('friend_invite', onFriendInvite);
    socket.on('room_state', onRoomState);
    socket.on('blitz_game_started', onBlitzGameStarted);
    socket.on('blitz_next_question', onBlitzNextQuestion);
    socket.on('blitz_state_tick', onBlitzStateTick);
    socket.on('blitz_player_eliminated', onBlitzPlayerEliminated);
    socket.on('blitz_game_over', onBlitzGameOver);
    socket.on('question', onQuestion);
    socket.on('question_result', onQuestionResult);
    socket.on('game_over', onGameOver);
    socket.on('session_restored', onSessionRestored);
    socket.on('room_left', onRoomLeft);
    socket.on('room_closed', onRoomClosed);
    socket.on('results_save_error', onResultsSaveError);
    socket.on('action_error', onActionError);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('session_ready', onSessionReady);
      socket.off('friends_presence', onFriendsPresence);
      socket.off('friend_status', onFriendStatus);
      socket.off('friend_invite', onFriendInvite);
      socket.off('room_state', onRoomState);
      socket.off('blitz_game_started', onBlitzGameStarted);
      socket.off('blitz_next_question', onBlitzNextQuestion);
      socket.off('blitz_state_tick', onBlitzStateTick);
      socket.off('blitz_player_eliminated', onBlitzPlayerEliminated);
      socket.off('blitz_game_over', onBlitzGameOver);
      socket.off('question', onQuestion);
      socket.off('question_result', onQuestionResult);
      socket.off('game_over', onGameOver);
      socket.off('session_restored', onSessionRestored);
      socket.off('room_left', onRoomLeft);
      socket.off('room_closed', onRoomClosed);
      socket.off('results_save_error', onResultsSaveError);
      socket.off('action_error', onActionError);
    };
  }, [sessionToken, logout, pushToast, clearRoomMemory]);

  const loginAsGuest = useCallback(async (name: string) => {
    const res = await api.createGuest(name.trim());
    const { sessionToken: token, ...profile } = res;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SESSION_TOKEN_KEY, token);
    }
    setUser(profile);
    setSessionToken(token);
  }, []);

  const createRoom = useCallback(
    (payload: CreateRoomRequest): Promise<Ack<RoomState>> => {
      return new Promise((resolve) => {
        const sock = getActiveSocket();
        if (!sock || !sock.connected) {
          resolve({
            ok: false,
            error: {
              code: 'DISCONNECTED',
              message: 'Сервермен байланыс жоқ. Қайта көріңіз.',
            },
          });
          return;
        }
        sock.emit('create_room', payload, (ack) => {
          if (ack.ok) {
            clearRoomMemory();
            setRoomState(ack.data);
          }
          resolve(ack);
        });
      });
    },
    [clearRoomMemory]
  );

  const joinRoom = useCallback(
    (pin: string): Promise<Ack<RoomState>> => {
      return new Promise((resolve) => {
        const sock = getActiveSocket();
        if (!sock || !sock.connected) {
          resolve({
            ok: false,
            error: {
              code: 'DISCONNECTED',
              message: 'Сервермен байланыс жоқ. Қайта көріңіз.',
            },
          });
          return;
        }
        sock.emit('join_room', { pin }, (ack) => {
          if (ack.ok) {
            setRoomState(ack.data);
          }
          resolve(ack);
        });
      });
    },
    []
  );

  const leaveRoom = useCallback((): Promise<Ack<null>> => {
    return new Promise((resolve) => {
      const sock = getActiveSocket();
      if (!sock || !sock.connected) {
        clearRoomMemory();
        resolve({ ok: true, data: null });
        return;
      }
      sock.emit('leave_room', {}, (ack) => {
        if (ack.ok) {
          clearRoomMemory();
        }
        resolve(ack);
      });
    });
  }, [clearRoomMemory]);

  const inviteFriend = useCallback((friendId: string): Promise<Ack<null>> => {
    return new Promise((resolve) => {
      const sock = getActiveSocket();
      if (!sock || !sock.connected) {
        resolve({
          ok: false,
          error: {
            code: 'DISCONNECTED',
            message: 'Сервермен байланыс жоқ.',
          },
        });
        return;
      }
      sock.emit('invite_friend', { friendId }, (ack) => {
        resolve(ack);
      });
    });
  }, []);

  const kickPlayer = useCallback((userId: string): Promise<Ack<null>> => {
    return new Promise((resolve) => {
      const sock = getActiveSocket();
      if (!sock || !sock.connected) {
        resolve({
          ok: false,
          error: {
            code: 'DISCONNECTED',
            message: 'Сервермен байланыс жоқ.',
          },
        });
        return;
      }
      sock.emit('kick_player', { userId }, (ack) => {
        resolve(ack);
      });
    });
  }, []);

  const startGame = useCallback((): Promise<Ack<null>> => {
    return new Promise((resolve) => {
      const sock = getActiveSocket();
      if (!sock || !sock.connected) {
        resolve({
          ok: false,
          error: {
            code: 'DISCONNECTED',
            message: 'Сервермен байланыс жоқ.',
          },
        });
        return;
      }
      sock.emit('start_game', {}, (ack) => {
        resolve(ack);
      });
    });
  }, []);

  const nextQuestion = useCallback((): Promise<Ack<null>> => {
    return new Promise((resolve) => {
      const sock = getActiveSocket();
      if (!sock || !sock.connected) {
        resolve({
          ok: false,
          error: {
            code: 'DISCONNECTED',
            message: 'Сервермен байланыс жоқ.',
          },
        });
        return;
      }
      sock.emit('next_question', {}, (ack) => {
        resolve(ack);
      });
    });
  }, []);

  const submitAnswer = useCallback(
    (
      questionIndex: number,
      selectedIndex: number
    ): Promise<Ack<{ accepted: boolean }>> => {
      return new Promise((resolve) => {
        const sock = getActiveSocket();
        if (!sock || !sock.connected) {
          resolve({
            ok: false,
            error: {
              code: 'DISCONNECTED',
              message: 'Сервермен байланыс жоқ.',
            },
          });
          return;
        }
        setHasAnsweredCurrent(true);
        setSelectedAnswerIndex(selectedIndex);
        sock.emit('submit_answer', { questionIndex, selectedIndex }, (ack) => {
          if (!ack.ok) {
            setHasAnsweredCurrent(false);
            setSelectedAnswerIndex(null);
          }
          resolve(ack);
        });
      });
    },
    []
  );

  const blitzSubmitAnswer = useCallback(
    (
      roomPin: string,
      questionIndex: number,
      selectedIndex: number
    ): Promise<Ack<{ accepted: boolean }>> => {
      return new Promise((resolve) => {
        const sock = getActiveSocket();
        if (!sock || !sock.connected) {
          resolve({
            ok: false,
            error: {
              code: 'DISCONNECTED',
              message: 'Сервермен байланыс жоқ.',
            },
          });
          return;
        }
        sock.emit(
          'blitz_submit_answer',
          { roomPin, questionIndex, selectedIndex },
          (ack) => {
            resolve(ack);
          }
        );
      });
    },
    []
  );

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      sessionToken,
      isAuthLoading,
      isConnected,
      hasConnectedOnce,
      sessionReadyTick,
      socket: socketInstance,
      presenceMap,
      roomState,
      currentQuestion,
      lastResult,
      gameOverData,
      blitzState,
      blitzPlayers,
      blitzTickAnchorMs,
      blitzLastFeedback,
      blitzGameOver,
      sessionSnapshot,
      serverClockOffsetMs,
      hasAnsweredCurrent,
      selectedAnswerIndex,
      personalScore,
      personalStreak,
      lastRoundPoints,
      incomingInvites,
      toasts,
      loginAsGuest,
      logout,
      dismissInvite,
      pushToast,
      dismissToast,
      createRoom,
      joinRoom,
      leaveRoom,
      inviteFriend,
      kickPlayer,
      startGame,
      nextQuestion,
      submitAnswer,
      blitzSubmitAnswer,
    }),
    [
      user,
      sessionToken,
      isAuthLoading,
      isConnected,
      hasConnectedOnce,
      sessionReadyTick,
      socketInstance,
      presenceMap,
      roomState,
      currentQuestion,
      lastResult,
      gameOverData,
      blitzState,
      blitzPlayers,
      blitzTickAnchorMs,
      blitzLastFeedback,
      blitzGameOver,
      sessionSnapshot,
      serverClockOffsetMs,
      hasAnsweredCurrent,
      selectedAnswerIndex,
      personalScore,
      personalStreak,
      lastRoundPoints,
      incomingInvites,
      toasts,
      loginAsGuest,
      logout,
      dismissInvite,
      pushToast,
      dismissToast,
      createRoom,
      joinRoom,
      leaveRoom,
      inviteFriend,
      kickPlayer,
      startGame,
      nextQuestion,
      submitAnswer,
      blitzSubmitAnswer,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within AppProvider');
  }
  return ctx;
}
