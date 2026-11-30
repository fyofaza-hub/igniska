import { performance } from 'node:perf_hooks';
import { io, type Socket } from 'socket.io-client';
import type {
  Ack,
  ClientToServerEvents,
  Profile,
  QuestionEvent,
  ResultEvent,
  RoomState,
  ServerToClientEvents,
  SessionSnapshot,
} from '../src/multiplayer/types.js';

type BotSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface Bot {
  index: number;
  profile: Profile;
  token: string;
  socket: BotSocket;
  reachedGameOver: boolean;
  restoredCount: number;
  doubleClickRejected: number;
}

const BASE_URL = process.env.LOAD_TEST_URL ?? 'http://localhost:3000';
const BOT_COUNT = 50;
const STORM_ROUNDS = 5;
const CHAOS_BOT_INDICES = new Set([5, 6, 7, 8, 9]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const randomInt = (min: number, max: number) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[idx]!;
}

function summarize(values: number[]) {
  if (values.length === 0) {
    return { count: 0, avg: 0, p50: 0, p95: 0, max: 0 };
  }
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    count: values.length,
    avg: Number((sum / values.length).toFixed(1)),
    p50: Number(percentile(values, 50).toFixed(1)),
    p95: Number(percentile(values, 95).toFixed(1)),
    max: Number(Math.max(...values).toFixed(1)),
  };
}

function toMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function fetchServerRss(): Promise<number> {
  const res = await fetch(`${BASE_URL}/health`);
  if (!res.ok) throw new Error(`/health returned ${res.status}`);
  const data = (await res.json()) as { rssBytes: number };
  return data.rssBytes;
}

function emitAck<T>(
  socket: BotSocket,
  event: keyof ClientToServerEvents,
  payload: unknown
): Promise<{ ack: Ack<T>; latencyMs: number }> {
  return new Promise((resolve) => {
    const start = performance.now();
    (socket as Socket).emit(event, payload, (ack: Ack<T>) => {
      resolve({ ack, latencyMs: performance.now() - start });
    });
  });
}

function waitForEvent<T>(
  socket: BotSocket,
  event: keyof ServerToClientEvents,
  timeoutMs = 15000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      (socket as Socket).off(event, handler);
      reject(new Error(`Timeout waiting for ${String(event)}`));
    }, timeoutMs);
    const handler = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    (socket as Socket).once(event, handler);
  });
}

