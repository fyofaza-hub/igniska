import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { ApiError, errorHandler, requireAuth } from './http.js';
import { authRouter } from './routes/auth.js';
import { usersRouter } from './routes/users.js';
import { friendsRouter } from './routes/friends.js';
import { soloRouter } from './routes/solo.js';
import { leaderboardRouter } from './routes/leaderboard.js';

export const app = express();
app.disable('x-powered-by');
app.use(cors({
  origin(origin, callback) {
    if (!origin || config.origins.includes(origin)) callback(null, true);
    else callback(new ApiError(403, 'CORS_DENIED', 'Бұл сайтқа рұқсат жоқ.'));
  },
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json({ limit: '16kb' }));
app.get('/health', (_req, res) => {
  const mem = process.memoryUsage();
  res.json({ ok: true, rssBytes: mem.rss, heapUsedBytes: mem.heapUsed });
});
app.use('/api', rateLimit({
  windowMs: 60_000,
  limit: 100,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT', message: 'Сұраулар тым жиі жіберілді. Кейінірек қайталаңыз.' },
    });
  },
}));
app.use('/api/auth', authRouter);
app.use('/api', requireAuth);
app.use('/api/users', usersRouter);
app.use('/api/friends', friendsRouter);
app.use('/api/solo', (_req, res, next) => {
  if (app.locals.roomManager?.isPlaying(res.locals.user.id)) {
    throw new ApiError(409, 'MULTIPLAYER_ACTIVE', 'Алдымен көп ойыншы ойынын аяқтаңыз.');
  }
  next();
}, soloRouter);
app.use('/api/leaderboard', leaderboardRouter);
app.get('/api/rooms/public', (_req, res) => res.json(app.locals.roomManager?.publicRooms() ?? []));
app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Мекенжай табылмады.')));
app.use(errorHandler);
