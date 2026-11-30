import { loadQuestions, printQuestionSummary } from './questions-validation.js';

try {
  printQuestionSummary(await loadQuestions());
} catch (error) {
  console.error('Проверка вопросов не пройдена:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
