import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createLibraryRepository } from '../api/library.js';
import { createFlashcardRepository } from '../api/flashcards.js';

let environment;
let alice;
let bob;
let aliceDB;
let bobDB;
let aliceCards;
before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-note2learn',
    firestore: {
      rules: await readFile(
        new URL('../backend/firestore.rules', import.meta.url),
        'utf8'
      ),
      host: '127.0.0.1',
      port: 8085
    }
  });
  aliceDB = environment
    .authenticatedContext('alice', { email: 'alice@example.test' })
    .firestore();
  bobDB = environment
    .authenticatedContext('bob', { email: 'bob@example.test' })
    .firestore();
  alice = createLibraryRepository(async () => ({ db: aliceDB, storeSDK: sdk }));
  bob = createLibraryRepository(async () => ({ db: bobDB, storeSDK: sdk }));
  aliceCards = createFlashcardRepository(async () => ({ db: aliceDB, storeSDK: sdk }));
});
after(async () => {
  await environment?.cleanup();
});

test('private CRUD, reassignment, counters, and safe subject deletion', async () => {
  const first = await alice.saveSubject('alice', {
    subjectName: 'Web Technology',
    description: 'Web fundamentals'
  });
  const second = await alice.saveSubject('alice', {
    subjectName: 'Java',
    description: ''
  });
  await assert.rejects(
    () =>
      alice.saveSubject('alice', {
        subjectName: ' WEB TECHNOLOGY ',
        description: ''
      }),
    /already have/
  );
  const originalCreated = (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', first)))
    .data()
    .createdAt.toMillis();
  await alice.saveSubject(
    'alice',
    { subjectName: 'Web Technology II', description: 'Updated description' },
    first
  );
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', first))).data().createdAt.toMillis(),
    originalCreated
  );
  const noteId = await alice.saveNote('alice', {
    title: 'HTTP',
    content: 'Request\nResponse',
    subjectId: first
  });
  const noteRef = sdk.doc(aliceDB, 'notes', noteId);
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', first))).data().noteCount,
    1
  );
  await assert.rejects(() => alice.deleteSubject('alice', first), /Move or delete/);
  await assertFails(sdk.deleteDoc(sdk.doc(aliceDB, 'subjects', first)));
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'notes', noteId)));
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'subjects', first)));
  await assertFails(sdk.getDocs(sdk.collection(aliceDB, 'notes')));
  const ownNotes = await sdk.getDocs(
    sdk.query(sdk.collection(aliceDB, 'notes'), sdk.where('userId', '==', 'alice'))
  );
  assert.equal(ownNotes.size, 1);
  await alice.saveNote(
    'alice',
    {
      title: 'HTTP revised',
      content: '<img onerror=alert(1)>\nReference',
      subjectId: first
    },
    noteId
  );
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', first))).data().noteCount,
    1
  );
  await alice.saveNote(
    'alice',
    { title: 'HTTP revised', content: 'Reference', subjectId: second },
    noteId
  );
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', first))).data().noteCount,
    0
  );
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', second))).data().noteCount,
    1
  );
  await alice.deleteSubject('alice', first);
  await alice.deleteNote('alice', noteId);
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', second))).data().noteCount,
    0
  );
  await alice.deleteSubject('alice', second);

  await environment.withSecurityRulesDisabled(async context => {
    assert.equal(
      (await sdk.getDoc(sdk.doc(context.firestore(), 'notes', noteId))).exists(),
      false
    );
    assert.equal(
      (await sdk.getDoc(sdk.doc(context.firestore(), 'subjects', second))).exists(),
      false
    );
  });
});

