import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createGroqUsageRecorder } from '../backend/groq-usage.mjs';
import { createQuizRepository } from '../api/quizzes.js';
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
import { createQuestionBankRepository } from '../api/question-banks.js';
import { createBillingRepository } from '../api/billing.js';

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

test('Firestore enforces each note limit and keeps larger notes readable after downgrade', async () => {
  const uid = 'note-tier-student';
  const db = environment.authenticatedContext(uid).firestore();
  const library = createLibraryRepository(async () => ({ db, storeSDK: sdk }));
  const subjectId = await library.saveSubject(uid, { subjectName: 'Tier limits', description: '' });
  const save = length => library.saveNote(uid, {
    title: 'Tier limit test',
    content: 'x'.repeat(length),
    subjectId
  });
  const assignPlan = plan => environment.withSecurityRulesDisabled(context => {
    const subscription = sdk.doc(context.firestore(), 'subscriptions', uid);
    return sdk.setDoc(subscription, {
      plan,
      status: 'active',
      accessUntil: sdk.Timestamp.fromMillis(Date.now() + 3600000)
    });
  });
  await assertSucceeds(save(25000));
  await assertFails(save(25001));
  await assignPlan('pro');
  await assertSucceeds(save(50000));
  await assertFails(save(50001));
  await assignPlan('max');
  const id = await assertSucceeds(save(100000));
  await assert.rejects(() => save(100001), /100,000/);
  await assignPlan('pro');
  assert.equal((await library.readNote(uid, id)).content.length, 100000);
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

  await environment.withSecurityRulesDisabled(async (context) => {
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
    [1, 2, 3].map((number) =>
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
  await Promise.all(ids.map((id) => alice.deleteNote('alice', id)));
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
  assert.ok(own.docs.some((document) => document.id === id));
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
  await environment.withSecurityRulesDisabled(async (context) => {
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
    [1, 2, 3].map((number) =>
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
  await Promise.all(ids.map((id) => aliceCards.remove('alice', id)));
  assert.equal((await sdk.getDoc(subjectRef)).data().flashcardCount, 0);
  await assert.rejects(() => alice.deleteSubject('alice', subjectId), /Move or delete/);
  await alice.deleteNote('alice', noteId);
  await alice.deleteSubject('alice', subjectId);
});

test('question banks save all 40 verified rows atomically and protect child documents', async () => {
  const banks = createQuestionBankRepository(async () => ({
    db: aliceDB,
    storeSDK: sdk
  }));
  const rows = Array.from({ length: 40 }, (_, index) => ({
    number: String(index + 1),
    kind: 'Short answer',
    question: 'What is ' + index + '?',
    answer: 'Answer ' + index
  }));
  await setSubscription('alice', 'active', Date.now() + 86400000);
  const subjectId = await alice.saveSubject('alice', {
    subjectName: 'Bank tests',
    description: ''
  });
  const id = await banks.save('alice', 'Verified sample', rows, subjectId);
  assert.deepEqual(await banks.read(id), rows);
  assert.ok((await banks.list('alice')).some((bank) => bank.id === id));
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'questionBanks', id)));
  await assertFails(sdk.getDocs(sdk.collection(bobDB, 'questionBanks', id, 'questions')));
  await assertFails(
    sdk.updateDoc(sdk.doc(aliceDB, 'questionBanks', id, 'questions', '1'), {
      answer: 'tampered'
    })
  );
  await assertFails(sdk.deleteDoc(sdk.doc(aliceDB, 'questionBanks', id)));
  const badBank = sdk.doc(sdk.collection(aliceDB, 'questionBanks'));
  const batch = sdk.writeBatch(aliceDB);
  batch.set(badBank, {
    userId: 'alice',
    title: 'Invalid',
    subjectId,
    createdAt: sdk.serverTimestamp()
  });
  batch.set(sdk.doc(badBank, 'questions', '1'), { ...rows[0], number: 1, answer: '' });
  await assertFails(batch.commit());
  await environment.withSecurityRulesDisabled(async (context) => {
    assert.equal(
      (
        await sdk.getDoc(sdk.doc(context.firestore(), 'questionBanks', badBank.id))
      ).exists(),
      false
    );
  });
});

test('an imported flashcard can be retried without creating a second card or changing the subject count', async () => {
  const subjectId = await alice.saveSubject('alice', {
    subjectName: 'PDF revision',
    description: ''
  });
  const row = { question: 'A PDF question', answer: 'A PDF answer', subjectId };
  const id = 'pdf-import-retry';
  assert.equal(await aliceCards.saveImported('alice', row, id), id);
  assert.equal(await aliceCards.saveImported('alice', row, id), id);
  const subject = await sdk.getDoc(sdk.doc(aliceDB, 'subjects', subjectId));
  assert.equal(subject.data().flashcardCount, 1);
  const card = await sdk.getDoc(sdk.doc(aliceDB, 'flashcards', id));
  assert.equal(card.data().revisionStatus, 'new');
  assert.equal(card.data().question, row.question);
  assert.equal(card.data().answer, row.answer);
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'flashcards', id)));
});

