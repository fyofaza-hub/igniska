import { BlitzMatch } from './BlitzMatch.js';
import { randomInt, randomUUID } from 'node:crypto';
import type { Question } from '../db/question.js';
import type { AnswerRecord, CreateRoomInput, Player, Presence, Profile, QuestionEvent, ResultEvent, RoomState, ScoreInput, SessionSnapshot } from './types.js';

type Timer = ReturnType<typeof setTimeout>;
interface Room {
  pin: string; hostId: string | null; settings: CreateRoomInput; phase: RoomState['phase'];
  players: Map<string, Player>; questions: Question[]; questionIndex: number;
  answers: Map<string, AnswerRecord>; questionStartedAt: number; endsAt: number;
  roundTimer?: Timer; advanceTimer?: Timer; cleanupTimer?: Timer; retryTimer?: Timer;
  grace: Map<string, Timer>; banned: Set<string>; scoreIds: Map<string, string>;
  starting: boolean; resultsSaved: boolean; saving: boolean;
  blitz?: BlitzMatch; blitzInterval?: ReturnType<typeof setInterval>;
  publishedScores: Map<string, Pick<Player, 'score' | 'streak' | 'correctCount'>>;
}
interface Dependencies {
  loadQuestions(topic: string): Promise<Question[]>;
  saveScores(scores: ScoreInput[]): Promise<void>;
  emit(userId: string, event: string, payload: unknown): void;
  presenceChanged(userId: string): void;
}
export class RoomError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
function fail(code: string, message: string): never { throw new RoomError(code, message); }
export function calculatePoints(correct: boolean, now: number, startedAt: number, endsAt: number, previousStreak: number) {
  if (!correct) return { points: 0, streak: 0 };
  const remaining = Math.max(0, Math.min(1, (endsAt - now) / (endsAt - startedAt)));
  const streak = previousStreak + 1;
  return { points: Math.round(500 + 500 * remaining) + Math.min(streak, 5) * 100, streak };
}

export class RoomManager {
  private rooms = new Map<string, Room>();
  private membership = new Map<string, string>();
  private online = new Set<string>();
  private disposed = false;
  constructor(private deps: Dependencies) {}

