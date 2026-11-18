const questions = [
  {
    number: 1,
    type: 'Short answer',
    question: 'What is HTML?',
    answer: 'HTML is the markup language used to structure content on web pages.'
  },
  {
    number: 2,
    type: 'MCQ',
    question: 'Which CSS property changes the text color?',
    options: ['A. font-style', 'B. color', 'C. background-image', 'D. text-align'],
    answer: 'B',
    explanation: 'The color property sets the foreground text color.'
  },
  {
    number: 3,
    type: 'True/False',
    question: 'JavaScript can respond to events in a web browser.',
    answer: 'True'
  },
  {
    number: 4,
    type: 'Descriptive',
    question: 'Explain the role of HTML, CSS, and JavaScript in a website.',
    answer:
      'HTML provides structure. CSS controls presentation and layout.\nJavaScript adds behavior, responds to user input, and updates content.'
  }
];

function questionText(entry) {
  return `Q${entry.number}. [${entry.type}] ${entry.question}${entry.options ? '\n' + entry.options.join('\n') : ''}`;
}
function answerText(entry, label) {
  return `${label} ${entry.answer}${entry.explanation ? '\nExplanation: ' + entry.explanation : ''}`;
}

export const blueprints = {
  combined: {
    label: 'COMBINED PDF',
    title: 'Web Technology · Question bank',
    text: questions
      .map(entry => `${questionText(entry)}\n${answerText(entry, 'Answer:')}`)
      .join('\n\n')
  },
  questions: {
    label: 'QUESTIONS PDF',
    title: 'Web Technology · Questions',
    text: questions.map(questionText).join('\n\n')
  },
  answers: {
    label: 'ANSWERS PDF',
    title: 'Web Technology · Answers',
    text: questions.map(entry => answerText(entry, `A${entry.number}.`)).join('\n\n')
  }
};
