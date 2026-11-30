import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { z } from 'zod';
import { db, publicUserSelect } from '../db/client.js';
import { questionSchema } from '../db/question.js';
import { config } from '../config.js';
import { RoomError, RoomManager } from './RoomManager.js';
import type { Ack, Profile } from './types.js';

const createSchema = z.strictObject({
  gameMode: z.enum(['classic', 'blitz_survival']).default('classic'),
  isPublic: z.boolean().default(false), topic: z.string().trim().min(1).max(100).default('all'),
  questionTimeSec: z.number().int().min(5).max(120).default(20),
  maxPlayers: z.number().int().min(2).max(100).default(30),
});
const empty = z.strictObject({});
export function attachMultiplayer(server: HttpServer) {
  const io = new Server(server, {
    maxHttpBufferSize: 16 * 1024,
    cors: { origin: config.origins, methods: ['GET', 'POST'], allowedHeaders: ['Content-Type', 'Authorization'] },
    allowRequest(req, callback) { callback(null, !req.headers.origin || config.origins.includes(req.headers.origin)); },
  });
  const connections = new Map<string, Set<string>>();
  const userChannel = (id: string) => `user:${id}`;
  const manager = new RoomManager({
    loadQuestions: async topic => (await db.question.findMany({ where: topic === 'all' ? {} : { topic } })).map(q => questionSchema.parse(q)),
    saveScores: async scores => {
      if (scores.length === 0) return;
      await db.$transaction(async tx => {
        const existing = await tx.scoreHistory.findMany({
          where: { id: { in: scores.map(s => s.id) } },
          select: { id: true },
        });
        const existingIds = new Set(existing.map(row => row.id));
        const toInsert = scores.filter(score => !existingIds.has(score.id));
        if (toInsert.length > 0) {
          await tx.scoreHistory.createMany({ data: toInsert });
        }
      });
    },
    emit: (id, event, payload) => { io.to(userChannel(id)).emit(event, payload); },
    presenceChanged: id => { void notifyFriends(id); },
  });
  async function friendIds(id: string) {
    const friendships = await db.friendship.findMany({ where: { status: 'accepted', OR: [{ requesterId: id }, { addresseeId: id }] } });
    return friendships.map(f => f.requesterId === id ? f.addresseeId : f.requesterId);
  }
  async function notifyFriends(id: string) {
    try {
      const friends = await friendIds(id);
      for (const friend of friends) io.to(userChannel(friend)).emit('friend_status', { userId: id, status: manager.status(id), serverNow: Date.now() });
    } catch { console.error('Friend presence lookup failed'); }
  }
  io.use(async (socket, next) => {
    try {
      const token = z.uuid().parse(socket.handshake.auth.sessionToken);
      const user = await db.user.findUnique({ where: { sessionToken: token }, select: publicUserSelect });
      if (!user) return next(new Error('UNAUTHORIZED'));
      socket.data.profile = { ...user, createdAt: user.createdAt.toISOString() } satisfies Profile;
      next();
    } catch { next(new Error('UNAUTHORIZED')); }
  });
  io.on('connection', socket => {
    const profile: Profile = socket.data.profile;
    const id = profile.id;
    const sockets = connections.get(id) ?? new Set<string>();
    sockets.add(socket.id); connections.set(id, sockets);
    void socket.join(userChannel(id));
    let windowStart = Date.now(); let events = 0;
    const maxEventsPerSec = process.env.VITEST ? 100 : 10;
    function handle<T>(event: string, schema: z.ZodType<T>, operation: (data: T) => unknown | Promise<unknown>) {
      socket.on(event, async (payload: unknown, acknowledge?: (result: Ack<unknown>) => void) => {
        const reply = (result: Ack<unknown>) => { if (typeof acknowledge === 'function') acknowledge(result); else if (!result.ok) socket.emit('action_error', result.error); };
        try {
          if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); events = 0; }
          if (++events > maxEventsPerSec) throw new RoomError('RATE_LIMIT', 'Сұраулар тым жиі жіберілді.');
          const data = schema.parse(payload);
          reply({ ok: true, data: await operation(data) });
        } catch (error) {
          const known = error instanceof RoomError;
          reply({ ok: false, error: { code: known ? error.code : error instanceof z.ZodError ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR',
            message: known ? error.message : 'Сұрауды орындау мүмкін емес.' } });
        }
      });
    }
    handle('create_room', createSchema, data => manager.create(profile, data));
    handle('join_room', z.strictObject({ pin: z.string().regex(/^\d{6}$/) }), data => manager.join(profile, data.pin));
    handle('leave_room', empty, () => { manager.leave(id); return null; });
    handle('kick_player', z.strictObject({ userId: z.uuid() }), data => { manager.kick(id, data.userId); return null; });
    handle('start_game', empty, async () => { await manager.start(id); return null; });
    handle('next_question', empty, () => { manager.next(id); return null; });
    handle('blitz_submit_answer', z.strictObject({ roomPin: z.string().regex(/^\d{6}$/), questionIndex: z.number().int().min(0), selectedIndex: z.number().int().min(0).max(3) }), data => ({ accepted: manager.blitzAnswer(id, data.roomPin, data.questionIndex, data.selectedIndex) }));
    handle('submit_answer', z.strictObject({ questionIndex: z.number().int().min(0), selectedIndex: z.number().int().min(0).max(3) }), data => ({ accepted: manager.answer(id, data.questionIndex, data.selectedIndex) }));
    handle('invite_friend', z.strictObject({ friendId: z.uuid() }), async data => {
      const room = manager.inviteRoom(id);
      if (!(await friendIds(id)).includes(data.friendId)) throw new RoomError('NOT_FRIENDS', 'Бұл ойыншы досыңыз емес.');
      if (manager.status(data.friendId) !== 'online') throw new RoomError('FRIEND_UNAVAILABLE', 'Досыңыз қазір қолжетімсіз.');
      // Recheck after the DB await: inviter could have left or started the game.
      if (manager.inviteRoom(id).pin !== room.pin) throw new RoomError('ROOM_CHANGED', 'Бөлме күйі өзгерді.');
      io.to(userChannel(data.friendId)).emit('friend_invite', { pin: room.pin, from: profile, topic: room.topic, serverNow: Date.now() });
      return null;
    });
    socket.on('disconnect', () => {
      sockets.delete(socket.id);
      if (sockets.size === 0) { connections.delete(id); manager.disconnect(id); }
    });
    const restored = manager.connect(profile);
    if (restored) socket.emit('session_restored', restored);
    socket.emit('session_ready', { user: profile, status: manager.status(id), serverNow: Date.now() });
    void friendIds(id).then(ids => {
      if (socket.connected) socket.emit('friends_presence', ids.map(userId => ({ userId, status: manager.status(userId), serverNow: Date.now() })));
    }).catch(() => socket.emit('action_error', { code: 'PRESENCE_FAILED', message: 'Достар күйі жүктелмеді.' }));
  });
  function emitFriendPairStatus(userA: string, userB: string) {
    const now = Date.now();
    io.to(userChannel(userA)).emit('friend_status', { userId: userB, status: manager.status(userB), serverNow: now });
    io.to(userChannel(userB)).emit('friend_status', { userId: userA, status: manager.status(userA), serverNow: now });
  }
  return { io, manager, emitFriendPairStatus };
}
