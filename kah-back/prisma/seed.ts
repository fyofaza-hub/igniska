import { db } from '../src/db/client.js';
import { loadQuestions, printQuestionSummary } from './questions-validation.js';

try {
  // Validate the entire bank before the first database write.
  const questions = await loadQuestions();
  printQuestionSummary(questions);
  await db.$transaction(questions.map(question => db.question.upsert({
    where: { id: question.id },
    create: question,
    update: question,
  })));
  const seededCount = await db.question.count({ where: { id: { in: questions.map(q => q.id) } } });
  const total = await db.question.count();
  console.log(`Сидинг завершён: ${seededCount} вопросов набора; всего в Question: ${total}.`);
} catch (error) {
  console.error('Ошибка сидинга:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
