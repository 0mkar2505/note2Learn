import { multipleChoiceKey, readOptions, trueFalseKey } from './quizzes.js';

export const maxPairs = 40;
export const questionTypes = ['Short answer', 'MCQ', 'True/False', 'Descriptive'];

const questionLine =
  /^\s*(?:Q(?:uestion)?\s*)?(\d{1,8})[.):]\s*(?:\[(Short answer|MCQ|True\/False|Descriptive)\]\s*)?(.*)$/i;
const answerLine = /^\s*(?:(?:A|Ans(?:wer)?|Solution)\s*)?(\d{1,8})[.):]\s*(.*)$/i;
const inlineAnswer = /^\s*(?:Ans(?:wer)?|Solution)\.?\s*:\s*(.*)$/i;

export function readQuestionPairs(questions, answers = null) {
  const rows = [];
  const unmatchedText = [];
  let current;
  let field;
  const part = (number, kind = 'Short answer') => ({
    number: String(Number(number)),
    kind,
    question: '',
    answer: ''
  });

  function read(text, separateAnswers) {
    current = null;
    field = separateAnswers ? 'answer' : 'question';
    const lines = text.split(/\r?\n/);
    const marker = separateAnswers
      ? /^\s*(?:a|ans(?:wer)?|solution)\s*\d/i
      : /^\s*q(?:uestion)?\s*\d/i;
    const pattern = separateAnswers ? answerLine : questionLine;
    const usesMarkers = lines.some(line => marker.test(line) && pattern.test(line));
    for (const line of lines) {
      const match = (!usesMarkers || marker.test(line)) && line.match(pattern);
      if (match) {
        field = separateAnswers ? 'answer' : 'question';
        const kind = questionTypes.find(
          type => type.toLowerCase() === match[2]?.toLowerCase()
        );
        current = part(match[1], separateAnswers ? undefined : kind);
        current[field] = separateAnswers ? match[2] : match[3];
        if (!separateAnswers && !kind) current.kind = null;
        rows.push(current);
        continue;
      }
      const answer = !separateAnswers && answers === null && line.match(inlineAnswer);
      if (answer && current && field === 'question') {
        field = 'answer';
        current.answer = answer[1];
      } else if (current) {
        current[field] += '\n' + line;
      } else if (line.trim()) {
        unmatchedText.push(line);
      }
    }
  }

  read(questions, false);
  if (answers !== null) {
    const questionsByNumber = new Map();
    for (const row of rows) {
      const group = questionsByNumber.get(row.number) || [];
      group.push(row);
      questionsByNumber.set(row.number, group);
    }
    const answerStart = rows.length;
    read(answers, true);
    const separate = rows.splice(answerStart);
    const counts = new Map();
    for (const row of separate) counts.set(row.number, (counts.get(row.number) || 0) + 1);
    for (const row of separate) {
      const matches = questionsByNumber.get(row.number);
      if (matches?.length === 1 && counts.get(row.number) === 1)
        matches[0].answer = row.answer;
      else rows.push(row);
    }
  }

  return {
    rows: rows.map(row => {
      const question = row.question.trim();
      const answer = row.answer.trim();
      const options = readOptions(question).options;
      let kind = row.kind;
      if (!kind) {
        if (
          options.length >= 2 &&
          options.some(option => option.key === multipleChoiceKey(answer))
        )
          kind = 'MCQ';
        else if (/^(?:true|false)[.!]?$/i.test(answer)) kind = 'True/False';
        else kind = 'Short answer';
      }
      return { ...row, kind, question, answer };
    }),
    unmatchedText
  };
}

export function pairIssue(row, duplicates) {
  const number = row.number.trim();
  const question = row.question.trim();
  const answer = row.answer.trim();
  if (!/^[1-9]\d{0,7}$/.test(number))
    return 'Enter a question number from 1 to 99999999.';
  if (duplicates.has(number))
    return 'This number appears more than once. Fix the match or renumber it.';
  if (!question || !answer) return 'Add the missing question or answer.';
  if (question.length > 2000 || answer.length > 10000)
    return 'Shorten the question to 2,000 characters or the answer to 10,000.';
  if (row.kind === 'MCQ') {
    const key = multipleChoiceKey(answer);
    const { prompt, options: entries } = readOptions(question);
    const options = entries.map(option => option.key);
    if (
      !prompt ||
      !key ||
      options.length < 2 ||
      new Set(options).size !== options.length ||
      !options.includes(key)
    )
      return 'Use at least two lettered options and put the correct option letter first in the answer.';
  }
  if (row.kind === 'True/False' && !trueFalseKey(answer))
    return 'Start the answer with True or False.';
  return '';
}

export function duplicateNumbers(rows) {
  const seen = new Set();
  const duplicates = new Set();
  for (const row of rows) {
    const number = row.number.trim();
    if (seen.has(number)) duplicates.add(number);
    seen.add(number);
  }
  return duplicates;
}
