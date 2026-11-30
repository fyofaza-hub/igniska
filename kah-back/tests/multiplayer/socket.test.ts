import { afterAll, beforeAll, expect, test } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { io as client, type Socket } from 'socket.io-client';
import type { PrismaClient, User } from '@prisma/client';
import type { attachMultiplayer } from '../../src/multiplayer/socket.js';

let db: PrismaClient;
let runtime: ReturnType<typeof attachMultiplayer>;
let folder: string;
let url: string;
let a: User; let b: User;
const sockets: Socket[] = [];
function socket(token?: string) {
  const s = client(url, { auth: { sessionToken: token }, transports: ['websocket'], autoConnect: false, reconnection: false });
  sockets.push(s); return s;
}
function event(s: Socket, name: string, predicate: (value: any) => boolean = () => true): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { s.off(name, listener); reject(new Error(`Timed out: ${name}`)); }, 5000);
    function listener(value: any) { if (predicate(value)) { clearTimeout(timer); s.off(name, listener); resolve(value); } }
    s.on(name, listener);
  });
}
async function ack(s: Socket, name: string, payload: unknown = {}) {
  return s.timeout(5000).emitWithAck(name, payload);
}
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'kah-socket-'));
  process.env.DATABASE_URL = `file:${join(folder, 'test.db').replaceAll('\\', '/')}`;
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push'], { env: process.env, stdio: 'pipe' });
  db = (await import('../../src/db/client.js')).db;
  a = await db.user.create({ data: { name: 'Айдана', tag: '1001', avatarColor: '#ffffff' } });
  b = await db.user.create({ data: { name: 'Данияр', tag: '1002', avatarColor: '#000000' } });
  await db.friendship.create({ data: { requesterId: a.id, addresseeId: b.id, status: 'accepted' } });
  await db.question.create({ data: { topic: 'test', difficulty: 'easy', questionTextKz: 'Тест сұрағы', optionsKz: ['а', 'ә', 'б', 'в'], correctIndex: 1, explanationKz: 'Тест түсіндірмесі' } });
  const app = (await import('../../src/app.js')).app;
  const server = createServer(app);
  runtime = (await import('../../src/multiplayer/socket.js')).attachMultiplayer(server);
  app.locals.roomManager = runtime.manager;
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No address');
  url = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  for (const s of sockets) s.disconnect();
  if (runtime) { runtime.manager.dispose(); await new Promise<void>(resolve => runtime.io.close(() => resolve())); }
  if (db) await db.$disconnect();
  if (folder) await rm(folder, { recursive: true, force: true });
});
test('middleware rejects invalid and unknown tokens', async () => {
  for (const token of [undefined, 'bad', '00000000-0000-4000-8000-000000000000']) {
    const s = socket(token); const rejected = event(s, 'connect_error'); s.connect();
    expect((await rejected).message).toBe('UNAUTHORIZED');
  }
});
test('real sockets: presence, invite, public room, multi-tab reconnect, final SQLite scores', async () => {
  const sa = socket(a.sessionToken); const ready = event(sa, 'session_ready'); sa.connect(); await ready;
  const online = event(sa, 'friend_status', v => v.userId === b.id && v.status === 'online');
  const sb = socket(b.sessionToken); const readyB = event(sb, 'session_ready'); sb.connect(); await readyB; await online;
  expect((await ack(sa, 'create_room', null)).error.code).toBe('VALIDATION_ERROR');
  for (const payload of [{ maxPlayers: 101 }, { questionTimeSec: 0 }, { isPublic: 'true' }, { extra: true }]) {
    expect((await ack(sa, 'create_room', payload)).error.code).toBe('VALIDATION_ERROR');
  }
  expect((await ack(sa, 'join_room', { pin: '000000' })).error.code).toBe('ROOM_NOT_FOUND');
  const created = await ack(sa, 'create_room', { isPublic: true, topic: 'test' });
  expect(created.ok).toBe(true); expect(created.data.pin).toMatch(/^\d{6}$/);
  expect(Object.keys(created.data).sort()).toEqual(['gameMode', 'isPublic', 'topic', 'questionTimeSec', 'maxPlayers', 'pin', 'hostId', 'phase', 'questionIndex', 'totalQuestions', 'players', 'resultsSaved'].sort());
  const listed = await fetch(`${url}/api/rooms/public`, { headers: { Authorization: `Bearer ${a.sessionToken}` } }).then(r => r.json());
  expect(listed[0].pin).toBe(created.data.pin);
  const invite = event(sb, 'friend_invite');
  expect((await ack(sa, 'invite_friend', { friendId: b.id })).ok).toBe(true);
  expect((await invite).pin).toBe(created.data.pin);
  expect((await ack(sb, 'join_room', { pin: created.data.pin })).ok).toBe(true);
  expect((await ack(sb, 'start_game')).error.code).toBe('HOST_ONLY');
  const qa = event(sa, 'question'); const qb = event(sb, 'question');
  // Preload a solo run, then try to use it as an answer oracle during multiplayer.
  const soloQuestions = await fetch(`${url}/api/solo/questions`, { headers: { Authorization: `Bearer ${a.sessionToken}` } }).then(r => r.json());
  await ack(sa, 'start_game');
  expect((await qa).question).not.toHaveProperty('correctIndex');
  expect((await qb).endsAt).toBeGreaterThan(Date.now());
  const oracle = await fetch(`${url}/api/solo/answer`, { method: 'POST', headers: { Authorization: `Bearer ${a.sessionToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ questionId: soloQuestions[0].id, selectedIndex: 0, timeLeftMs: 1 }) });
  expect(oracle.status).toBe(409);
  const duplicates = await Promise.all([ack(sa, 'submit_answer', { questionIndex: 0, selectedIndex: 1 }), ack(sa, 'submit_answer', { questionIndex: 0, selectedIndex: 1 })]);
  expect(duplicates.map(r => r.data.accepted).sort()).toEqual([false, true]);
  const tab = socket(a.sessionToken); const tabRestored = event(tab, 'session_restored'); tab.connect(); await tabRestored;
  sa.disconnect();
  expect(runtime.manager.snapshot(a.id).players.find(p => p.id === a.id)?.connected).toBe(true);
  const disconnected = event(sb, 'room_state', s => s.players.find((p: any) => p.id === a.id)?.connected === false);
  tab.disconnect(); await disconnected;
  expect((await fetch(`${url}/api/solo/questions`, { headers: { Authorization: `Bearer ${a.sessionToken}` } })).status).toBe(409);
  await new Promise(resolve => setTimeout(resolve, 5000));
  const restoredSocket = socket(a.sessionToken); const restoredEvent = event(restoredSocket, 'session_restored'); restoredSocket.connect();
  const restored = await restoredEvent;
  expect(Object.keys(restored).sort()).toEqual(['roomState', 'currentQuestion', 'result', 'endsAt', 'serverNow', 'hasAnsweredCurrent', 'score', 'streak', 'players'].sort());
  expect(restored.hasAnsweredCurrent).toBe(true);
  expect(restored.endsAt - restored.serverNow).toBeLessThanOrEqual(15000);
  expect(restored.endsAt - restored.serverNow).toBeGreaterThan(10000);
  expect(restored.streak).toBe(1);
  expect(restored.score).toBeGreaterThanOrEqual(600);
  expect(restored.roomState.hostId).toBe(a.id);
  const result = event(sb, 'question_result');
  await ack(sb, 'submit_answer', { questionIndex: 0, selectedIndex: 0 });
  expect((await result).correctIndex).toBe(1);
  const saved = event(sb, 'room_state', s => s.resultsSaved);
  await ack(restoredSocket, 'next_question'); await saved;
  const scores = await db.scoreHistory.findMany({ where: { mode: 'multiplayer' } });
  expect(scores).toHaveLength(2);
  expect(scores.find(s => s.userId === a.id)?.correctCount).toBe(1);
  expect(scores.find(s => s.userId === b.id)?.score).toBe(0);
  const board = await fetch(`${url}/api/leaderboard`, { headers: { Authorization: `Bearer ${a.sessionToken}` } }).then(r => r.json());
  expect(board.find((entry: any) => entry.user.id === a.id)?.score).toBe(scores.find(s => s.userId === a.id)?.score);
  expect(Object.keys(board[0]).sort()).toEqual(['rank', 'score', 'user']);
  expect(JSON.stringify(board)).not.toContain('sessionToken');
  const soloBoard = await fetch(`${url}/api/leaderboard?mode=solo`, { headers: { Authorization: `Bearer ${a.sessionToken}` } }).then(r => r.json());
  expect(soloBoard).toEqual([]);
  const multiBoard = await fetch(`${url}/api/leaderboard?mode=multiplayer`, { headers: { Authorization: `Bearer ${a.sessionToken}` } }).then(r => r.json());
  expect(multiBoard).toEqual(board);
});

test('socket contract: invite authorization, kick, leave, strict errors and forbidden Origin', async () => {
  const users = await Promise.all([3, 4, 5].map(i => db.user.create({ data: { name: `Ойыншы ${i}`, tag: `100${i}`, avatarColor: '#fff' } })));
  const clients: Socket[] = [];
  for (const user of users) {
    const s = socket(user.sessionToken); const ready = event(s, 'session_ready'); s.connect(); await ready; clients.push(s);
  }
  const host = clients[0]!; const member = clients[1]!; const stranger = clients[2]!;
  expect((await ack(host, 'invite_friend', { friendId: users[1]!.id })).error.code).toBe('NOT_IN_ROOM');
  const room = (await ack(host, 'create_room', { topic: 'missing', isPublic: false })).data;
  expect((await ack(host, 'invite_friend', { friendId: users[1]!.id })).error.code).toBe('NOT_FRIENDS');
  await ack(member, 'join_room', { pin: room.pin });
  expect((await ack(member, 'kick_player', { userId: users[0]!.id })).error.code).toBe('HOST_ONLY');
  expect((await ack(host, 'kick_player', { userId: users[0]!.id })).error.code).toBe('SELF_KICK');
  expect((await ack(host, 'start_game')).error.code).toBe('NO_QUESTIONS');
  const kicked = event(member, 'room_left');
  expect(await ack(host, 'kick_player', { userId: users[1]!.id })).toEqual({ ok: true, data: null });
  expect(await kicked).toEqual({ pin: room.pin, reason: 'kicked' });
  expect((await ack(member, 'join_room', { pin: room.pin })).error.code).toBe('KICKED');
  const error = event(stranger, 'action_error'); stranger.emit('join_room', { pin: 'short' });
  expect(Object.keys(await error).sort()).toEqual(['code', 'message']);
  const left = event(host, 'room_left');
  expect(await ack(host, 'leave_room')).toEqual({ ok: true, data: null });
  expect(await left).toEqual({ pin: room.pin, reason: 'left' });
  expect((await ack(host, 'next_question')).error.code).toBe('NOT_IN_ROOM');
  const forbidden = client(url, { auth: { sessionToken: users[0]!.sessionToken }, extraHeaders: { Origin: 'https://forbidden.example' }, transports: ['websocket'], reconnection: false, autoConnect: false });
  sockets.push(forbidden); const denied = event(forbidden, 'connect_error'); forbidden.connect(); await denied;
  expect(forbidden.connected).toBe(false);
});

test('blitz sockets deliver personal questions, penalties, winner and SQLite history', async () => {
  const users = await Promise.all([6,7].map(i => db.user.create({ data: { name: `Блиц ${i}`, tag: `100${i}`, avatarColor: '#fff' } })));
  const clients: Socket[] = [];
  for (const user of users) { const s=socket(user.sessionToken); const ready=event(s,'session_ready'); s.connect(); await ready; clients.push(s); }
  const host=clients[0]!; const guest=clients[1]!;
  const room=(await ack(host,'create_room',{ gameMode:'blitz_survival', topic:'test', isPublic:true })).data;
  expect(room.gameMode).toBe('blitz_survival');
  await ack(guest,'join_room',{pin:room.pin});
  const first=event(host,'blitz_game_started'); const second=event(guest,'blitz_game_started');
  await ack(host,'start_game');
  expect((await first).timeBankMs).toBe(60000);
  expect((await second).question).not.toHaveProperty('correctIndex');
  const next=event(host,'blitz_next_question');
  await ack(host,'blitz_submit_answer',{roomPin:room.pin,questionIndex:0,selectedIndex:1});
  const bonus=await next; expect(bonus.timeDeltaMs).toBe(5000); expect(bonus.timeBankMs).toBeGreaterThan(64000);
  const disconnected=event(guest,'room_state',s=>s.players.find((p:any)=>p.id===users[0]!.id)?.connected===false);
  host.disconnect(); await disconnected;
  const reconnected=socket(users[0]!.sessionToken); const restoredEvent=event(reconnected,'session_restored'); reconnected.connect();
  const restored=await restoredEvent;
  expect(restored.blitz.questionIndex).toBe(1);
  expect(restored.blitz.score).toBe(200);
  expect(restored.blitz.streak).toBe(1);
  expect(restored.blitz.timeBankMs).toBeLessThanOrEqual(bonus.timeBankMs);
  expect(restored.blitz.question).not.toHaveProperty('correctIndex');
  const over=event(reconnected,'blitz_game_over'); const saved=event(reconnected,'room_state',s=>s.resultsSaved);
  for(let i=0;i<6;i++) await ack(guest,'blitz_submit_answer',{roomPin:room.pin,questionIndex:i,selectedIndex:0});
  expect((await over).winnerId).toBe(users[0]!.id); await saved;
  const rows=await db.scoreHistory.findMany({where:{mode:'blitz_survival'}});
  expect(rows).toHaveLength(2); expect(rows.find(r=>r.userId===users[1]!.id)?.totalCount).toBe(6);
  expect((await ack(reconnected,'blitz_submit_answer',{roomPin:room.pin,questionIndex:1,selectedIndex:1})).data.accepted).toBe(false);
  expect(await db.scoreHistory.count({where:{mode:'blitz_survival'}})).toBe(2);
});
