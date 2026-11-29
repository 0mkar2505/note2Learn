import { validatedNoteContent } from './note-format.js';
import { getServices } from './firebase.js';
import { noteInput, subjectInput } from './library-model.js';

export function createLibraryRepository(provideServices = getServices) {
  async function ownedList(userId, collectionName) {
    const { db, storeSDK: sdk } = await provideServices();
    const result = await sdk.getDocs(
      sdk.query(sdk.collection(db, collectionName), sdk.where('userId', '==', userId))
    );
    return result.docs.map(document => ({
      ...document.data(),
      id: document.id
    }));
  }
  function requireOwned(snapshot, userId, label) {
    if (!snapshot.exists())
      throw new Error(`${label} no longer exists. Refresh your library and try again.`);
    const data = snapshot.data();
    if (data.userId !== userId)
      throw new Error(`You cannot change this ${label.toLowerCase()}.`);
    return data;
  }
  function checkVersion(data, expectedVersion) {
    if (
      expectedVersion !== undefined &&
      (data.updatedAt?.toMillis?.() ?? null) !== expectedVersion
    ) {
      throw new Error(
        'This item changed in another tab. Copy any unsaved text, cancel, and reopen it before saving.'
      );
    }
  }

  async function saveSubject(userId, values, id = null) {
    const input = subjectInput(values.subjectName, values.description);
    const subjects = await ownedList(userId, 'subjects');
    if (
      subjects.some(
        subject => subject.id !== id && subject.normalizedName === input.normalizedName
      )
    ) {
      throw new Error('You already have a subject with this name. Choose another name.');
    }
    const { db, storeSDK: sdk } = await provideServices();
    const ref = id
      ? sdk.doc(db, 'subjects', id)
      : sdk.doc(sdk.collection(db, 'subjects'));
    await sdk.runTransaction(db, async transaction => {
      const existing = id ? await transaction.get(ref) : null;
      if (id)
        checkVersion(requireOwned(existing, userId, 'Subject'), values.expectedVersion);
      if (existing?.exists()) {
        transaction.update(ref, { ...input, updatedAt: sdk.serverTimestamp() });
      } else {
        transaction.set(ref, {
          ...input,
          userId,
          noteCount: 0,
          lastNoteId: null,
          flashcardCount: 0,
          lastFlashcardId: null,
          createdAt: sdk.serverTimestamp(),
          updatedAt: sdk.serverTimestamp()
        });
      }
    });
    return ref.id;
  }

  async function deleteSubject(userId, id, expectedVersion) {
    const { db, storeSDK: sdk } = await provideServices();
    await sdk.runTransaction(db, async transaction => {
      const ref = sdk.doc(db, 'subjects', id);
      const subject = requireOwned(await transaction.get(ref), userId, 'Subject');
      checkVersion(subject, expectedVersion);
      if (subject.noteCount !== 0 || (subject.flashcardCount || 0) !== 0)
        throw new Error(
          'Move or delete this subject’s notes and flashcards before deleting the subject.'
        );
      transaction.delete(ref);
    });
  }

  async function readNote(userId, id) {
    if (!id || id.includes('/')) throw new Error('Invalid note link.');
    const { db, storeSDK: sdk } = await provideServices();
    const snapshot = await sdk.getDocFromServer(sdk.doc(db, 'notes', id));
    return requireOwned(snapshot, userId, 'Note');
  }

  async function saveNote(userId, values, id = null) {
    const input = noteInput(values.title, values.content, values.subjectId);
    const richContent = validatedNoteContent(input.content, values.richContent);
    if (richContent) input.richContent = richContent;
    const { db, storeSDK: sdk } = await provideServices();
    const noteRef = id ? sdk.doc(db, 'notes', id) : sdk.doc(sdk.collection(db, 'notes'));
    await sdk.runTransaction(db, async transaction => {
      const existing = id ? await transaction.get(noteRef) : null;
      const previous = id ? requireOwned(existing, userId, 'Note') : null;
      if (previous) checkVersion(previous, values.expectedVersion);
      const nextRef = sdk.doc(db, 'subjects', input.subjectId);
      const next = requireOwned(await transaction.get(nextRef), userId, 'Subject');
      const moved = previous && previous.subjectId !== input.subjectId;
      const oldRef = moved ? sdk.doc(db, 'subjects', previous.subjectId) : null;

      const old = oldRef
        ? requireOwned(await transaction.get(oldRef), userId, 'Subject')
        : null;
      if (old && old.noteCount < 1)
        throw new Error('The subject count needs attention. Refresh and try again.');
      if (!previous || moved) {
        transaction.update(nextRef, {
          noteCount: sdk.increment(1),
          lastNoteId: noteRef.id,
          updatedAt: sdk.serverTimestamp()
        });
      }
      if (oldRef) {
        transaction.update(oldRef, {
          noteCount: sdk.increment(-1),
          lastNoteId: noteRef.id,
          updatedAt: sdk.serverTimestamp()
        });
      }
      if (previous) {
        transaction.update(noteRef, {
          ...input,
          ...(!richContent && previous.richContent !== undefined
            ? { richContent: sdk.deleteField() }
            : {}),
          updatedAt: sdk.serverTimestamp()
        });
      } else {
        transaction.set(noteRef, {
          ...input,
          userId,
          createdAt: sdk.serverTimestamp(),
          updatedAt: sdk.serverTimestamp()
        });
      }
    });
    return noteRef.id;
  }

  async function deleteNote(userId, id, expectedVersion) {
    const { db, storeSDK: sdk } = await provideServices();
    await sdk.runTransaction(db, async transaction => {
      const noteRef = sdk.doc(db, 'notes', id);
      const note = requireOwned(await transaction.get(noteRef), userId, 'Note');
      checkVersion(note, expectedVersion);
      const subjectRef = sdk.doc(db, 'subjects', note.subjectId);
      const subject = requireOwned(await transaction.get(subjectRef), userId, 'Subject');
      if (subject.noteCount < 1)
        throw new Error('The subject count needs attention. Refresh and try again.');
      transaction.update(subjectRef, {
        noteCount: sdk.increment(-1),
        lastNoteId: id,
        updatedAt: sdk.serverTimestamp()
      });
      transaction.delete(noteRef);
    });
  }

  function watch(userId, collectionName, onChange, onError) {
    let unsubscribe = () => {};
    let stopped = false;
    provideServices()
      .then(({ db, storeSDK: sdk }) => {
        if (stopped) return;
        unsubscribe = sdk.onSnapshot(
          sdk.query(
            sdk.collection(db, collectionName),
            sdk.where('userId', '==', userId)
          ),
          result =>
            onChange(
              result.docs.map(document => ({
                ...document.data(),
                id: document.id
              }))
            ),
          onError
        );
      })
      .catch(error => {
        if (!stopped) onError(error);
      });
    return () => {
      stopped = true;
      unsubscribe();
    };
  }

  return { saveSubject, deleteSubject, readNote, saveNote, deleteNote, watch };
}

export const library = createLibraryRepository();
