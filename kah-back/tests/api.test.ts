import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import type { Server } from 'node:http';
import type { PrismaClient } from '@prisma/client';

let server: Server;
let db: PrismaClient;
let folder: string;
let base: string;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'kah-test-'));
  process.env.DATABASE_URL = `file:${join(folder, 'test.db').replaceAll('\\', '/')}`;
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push'], { env: process.env, stdio: 'pipe' });
  db = (await import('../src/db/client.js')).db;
  const { app } = await import('../src/app.js');
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}/api`;
});
after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (db) await db.$disconnect();
  if (folder) await rm(folder, { recursive: true, force: true });
});
async function api(path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}
async function guest(name = 'Айдана') {
  const result = await api('/auth/guest', undefined, { name });
  assert.equal(result.status, 201);
  return result.body;
}

test('guest names, unique tags, bearer authentication and CORS', async () => {
  for (const name of ['', '   ', 'А', 'a'.repeat(21), '<script>', '!!!', 'А\u200bБ', 'А\nБ']) {
    assert.equal((await api('/auth/guest', undefined, { name })).status, 400);
  }
  const a = await guest('  Айдана  ');
  const b = await guest();
  assert.equal(a.name, 'Айдана');
  assert.match(a.tag, /^\d{4}$/);
  assert.notEqual(a.tag, b.tag);
  assert.match(a.sessionToken, /^[\da-f-]{36}$/);
  assert.equal((await api('/auth/me')).status, 401);
  assert.equal((await api('/auth/me', 'invalid')).status, 401);
  assert.equal((await api('/auth/me', '00000000-0000-4000-8000-000000000000')).status, 401);
  const me = await api('/auth/me', a.sessionToken);
  assert.equal(me.body.id, a.id);
  assert.ok(!('sessionToken' in me.body));
  assert.equal((await api('/auth/me', a.sessionToken, undefined, { Origin: 'https://untrusted.example' })).status, 403);
  const allowed = await api('/auth/me', a.sessionToken, undefined, { Origin: 'http://localhost:8501' });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:8501');
  const preflight = await fetch(`${base}/auth/guest`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:8501', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
  assert.equal(preflight.status, 204);
});

test('REST errors use documented status and JSON envelope', async () => {
  const user = await guest('Әли-Нұр');
  for (const path of ['/auth/me', '/users/search?q=а', '/friends', '/solo/questions', '/leaderboard', '/rooms/public']) {
    const response = await api(path);
    assert.equal(response.status, 401, path);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  }
  const missing = await api('/unknown', user.sessionToken);
  assert.equal(missing.status, 404);
  assert.deepEqual(Object.keys(missing.body), ['error']);
  for (const [body, contentType, status] of [
    ['{', 'application/json', 400],
    [JSON.stringify({ name: 'x'.repeat(17000) }), 'application/json', 413],
    ['{}', 'application/json; charset=invalid', 415],
  ] as const) {
    const response = await fetch(`${base}/auth/guest`, { method: 'POST', headers: { 'Content-Type': contentType }, body });
    assert.equal(response.status, status);
    assert.equal(typeof (await response.json()).error.code, 'string');
  }
});

test('search excludes self, supports Kazakh case and name#tag without leaking tokens', async () => {
  const a = await guest('Әлия');
  const b = await guest('Әлия');
  const result = await api('/users/search?q=' + encodeURIComponent(`әлия#${b.tag}`), a.sessionToken);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.map((u: { id: string }) => u.id), [b.id]);
  assert.ok(!JSON.stringify(result.body).includes('sessionToken'));
  const own = await api('/users/search?q=' + encodeURIComponent(`Әлия#${a.tag}`), a.sessionToken);
  assert.deepEqual(own.body, []);
  assert.equal((await api('/users/search?q=', a.sessionToken)).status, 400);
  assert.equal((await api('/users/search?q=x%23bad', a.sessionToken)).status, 400);
  for (const query of ['limit=0', 'limit=101', 'mode=unknown', 'limit=2.5']) {
    assert.equal((await api(`/leaderboard?${query}`, a.sessionToken)).status, 400);
  }
});

test('friend requests are idempotent and opposite pending requests auto-accept', async () => {
  const a = await guest();
  const b = await guest('Данияр');
  const c = await guest('Бекзат');
  assert.equal((await api('/friends/request', a.sessionToken, { addresseeId: a.id })).status, 400);
  const request = await api('/friends/request', a.sessionToken, { addresseeId: b.id });
  assert.equal(request.status, 201);
  assert.equal(request.body.status, 'pending');
  assert.deepEqual(Object.keys(request.body).sort(), ['id', 'requesterId', 'addresseeId', 'status', 'createdAt'].sort());
  assert.equal((await api('/friends/request', a.sessionToken, { addresseeId: b.id })).body.id, request.body.id);
  assert.equal((await api('/friends/accept', c.sessionToken, { friendshipId: request.body.id })).status, 403);
  assert.equal((await api('/friends/accept', a.sessionToken, { friendshipId: request.body.id })).status, 403);
  const reverse = await api('/friends/request', b.sessionToken, { addresseeId: a.id });
  assert.equal(reverse.body.id, request.body.id);
  assert.equal(reverse.body.status, 'accepted');
  assert.equal(await db.friendship.count({ where: { OR: [{ requesterId: a.id, addresseeId: b.id }, { requesterId: b.id, addresseeId: a.id }] } }), 1);
  const list = await api('/friends', a.sessionToken);
  assert.deepEqual(Object.keys(list.body).sort(), ['friends', 'incoming', 'outgoing']);
  assert.equal(list.body.friends[0].id, b.id);
  assert.ok(!JSON.stringify(list.body).includes('sessionToken'));
  const another = await api('/friends/request', c.sessionToken, { addresseeId: b.id });
  const pending = await api('/friends', b.sessionToken);
  assert.equal(pending.body.incoming[0].id, another.body.id);
  assert.equal((await api('/friends/accept', b.sessionToken, { friendshipId: another.body.id })).body.status, 'accepted');
});