test('rules reject standalone note writes, spoofed ownership, counter tampering, and cross-owner moves', async () => {
  const subjectId = await alice.saveSubject('alice', {
    subjectName: 'Security',
    description: ''
  });
  const bobSubject = await bob.saveSubject('bob', {
    subjectName: 'Private',
    description: ''
  });
  const subjectRef = sdk.doc(aliceDB, 'subjects', subjectId);
  await assertFails(
    sdk.updateDoc(subjectRef, {
      noteCount: 0,
      lastNoteId: 'invented',
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(subjectRef, {
      userId: 'bob',
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.setDoc(sdk.doc(aliceDB, 'notes', 'untracked'), {
      userId: 'alice',
      subjectId,
      title: 'Untracked',
      content: 'No counter update',
      createdAt: sdk.serverTimestamp(),
      updatedAt: sdk.serverTimestamp()
    })
  );
  const noteId = await alice.saveNote('alice', {
    title: 'Private',
    content: 'Private text',
    subjectId
  });
  await assertFails(
    sdk.updateDoc(subjectRef, {
      noteCount: 0,
      lastNoteId: noteId,
      updatedAt: sdk.serverTimestamp()
    })
  );
  const noteRef = sdk.doc(aliceDB, 'notes', noteId);
  await assertFails(
    sdk.updateDoc(noteRef, {
      subjectId: bobSubject,
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(noteRef, { userId: 'bob', updatedAt: sdk.serverTimestamp() })
  );
  await assertFails(sdk.deleteDoc(noteRef));
  await assertFails(
    sdk.getDoc(sdk.doc(environment.unauthenticatedContext().firestore(), 'notes', noteId))
  );
  await assertFails(
    sdk.updateDoc(noteRef, {
      surprise: 'field',
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(noteRef, {
      title: 'x'.repeat(201),
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(noteRef, {
      subjectId: 'missing',
      updatedAt: sdk.serverTimestamp()
    })
  );
});

test('stale edits do not overwrite changes made in another tab', async () => {
  const subjectId = await alice.saveSubject('alice', {
    subjectName: 'Concurrency',
    description: ''
  });
  const noteId = await alice.saveNote('alice', {
    title: 'Original',
    content: 'Original',
    subjectId
  });
  const version = (await sdk.getDoc(sdk.doc(aliceDB, 'notes', noteId)))
    .data()
    .updatedAt.toMillis();
  await alice.saveNote('alice', { title: 'Newer', content: 'Newer', subjectId }, noteId);
  await assert.rejects(
    () =>
      alice.saveNote(
        'alice',
        {
          title: 'Stale',
          content: 'Stale',
          subjectId,
          expectedVersion: version
        },
        noteId
      ),
    /another tab/
  );
  await assert.rejects(() => alice.deleteNote('alice', noteId, version), /another tab/);
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'notes', noteId))).data().title,
    'Newer'
  );
});

test('profile rules continue to allow owner access and deny others', async () => {
  const profileRef = sdk.doc(aliceDB, 'users', 'alice');
  await assertSucceeds(
    sdk.setDoc(profileRef, {
      name: 'Alice',
      email: 'alice@example.test',
      createdAt: sdk.serverTimestamp(),
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertSucceeds(sdk.getDoc(profileRef));
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'users', 'alice')));
  await assertFails(sdk.getDocs(sdk.collection(aliceDB, 'users')));
  await assertFails(
    sdk.setDoc(sdk.doc(aliceDB, 'questionBanks', 'future'), { userId: 'alice' })
  );
});

test('concurrent note creation preserves the subject count', async () => {
  const subjectId = await alice.saveSubject('alice', {
    subjectName: 'Concurrent writing',
    description: ''
  });
  const ids = await Promise.all(
    [1, 2, 3].map(number =>
      alice.saveNote('alice', {
        title: `Note ${number}`,
        content: 'Content',
        subjectId
      })
    )
  );
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', subjectId))).data().noteCount,
    3
  );
  await Promise.all(ids.map(id => alice.deleteNote('alice', id)));
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', subjectId))).data().noteCount,
    0
  );
  await alice.deleteSubject('alice', subjectId);
});

test('flashcard CRUD and revision progress persist with safe subject reassignment', async () => {
  const first = await alice.saveSubject('alice', {
    subjectName: 'Cards first',
    description: ''
  });
  const second = await alice.saveSubject('alice', {
    subjectName: 'Cards second',
    description: ''
  });
  const id = await aliceCards.save('alice', {
    question: 'What is HTML?',
    answer: 'A markup language.',
    subjectId: first
  });
  const reference = sdk.doc(aliceDB, 'flashcards', id);
  let card = (await sdk.getDoc(reference)).data();
  assert.equal(card.revisionStatus, 'new');
  assert.equal(card.reviewCount, 0);
  assert.equal(card.lastReviewedAt, null);
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', first))).data().flashcardCount,
    1
  );
  await assert.rejects(() => alice.deleteSubject('alice', first), /Move or delete/);
  await assertFails(sdk.deleteDoc(sdk.doc(aliceDB, 'subjects', first)));
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'flashcards', id)));
  await assertFails(sdk.getDocs(sdk.collection(aliceDB, 'flashcards')));
  const own = await sdk.getDocs(
    sdk.query(sdk.collection(aliceDB, 'flashcards'), sdk.where('userId', '==', 'alice'))
  );
  assert.ok(own.docs.some(document => document.id === id));
  await aliceCards.review('alice', id, 'known');
  card = (await sdk.getDoc(reference)).data();
  assert.equal(card.revisionStatus, 'known');
  assert.equal(card.reviewCount, 1);
  assert.ok(card.lastReviewedAt.toMillis() > 0);
  const oldVersion = card.updatedAt.toMillis();
  await aliceCards.save(
    'alice',
    { question: 'Updated question', answer: 'Updated answer', subjectId: first },
    id
  );
  await assert.rejects(
    () =>
      aliceCards.save(
        'alice',
        {
          question: 'Stale question',
          answer: 'Old answer',
          subjectId: first,
          expectedVersion: oldVersion
        },
        id
      ),
    /another tab/
  );
  assert.equal((await sdk.getDoc(reference)).data().revisionStatus, 'known');
  await aliceCards.review('alice', id, 'revise');
  assert.equal((await sdk.getDoc(reference)).data().reviewCount, 2);
  await aliceCards.save(
    'alice',
    { question: 'Moved question', answer: 'Answer', subjectId: second },
    id
  );
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', first))).data().flashcardCount,
    0
  );
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', second))).data().flashcardCount,
    1
  );
  await alice.deleteSubject('alice', first);
  await aliceCards.remove('alice', id);
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'subjects', second))).data().flashcardCount,
    0
  );
  await alice.deleteSubject('alice', second);
});

