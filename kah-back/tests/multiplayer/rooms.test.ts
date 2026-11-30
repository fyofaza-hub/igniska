import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RoomManager, calculatePoints } from '../../src/multiplayer/RoomManager.js';
import type { Profile, ScoreInput } from '../../src/multiplayer/types.js';

const a: Profile = { id: 'a', name: 'Айдана', tag: '0001', avatarColor: '#fff', createdAt: new Date(0).toISOString() };
const b: Profile = { ...a, id: 'b', tag: '0002' };
const question = { id: 'q', topic: 'text_display', difficulty: 'easy', questionTextKz: 'Сұрақ', codeSnippet: null, optionsKz: ['а', 'ә', 'б', 'в'], correctIndex: 1, explanationKz: 'Түсіндірме' };
const save = vi.fn(async (_scores: ScoreInput[]) => {});
let manager: RoomManager;
const emit = vi.fn();
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(100000);
  save.mockClear(); emit.mockClear();
  manager = new RoomManager({ loadQuestions: async () => [question, { ...question, id: 'q2' }], saveScores: save, emit, presenceChanged: () => {} });
  manager.connect(a); manager.connect(b);
});
afterEach(() => { manager.dispose(); vi.useRealTimers(); });
async function start() {
  const room = manager.create(a, { isPublic: true, topic: 'all', questionTimeSec: 20, maxPlayers: 30 });
  manager.join(b, room.pin); await manager.start(a.id);
  return room.pin;
}
test('linear speed points and streak cap', () => {
  expect(calculatePoints(true, 0, 0, 20000, 0)).toEqual({ points: 1100, streak: 1 });
  expect(calculatePoints(true, 10000, 0, 20000, 2)).toEqual({ points: 1050, streak: 3 });
  expect(calculatePoints(true, 20000, 0, 20000, 10)).toEqual({ points: 1000, streak: 11 });
  expect(calculatePoints(false, 0, 0, 20000, 4)).toEqual({ points: 0, streak: 0 });
});
test('double clicks and stale indexes cannot award points twice', async () => {
  await start();
  expect(manager.answer(a.id, 0, 1)).toBe(true);
  expect(manager.answer(a.id, 0, 1)).toBe(false);
  expect(manager.answer(a.id, 1, 1)).toBe(false);
  expect(manager.snapshot(a.id).score).toBe(1100);
  manager.answer(b.id, 0, 0);
  expect(manager.snapshot(a.id).roomState.phase).toBe('question_result');
  expect(manager.answer(b.id, 0, 1)).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(manager.snapshot(a.id).roomState.questionIndex).toBe(1);
  await vi.advanceTimersByTimeAsync(15000);
  expect(manager.snapshot(a.id).roomState.phase).toBe('question'); // old round timer was cancelled
});
test('deadline transitions once, misses reset streak, last result persists everyone once', async () => {
  await start(); manager.answer(a.id, 0, 1);
  await vi.advanceTimersByTimeAsync(20000);
  expect(manager.snapshot(a.id).roomState.phase).toBe('question_result');
  expect(manager.answer(b.id, 0, 1)).toBe(false);
  manager.next(a.id);
  await vi.advanceTimersByTimeAsync(20000);
  expect(manager.snapshot(a.id).streak).toBe(0);
  manager.next(a.id);
  await vi.advanceTimersByTimeAsync(0);
  expect(manager.snapshot(a.id).roomState.phase).toBe('game_over');
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0]?.[0]).toHaveLength(2);
});
test('reconnect restores accepted answer, score, timer and host before 90 seconds', async () => {
  await start(); manager.answer(a.id, 0, 1); manager.disconnect(a.id);
  await vi.advanceTimersByTimeAsync(5000);
  const restored = manager.connect(a)!;
  expect(restored.hasAnsweredCurrent).toBe(true);
  expect(restored.score).toBe(1100);
  expect(restored.endsAt).toBe(120000);
  expect(restored.endsAt! - restored.serverNow).toBe(15000);
  expect(restored.streak).toBe(1);
  expect(restored.roomState.hostId).toBe(a.id);
  expect(restored.currentQuestion?.question).not.toHaveProperty('correctIndex');
});

