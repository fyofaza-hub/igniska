import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RoomManager } from '../../src/multiplayer/RoomManager.js';
import type { Profile, ScoreInput } from '../../src/multiplayer/types.js';
const a: Profile = { id: 'a', name: 'Айдана', tag: '0001', avatarColor: '#fff', createdAt: '' };
const b = { ...a, id: 'b', name: 'Бек' };
const q = { id: 'q', topic: 'text', difficulty: 'easy', questionTextKz: 'Сұрақ', codeSnippet: null, optionsKz: ['а','ә','б','в'], correctIndex: 1, explanationKz: 'Түсіндірме' };
let manager: RoomManager;
const emit = vi.fn(); const save = vi.fn(async (_scores: ScoreInput[]) => {});
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(100000); emit.mockClear(); save.mockClear();
  manager = new RoomManager({ loadQuestions: async () => [q], saveScores: save, emit, presenceChanged: () => {} });
  manager.connect(a); manager.connect(b);
});
afterEach(() => { manager.dispose(); expect(vi.getTimerCount()).toBe(0); vi.useRealTimers(); });
async function start(two = false) {
  const r = manager.create(a, { gameMode: 'blitz_survival', isPublic: true, topic: 'all', questionTimeSec: 20, maxPlayers: 30 });
  if (two) manager.join(b, r.pin);
  expect(manager.publicRooms()[0]?.gameMode).toBe('blitz_survival');
  await manager.start(a.id); return r.pin;
}
test('correct answer adds five seconds, wrong removes ten, duplicate ignored and bank capped', async () => {
  const pin = await start(); await vi.advanceTimersByTimeAsync(2000);
  expect(manager.blitzAnswer(a.id, pin, 0, 1)).toBe(true);
  expect(manager.snapshot(a.id).blitz?.timeBankMs).toBe(63000);
  expect(manager.snapshot(a.id).score).toBe(200);
  expect(manager.blitzAnswer(a.id, pin, 0, 1)).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  manager.blitzAnswer(a.id, pin, 1, 0);
  expect(manager.snapshot(a.id).blitz?.timeBankMs).toBe(52000);
  expect(manager.snapshot(a.id).streak).toBe(0);
  for (let i=2;i<20;i++) manager.blitzAnswer(a.id, pin, i, 1);
  expect(manager.snapshot(a.id).blitz?.timeBankMs).toBe(90000);
  expect(manager.snapshot(a.id).blitz?.question?.id).toBe('q');
  expect(manager.snapshot(a.id).blitz?.question).not.toHaveProperty('correctIndex');
});
test('solo room expires at sixty seconds, saves once and interval is cancelled', async () => {
  await start(); await vi.advanceTimersByTimeAsync(60000);
  expect(manager.snapshot(a.id).roomState.phase).toBe('game_over');
  expect(save.mock.calls[0]?.[0][0]).toMatchObject({ mode: 'blitz_survival', score: 0, totalCount: 0 });
  expect(emit.mock.calls.filter(c => c[1] === 'blitz_game_over')).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(600000);
  expect(vi.getTimerCount()).toBe(0);
});
test('last survivor wins; both participants persist with individual answer counts', async () => {
  const pin = await start(true);
  manager.blitzAnswer(a.id, pin, 0, 1);
  await vi.advanceTimersByTimeAsync(60000);
  const over = emit.mock.calls.find(c => c[1] === 'blitz_game_over')?.[2];
  expect(over.winnerId).toBe(a.id);
  expect(over.ranking[0]).toMatchObject({ userId: a.id, remainingMs: 5000, status: 'alive' });
  expect(save.mock.calls[0]?.[0]).toHaveLength(2);
  expect(manager.snapshot(a.id).roomState.resultsSaved).toBe(true);
});
test('simultaneous expiry is a draw, deadline answers cannot revive and reconnect preserves bank', async () => {
  const pin = await start(true); manager.disconnect(a.id);
  await vi.advanceTimersByTimeAsync(5000);
  expect(manager.connect(a)?.blitz?.timeBankMs).toBe(55000);
  vi.setSystemTime(160001);
  expect(manager.blitzAnswer(a.id, pin, 0, 1)).toBe(false);
  expect(emit.mock.calls.find(c => c[1] === 'blitz_game_over')?.[2].winnerId).toBeNull();
});
test('penalty to zero eliminates; host cannot skip blitz questions and leaving forfeits', async () => {
  const pin = await start(true);
  expect(() => manager.next(a.id)).toThrow();
  expect(manager.answer(a.id,0,1)).toBe(false);
  for (let i=0;i<6;i++) manager.blitzAnswer(b.id,pin,i,0);
  expect(manager.snapshot(a.id).roomState.phase).toBe('game_over');
  expect(save.mock.calls[0]?.[0].find(s => s.userId===b.id)?.totalCount).toBe(6);
});

