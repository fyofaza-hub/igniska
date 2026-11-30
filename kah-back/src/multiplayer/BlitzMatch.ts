import type { Question } from '../db/question.js';
import type { BlitzPersonal, BlitzPlayer, Player } from './types.js';

interface Clock { bank: number; started: number; index: number; answered: number; eliminatedAt: number | null }
export class BlitzMatch {
  private clocks = new Map<string, Clock>();
  private startedAt = Date.now();
  private finishedAt: number | null = null;
  constructor(private pin: string, private players: Map<string, Player>, private questions: Question[],
    private emit: (id: string, event: string, payload: unknown) => void,
    private broadcast: (event: string, payload: unknown) => void, private finish: () => void) {
    for (const p of players.values()) this.clocks.set(p.id, { bank: p.connected ? 60000 : 0, started: this.startedAt, index: 0, answered: 0, eliminatedAt: p.connected ? null : this.startedAt });
  }
  start() {
    for (const p of this.players.values()) if (p.connected) this.emit(p.id, 'blitz_game_started', {
      ...this.personal(p.id), timeBankMs: 60000, serverNow: this.startedAt,
    });
  }
  list(): BlitzPlayer[] {
    const now = this.finishedAt ?? Date.now();
    return [...this.clocks].map(([id, c]) => {
      const p = this.players.get(id)!;
      return { userId: id, name: p.name, status: c.eliminatedAt === null ? 'alive' as const : 'eliminated' as const,
        remainingMs: c.eliminatedAt === null ? Math.max(0, c.bank - (now - c.started)) : 0,
        score: p.score, streak: p.streak, answeredCount: c.answered, currentQuestionIndex: c.index,
        eliminatedAt: c.eliminatedAt, survivalMs: (c.eliminatedAt ?? now) - this.startedAt };
    }).sort((a, b) => Number(b.status === 'alive') - Number(a.status === 'alive') || b.survivalMs - a.survivalMs || b.score - a.score || a.userId.localeCompare(b.userId));
  }
  personal(id: string): BlitzPersonal {
    const c = this.clocks.get(id)!; const p = this.players.get(id)!;
    const { correctIndex: _correct, explanationKz: _explanation, ...question } = this.questions[c.index % this.questions.length]!;
    const remaining = this.list().find(x => x.userId === id)!.remainingMs;
    return { roomPin: this.pin, questionIndex: c.index, question: c.eliminatedAt === null && this.finishedAt === null ? question : null,
      timeBankMs: remaining, questionStartedAt: c.started, endsAt: c.started + c.bank,
      score: p.score, streak: p.streak, serverNow: Date.now(), players: this.list() };
  }
  eliminate(id: string, at = Date.now()) {
    const c = this.clocks.get(id);
    if (!c || c.eliminatedAt !== null || this.finishedAt !== null) return;
    c.bank = 0; c.eliminatedAt = at; this.players.get(id)!.streak = 0;
    const p = this.players.get(id)!;
    this.broadcast('blitz_player_eliminated', { userId: id, name: p.name, score: p.score, answeredCount: c.answered });
  }
  private complete(at: number): boolean {
    const alive = [...this.clocks.values()].filter(c => c.eliminatedAt === null).length;
    if (alive > (this.clocks.size >= 2 ? 1 : 0)) return false;
    this.finishedAt = at;
    this.broadcast('blitz_game_over', { roomPin: this.pin, winnerId: this.list().find(p => p.status === 'alive')?.userId ?? null, ranking: this.list(), serverNow: Date.now() });
    this.finish(); return true;
  }
  tick() {
    if (this.finishedAt !== null) return;
    const now = Date.now();
    // Resolve deadline groups chronologically, independent of event-loop delays.
    const due = [...new Set([...this.clocks.values()].filter(c => c.eliminatedAt === null && c.started + c.bank <= now).map(c => c.started + c.bank))].sort((a,b)=>a-b);
    for (const deadline of due) {
      for (const [id,c] of this.clocks) if (c.eliminatedAt === null && c.started + c.bank <= deadline) this.eliminate(id, deadline);
      if (this.complete(deadline)) return;
    }
    if (this.complete(now)) return;
    this.broadcast('blitz_state_tick', { roomPin: this.pin, players: this.list(), serverNow: now });
  }
  answer(id: string, index: number, selected: number): boolean {
    this.tick();
    if (this.finishedAt !== null) return false;
    const c = this.clocks.get(id); const p = this.players.get(id);
    if (!c || !p?.connected || c.eliminatedAt !== null || c.index !== index || !Number.isInteger(selected) || selected < 0 || selected > 3) return false;
    const now = Date.now(); const remaining = c.bank - (now - c.started);
    if (remaining <= 0) { this.tick(); return false; }
    const question = this.questions[index % this.questions.length]!;
    const isCorrect = selected === question.correctIndex; const timeDeltaMs = isCorrect ? 5000 : -10000;
    c.bank = Math.max(0, Math.min(90000, remaining + timeDeltaMs)); c.answered++;
    if (isCorrect) { p.streak++; p.correctCount++; p.score += 150 + Math.min(p.streak * 50, 350); }
    else p.streak = 0;
    if (c.bank <= 0) this.eliminate(id);
    else {
      c.started = now; c.index++;
      this.emit(id, 'blitz_next_question', { ...this.personal(id), isCorrect, correctIndex: question.correctIndex, timeDeltaMs });
    }
    this.tick(); return true;
  }
}
