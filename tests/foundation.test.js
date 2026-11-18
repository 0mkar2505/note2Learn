import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEmail,
  validateName,
  validatePassword
} from '../frontend/js/shared/validation.js';
import { blueprints } from '../frontend/js/import/blueprints.js';
import { friendlyError } from '../frontend/js/shared/ui.js';

test('account input rejects empty names, malformed email, and mismatched passwords', () => {
  assert.equal(validateName('  Asha  '), 'Asha');
  assert.throws(() => validateName(' '));
  assert.throws(() => validateName('a'.repeat(81)));
  assert.equal(validateEmail('  student@example.com '), 'student@example.com');
  for (const email of ['', 'student', 'student@', 'student @example.com']) {
    assert.throws(() => validateEmail(email));
  }
  assert.throws(() => validatePassword('12345', '12345'));
  assert.throws(() => validatePassword('secret1', 'secret2'));
  assert.equal(validatePassword(' secret ', ' secret '), ' secret ');
});

test('blueprints retain matching identifiers and explicit answers for each supported type', () => {
  const questionIds = [...blueprints.questions.text.matchAll(/^Q(\d+)\./gm)].map(
    match => match[1]
  );
  const answerIds = [...blueprints.answers.text.matchAll(/^A(\d+)\./gm)].map(
    match => match[1]
  );
  assert.deepEqual(questionIds, answerIds);
  assert.equal(new Set(questionIds).size, questionIds.length);
  assert.equal(
    (blueprints.combined.text.match(/^Answer:/gm) || []).length,
    questionIds.length
  );
  for (const type of ['Short answer', 'MCQ', 'True/False', 'Descriptive']) {
    assert.ok(blueprints.questions.text.includes(`[${type}]`));
  }
  assert.match(blueprints.answers.text, /^A2\. B\nExplanation:/m);
  assert.match(blueprints.answers.text, /^A3\. True$/m);
});

test('permission and sign-in failures give actionable messages without raw SDK errors', () => {
  assert.match(friendlyError({ code: 'permission-denied' }), /Publish.*firestore.rules/);
  assert.equal(
    friendlyError({ code: 'auth/user-not-found' }),
    friendlyError({ code: 'auth/wrong-password' })
  );
  assert.match(
    friendlyError({ code: 'unrecognized', message: 'internal detail' }),
    /try again/
  );
});