test('opponent deadline settles before accepting a winner extra answer', async () => {
  const pin = await start(true); manager.blitzAnswer(a.id,pin,0,1);
  vi.setSystemTime(160001);
  expect(manager.blitzAnswer(a.id,pin,1,1)).toBe(false);
  expect(manager.snapshot(a.id).score).toBe(200);
  expect(save.mock.calls[0]?.[0].find(p=>p.userId===a.id)?.totalCount).toBe(1);
});
test('delayed interval preserves the last survivor and actual survival ordering', async () => {
  const pin=await start(true); manager.blitzAnswer(a.id,pin,0,1);
  vi.setSystemTime(166000);
  await vi.advanceTimersByTimeAsync(500);
  const over=emit.mock.calls.find(c=>c[1]==='blitz_game_over')?.[2];
  expect(over.winnerId).toBe(a.id);
  expect(over.ranking[0].remainingMs).toBe(5000);
  expect(over.ranking[1].survivalMs).toBe(60000);
});
test('reconnect at expired deadline resolves game before exposing snapshot', async () => {
  await start(true); manager.disconnect(a.id); vi.setSystemTime(160050);
  const restored=manager.connect(a)!;
  expect(restored.roomState.phase).toBe('game_over');
  expect(restored.blitz?.question).toBeNull();
  expect(restored.blitz?.players.every(p=>p.status==='eliminated')).toBe(true);
});
test('winner reconnect after final cannot receive another playable question', async () => {
  await start(true); manager.leave(b.id);
  expect(manager.snapshot(a.id).blitz?.question).toBeNull();
  const frozen=manager.snapshot(a.id).blitz?.timeBankMs;
  await vi.advanceTimersByTimeAsync(10000);
  expect(manager.connect(a)?.blitz?.timeBankMs).toBe(frozen);
});
test('parallel packets are accepted once and retries preserve exact final scores and IDs', async () => {
  save.mockRejectedValueOnce(new Error('temporary'));
  const pin=await start(true);
  const accepted=await Promise.all([0,1].map(()=>Promise.resolve().then(()=>manager.blitzAnswer(a.id,pin,0,1))));
  expect(accepted).toEqual([true,false]);
  manager.leave(b.id);
  await vi.advanceTimersByTimeAsync(5000);
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[0]?.[0]).toEqual(save.mock.calls[1]?.[0]);
  expect(manager.snapshot(a.id).roomState.resultsSaved).toBe(true);
  await vi.advanceTimersByTimeAsync(595000);
  expect(vi.getTimerCount()).toBe(0);
});
test('host leaves while three players alive; survivor selection and history retain host', async () => {
  const c={...b,id:'c'}; manager.connect(c);
  const room=manager.create(a,{gameMode:'blitz_survival',isPublic:true,topic:'all',questionTimeSec:20,maxPlayers:30});
  manager.join(b,room.pin); manager.join(c,room.pin); await manager.start(a.id);
  manager.leave(a.id);
  expect(manager.snapshot(b.id).roomState.hostId).toBe(b.id);
  expect(manager.snapshot(b.id).roomState.phase).toBe('question');
  manager.kick(b.id,c.id);
  expect(emit.mock.calls.find(x=>x[1]==='blitz_game_over')?.[2].winnerId).toBe(b.id);
  expect(save.mock.calls[0]?.[0]).toHaveLength(3);
});

test('90-second host grace transfers authority without stopping other players clocks', async () => {
  const c={...b,id:'c'}; manager.connect(c);
  const room=manager.create(a,{gameMode:'blitz_survival',isPublic:true,topic:'all',questionTimeSec:20,maxPlayers:30});
  manager.join(b,room.pin); manager.join(c,room.pin); await manager.start(a.id);
  for(let i=0;i<6;i++) manager.blitzAnswer(a.id,room.pin,i,1);
  manager.disconnect(a.id);
  const indexes={b:0,c:0};
  for(let step=0;step<3;step++) {
    await vi.advanceTimersByTimeAsync(30000);
    for(const id of ['b','c'] as const) for(let j=0;j<6;j++) manager.blitzAnswer(id,room.pin,indexes[id]++,1);
  }
  expect(manager.snapshot(b.id).roomState.hostId).toBe(b.id);
  expect(manager.connect(a)).toBeNull();
  manager.kick(b.id,c.id);
  expect(save.mock.calls[0]?.[0]).toHaveLength(3);
});
test('finish stops periodic ticks immediately and disposed match cannot restart intervals', async () => {
  await start(true); manager.leave(b.id);
  expect(vi.getTimerCount()).toBe(1); // only ten-minute cleanup, no survival interval
  const ticks=emit.mock.calls.filter(c=>c[1]==='blitz_state_tick').length;
  await vi.advanceTimersByTimeAsync(10000);
  expect(emit.mock.calls.filter(c=>c[1]==='blitz_state_tick')).toHaveLength(ticks);
  manager.dispose(); expect(vi.getTimerCount()).toBe(0);
});
