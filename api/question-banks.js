import { getServices } from './firebase.js';
import {
  duplicateNumbers,
  maxPairs,
  pairIssue,
  questionTypes
} from './question-pairs.js';

export function createQuestionBankRepository(provideServices = getServices) {
  async function list(userId) {
    const { db, storeSDK: sdk } = await provideServices();
    const result = await sdk.getDocs(
      sdk.query(sdk.collection(db, 'questionBanks'), sdk.where('userId', '==', userId))
    );
    return result.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  async function read(id) {
    const { db, storeSDK: sdk } = await provideServices();
    const entries = await sdk.getDocs(
      sdk.collection(db, 'questionBanks', id, 'questions')
    );
    return entries.docs
      .map(doc => doc.data())
      .sort((a, b) => a.number - b.number)
      .map(row => ({ ...row, number: String(row.number) }));
  }

  async function move(id, subjectId) {
    if (!subjectId) throw new Error('Choose a subject.');
    const { db, storeSDK: sdk } = await provideServices();
    await sdk.updateDoc(sdk.doc(db, 'questionBanks', id), { subjectId });
  }

  async function save(userId, title, rows, subjectId) {
    if (!subjectId) throw new Error('Choose a subject for this question bank.');
    title = title.trim();
    if (!title || title.length > 200)
      throw new Error('Use a bank name between 1 and 200 characters.');
    if (!rows.length || rows.length > maxPairs)
      throw new Error('Save 1 to 40 questions at a time.');
    const duplicates = duplicateNumbers(rows);
    const questions = rows.map(row => {
      const issue = pairIssue(row, duplicates);
      if (issue || !questionTypes.includes(row.kind))
        throw new Error(issue || 'Choose a question type.');
      return {
        number: Number(row.number),
        kind: row.kind,
        question: row.question.trim(),
        answer: row.answer.trim()
      };
    });
    const { db, storeSDK: sdk } = await provideServices();
    const bank = sdk.doc(sdk.collection(db, 'questionBanks'));
    const batch = sdk.writeBatch(db);
    batch.set(bank, { userId, title, subjectId, createdAt: sdk.serverTimestamp() });
    for (const [index, row] of questions.entries()) {
      batch.set(sdk.doc(bank, 'questions', String(index + 1)), row);
    }
    await batch.commit();
    return bank.id;
  }

  return { list, read, move, save };
}

export const questionBanks = createQuestionBankRepository();
