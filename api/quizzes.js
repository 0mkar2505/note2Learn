import { getServices } from './firebase.js';

export function readOptions(text) {
  const lines = text.split(/\r?\n/);
  const prompt = [];
  const options = [];
  for (const line of lines) {
    const option = line.match(/^\s*([A-Z])[.)]\s+(.+)$/i);
    if (option) options.push({ key: option[1].toUpperCase(), label: option[2].trim() });
    else if (options.length) options.at(-1).label += '\n' + line;
    else prompt.push(line);
  }
  return { prompt: prompt.join('\n').trim(), options };
}

export function multipleChoiceKey(answer) {
  return answer
    .trim()
    .match(/^\(?([A-Z])(?:[.)]|\s|$)/i)?.[1]
    ?.toUpperCase();
}

export function trueFalseKey(answer) {
  return answer
    .trim()
    .match(/^(true|false)\b/i)?.[1]
    ?.toLowerCase();
}

export function quizQuestion(row) {
  if (row.kind === 'MCQ') {
    const correct = multipleChoiceKey(row.answer);
    const { prompt, options } = readOptions(row.question);
    const keys = new Set(options.map(option => option.key));
    if (
      !prompt ||
      options.length < 2 ||
      keys.size !== options.length ||
      !keys.has(correct)
    )
      return null;
    return { ...row, prompt, options, correct };
  }
  if (row.kind === 'True/False') {
    const correct = trueFalseKey(row.answer);
    if (!correct) return null;
    return {
      ...row,
      prompt: row.question,
      correct,
      options: [
        { key: 'true', label: 'True' },
        { key: 'false', label: 'False' }
      ]
    };
  }
  return { ...row, prompt: row.question, options: [] };
}

export function scoreAnswers(responses) {
  const correct = responses.filter(response => response.correct).length;
  const total = responses.length;
  return { correct, total };
}

export function percentage(correct, total) {
  return total ? Math.round((correct * 100) / total) : 0;
}

export function recentAttempts(attempts) {
  return [...attempts].sort(
    (a, b) =>
      (b.attemptedAt?.toMillis() || 0) - (a.attemptedAt?.toMillis() || 0) ||
      a.id.localeCompare(b.id)
  );
}

export function createQuizRepository(provideServices = getServices) {
  async function save(userId, id, bank, { correct, total }) {
    if (
      !id ||
      !bank.id ||
      !Number.isInteger(total) ||
      total < 1 ||
      total > 40 ||
      !Number.isInteger(correct) ||
      correct < 0 ||
      correct > total
    )
      throw new Error('The quiz result is incomplete.');
    const { db, storeSDK: sdk } = await provideServices();
    const reference = sdk.doc(db, 'quizAttempts', id);
    const values = { userId, bankId: bank.id, bankTitle: bank.title, correct, total };
    try {
      await sdk.setDoc(reference, { ...values, attemptedAt: sdk.serverTimestamp() });
    } catch (error) {
      const existing = await sdk.getDocFromServer(reference).catch(() => null);
      const data = existing?.data();
      if (!data || Object.keys(values).some(key => data[key] !== values[key]))
        throw error;
    }
  }

  return { save };
}

export const quizzes = createQuizRepository();