async function setSubscription(uid, status, end) {
  await environment.withSecurityRulesDisabled(async (context) => {
    await sdk.setDoc(sdk.doc(context.firestore(), 'subscriptions', uid), {
      plan: 'pro',
      status,
      email: uid + '@example.test',
      accessUntil: sdk.Timestamp.fromMillis(end)
    });
  });
}

test('Free users cannot create or read banks, and expired Pro access is revoked', async () => {
  const banks = createQuestionBankRepository(async () => ({ db: bobDB, storeSDK: sdk }));
  const rows = [
    { number: '1', kind: 'Short answer', question: 'Prompt', answer: 'Response' }
  ];
  const subjectId = await bob.saveSubject('bob', {
    subjectName: 'Bank access tests',
    description: ''
  });
  await assertFails(banks.save('bob', 'Free account bank', rows, subjectId));
  await assertFails(
    sdk.setDoc(sdk.doc(bobDB, 'subscriptions', 'bob'), {
      plan: 'pro',
      status: 'active',
      accessUntil: sdk.Timestamp.fromMillis(Date.now() + 86400000)
    })
  );
  await setSubscription('bob', 'active', Date.now() + 86400000);
  const id = await banks.save('bob', 'Pro account bank', rows, subjectId);
  assert.deepEqual(await banks.read(id), rows);
  await assertFails(sdk.getDoc(sdk.doc(aliceDB, 'questionBanks', id)));
  await setSubscription('bob', 'active', Date.now() - 10000);
  await assertFails(banks.read(id));
  await assertFails(banks.list('bob'));
  await assertFails(banks.save('bob', 'Expired account bank', rows, subjectId));
});

