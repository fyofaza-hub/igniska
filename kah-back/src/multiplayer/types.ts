export type GameMode = 'classic' | 'blitz_survival';
export type Phase = 'waiting' | 'question' | 'question_result' | 'game_over';
export type Presence = 'online' | 'in_game' | 'offline';
export interface Profile { id: string; name: string; tag: string; avatarColor: string; createdAt: string }
export interface Player extends Profile {
  connected: boolean; active: boolean; score: number; streak: number; correctCount: number;
}
export interface CreateRoomInput { gameMode?: GameMode; isPublic: boolean; topic: string; questionTimeSec: number; maxPlayers: number }
export interface PublicRoom extends CreateRoomInput { pin: string; hostId: string | null; playerCount: number }
export interface PublicQuestion {
  id: string; topic: string; difficulty: string; questionTextKz: string;
  codeSnippet: string | null; optionsKz: string[];
}
export interface QuestionEvent {
  pin: string; questionIndex: number; totalQuestions: number; question: PublicQuestion;
  questionStartedAt: number; endsAt: number; serverNow: number;
}
export interface ResultEvent {
  pin: string; questionIndex: number; correctIndex: number; explanationKz: string;
  ranking: Player[]; serverNow: number;
}
export interface RoomState extends CreateRoomInput {
  pin: string; hostId: string | null; phase: Phase; questionIndex: number;
  totalQuestions: number; players: Player[]; resultsSaved: boolean;
}
export interface SessionSnapshot {
  blitz?: BlitzPersonal;
  roomState: RoomState; currentQuestion: QuestionEvent | null; result: ResultEvent | null;
  endsAt: number | null; serverNow: number; hasAnsweredCurrent: boolean;
  score: number; streak: number; players: Player[];
}
export interface AnswerRecord {
  selectedIndex: number; receivedAt: number; isCorrect: boolean; pointsEarned: number;
}
export interface ScoreInput {
  id: string; userId: string; mode: 'multiplayer' | 'blitz_survival'; score: number; correctCount: number; totalCount: number;
}
export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
export interface CreateRoomRequest { gameMode?: GameMode; isPublic?: boolean; topic?: string; questionTimeSec?: number; maxPlayers?: number }
export interface PresenceEvent { userId: string; status: Presence; serverNow: number }
export interface ActionError { code: string; message: string }
export interface ClientToServerEvents {
  blitz_submit_answer(payload: { roomPin: string; questionIndex: number; selectedIndex: number }, ack?: (r: Ack<{ accepted: boolean }>) => void): void;
  create_room(payload: CreateRoomRequest, ack?: (r: Ack<RoomState>) => void): void;
  join_room(payload: { pin: string }, ack?: (r: Ack<RoomState>) => void): void;
  leave_room(payload: Record<string, never>, ack?: (r: Ack<null>) => void): void;
  kick_player(payload: { userId: string }, ack?: (r: Ack<null>) => void): void;
  start_game(payload: Record<string, never>, ack?: (r: Ack<null>) => void): void;
  next_question(payload: Record<string, never>, ack?: (r: Ack<null>) => void): void;
  submit_answer(payload: { questionIndex: number; selectedIndex: number }, ack?: (r: Ack<{ accepted: boolean }>) => void): void;
  invite_friend(payload: { friendId: string }, ack?: (r: Ack<null>) => void): void;
}
export interface ServerToClientEvents {
  blitz_game_started(payload: BlitzPersonal): void;
  blitz_next_question(payload: BlitzNext): void;
  blitz_state_tick(payload: { roomPin: string; players: BlitzPlayer[]; serverNow: number }): void;
  blitz_player_eliminated(payload: { userId: string; name: string; score: number; answeredCount: number }): void;
  blitz_game_over(payload: BlitzOver): void;
  session_ready(payload: { user: Profile; status: Presence; serverNow: number }): void;
  friends_presence(payload: PresenceEvent[]): void;
  friend_status(payload: PresenceEvent): void;
  friend_invite(payload: { pin: string; from: Profile; topic: string; serverNow: number }): void;
  room_state(payload: RoomState): void;
  question(payload: QuestionEvent): void;
  question_result(payload: ResultEvent): void;
  game_over(payload: { roomState: RoomState; ranking: Player[]; serverNow: number }): void;
  session_restored(payload: SessionSnapshot): void;
  room_left(payload: { pin: string; reason: 'left' | 'kicked' | 'reconnect_timeout' }): void;
  room_closed(payload: { pin: string }): void;
  results_save_error(payload: { pin: string; code: 'SAVE_FAILED'; message: string }): void;
  action_error(payload: ActionError): void;
}

export interface BlitzPlayer {
  userId: string; name: string; status: 'alive' | 'eliminated'; remainingMs: number;
  score: number; streak: number; answeredCount: number; currentQuestionIndex: number;
  eliminatedAt: number | null; survivalMs: number;
}
export interface BlitzPersonal {
  roomPin: string; questionIndex: number; question: PublicQuestion | null;
  timeBankMs: number; questionStartedAt: number; endsAt: number;
  score: number; streak: number; serverNow: number; players: BlitzPlayer[];
}
export interface BlitzNext extends BlitzPersonal { isCorrect: boolean; correctIndex: number; timeDeltaMs: number }
export interface BlitzOver { roomPin: string; winnerId: string | null; ranking: BlitzPlayer[]; serverNow: number }
