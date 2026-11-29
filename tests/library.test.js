import test from 'node:test';
import assert from 'node:assert/strict';
import { subjectInput, noteInput, filterNotes } from '../api/library-model.js';

test('subjects normalize whitespace and casing without losing the displayed name', () => {
  assert.deepEqual(subjectInput('  Web   Technology ', '  Semester 1 '), {
    subjectName: 'Web Technology',
    normalizedName: 'web technology',
    description: 'Semester 1'
  });
  assert.throws(() => subjectInput('  '));
  assert.throws(() => subjectInput('a'.repeat(81)));
  assert.throws(() => subjectInput('Math', 'x'.repeat(501)));
});

test('notes retain line breaks and reject blank content, oversized text, and missing subjects', () => {
  const content = '  Heading\n\nExplanation with <script> kept as text.\n';
  assert.equal(noteInput('  Title ', content, 'subject-1').content, content);
  assert.throws(() => noteInput(' ', content, 'subject-1'));
  assert.throws(() => noteInput('Title', ' ', 'subject-1'));
  assert.throws(() => noteInput('Title', 'x'.repeat(100001), 'subject-1'));
  assert.throws(() => noteInput('Title', content, ''));
  assert.throws(() => noteInput('Title', content, 'subjects/1'));
});

test('search covers full content and combines with the subject filter', () => {
  const notes = [
    {
      id: 'a',
      title: 'Web',
      content: 'An idea\nDeep inside: Synchronization',
      subjectId: 'java'
    },
    {
      id: 'b',
      title: 'Synchronization',
      content: 'Other text',
      subjectId: 'networks'
    }
  ];
  assert.equal(filterNotes(notes, ' SYNCHRONIZATION ').length, 2);
  assert.deepEqual(
    filterNotes(notes, 'synchronization', 'java').map(note => note.id),
    ['a']
  );
  assert.equal(filterNotes(notes, 'nothing').length, 0);
  assert.equal(filterNotes(notes).length, 2);
});