test('only owners can manage Pro grants and read usage while study data stays private', async () => {
  const dashboardDB = environment.authenticatedContext('owner').firestore();
  const report = createBillingRepository(async () => ({
    db: dashboardDB,
    storeSDK: sdk
  }));
  const regular = createBillingRepository(async () => ({ db: bobDB, storeSDK: sdk }));
  assert.equal(await report.isOwner('owner'), false);
  await assertFails(report.ownerReport('2026-11'));
  await assertFails(
    sdk.setDoc(sdk.doc(bobDB, 'platformOwners', 'bob'), { enabled: true })
  );
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await sdk.setDoc(sdk.doc(db, 'platformOwners', 'owner'), { enabled: true });
    await sdk.setDoc(sdk.doc(db, 'apiUsage', 'alice-demo-2026-11'), {
      userId: 'alice',
      service: 'Test provider',
      month: '2026-11',
      requests: 2,
      tokens: 84
    });
  });
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^(?:127\.0\.0\.1|localhost):8085$/);
  const app = initializeApp({ projectId: 'demo-note2learn' }, 'groq-meter-rules-test');
  const adminDb = getFirestore(app);
  try {
    const record = createGroqUsageRecorder(adminDb, () => new Date('2026-11-22T09:00:00Z'));
    await Promise.all([
      record({ uid: 'alice', task: 'cleanup', tokens: 25 }),
      record({ uid: 'alice', task: 'cleanup', tokens: 75 }),
      record({ uid: 'alice', task: 'flashcards' })
    ]);
  } finally {
    await adminDb.terminate();
    await deleteApp(app);
  }
  assert.equal(await report.isOwner('owner'), true);
  assert.equal(await regular.isOwner('bob'), false);
  const data = await report.ownerReport('2026-11');
  assert.ok(data.subscriptions.some((row) => row.uid === 'alice'));
  assert.ok(data.profiles.some((row) => row.uid === 'alice' && row.email === 'alice@example.test'));
  assert.ok(data.profiles.every((row) => !Object.hasOwn(row, 'updatedAt')));
  await assertFails(sdk.getDocsFromServer(sdk.collection(bobDB, 'users')));
  await assertFails(sdk.updateDoc(sdk.doc(dashboardDB, 'users', 'alice'), { name: 'Changed' }));
  assert.equal(data.usage.length, 2);
  const record = data.usage.find(row => row.operation === 'PDF cleanup');
  assert.deepEqual(record, { userId: 'alice', service: 'Groq', month: '2026-11', operation: 'PDF cleanup', requests: 2, tokens: 100 });
  const generated = data.usage.find(row => row.operation === 'Flashcard generation');
  assert.equal(generated.requests, 1);
  assert.equal(generated.tokens, undefined);
  const recordId = '2026-11_cleanup_' + Buffer.from('alice').toString('base64url');
  await assertFails(sdk.updateDoc(sdk.doc(aliceDB, 'apiUsage', recordId), { requests: 200 }));
  await assertFails(sdk.updateDoc(sdk.doc(dashboardDB, 'apiUsage', recordId), { requests: 200 }));
  await assertFails(regular.ownerReport('2026-11'));
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'subscriptions', 'alice')));
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'apiUsage', 'alice-demo-2026-11')));
  const values = {
    uid: 'new-student', email: 'student@example.test', status: 'active',
    accessUntil: '2099-01-01T12:00'
  };
  const studentDB = environment.authenticatedContext(values.uid).firestore();
  const studentRef = sdk.doc(studentDB, 'subscriptions', values.uid);
  await assertFails(regular.saveSubscription({ ...values, uid: 'bob' }, true));
  await assertFails(sdk.setDoc(studentRef, {
    plan: 'pro', status: 'active', accessUntil: sdk.Timestamp.fromDate(new Date(values.accessUntil))
  }));
  await assertSucceeds(report.saveSubscription(values));
  await assert.rejects(report.saveSubscription(values), /already has a subscription/);
  assert.equal((await sdk.getDocFromServer(studentRef)).data().status, 'active');
  await assertFails(sdk.updateDoc(studentRef, { status: 'inactive' }));
  await assertFails(sdk.deleteDoc(studentRef));
  const ownerRef = sdk.doc(dashboardDB, 'subscriptions', values.uid);
  await assertFails(sdk.updateDoc(ownerRef, { status: 'unknown' }));
  await assertFails(sdk.updateDoc(ownerRef, { accessUntil: '2099-01-01' }));
  await assertFails(sdk.updateDoc(ownerRef, { admin: true }));
  await assertSucceeds(report.saveSubscription({ ...values, plan: 'max', status: 'inactive' }, true));
  assert.equal((await sdk.getDocFromServer(studentRef)).data().plan, 'max');
  assert.equal((await sdk.getDocFromServer(studentRef)).data().status, 'inactive');
  await assertSucceeds(report.removeSubscription(values.uid));
  assert.equal((await sdk.getDocFromServer(studentRef)).exists(), false);
  await assertFails(
    sdk.deleteDoc(sdk.doc(dashboardDB, 'apiUsage', 'alice-demo-2026-11'))
  );
  await assertFails(
    sdk.getDocs(
      sdk.query(sdk.collection(dashboardDB, 'notes'), sdk.where('userId', '==', 'alice'))
    )
  );
  await assertFails(
    sdk.getDocs(
      sdk.query(
        sdk.collection(dashboardDB, 'questionBanks'),
        sdk.where('userId', '==', 'alice')
      )
    )
  );
  await environment.withSecurityRulesDisabled((context) =>
    sdk.updateDoc(sdk.doc(context.firestore(), 'platformOwners', 'owner'), {
      enabled: false
    })
  );
  assert.equal(await report.isOwner('owner'), false);
  await assertFails(report.ownerReport('2026-11'));
  await assertFails(report.saveSubscription(values));
});

