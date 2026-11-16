import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createQuestionHandoff } = require('../.api-test-build/question-handoff.js');

function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
}

test('question handoff is temporary, trimmed, and scoped to its selected project', () => {
  const storage = memoryStorage();
  const changed = [];
  const handoff = createQuestionHandoff(storage, id => changed.push(id));
  assert.equal(handoff.set('project-a', '  مسئله راهبردی  '), true);
  assert.equal(handoff.get('project-a'), 'مسئله راهبردی');
  assert.equal(handoff.get('project-b'), '');
  assert.deepEqual(changed, ['project-a']);
  handoff.clear('project-a');
  assert.equal(handoff.get('project-a'), '');
  assert.deepEqual(changed, ['project-a', 'project-a']);
});

test('question handoff rejects empty questions and safely handles unavailable storage', () => {
  const handoff = createQuestionHandoff({
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  });
  assert.equal(handoff.get('project'), '');
  assert.equal(handoff.set('project', '  '), false);
  assert.equal(handoff.set('project', 'question'), false);
  assert.doesNotThrow(() => handoff.clear('project'));
});

test('question handoff is consumed once so refresh does not reopen consultation', () => {
  const storage = memoryStorage();
  const handoff = createQuestionHandoff(storage);
  handoff.set('project-a', 'پرسش داشبورد');
  assert.equal(handoff.take('project-a'), 'پرسش داشبورد');
  assert.equal(handoff.take('project-a'), '');
  assert.equal(handoff.get('project-a'), '');
});