async function main() {
  console.log(`\n=== Ignis Load Test (${BOT_COUNT} bots, ${STORM_ROUNDS} storm rounds) ===`);
  console.log(`Target: ${BASE_URL}\n`);

  const errors: string[] = [];
  const restLatencies: number[] = [];
  const connectLatencies: number[] = [];
  const joinLatencies: number[] = [];
  const answerLatencies: number[] = [];

  const rssBefore = await fetchServerRss();
  console.log(`[Memory] Server RSS before test: ${toMB(rssBefore)}`);

  // 1. Wave of 50 simultaneous guest logins + Socket.io connections
  const waveStart = performance.now();
  const bots = await Promise.all(
    Array.from({ length: BOT_COUNT }, async (_, index): Promise<Bot> => {
      const restStart = performance.now();
      const res = await fetch(`${BASE_URL}/api/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `Bot_${index + 1}` }),
      });
      restLatencies.push(performance.now() - restStart);

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Guest login failed for Bot_${index + 1}: ${res.status} ${text}`);
      }

      const guest = (await res.json()) as Profile & { sessionToken: string };
      const { sessionToken, ...profile } = guest;

      const connStart = performance.now();
      const socket: BotSocket = io(BASE_URL, {
        path: '/socket.io',
        auth: { sessionToken },
        transports: ['websocket'],
        reconnection: false,
      });

      const bot: Bot = {
        index,
        profile,
        token: sessionToken,
        socket,
        reachedGameOver: false,
        restoredCount: 0,
        doubleClickRejected: 0,
      };

      socket.on('action_error', (err) => {
        errors.push(`Bot_${index + 1} action_error: ${err.code} ${err.message}`);
      });
      socket.on('game_over', () => {
        bot.reachedGameOver = true;
      });
      socket.on('session_restored', () => {
        bot.restoredCount += 1;
      });

      await waitForEvent(socket, 'session_ready', 10000);
      connectLatencies.push(performance.now() - connStart);
      return bot;
    })
  );
  const waveMs = Math.round(performance.now() - waveStart);
  console.log(`[Wave 1] ${bots.length}/${BOT_COUNT} bots registered & connected in ${waveMs} ms`);

  // 2. Host creates room (maxPlayers: 50) & 49 bots join simultaneously
  const host = bots[0]!;
  const createRes = await emitAck<RoomState>(host.socket, 'create_room', {
    isPublic: false,
    topic: 'rerun_model',
    questionTimeSec: 15,
    maxPlayers: BOT_COUNT,
  });
  if (!createRes.ack.ok) {
    throw new Error(`Host create_room failed: ${createRes.ack.error.code}`);
  }
  const pin = createRes.ack.data.pin;
  console.log(`[Wave 2] Room created (PIN ${pin}, maxPlayers=${BOT_COUNT}) in ${createRes.latencyMs.toFixed(1)} ms`);

  const joinStart = performance.now();
  await Promise.all(
    bots.slice(1).map(async (bot) => {
      const { ack, latencyMs } = await emitAck<RoomState>(bot.socket, 'join_room', { pin });
      joinLatencies.push(latencyMs);
      if (!ack.ok) {
        errors.push(`Bot_${bot.index + 1} join_room failed: ${ack.error.code}`);
      }
    })
  );
  console.log(`[Wave 2] 49 bots joined room in ${Math.round(performance.now() - joinStart)} ms`);

  // 3. Start game & run 5-question storm
  let resultsSaved = false;
  host.socket.on('room_state', (state) => {
    if (state.phase === 'game_over' && state.resultsSaved) {
      resultsSaved = true;
    }
  });

  const q0Promise = waitForEvent<QuestionEvent>(host.socket, 'question', 10000);
  const startRes = await emitAck<null>(host.socket, 'start_game', {});
  if (!startRes.ack.ok) {
    throw new Error(`start_game failed: ${startRes.ack.error.code}`);
  }

  let currentQuestion = await q0Promise;
  const totalQuestions = currentQuestion.totalQuestions;
  console.log(`[Wave 3] Game started (${totalQuestions} total questions; running ${STORM_ROUNDS}-round full storm)`);

  for (let round = 0; round < Math.min(STORM_ROUNDS, totalQuestions); round++) {
    const qIdx = currentQuestion.questionIndex;
    const resultPromise = waitForEvent<ResultEvent>(host.socket, 'question_result', 20000);

    await Promise.all(
      bots.map(async (bot) => {
        const isChaos = CHAOS_BOT_INDICES.has(bot.index);

        // On round 1, 5 chaos bots disconnect & reconnect mid-round
        if (isChaos && round === 1) {
          await sleep(randomInt(200, 700));
          bot.socket.disconnect();
          await sleep(250);
          const restoredPromise = waitForEvent<SessionSnapshot>(
            bot.socket,
            'session_restored',
            10000
          );
          bot.socket.connect();
          await restoredPromise;
        }

        await sleep(randomInt(200, 3000));
        const choice = randomInt(0, 3);
        const first = await emitAck<{ accepted: boolean }>(
          bot.socket,
          'submit_answer',
          { questionIndex: qIdx, selectedIndex: choice }
        );
        answerLatencies.push(first.latencyMs);
        if (!first.ack.ok || !first.ack.data.accepted) {
          errors.push(`Bot_${bot.index + 1} Q${qIdx + 1} first answer failed`);
        }

        // 5 chaos bots intentionally double-click
        if (isChaos) {
          const second = await emitAck<{ accepted: boolean }>(
            bot.socket,
            'submit_answer',
            { questionIndex: qIdx, selectedIndex: (choice + 1) % 4 }
          );
          answerLatencies.push(second.latencyMs);
          if (second.ack.ok && second.ack.data.accepted === false) {
            bot.doubleClickRejected += 1;
          } else {
            errors.push(`Bot_${bot.index + 1} Q${qIdx + 1} double-click was not rejected`);
          }
        }
      })
    );

    await resultPromise;
    console.log(`  Round ${round + 1}/${Math.min(STORM_ROUNDS, totalQuestions)} completed (all 50 answered)`);

    if (round + 1 < totalQuestions) {
      const nextQPromise = waitForEvent<QuestionEvent>(host.socket, 'question', 10000);
      await emitAck<null>(host.socket, 'next_question', {});
      currentQuestion = await nextQPromise;
    }
  }

  // Fast-forward remaining questions (if topic has >5 questions) to reach game_over & batch ScoreHistory save
  const gameOverPromise = host.reachedGameOver
    ? Promise.resolve()
    : waitForEvent(host.socket, 'game_over', 15000).then(() => undefined);

  while (!host.reachedGameOver) {
    const res = await emitAck<null>(host.socket, 'next_question', {});
    if (!res.ack.ok) break;
    await sleep(60);
  }
  await gameOverPromise;
  await sleep(300); // allow batch ScoreHistory transaction & broadcast to settle

  const rssPeak = await fetchServerRss();
  const reachedFinish = bots.filter((b) => b.reachedGameOver).length;
  const totalRestored = bots.reduce((sum, b) => sum + b.restoredCount, 0);
  const totalDoubleClickRejected = bots.reduce(
    (sum, b) => sum + b.doubleClickRejected,
    0
  );

  // 4. Cleanup all bots
  await Promise.all(
    bots.map(async (bot) => {
      await emitAck<null>(bot.socket, 'leave_room', {}).catch(() => {});
      bot.socket.disconnect();
    })
  );
  await sleep(400);
  const rssAfter = await fetchServerRss();

  // Print metrics report
  const restStats = summarize(restLatencies);
  const connStats = summarize(connectLatencies);
  const joinStats = summarize(joinLatencies);
  const ansStats = summarize(answerLatencies);

  console.log('\n=== LOAD TEST METRICS ===');
  console.log(`Bots connected & finished : ${reachedFinish} / ${BOT_COUNT}`);
  console.log(`Errors                    : ${errors.length}`);
  console.log(`Double-clicks rejected    : ${totalDoubleClickRejected} (expected ${CHAOS_BOT_INDICES.size * STORM_ROUNDS})`);
  console.log(`Mid-round reconnects      : ${totalRestored} / ${CHAOS_BOT_INDICES.size}`);
  console.log(`Batch ScoreHistory saved  : ${resultsSaved}`);
  console.log(`REST /api/auth/guest (ms) : avg=${restStats.avg}  p50=${restStats.p50}  p95=${restStats.p95}  max=${restStats.max}`);
  console.log(`Socket connect+ready (ms) : avg=${connStats.avg}  p50=${connStats.p50}  p95=${connStats.p95}  max=${connStats.max}`);
  console.log(`Socket join_room     (ms) : avg=${joinStats.avg}  p50=${joinStats.p50}  p95=${joinStats.p95}  max=${joinStats.max}`);
  console.log(`Socket submit_answer (ms) : avg=${ansStats.avg}  p50=${ansStats.p50}  p95=${ansStats.p95}  max=${ansStats.max}`);
  console.log(`Server RSS (before)       : ${toMB(rssBefore)}`);
  console.log(`Server RSS (peak)         : ${toMB(rssPeak)}`);
  console.log(`Server RSS (after clean)  : ${toMB(rssAfter)}`);

  if (errors.length > 0) {
    console.error('\nErrors encountered:');
    for (const err of errors.slice(0, 20)) console.error(' -', err);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