  status(userId: string): Presence {
    if (!this.online.has(userId)) return 'offline';
    return this.isPlaying(userId) ? 'in_game' : 'online';
  }
  isPlaying(userId: string): boolean {
    const room = this.rooms.get(this.membership.get(userId) ?? '');
    return !!room && ['question', 'question_result'].includes(room.phase);
  }
  connect(profile: Profile): SessionSnapshot | null {
    this.online.add(profile.id);
    const room = this.rooms.get(this.membership.get(profile.id) ?? '');
    if (room) {
      clearTimeout(room.grace.get(profile.id)); room.grace.delete(profile.id);
      room.players.get(profile.id)!.connected = true;
      if (!room.hostId) room.hostId = profile.id;
      room.blitz?.tick();
      this.update(room); this.maybeComplete(room);
    }
    this.deps.presenceChanged(profile.id);
    return room ? this.snapshot(profile.id) : null;
  }
  disconnect(userId: string) {
    this.online.delete(userId);
    const room = this.rooms.get(this.membership.get(userId) ?? '');
    if (room) {
      room.players.get(userId)!.connected = false;
      clearTimeout(room.grace.get(userId));
      room.grace.set(userId, setTimeout(() => this.remove(room, userId, 'reconnect_timeout'), 90000));
      this.update(room); this.maybeComplete(room);
    }
    this.deps.presenceChanged(userId);
  }
  create(profile: Profile, settings: CreateRoomInput) {
    if (this.membership.has(profile.id)) fail('ALREADY_IN_ROOM', 'Алдымен бөлмеден шығыңыз.');
    if (this.rooms.size >= 1000) fail('ROOM_LIMIT', 'Бөлмелер саны шектен асты.');
    let pin: string;
    do { pin = String(randomInt(100000, 1000000)); } while (this.rooms.has(pin));
    const room: Room = { pin, hostId: profile.id, settings: { ...settings, gameMode: settings.gameMode ?? 'classic' }, phase: 'waiting', players: new Map(),
      questions: [], questionIndex: -1, answers: new Map(), questionStartedAt: 0, endsAt: 0,
      grace: new Map(), banned: new Set(), scoreIds: new Map(), publishedScores: new Map(), starting: false, resultsSaved: false, saving: false };
    this.rooms.set(pin, room); this.add(room, profile);
    return this.state(room);
  }
  join(profile: Profile, pin: string) {
    const room = this.rooms.get(pin);
    if (!room) fail('ROOM_NOT_FOUND', 'Бөлме табылмады.');
    if (this.membership.get(profile.id) === pin) return this.state(room);
    if (this.membership.has(profile.id)) fail('ALREADY_IN_ROOM', 'Алдымен бөлмеден шығыңыз.');
    if (room.banned.has(profile.id)) fail('KICKED', 'Бұл бөлмеге кіруге болмайды.');
    if (room.phase !== 'waiting' || room.starting) fail('GAME_STARTED', 'Ойын басталып кетті.');
    if (this.active(room).length >= room.settings.maxPlayers) fail('ROOM_FULL', 'Бөлме толы.');
    this.add(room, profile); return this.state(room);
  }
  private add(room: Room, profile: Profile) {
    clearTimeout(room.cleanupTimer); room.cleanupTimer = undefined;
    room.players.set(profile.id, { ...profile, connected: true, active: true, score: 0, streak: 0, correctCount: 0 });
    this.membership.set(profile.id, room.pin);
    if (!room.hostId) room.hostId = profile.id;
    this.update(room);
  }
  leave(userId: string) { this.remove(this.forUser(userId), userId, 'left'); }
  kick(hostId: string, userId: string) {
    const room = this.hostRoom(hostId);
    if (hostId === userId) fail('SELF_KICK', 'Өзіңізді шығара алмайсыз.');
    if (!room.players.get(userId)?.active) fail('PLAYER_NOT_FOUND', 'Ойыншы табылмады.');
    room.banned.add(userId); this.remove(room, userId, 'kicked');
  }
  private remove(room: Room, userId: string, reason: string) {
    const player = room.players.get(userId);
    if (!player?.active || this.rooms.get(room.pin) !== room) return;
    clearTimeout(room.grace.get(userId)); room.grace.delete(userId);
    room.blitz?.tick();
    if (room.blitz && room.phase !== 'game_over') room.blitz.eliminate(userId);
    player.active = false; player.connected = false;
    this.membership.delete(userId);
    this.deps.emit(userId, 'room_left', { pin: room.pin, reason });
    if (room.phase === 'waiting') room.players.delete(userId);
    if (room.hostId === userId) room.hostId = this.active(room).find(p => p.connected)?.id ?? null;
    this.deps.presenceChanged(userId);
    if (room.blitz) { room.blitz.tick(); this.update(room); return; }
    if (this.active(room).length === 0) {
      if (room.phase === 'question') this.result(room);
      if (room.phase === 'question_result') this.finish(room);
      this.scheduleCleanup(room);
    } else { this.maybeComplete(room); }
    this.update(room);
  }
  async start(hostId: string) {
    const room = this.hostRoom(hostId);
    if (room.phase !== 'waiting' || room.starting) fail('INVALID_PHASE', 'Ойынды бастау мүмкін емес.');
    room.starting = true;
    try {
      const questions = await this.deps.loadQuestions(room.settings.topic);
      if (this.rooms.get(room.pin) !== room || room.hostId !== hostId || !room.players.get(hostId)?.connected) {
        fail('ROOM_CHANGED', 'Бөлме күйі өзгерді.');
      }
      if (!questions.length) fail('NO_QUESTIONS', 'Бұл тақырыпта сұрақтар жоқ.');
      for (let i = questions.length - 1; i > 0; i--) {
        const j = randomInt(i + 1); [questions[i], questions[j]] = [questions[j]!, questions[i]!];
      }
      room.questions = questions;
      for (const player of room.players.values()) room.scoreIds.set(player.id, randomUUID());
      if (room.settings.gameMode === 'blitz_survival') {
        room.phase = 'question';
        room.blitz = new BlitzMatch(room.pin, room.players, room.questions, this.deps.emit,
          (event, payload) => this.broadcast(room, event, payload), () => this.finish(room));
        room.blitz.start();
        room.blitzInterval = setInterval(() => room.blitz!.tick(), 500);
        for (const p of this.active(room)) this.deps.presenceChanged(p.id);
      } else this.beginQuestion(room);
    } finally { room.starting = false; }
  }
  next(hostId: string) {
    const room = this.hostRoom(hostId);
    if (room.blitz) fail('INVALID_PHASE', 'Блицте сұрақтар жеке ауысады.');
    if (room.phase === 'question') this.result(room);
    else if (room.phase === 'question_result') this.advance(room);
    else fail('INVALID_PHASE', 'Қазір келесі сұраққа өту мүмкін емес.');
  }
  answer(userId: string, questionIndex: number, selectedIndex: number): boolean {
    const pin = this.membership.get(userId); const room = pin ? this.rooms.get(pin) : undefined;
    if (!room || room.blitz || room.phase !== 'question' || room.questionIndex !== questionIndex ||
        !room.players.get(userId)?.connected || room.answers.has(userId)) return false;
    const now = Date.now();
    if (now >= room.endsAt) { this.result(room); return false; }
    if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) return false;
    const player = room.players.get(userId)!;
    const isCorrect = selectedIndex === room.questions[questionIndex]!.correctIndex;
    const result = calculatePoints(isCorrect, now, room.questionStartedAt, room.endsAt, player.streak);
    room.answers.set(userId, { selectedIndex, receivedAt: now, isCorrect, pointsEarned: result.points });
    player.score += result.points; player.streak = result.streak;
    if (isCorrect) player.correctCount++;
    // No correctness/score broadcast until result phase.
    this.maybeComplete(room); return true;
  }
  blitzAnswer(userId: string, pin: string, index: number, selected: number): boolean {
    const room = this.rooms.get(this.membership.get(userId) ?? '');
    if (!room || room.pin !== pin || room.phase !== 'question' || !room.players.get(userId)?.active) return false;
    return room.blitz?.answer(userId, index, selected) ?? false;
  }
  private maybeComplete(room: Room) {
    if (room.blitz) return;
    const connected = this.active(room).filter(p => p.connected);
    if (room.phase === 'question' && connected.length > 0 && connected.every(p => room.answers.has(p.id))) this.result(room);
  }
  private beginQuestion(room: Room) {
    clearTimeout(room.advanceTimer); clearTimeout(room.roundTimer);
    room.advanceTimer = undefined;
    room.questionIndex++; room.phase = 'question'; room.answers = new Map();
    room.publishedScores = new Map([...room.players.values()].map(p => [p.id, { score: p.score, streak: p.streak, correctCount: p.correctCount }]));
    room.questionStartedAt = Date.now(); room.endsAt = room.questionStartedAt + room.settings.questionTimeSec * 1000;
    const index = room.questionIndex;
    room.roundTimer = setTimeout(() => {
      if (this.rooms.get(room.pin) === room && room.phase === 'question' && room.questionIndex === index) this.result(room);
    }, room.endsAt - Date.now());
    this.broadcast(room, 'question', this.questionEvent(room));
    for (const p of this.active(room)) this.deps.presenceChanged(p.id);
  }
  private result(room: Room) {
    if (room.phase !== 'question') return;
    clearTimeout(room.roundTimer); room.roundTimer = undefined;
    room.phase = 'question_result';
    for (const p of room.players.values()) if (!room.answers.has(p.id)) p.streak = 0;
    this.broadcast(room, 'question_result', this.resultEvent(room));
    const index = room.questionIndex;
    room.advanceTimer = setTimeout(() => {
      if (this.rooms.get(room.pin) === room && room.phase === 'question_result' && room.questionIndex === index) this.advance(room);
    }, 5000);
  }
  private advance(room: Room) {
    clearTimeout(room.advanceTimer); room.advanceTimer = undefined;
    if (room.questionIndex + 1 >= room.questions.length) this.finish(room);
    else this.beginQuestion(room);
  }
  private finish(room: Room) {
    if (room.phase === 'game_over') return;
    clearTimeout(room.roundTimer); clearTimeout(room.advanceTimer); clearInterval(room.blitzInterval);
    room.roundTimer = undefined; room.advanceTimer = undefined; room.blitzInterval = undefined; room.phase = 'game_over';
    if (!room.blitz) this.broadcast(room, 'game_over', { roomState: this.state(room), ranking: this.ranking(room), serverNow: Date.now() });
    for (const p of this.active(room)) this.deps.presenceChanged(p.id);
    this.scheduleCleanup(room); void this.persist(room);
  }
  private async persist(room: Room) {
    if (room.saving || room.resultsSaved || this.disposed) return;
    room.saving = true;
    try {
      await this.deps.saveScores([...room.players.values()].map(p => ({ id: room.scoreIds.get(p.id)!, userId: p.id,
        mode: room.blitz ? 'blitz_survival' : 'multiplayer', score: p.score, correctCount: p.correctCount, totalCount: room.blitz?.list().find(x => x.userId === p.id)?.answeredCount ?? room.questions.length })));
      room.resultsSaved = true;
      if (!this.disposed && this.rooms.get(room.pin) === room) this.update(room);
    } catch {
      if (!this.disposed && this.rooms.get(room.pin) === room) {
        this.broadcast(room, 'results_save_error', { pin: room.pin, code: 'SAVE_FAILED', message: 'Нәтижені сақтау қайталанады.' });
        room.retryTimer = setTimeout(() => { void this.persist(room); }, 5000);
      }
    } finally { room.saving = false; }
  }
  publicRooms() {
    return [...this.rooms.values()].filter(r => r.phase === 'waiting' && !r.starting && this.active(r).length > 0)
      .filter(r => r.settings.isPublic).map(r => ({ ...r.settings, pin: r.pin, hostId: r.hostId, playerCount: this.active(r).length }));
  }
  inviteRoom(userId: string) {
    const room = this.forUser(userId);
    if (room.phase !== 'waiting' || room.starting) fail('GAME_STARTED', 'Ойын басталып кетті.');
    return this.state(room);
  }
  snapshot(userId: string): SessionSnapshot {
    const room = this.forUser(userId); const player = room.players.get(userId)!;
    room.blitz?.tick();
    if (room.blitz) return { roomState: this.state(room), blitz: room.blitz.personal(userId), currentQuestion: null,
      result: null, endsAt: room.blitz.personal(userId).endsAt, serverNow: Date.now(), hasAnsweredCurrent: false,
      score: player.score, streak: player.streak, players: this.ranking(room) };
    return { roomState: this.state(room), currentQuestion: room.questionIndex >= 0 ? this.questionEvent(room) : null,
      result: ['question_result', 'game_over'].includes(room.phase) ? this.resultEvent(room) : null,
      endsAt: room.questionIndex >= 0 ? room.endsAt : null, serverNow: Date.now(),
      hasAnsweredCurrent: room.answers.has(userId), score: player.score, streak: player.streak, players: this.ranking(room) };
  }
  private questionEvent(room: Room): QuestionEvent {
    const q = room.questions[room.questionIndex]!;
    return { pin: room.pin, questionIndex: room.questionIndex, totalQuestions: room.questions.length,
      question: { id: q.id, topic: q.topic, difficulty: q.difficulty, questionTextKz: q.questionTextKz, codeSnippet: q.codeSnippet, optionsKz: q.optionsKz },
      questionStartedAt: room.questionStartedAt, endsAt: room.endsAt, serverNow: Date.now() };
  }
  private resultEvent(room: Room): ResultEvent {
    const q = room.questions[room.questionIndex]!;
    return { pin: room.pin, questionIndex: room.questionIndex, correctIndex: q.correctIndex,
      explanationKz: q.explanationKz, ranking: this.ranking(room), serverNow: Date.now() };
  }
  private state(room: Room): RoomState {
    return { ...room.settings, pin: room.pin, hostId: room.hostId, phase: room.phase, questionIndex: room.questionIndex,
      totalQuestions: room.questions.length, players: this.ranking(room), resultsSaved: room.resultsSaved };
  }
  private ranking(room: Room) {
    // Public snapshots must not reveal whether another player answered correctly mid-round.
    return [...room.players.values()].map(p => ({ ...p, ...(room.phase === 'question' ? room.publishedScores.get(p.id) : {}) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  }
  private active(room: Room) { return [...room.players.values()].filter(p => p.active); }
  private forUser(userId: string) {
    const room = this.rooms.get(this.membership.get(userId) ?? '');
    if (!room) fail('NOT_IN_ROOM', 'Сіз бөлмеде емессіз.');
    return room;
  }
  private hostRoom(userId: string) {
    const room = this.forUser(userId);
    if (room.hostId !== userId) fail('HOST_ONLY', 'Бұл әрекетті тек жүргізуші орындайды.');
    return room;
  }
  private broadcast(room: Room, event: string, payload: unknown) {
    for (const p of this.active(room)) this.deps.emit(p.id, event, payload);
  }
  private update(room: Room) { this.broadcast(room, 'room_state', this.state(room)); }
  private scheduleCleanup(room: Room) {
    if (room.cleanupTimer) return;
    room.cleanupTimer = setTimeout(() => {
      this.broadcast(room, 'room_closed', { pin: room.pin });
      this.clearTimers(room); this.rooms.delete(room.pin);
      for (const p of room.players.values()) {
        if (this.membership.get(p.id) === room.pin) this.membership.delete(p.id);
        this.deps.presenceChanged(p.id);
      }
    }, 600000);
  }
  private clearTimers(room: Room) {
    clearInterval(room.blitzInterval); room.blitzInterval = undefined;
    for (const t of [room.roundTimer, room.advanceTimer, room.cleanupTimer, room.retryTimer, ...room.grace.values()]) clearTimeout(t);
    room.roundTimer = undefined; room.advanceTimer = undefined; room.cleanupTimer = undefined; room.retryTimer = undefined;
    room.grace.clear();
  }
  dispose() { this.disposed = true; for (const room of this.rooms.values()) this.clearTimers(room); this.rooms.clear(); this.membership.clear(); this.online.clear(); }
}
