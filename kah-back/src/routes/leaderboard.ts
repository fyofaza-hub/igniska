import { Router } from 'express';
import { z } from 'zod';
import { db, publicUserSelect } from '../db/client.js';

export const leaderboardRouter = Router();
leaderboardRouter.get('/', async (req, res) => {
  const { limit, mode } = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    mode: z.enum(['all', 'solo', 'multiplayer', 'blitz_survival']).default('all'),
  }).parse(req.query);
  const scores = await db.scoreHistory.groupBy({
    by: ['userId'], where: mode === 'all' ? { mode: { in: ['solo', 'multiplayer', 'blitz_survival'] } } : { mode }, _max: { score: true },
    orderBy: [{ _max: { score: 'desc' } }, { userId: 'asc' }], take: limit,
  });
  const users = await db.user.findMany({ where: { id: { in: scores.map(s => s.userId) } }, select: publicUserSelect });
  const byId = new Map(users.map(u => [u.id, u]));
  res.json(scores.map((entry, index) => ({ rank: index + 1, user: byId.get(entry.userId), score: entry._max.score })));
});
