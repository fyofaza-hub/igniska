import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateQuestions } from '../prisma/questions-validation.js';

const source = JSON.parse(await readFile(new URL('../prisma/questions.seed.json', import.meta.url), 'utf8'));
const copy = () => structuredClone(source);

test('question bank contains exactly 50 complete valid records, 10 per topic', () => {
  const questions = validateQuestions(source);
  assert.equal(questions.length, 50);
  assert.equal(questions.filter(q => q.codeSnippet !== null).length, 20);
});

test('validator rejects missing records and unbalanced or unknown topics', () => {
  assert.throws(() => validateQuestions(source.slice(1)));
  const unbalanced = copy();
  unbalanced[0].topic = 'layout';
  assert.throws(() => validateQuestions(unbalanced), /text_display/);
  const unknown = copy();
  unknown[0].topic = 'unknown';
  assert.throws(() => validateQuestions(unknown));
});

test('validator rejects duplicate IDs, normalized questions and answer choices', () => {
  const ids = copy();
  ids[1].id = ids[0].id;
  assert.throws(() => validateQuestions(ids), /ID/);
  const text = copy();
  text[1].questionTextKz = '  ' + text[0].questionTextKz.toLocaleUpperCase('kk').replaceAll(' ', '  ') + '  ';
  assert.throws(() => validateQuestions(text), /Повтор/);
  const choices = copy();
  choices[0].optionsKz[1] = choices[0].optionsKz[0];
  assert.throws(() => validateQuestions(choices), /вариант/);
});

test('validator rejects invalid options, correctIndex, blank fields and non-Cyrillic prose', () => {
  for (const options of [[], ['а', 'ә', 'б'], ['а', 'ә', 'б', 'в', 'г'], ['а', 'ә', 'б', '   ']]) {
    const data = copy();
    data[0].optionsKz = options;
    assert.throws(() => validateQuestions(data));
  }
  for (const index of [-1, 4, 1.5, '1']) {
    const data = copy();
    data[0].correctIndex = index;
    assert.throws(() => validateQuestions(data));
  }
  for (const field of ['questionTextKz', 'explanationKz']) {
    for (const value of ['   ', 'English only', 'TODO: сұрақ']) {
      const data = copy();
      data[0][field] = value;
      assert.throws(() => validateQuestions(data));
    }
  }
  for (const snippet of ['', '   ']) {
    const data = copy();
    data[0].codeSnippet = snippet;
    assert.throws(() => validateQuestions(data));
  }
});
