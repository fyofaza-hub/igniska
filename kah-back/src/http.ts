import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import { z, ZodError } from 'zod';
import { db, publicUserSelect } from './db/client.js';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const requireAuth: RequestHandler = async (req, res, next) => {
  const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '');
  const token = z.uuid().safeParse(match?.[1]);
  if (!token.success) throw new ApiError(401, 'UNAUTHORIZED', 'Кіру қажет.');
  const user = await db.user.findUnique({
    where: { sessionToken: token.data }, select: publicUserSelect,
  });
  if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Сессия табылмады.');
  res.locals.user = user;
  res.setHeader('Cache-Control', 'no-store');
  next();
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Деректерді тексеріңіз.', details: error.issues.map(i => ({ path: i.path, code: i.code })) } });
  } else if (error instanceof ApiError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
  } else if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'JSON пішімі қате.' } });
  } else if (typeof error === 'object' && error !== null && 'status' in error && error.status === 413) {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Сұрау көлемі тым үлкен.' } });
  } else if (typeof error === 'object' && error !== null && 'status' in error && error.status === 415) {
    res.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Деректердің кодталуы қолдау таппайды.' } });
  } else if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034', 'P2028'].includes(error.code)) {
    res.status(409).json({ error: { code: 'CONFLICT', message: 'Қайта көріңіз.' } });
  } else {
    console.error('Request failed:', error instanceof Error ? error.name : 'UnknownError');
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Сервер қатесі.' } });
  }
};
