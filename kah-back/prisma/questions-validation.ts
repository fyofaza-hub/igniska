import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { questionSchema } from '../src/db/question.js';

export const topics = ['text_display', 'input_widgets', 'data_charts', 'layout', 'rerun_model'] as const;
const placeholder = /\b(?:TODO|TBD|placeholder|lorem ipsum)\b|заглушк|остальные вопросы|қалған сұрақтар/iu;
const prose = z.string().trim().min(1)
  .regex(/\p{Script=Cyrillic}/u, 'Текст должен содержать кириллицу')
  .refine(value => !placeholder.test(value), 'Заглушки недопустимы');
const seedQuestionSchema = questionSchema.extend({
  topic: z.enum(topics),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  questionTextKz: prose,
  explanationKz: prose,
  codeSnippet: z.string().trim().min(1).nullable(),
  optionsKz: z.array(z.string().trim().min(1).refine(value => !placeholder.test(value), 'Заглушки недопустимы')).length(4),
}).strict();

const normalize = (text: string) => text.normalize('NFKC').toLocaleLowerCase('kk').replace(/\s+/gu, ' ').trim();

export function validateQuestions(input: unknown) {
  const questions = z.array(seedQuestionSchema).length(50).parse(input);
  const ids = new Set<string>();
  const texts = new Set<string>();
  for (const question of questions) {
    if (ids.has(question.id)) throw new Error(`Повтор ID: ${question.id}`);
    ids.add(question.id);
    const text = normalize(question.questionTextKz);
    if (texts.has(text)) throw new Error(`Повтор вопроса: ${question.id}`);
    texts.add(text);
    if (new Set(question.optionsKz.map(normalize)).size !== 4) {
      throw new Error(`Повтор варианта ответа: ${question.id}`);
    }
  }
  for (const topic of topics) {
    const count = questions.filter(q => q.topic === topic).length;
    if (count !== 10) throw new Error(`Тема ${topic}: ожидалось 10 вопросов, получено ${count}`);
  }
  return questions;
}

export async function loadQuestions() {
  const text = await readFile(new URL('./questions.seed.json', import.meta.url), 'utf8');
  return validateQuestions(JSON.parse(text));
}

export function printQuestionSummary(questions: ReturnType<typeof validateQuestions>) {
  console.log(`Проверка вопросов: OK. Всего: ${questions.length}; дублей нет; структура и кириллица проверены.`);
  for (const topic of topics) console.log(`  ${topic}: ${questions.filter(q => q.topic === topic).length}`);
}