test('simultaneous opposite requests create a single accepted friendship', async () => {
  const a = await guest();
  const b = await guest();
  const results = await Promise.all([
    api('/friends/request', a.sessionToken, { addresseeId: b.id }),
    api('/friends/request', b.sessionToken, { addresseeId: a.id }),
  ]);
  assert.ok(results.every(r => r.status === 200 || r.status === 201));
  const rows = await db.friendship.findMany({ where: { OR: [{ requesterId: a.id }, { requesterId: b.id }] } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.status, 'accepted');
});

test('solo hides solutions, checks issued answers, prevents replay and saves server totals', async () => {
  const a = await guest();
  const outsider = await guest();
  // Synthetic records exist only inside the disposable test database.
  const questions = await Promise.all(Array.from({ length: 6 }, (_, i) => db.question.create({ data: {
    topic: 'test-only', difficulty: 'test', questionTextKz: `fixture-${i}`,
    optionsKz: ['a', 'b', 'c', 'd'], correctIndex: 2, explanationKz: 'fixture-explanation',
  } })));
  const first = questions[0]!;
  assert.equal((await api('/solo/answer', outsider.sessionToken, { questionId: first.id, selectedIndex: 2, timeLeftMs: 1000 })).status, 409);
  assert.equal((await api('/solo/questions?limit=0', a.sessionToken)).status, 400);
  const issued = await api('/solo/questions?topic=test-only&limit=50', a.sessionToken);
  assert.equal(issued.body.length, 6);
  for (const question of issued.body) {
    assert.ok(!('correctIndex' in question));
    assert.ok(!('explanationKz' in question));
    assert.equal(question.optionsKz.length, 4);
  }
  assert.equal((await api('/solo/answer', a.sessionToken, { questionId: first.id, selectedIndex: 4, timeLeftMs: 1000 })).status, 400);
  assert.equal((await api('/solo/answer', a.sessionToken, { questionId: first.id, selectedIndex: 2, timeLeftMs: -1 })).status, 400);
  const answer = await api('/solo/answer', a.sessionToken, { questionId: first.id, selectedIndex: 2, timeLeftMs: 1000 });
  assert.deepEqual(answer.body, { isCorrect: true, correctIndex: 2, explanationKz: 'fixture-explanation', pointsEarned: 100 });
  assert.deepEqual((await api('/solo/answer', a.sessionToken, { questionId: first.id, selectedIndex: 2, timeLeftMs: 1000 })).body, answer.body);
  assert.equal((await api('/solo/answer', a.sessionToken, { questionId: first.id, selectedIndex: 0, timeLeftMs: 1000 })).status, 409);
  const wrong = await api('/solo/answer', a.sessionToken, { questionId: questions[1]!.id, selectedIndex: 0, timeLeftMs: 0 });
  assert.equal(wrong.body.isCorrect, false);
  assert.equal(wrong.body.pointsEarned, 0);
  assert.equal((await api('/solo/submit', a.sessionToken, { score: 999999 })).status, 400);
  const submissions = await Promise.all([api('/solo/submit', a.sessionToken, {}), api('/solo/submit', a.sessionToken, {})]);
  assert.deepEqual(submissions.map(s => s.status).sort(), [200, 201]);
  assert.equal(submissions[0]!.body.id, submissions[1]!.body.id);
  const submitted = submissions[0]!;
  assert.equal(submitted.body.score, 100);
  assert.equal(submitted.body.correctCount, 1);
  assert.equal(submitted.body.totalCount, 6);
  assert.equal((await api('/solo/submit', a.sessionToken, {})).body.id, submitted.body.id);
  assert.equal(await db.scoreHistory.count({ where: { userId: a.id } }), 1);
  assert.equal((await api('/solo/answer', a.sessionToken, { questionId: questions[1]!.id, selectedIndex: 2, timeLeftMs: 1 })).status, 409);
  const leaderboard = await api('/leaderboard', a.sessionToken);
  assert.equal(leaderboard.body[0].user.id, a.id);
  assert.equal(leaderboard.body[0].score, 100);
  assert.ok(!JSON.stringify(leaderboard.body).includes('sessionToken'));
  const empty = await api('/solo/questions?topic=missing', outsider.sessionToken);
  assert.deepEqual(empty.body, []);
  assert.equal((await api('/solo/submit', outsider.sessionToken, {})).status, 409);
});

test('seed is repeatable, updates bank records and preserves existing users, results and questions', async () => {
  const bank = JSON.parse(await readFile(new URL('../prisma/questions.seed.json', import.meta.url), 'utf8'));
  const usersBefore = await db.user.count();
  const scoresBefore = await db.scoreHistory.count();
  const otherQuestionsBefore = await db.question.count();
  const runSeed = () => execFileSync(process.execPath, ['--import', 'tsx', 'prisma/seed.ts'], { env: process.env, stdio: 'pipe' }).toString();
  assert.match(runSeed(), /Сидинг завершён: 50/);
  const firstId = bank[0].id;
  await db.question.update({ where: { id: firstId }, data: { explanationKz: 'Өзгертілген мән' } });
  assert.match(runSeed(), /Сидинг завершён: 50/);
  assert.equal(await db.question.count(), otherQuestionsBefore + 50);
  assert.equal((await db.question.findUniqueOrThrow({ where: { id: firstId } })).explanationKz, bank[0].explanationKz);
  assert.equal(await db.user.count(), usersBefore);
  assert.equal(await db.scoreHistory.count(), scoresBefore);
});
