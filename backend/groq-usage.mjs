import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { firebaseConfig } from '../api/firebase.js';

export function createGroqUsageRecorder(db, now = () => new Date()) {
  return async ({ uid, task, tokens }) => {
    const month = now().toISOString().slice(0, 7);
    const account = Buffer.from(uid).toString('base64url');
    const record = {
      userId: uid,
      service: 'Groq',
      operation: task === 'flashcards' ? 'Flashcard generation' : 'PDF cleanup',
      month,
      requests: FieldValue.increment(1)
    };
    if (Number.isSafeInteger(tokens) && tokens >= 0)
      record.tokens = FieldValue.increment(tokens);
    await db
      .collection('apiUsage')
      .doc(month + '_' + task + '_' + account)
      .set(record, {
        merge: true
      });
  };
}

export function configureGroqUsage() {
  if (!process.env.GROQ_API_KEY) return;
  if (
    process.env.GROQ_USAGE_TRACKING !== '1' &&
    !process.env.GOOGLE_APPLICATION_CREDENTIALS
  ) {
    console.log(
      'Groq usage tracking is off. Set up Google Application Default Credentials to enable it.'
    );
    return;
  }
  try {
    const app = initializeApp(
      {
        projectId: firebaseConfig.projectId,
        credential: applicationDefault()
      },
      'note2learn-groq-usage'
    );
    return createGroqUsageRecorder(getFirestore(app));
  } catch {
    console.warn('Groq usage tracking could not start. Check the server credentials.');
  }
}
