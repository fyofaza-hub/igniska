import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db, publicUserSelect } from '../db/client.js';
import { ApiError, requireAuth } from '../http.js';
import { Prisma } from '@prisma/client';

export const authRouter = Router();
const guestBody = z.strictObject({
  name: z.string().trim().min(2).max(20)
    .regex(/^[\p{L}\p{N}][\p{L}\p{N} ._'’-]*$/u),
});
const colors = ['#0284C7', '#059669', '#FF5E1A', '#D97706', '#E11D48'];

authRouter.post('/guest', async (req, res) => {
  const { name } = guestBody.parse(req.body);
  // A random starting point and complete scan also work near tag exhaustion.
  const start = randomInt(10000);
  const used = new Set((await db.user.findMany({ select: { tag: true } })).map(u => u.tag));
  for (let i = 0; i < 10000; i++) {
    const tag = String((start + i) % 10000).padStart(4, '0');
    if (used.has(tag)) continue;
    try {
      const user = await db.user.create({
        data: { name, tag, avatarColor: colors[randomInt(colors.length)]! },
        select: { ...publicUserSelect, sessionToken: true },
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(user);
      return;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    }
  }
  throw new ApiError(503, 'TAGS_EXHAUSTED', 'Бос ойыншы коды қалмады.');
});

authRouter.get('/me', requireAuth, (_req, res) => res.json(res.locals.user));
