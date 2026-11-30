import { Router } from 'express';
import { z } from 'zod';
import { db, publicUserSelect } from '../db/client.js';

export const usersRouter = Router();
usersRouter.get('/search', async (req, res) => {
  const { q } = z.object({ q: z.string().trim().min(1).max(100) }).parse(req.query);
  const separator = q.lastIndexOf('#');
  const name = (separator < 0 ? q : q.slice(0, separator)).toLocaleLowerCase('kk');
  const tag = separator < 0 ? undefined : q.slice(separator + 1);
  if (tag !== undefined) z.string().regex(/^\d{4}$/).parse(tag);
  // SQLite's built-in NOCASE supports ASCII only. Filter names in JS for Kazakh case folding.
  // The globally unique four-digit tag bounds this dataset to 10,000 users.
  const users = await db.user.findMany({
    where: { id: { not: res.locals.user.id }, ...(tag === undefined ? {} : { tag }) },
    select: publicUserSelect,
    orderBy: [{ name: 'asc' }, { tag: 'asc' }],
  });
  res.json(users.filter(u => tag === undefined
    ? u.name.toLocaleLowerCase('kk').includes(name)
    : u.name.toLocaleLowerCase('kk') === name).slice(0, 50));
});
