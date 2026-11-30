import { Router } from 'express';
import { z } from 'zod';
import { db, publicUserSelect } from '../db/client.js';
import { ApiError } from '../http.js';

export const friendsRouter = Router();
// Serialize SQLite friendship writes in this process; the transaction also protects DB consistency.
let pendingWrite: Promise<unknown> = Promise.resolve();
function write<T>(operation: () => Promise<T>): Promise<T> {
  const result = pendingWrite.then(operation);
  pendingWrite = result.catch(() => undefined);
  return result;
}

friendsRouter.post('/request', async (req, res) => {
  const { addresseeId } = z.strictObject({ addresseeId: z.uuid() }).parse(req.body);
  const requesterId: string = res.locals.user.id;
  if (requesterId === addresseeId) throw new ApiError(400, 'SELF_REQUEST', 'Өзіңізге өтініш жібере алмайсыз.');
  const result = await write(() => db.$transaction(async tx => {
    if (!await tx.user.findUnique({ where: { id: addresseeId }, select: { id: true } })) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'Ойыншы табылмады.');
    }
    const reverse = await tx.friendship.findUnique({
      where: { requesterId_addresseeId: { requesterId: addresseeId, addresseeId: requesterId } },
    });
    if (reverse) return { created: false, friendship: reverse.status === 'pending'
      ? await tx.friendship.update({ where: { id: reverse.id }, data: { status: 'accepted' } })
      : reverse };
    const existing = await tx.friendship.findUnique({ where: { requesterId_addresseeId: { requesterId, addresseeId } } });
    if (existing) return { created: false, friendship: existing };
    return { created: true, friendship: await tx.friendship.create({ data: { requesterId, addresseeId } }) };
  }));
  if (result.friendship.status === 'accepted') {
    req.app.locals.emitFriendPairStatus?.(result.friendship.requesterId, result.friendship.addresseeId);
  }
  res.status(result.created ? 201 : 200).json(result.friendship);
});

friendsRouter.post('/accept', async (req, res) => {
  const { friendshipId } = z.strictObject({ friendshipId: z.uuid() }).parse(req.body);
  const friendship = await write(() => db.$transaction(async tx => {
    const existing = await tx.friendship.findUnique({ where: { id: friendshipId } });
    if (!existing) throw new ApiError(404, 'REQUEST_NOT_FOUND', 'Өтініш табылмады.');
    if (existing.addresseeId !== res.locals.user.id) throw new ApiError(403, 'FORBIDDEN', 'Бұл өтініш сізге арналмаған.');
    if (existing.status === 'accepted') return existing;
    return tx.friendship.update({ where: { id: friendshipId }, data: { status: 'accepted' } });
  }));
  if (friendship.status === 'accepted') {
    req.app.locals.emitFriendPairStatus?.(friendship.requesterId, friendship.addresseeId);
  }
  res.json(friendship);
});

friendsRouter.get('/', async (_req, res) => {
  const userId: string = res.locals.user.id;
  const rows = await db.friendship.findMany({
    where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
    include: { requester: { select: publicUserSelect }, addressee: { select: publicUserSelect } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({
    friends: rows.filter(f => f.status === 'accepted').map(f => f.requesterId === userId ? f.addressee : f.requester),
    incoming: rows.filter(f => f.status === 'pending' && f.addresseeId === userId),
    outgoing: rows.filter(f => f.status === 'pending' && f.requesterId === userId),
  });
});