test('flashcard rules deny foreign access, invented progress, direct deletion, and counter tampering', async () => {
  const subjectId = await alice.saveSubject('alice', {
    subjectName: 'Card security',
    description: ''
  });
  const foreignSubject = await bob.saveSubject('bob', {
    subjectName: 'Foreign deck',
    description: ''
  });
  const id = await aliceCards.save('alice', {
    question: 'Private question',
    answer: 'Private answer',
    subjectId
  });
  const reference = sdk.doc(aliceDB, 'flashcards', id);
  const subjectRef = sdk.doc(aliceDB, 'subjects', subjectId);
  await assertFails(
    sdk.getDoc(
      sdk.doc(environment.unauthenticatedContext().firestore(), 'flashcards', id)
    )
  );
  await assertFails(
    sdk.updateDoc(sdk.doc(bobDB, 'flashcards', id), {
      answer: 'Wrong owner',
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(reference, { userId: 'bob', updatedAt: sdk.serverTimestamp() })
  );
  await assertFails(
    sdk.updateDoc(reference, {
      subjectId: foreignSubject,
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(reference, {
      question: 'x'.repeat(2001),
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(reference, {
      revisionStatus: 'known',
      reviewCount: 50,
      lastReviewedAt: sdk.serverTimestamp(),
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(reference, {
      revisionStatus: 'invented',
      reviewCount: 1,
      lastReviewedAt: sdk.serverTimestamp(),
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.updateDoc(reference, {
      revisionStatus: 'known',
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(sdk.deleteDoc(reference));
  await assertFails(
    sdk.updateDoc(subjectRef, {
      flashcardCount: 0,
      lastFlashcardId: id,
      updatedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.setDoc(sdk.doc(aliceDB, 'flashcards', 'untracked'), {
      question: 'Untracked',
      answer: 'Answer',
      subjectId,
      userId: 'alice',
      revisionStatus: 'new',
      reviewCount: 0,
      lastReviewedAt: null,
      createdAt: sdk.serverTimestamp(),
      updatedAt: sdk.serverTimestamp()
    })
  );
  await aliceCards.review('alice', id, 'unknown');
  await assertFails(
    sdk.updateDoc(reference, {
      revisionStatus: 'new',
      reviewCount: 0,
      lastReviewedAt: null,
      updatedAt: sdk.serverTimestamp()
    })
  );
});

test('legacy subjects need no migration and concurrent card/review operations preserve counts', async () => {
  const subjectId = 'legacy-cards';
  await environment.withSecurityRulesDisabled(async context => {
    await sdk.setDoc(sdk.doc(context.firestore(), 'subjects', subjectId), {
      subjectName: 'Legacy cards',
      normalizedName: 'legacy cards',
      description: '',
      userId: 'alice',
      noteCount: 0,
      lastNoteId: null,
      createdAt: sdk.Timestamp.now(),
      updatedAt: sdk.Timestamp.now()
    });
  });
  const ids = await Promise.all(
    [1, 2, 3].map(number =>
      aliceCards.save('alice', {
        question: `Question ${number}`,
        answer: `Answer ${number}`,
        subjectId
      })
    )
  );
  const subjectRef = sdk.doc(aliceDB, 'subjects', subjectId);
  assert.equal((await sdk.getDoc(subjectRef)).data().flashcardCount, 3);
  await Promise.all([
    aliceCards.review('alice', ids[0], 'known'),
    aliceCards.review('alice', ids[0], 'revise')
  ]);
  assert.equal(
    (await sdk.getDoc(sdk.doc(aliceDB, 'flashcards', ids[0]))).data().reviewCount,
    2
  );
  const noteId = await alice.saveNote('alice', {
    title: 'Existing notes still work',
    content: 'Note content',
    subjectId
  });
  assert.equal((await sdk.getDoc(subjectRef)).data().noteCount, 1);
  await assert.rejects(() => alice.deleteSubject('alice', subjectId), /Move or delete/);
  await Promise.all(ids.map(id => aliceCards.remove('alice', id)));
  assert.equal((await sdk.getDoc(subjectRef)).data().flashcardCount, 0);
  await assert.rejects(() => alice.deleteSubject('alice', subjectId), /Move or delete/);
  await alice.deleteNote('alice', noteId);
  await alice.deleteSubject('alice', subjectId);
});