test('banks can move only to owned subjects and quiz history is private and immutable', async () => {
  await setSubscription('alice', 'active', Date.now() + 86400000);
  await setSubscription('bob', 'active', Date.now() + 86400000);
  const banks = createQuestionBankRepository(async () => ({
    db: aliceDB,
    storeSDK: sdk
  }));
  const quiz = createQuizRepository(async () => ({ db: aliceDB, storeSDK: sdk }));
  const first = await alice.saveSubject('alice', {
    subjectName: 'Quiz subject A',
    description: ''
  });
  const next = await alice.saveSubject('alice', {
    subjectName: 'Quiz subject B',
    description: ''
  });
  const foreign = await bob.saveSubject('bob', {
    subjectName: 'Quiz subject B',
    description: ''
  });
  const rows = [
    { number: '1', kind: 'True/False', question: 'HTML is markup.', answer: 'True' }
  ];
  await assertFails(banks.save('alice', 'Foreign bank', rows, foreign));
  const id = await banks.save('alice', 'HTML practice', rows, first);
  await assertFails(banks.move(id, foreign));
  await banks.move(id, next);
  assert.equal(
    (await banks.list('alice')).find((bank) => bank.id === id).subjectId,
    next
  );
  await alice.deleteSubject('alice', next);
  assert.deepEqual(await banks.read(id), rows);
  const bank = { id, title: 'HTML practice' };
  await quiz.save('alice', 'test-quiz-attempt', bank, { correct: 1, total: 1 });
  await quiz.save('alice', 'test-quiz-attempt', bank, { correct: 1, total: 1 });
  const attempt = sdk.doc(aliceDB, 'quizAttempts', 'test-quiz-attempt');
  assert.equal((await sdk.getDoc(attempt)).data().correct, 1);
  await assertFails(sdk.updateDoc(attempt, { correct: 0 }));
  await assertFails(sdk.deleteDoc(attempt));
  await assertFails(sdk.getDoc(sdk.doc(bobDB, 'quizAttempts', 'test-quiz-attempt')));
  await assertFails(sdk.getDocs(sdk.collection(aliceDB, 'quizAttempts')));
  await assertFails(
    sdk.setDoc(sdk.doc(aliceDB, 'quizAttempts', 'invalid-score'), {
      userId: 'alice',
      bankId: id,
      bankTitle: bank.title,
      correct: 2,
      total: 1,
      attemptedAt: sdk.serverTimestamp()
    })
  );
  await assertFails(
    sdk.setDoc(sdk.doc(bobDB, 'quizAttempts', 'foreign-bank'), {
      userId: 'bob',
      bankId: id,
      bankTitle: bank.title,
      correct: 1,
      total: 1,
      attemptedAt: sdk.serverTimestamp()
    })
  );
  await setSubscription('alice', 'active', Date.now() - 10000);
  assert.equal((await sdk.getDoc(attempt)).exists(), true);
  await assertFails(
    quiz.save('alice', 'expired-attempt', bank, { correct: 1, total: 1 })
  );
});

test('formatted notes save privately and can revert to plain text', async () => {
  const subjectId = await alice.saveSubject('alice', { subjectName: 'Formatted Notes' });
  const content = 'SQL joins';
  const richContent = JSON.stringify([
    { insert: content, attributes: { bold: true } },
    { insert: '\n' }
  ]);
  const id = await alice.saveNote('alice', {
    title: 'Joins', subjectId, content, richContent
  });
  const note = await alice.readNote('alice', id);
  assert.equal(note.content, content);
  assert.equal(note.richContent, richContent);
  await assertFails(bob.readNote('bob', id));
  const ref = sdk.doc(aliceDB, 'notes', id);
  for (const invalid of [[], 'x'.repeat(220001)]) {
    await assertFails(sdk.updateDoc(ref, {
      richContent: invalid, updatedAt: sdk.serverTimestamp()
    }));
  }
  await alice.saveNote('alice', {
    title: 'Joins', subjectId, content, expectedVersion: note.updatedAt.toMillis()
  }, id);
  assert.equal((await alice.readNote('alice', id)).richContent, undefined);
});
