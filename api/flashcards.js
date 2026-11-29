import { getServices } from './firebase.js';

export const revisionLabels = {
  new: 'Not reviewed',
  known: 'Know it',
  revise: 'Needs revision',
  unknown: 'Don’t know'
};

export function flashcardInput(question, answer, subjectId) {
  if (!question.trim() || question.trim().length > 2000) {
    throw new Error('Write a question between 1 and 2,000 characters.');
  }
  if (!answer.trim() || answer.trim().length > 10000) {
    throw new Error('Write an answer between 1 and 10,000 characters.');
  }
  if (!subjectId || typeof subjectId !== 'string' || subjectId.includes('/')) {
    throw new Error('Choose a subject for this flashcard.');
  }
  return { question: question.trim(), answer: answer.trim(), subjectId };
}

export function filterFlashcards(cards, search = '', subjectId = '') {
  const query = search.trim().toLocaleLowerCase();
  return cards.filter(
    card =>
      (!subjectId || card.subjectId === subjectId) &&
      (!query || `${card.question}\n${card.answer}`.toLocaleLowerCase().includes(query))
  );
}

export function revisionSummary(cards) {
  const summary = { total: cards.length, new: 0, known: 0, revise: 0, unknown: 0 };
  for (const card of cards) {
    const status = Object.hasOwn(revisionLabels, card.revisionStatus)
      ? card.revisionStatus
      : 'new';
    summary[status]++;
  }
  summary.reviewed = summary.total - summary.new;
  return summary;
}

export function createFlashcardRepository(provideServices = getServices) {
  function owned(snapshot, userId, label) {
    if (!snapshot.exists())
      throw new Error(`${label} no longer exists. Refresh and try again.`);
    const data = snapshot.data();
    if (data.userId !== userId)
      throw new Error(`You cannot change this ${label.toLowerCase()}.`);
    return data;
  }

  function checkVersion(card, expectedVersion) {
    if (
      expectedVersion !== undefined &&
      (card.updatedAt?.toMillis?.() ?? null) !== expectedVersion
    ) {
      throw new Error(
        'This card changed in another tab. Keep a copy of your changes, then reopen it.'
      );
    }
  }

  async function save(userId, values, id = null, newId = null) {
    const input = flashcardInput(values.question, values.answer, values.subjectId);
    const { db, storeSDK: sdk } = await provideServices();
    const reference =
      id || newId
        ? sdk.doc(db, 'flashcards', id || newId)
        : sdk.doc(sdk.collection(db, 'flashcards'));

    await sdk.runTransaction(db, async transaction => {
      const previous = id
        ? owned(await transaction.get(reference), userId, 'Flashcard')
        : null;
      if (previous) checkVersion(previous, values.expectedVersion);

      const nextSubjectRef = sdk.doc(db, 'subjects', input.subjectId);
      owned(await transaction.get(nextSubjectRef), userId, 'Subject');
      const moved = previous && previous.subjectId !== input.subjectId;
      const oldSubjectRef = moved ? sdk.doc(db, 'subjects', previous.subjectId) : null;
      const oldSubject = oldSubjectRef
        ? owned(await transaction.get(oldSubjectRef), userId, 'Subject')
        : null;

      if (oldSubject && (oldSubject.flashcardCount || 0) < 1) {
        throw new Error('The subject card count needs attention. Refresh and try again.');
      }
      if (!previous || moved) {
        transaction.update(nextSubjectRef, {
          flashcardCount: sdk.increment(1),
          lastFlashcardId: reference.id,
          updatedAt: sdk.serverTimestamp()
        });
      }
      if (oldSubjectRef) {
        transaction.update(oldSubjectRef, {
          flashcardCount: sdk.increment(-1),
          lastFlashcardId: reference.id,
          updatedAt: sdk.serverTimestamp()
        });
      }
      if (previous) {
        transaction.update(reference, { ...input, updatedAt: sdk.serverTimestamp() });
      } else {
        transaction.set(reference, {
          ...input,
          userId,
          revisionStatus: 'new',
          reviewCount: 0,
          lastReviewedAt: null,
          createdAt: sdk.serverTimestamp(),
          updatedAt: sdk.serverTimestamp()
        });
      }
    });
    return reference.id;
  }

  async function saveImported(userId, values, id) {
    const input = flashcardInput(values.question, values.answer, values.subjectId);
    try {
      return await save(userId, input, null, id);
    } catch (error) {
      const { db, storeSDK: sdk } = await provideServices();
      const existing = await sdk
        .getDocsFromServer(
          sdk.query(
            sdk.collection(db, 'flashcards'),
            sdk.where('userId', '==', userId),
            sdk.where(sdk.documentId(), '==', id)
          )
        )
        .catch(() => null);
      const data = existing?.docs[0]?.data();
      if (
        data?.question === input.question &&
        data.answer === input.answer &&
        data.subjectId === input.subjectId
      )
        return id;
      throw error;
    }
  }

  async function remove(userId, id, expectedVersion) {
    const { db, storeSDK: sdk } = await provideServices();
    await sdk.runTransaction(db, async transaction => {
      const reference = sdk.doc(db, 'flashcards', id);
      const card = owned(await transaction.get(reference), userId, 'Flashcard');
      checkVersion(card, expectedVersion);
      const subjectRef = sdk.doc(db, 'subjects', card.subjectId);
      const subject = owned(await transaction.get(subjectRef), userId, 'Subject');
      if ((subject.flashcardCount || 0) < 1) {
        throw new Error('The subject card count needs attention. Refresh and try again.');
      }
      transaction.update(subjectRef, {
        flashcardCount: sdk.increment(-1),
        lastFlashcardId: id,
        updatedAt: sdk.serverTimestamp()
      });
      transaction.delete(reference);
    });
  }

  async function review(userId, id, status) {
    if (!['known', 'revise', 'unknown'].includes(status)) {
      throw new Error('Choose a valid revision response.');
    }
    const { db, storeSDK: sdk } = await provideServices();
    await sdk.runTransaction(db, async transaction => {
      const reference = sdk.doc(db, 'flashcards', id);
      owned(await transaction.get(reference), userId, 'Flashcard');
      transaction.update(reference, {
        revisionStatus: status,
        reviewCount: sdk.increment(1),
        lastReviewedAt: sdk.serverTimestamp(),
        updatedAt: sdk.serverTimestamp()
      });
    });
  }

  return { save, saveImported, remove, review };
}

export const flashcards = createFlashcardRepository();
