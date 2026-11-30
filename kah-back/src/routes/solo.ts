import { randomInt } from 'node:crypto';
import { Router } from 'express';
import type { ScoreHistory } from '@prisma/client';
import { z } from 'zod';
import { db } from '../db/client.js';
import { questionSchema, type Question } from '../db/question.js';
import { ApiError } from '../http.js';

export const soloRouter = Router();
type Answer = { selectedIndex: number; isCorrect: boolean; correctIndex: number; explanationKz: string; pointsEarned: number };
type Run = {
  expiresAt: number;
  questions: Map<string, Question>;
  answers: Map<string, Answer>;
  submission?: Promise<ScoreHistory>;
};
// One active run per user, for the single-process foundation. Never trust client score totals.
const runs = new Map<string, Run>();
const ttl = 2 * 60 * 60 * 1000;
setInterval(() => {
  for (const [id, run] of runs) if (run.expiresAt <= Date.now()) runs.delete(id);
}, 60_000).unref();

function getRun(userId: string): Run {
  const run = runs.get(userId);
  if (!run || run.expiresAt <= Date.now() || run.questions.size === 0) {
    runs.delete(userId);
    throw new ApiError(409, 'NO_ACTIVE_RUN', 'Алдымен сұрақтарды алыңыз.');
  }
  return run;
}

soloRouter.get('/questions', async (req, res) => {
  const { topic, limit } = z.object({
    topic: z.string().trim().min(1).max(100).default('all'),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }).parse(req.query);
  const records = await db.question.findMany({ where: topic === 'all' ? {} : { topic } });
  const questions = records.map(record => {
    const parsed = questionSchema.safeParse(record);
    if (!parsed.success) throw new Error('Invalid question in database');
    return parsed.data;
  });
  // Fisher–Yates across the complete selection, before applying limit.
  for (let i = questions.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [questions[i], questions[j]] = [questions[j]!, questions[i]!];
  }
  const selected = questions.slice(0, limit);
  runs.set(res.locals.user.id, {
    expiresAt: Date.now() + ttl,
    questions: new Map(selected.map(q => [q.id, q])),
    answers: new Map(),
  });
  res.json(selected.map(q => ({
    id: q.id, topic: q.topic, difficulty: q.difficulty,
    questionTextKz: q.questionTextKz, codeSnippet: q.codeSnippet, optionsKz: q.optionsKz,
  })));
});

soloRouter.post('/answer', (req, res) => {
  const { questionId, selectedIndex } = z.strictObject({
    questionId: z.uuid(),
    selectedIndex: z.number().int().min(0).max(3),
    timeLeftMs: z.number().int().min(0).max(60000),
  }).parse(req.body);
  const run = getRun(res.locals.user.id);
  if (run.submission) throw new ApiError(409, 'RUN_SUBMITTED', 'Ойын нәтижесі сақталған.');
  const question = run.questions.get(questionId);
  if (!question) throw new ApiError(403, 'QUESTION_NOT_ISSUED', 'Бұл сұрақ осы ойында жоқ.');
  let answer = run.answers.get(questionId);
  if (answer && answer.selectedIndex !== selectedIndex) throw new ApiError(409, 'ALREADY_ANSWERED', 'Жауап берілген.');
  if (!answer) {
    const isCorrect = selectedIndex === question.correctIndex;
    answer = { selectedIndex, isCorrect, correctIndex: question.correctIndex,
      explanationKz: question.explanationKz, pointsEarned: isCorrect ? 100 : 0 };
    run.answers.set(questionId, answer);
  }
  const { selectedIndex: _selected, ...result } = answer;
  res.json(result);
});

soloRouter.post('/submit', async (req, res) => {
  z.strictObject({}).parse(req.body ?? {});
  const userId: string = res.locals.user.id;
  const run = getRun(userId);
  const repeated = Boolean(run.submission);
  if (!run.submission) {
    const answers = [...run.answers.values()];
    run.submission = db.scoreHistory.create({ data: {
      userId, mode: 'solo',
      score: answers.reduce((total, answer) => total + answer.pointsEarned, 0),
      correctCount: answers.filter(a => a.isCorrect).length,
      totalCount: run.questions.size,
    } }).catch(error => {
      run.submission = undefined;
      throw error;
    });
  }
  res.status(repeated ? 200 : 201).json(await run.submission);
});
