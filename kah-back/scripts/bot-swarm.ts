import fs from 'node:fs';
import path from 'node:path';
import { io, type Socket } from 'socket.io-client';
import type {
  Ack,
  BlitzNext,
  BlitzPersonal,
  ClientToServerEvents,
  Profile,
  QuestionEvent,
  RoomState,
  ServerToClientEvents,
} from '../src/multiplayer/types.js';

type BotSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface SavedBot {
  name: string;
  id: string;
  tag: string;
  sessionToken: string;
}

const BASE_URL = process.env.LOAD_TEST_URL ?? 'http://localhost:3000';
const TOKENS_FILE = path.resolve(process.cwd(), 'scripts', '.swarm-tokens.json');

const args = process.argv.slice(2);
const pinIdx = args.indexOf('--pin');
const pin = pinIdx >= 0 ? args[pinIdx + 1] : '';
const countIdx = args.indexOf('--count');
const count = countIdx >= 0 ? Number(args[countIdx + 1]) : 49;
const burnFast = args.includes('--burn-fast');

if (!pin || !/^\d{6}$/.test(pin)) {
  console.error('Usage: npx tsx scripts/bot-swarm.ts --pin <6-digit-pin> [--count 49] [--burn-fast]');
  process.exit(1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const randInt = (min: number, max: number) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

async function ensureBots(targetCount: number): Promise<SavedBot[]> {
  if (fs.existsSync(TOKENS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8')) as SavedBot[];
      if (Array.isArray(parsed) && parsed.length >= targetCount) {
        // Verify first token is still valid in DB
        const check = await fetch(`${BASE_URL}/api/auth/me`, {
          headers: { Authorization: `Bearer ${parsed[0]!.sessionToken}` },
        });
        if (check.ok) {
          console.log(`[Swarm] Reusing ${targetCount} cached SwarmBot sessions.`);
          return parsed.slice(0, targetCount);
        }
      }
    } catch {
      // regenerate
    }
  }

  console.log(`[Swarm] Registering ${targetCount} bots via POST /api/auth/guest...`);
  const bots = await Promise.all(
    Array.from({ length: targetCount }, async (_, i): Promise<SavedBot> => {
      const res = await fetch(`${BASE_URL}/api/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `SwarmBot_${i + 1}` }),
      });
      if (!res.ok) {
        throw new Error(`Register SwarmBot_${i + 1} failed: ${res.status}`);
      }
      const data = (await res.json()) as Profile & { sessionToken: string };
      return {
        name: data.name,
        id: data.id,
        tag: data.tag,
        sessionToken: data.sessionToken,
      };
    })
  );

  fs.writeFileSync(TOKENS_FILE, JSON.stringify(bots, null, 2));
  return bots;
}

async function main() {
  const savedBots = await ensureBots(count);
  let joinedCount = 0;
  let errors = 0;
  let finished = false;
  const sockets: BotSocket[] = [];

  const shutdown = () => {
    if (finished) return;
    finished = true;
    Promise.all(
      sockets.map(
        (s) =>
          new Promise<void>((res) => {
            if (!s.connected) return res();
            s.emit('leave_room', {}, () => {
              s.disconnect();
              res();
            });
            setTimeout(() => {
              s.disconnect();
              res();
            }, 500);
          })
      )
    ).finally(() => {
      console.log(`[Swarm] Disconnected ${sockets.length} bots. Errors: ${errors}`);
      setTimeout(() => process.exit(0), 150);
    });
  };

  await Promise.all(
    savedBots.map((bot, idx) => {
      return new Promise<void>((resolve) => {
        const sock: BotSocket = io(BASE_URL, {
          path: '/socket.io',
          auth: { sessionToken: bot.sessionToken },
          transports: ['websocket'],
          reconnection: false,
        });
        sockets.push(sock);

        let blitzAlive = true;
        const isSilentBurner = idx >= count - 10; // last 10 bots deliberately let timer expire

        const scheduleBlitzAnswer = (state: BlitzPersonal | BlitzNext) => {
          if (finished || !blitzAlive || !state.question || isSilentBurner) return;
          const qIdx = state.questionIndex;
          const delay = burnFast
            ? randInt(600, 1500)
            : randInt(1500, 4000);
          setTimeout(() => {
            if (finished || !blitzAlive || !sock.connected) return;
            const selectedIndex = randInt(0, 3);
            sock.emit(
              'blitz_submit_answer',
              { roomPin: state.roomPin, questionIndex: qIdx, selectedIndex },
              () => {}
            );
          }, delay);
        };

        sock.on('blitz_game_started', (payload) => {
          blitzAlive = true;
          scheduleBlitzAnswer(payload);
        });

        sock.on('blitz_next_question', (payload) => {
          scheduleBlitzAnswer(payload);
        });

        sock.on('blitz_player_eliminated', (ev) => {
          if (ev.userId === bot.id) blitzAlive = false;
        });

        sock.on('blitz_game_over', () => {
          blitzAlive = false;
          if (!finished) {
            console.log('[Swarm] Received blitz_game_over — wrapping up.');
            setTimeout(shutdown, 1500);
          }
        });

        // Classic mode handler
        sock.on('question', (q: QuestionEvent) => {
          if (finished) return;
          const delay = randInt(180, 1100);
          setTimeout(() => {
            if (finished || !sock.connected) return;
            sock.emit(
              'submit_answer',
              { questionIndex: q.questionIndex, selectedIndex: randInt(0, 3) },
              () => {}
            );
          }, delay);
        });

        sock.on('game_over', () => {
          if (!finished) {
            console.log('[Swarm] Received classic game_over — wrapping up.');
            setTimeout(shutdown, 1500);
          }
        });

        sock.on('room_closed', () => shutdown());

        sock.once('session_ready', () => {
          const attemptJoin = () => {
            sock.emit('join_room', { pin }, (ack: Ack<RoomState>) => {
              if (ack.ok) {
                joinedCount++;
                resolve();
              } else if (ack.error.code === 'ALREADY_IN_ROOM') {
                sock.emit('leave_room', {}, () => {
                  sock.emit('join_room', { pin }, (ack2: Ack<RoomState>) => {
                    if (ack2.ok) joinedCount++;
                    else {
                      errors++;
                      console.error(`[Swarm] ${bot.name} join_room retry error: ${ack2.error.code}`);
                    }
                    resolve();
                  });
                });
              } else {
                errors++;
                console.error(`[Swarm] ${bot.name} join_room error: ${ack.error.code}`);
                resolve();
              }
            });
          };
          attemptJoin();
        });

        sock.on('connect_error', (err) => {
          errors++;
          console.error(`[Swarm] ${bot.name} connect_error: ${err.message}`);
          resolve();
        });
      });
    })
  );

  console.log(`[Swarm] READY: ${joinedCount}/${count} bots joined PIN ${pin} (errors=${errors}). Waiting for Host to start...`);

  // Safety timeout (3 minutes)
  setTimeout(() => {
    console.log('[Swarm] Safety timeout reached — shutting down.');
    shutdown();
  }, 180_000).unref();
}

main().catch((err) => {
  console.error('[Swarm] Fatal:', err);
  process.exit(1);
});