test('room snapshots do not reveal another player correctness before round result', async () => {
  const pin = await start();
  manager.answer(a.id, 0, 1);
  const view = manager.join(b, pin);
  expect(view.players.find(p => p.id === a.id)?.score).toBe(0);
  expect(view.players.find(p => p.id === a.id)?.correctCount).toBe(0);
  expect(manager.snapshot(b.id).players.find(p => p.id === a.id)?.streak).toBe(0);
  expect(manager.snapshot(a.id).score).toBe(1100); // own recovery remains authoritative
});
test('same-millisecond submissions and 50ms-late packets cannot score twice', async () => {
  await start();
  const answers = await Promise.all([Promise.resolve().then(() => manager.answer(a.id, 0, 1)), Promise.resolve().then(() => manager.answer(a.id, 0, 1))]);
  expect(answers).toEqual([true, false]);
  vi.setSystemTime(120050);
  expect(manager.answer(b.id, 0, 1)).toBe(false);
  expect(manager.snapshot(b.id).score).toBe(0);
});
test('31st player rejected; room and all timers removed at exactly ten minutes', async () => {
  const room = manager.create(a, { isPublic: true, topic: 'all', questionTimeSec: 20, maxPlayers: 30 });
  const players = Array.from({ length: 30 }, (_, i) => ({ ...b, id: `player-${i}` }));
  for (const p of players) manager.connect(p);
  for (const p of players.slice(0, 29)) manager.join(p, room.pin);
  expect(manager.publicRooms()[0]?.playerCount).toBe(30);
  expect(() => manager.join(players[29]!, room.pin)).toThrow('Бөлме толы');
  expect(() => manager.join(players[29]!, '000000')).toThrow('Бөлме табылмады');
  await manager.start(a.id);
  manager.next(a.id); manager.next(a.id); manager.next(a.id); manager.next(a.id);
  await vi.advanceTimersByTimeAsync(599999);
  expect(manager.snapshot(a.id).roomState.phase).toBe('game_over');
  await vi.advanceTimersByTimeAsync(1);
  expect(() => manager.snapshot(a.id)).toThrow();
  expect(vi.getTimerCount()).toBe(0);
});
test('host timeout during an active round transfers authority and retains former participant score', async () => {
  const room = manager.create(a, { isPublic: true, topic: 'all', questionTimeSec: 120, maxPlayers: 30 });
  manager.join(b, room.pin); await manager.start(a.id);
  manager.disconnect(a.id);
  await vi.advanceTimersByTimeAsync(90000);
  expect(manager.snapshot(b.id).roomState.hostId).toBe(b.id);
  manager.next(b.id); manager.next(b.id); manager.next(b.id); manager.next(b.id);
  await vi.advanceTimersByTimeAsync(0);
  expect(save.mock.calls[0]?.[0].map(p => p.userId).sort()).toEqual(['a', 'b']);
});
test('host transfers only after grace expires and finished rooms clear all timers', async () => {
  await start(); manager.disconnect(a.id);
  await vi.advanceTimersByTimeAsync(89999);
  expect(manager.snapshot(b.id).roomState.hostId).toBe(a.id);
  await vi.advanceTimersByTimeAsync(1);
  expect(manager.snapshot(b.id).roomState.hostId).toBe(b.id);
  expect(manager.connect(a)).toBeNull();
  await vi.advanceTimersByTimeAsync(600000);
  expect(manager.publicRooms()).toEqual([]);
  expect(() => manager.snapshot(b.id)).toThrow();
  expect(vi.getTimerCount()).toBe(0);
});

test('a packet arriving at the deadline cannot score even before timeout callback runs', async () => {
  await start();
  vi.setSystemTime(120000);
  expect(manager.answer(a.id, 0, 1)).toBe(false);
  expect(manager.snapshot(a.id).score).toBe(0);
  expect(manager.snapshot(a.id).roomState.phase).toBe('question_result');
});
test('host early transition cancels round timeout and private rooms stay unlisted', async () => {
  const room = manager.create(a, { isPublic: false, topic: 'all', questionTimeSec: 20, maxPlayers: 2 });
  expect(manager.publicRooms()).toEqual([]);
  manager.join(b, room.pin);
  expect(() => manager.next(b.id)).toThrow();
  await manager.start(a.id);
  manager.next(a.id); manager.next(a.id);
  await vi.advanceTimersByTimeAsync(20000);
  expect(manager.snapshot(a.id).roomState.questionIndex).toBe(1);
  expect(manager.snapshot(a.id).roomState.phase).toBe('question_result');
});
test('empty waiting rooms expire after ten minutes and release timers', async () => {
  manager.create(a, { isPublic: true, topic: 'all', questionTimeSec: 20, maxPlayers: 2 });
  manager.leave(a.id);
  await vi.advanceTimersByTimeAsync(600000);
  expect(vi.getTimerCount()).toBe(0);
});
test('failed result save is retried using the same stable score IDs', async () => {
  save.mockRejectedValueOnce(new Error('temporary DB error'));
  await start();
  manager.next(a.id); manager.next(a.id); manager.next(a.id); manager.next(a.id);
  await vi.advanceTimersByTimeAsync(5000);
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[0]?.[0]).toEqual(save.mock.calls[1]?.[0]);
  expect(manager.snapshot(a.id).roomState.resultsSaved).toBe(true);
});
test('reconnecting an answered player completes the round when all others are disconnected', async () => {
  await start(); manager.answer(a.id, 0, 1);
  manager.disconnect(a.id); manager.disconnect(b.id);
  expect(manager.connect(a)?.roomState.phase).toBe('question_result');
});

test('100 completed room lifecycles release memberships, round timers and cleanup timers', async () => {
  for (let i = 0; i < 100; i++) {
    manager.create(a, { isPublic: true, topic: 'all', questionTimeSec: 20, maxPlayers: 2 });
    await manager.start(a.id);
    manager.next(a.id); manager.next(a.id); manager.next(a.id); manager.next(a.id);
    manager.leave(a.id);
  }
  await vi.advanceTimersByTimeAsync(600000);
  expect(vi.getTimerCount()).toBe(0);
  expect(manager.publicRooms()).toEqual([]);
  expect(manager.connect(a)).toBeNull();
  expect(manager.create(a, { isPublic: true, topic: 'all', questionTimeSec: 20, maxPlayers: 2 }).phase).toBe('waiting');
});
