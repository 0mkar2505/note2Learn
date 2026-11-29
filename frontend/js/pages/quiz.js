import { billing } from '../../../api/billing.js';
import { library } from '../../../api/library.js';
import { questionBanks } from '../../../api/question-banks.js';
import {
  percentage,
  quizQuestion,
  quizzes,
  recentAttempts,
  scoreAnswers
} from '../../../api/quizzes.js';
import { openPrivatePage } from '../shared/private-page.js';
import { fillOptions, friendlyError, showMessage } from '../shared/ui.js';

const field = id => document.getElementById(id);
const bankSelect = field('quiz-bank');
const subjectFilter = field('quiz-subject-filter');
const bankSubject = field('quiz-bank-subject');
const mode = field('quiz-mode');
const setup = field('quiz-setup');
const form = field('quiz-form');
const result = field('quiz-result');
const history = field('quiz-history');
const message = field('page-message');
const options = field('quiz-options');
const response = field('written-response');
const feedback = field('quiz-feedback');
const submit = field('check-answer');
const next = field('next-question');
const status = field('quiz-status');
const retry = field('retry-result');
const start = field('start-quiz');
const move = field('move-bank');
const link = new URLSearchParams(location.search);
let preferredBank = link.get('bank') || '';
let user;
let pro = false;
let version = 0;
let accessVersion = 0;
let availableBanks = [];
let subjects = [];
let session;
let busy = false;
let stops = [];
let stopBanks = () => {};

function selectedBank() {
  return availableBanks.find(bank => bank.id === bankSelect.value);
}

function subjectName(id) {
  return subjects.find(subject => subject.id === id)?.subjectName;
}

function renderBanks() {
  const value = preferredBank || bankSelect.value;
  const filtered = availableBanks.filter(bank => {
    if (!subjectFilter.value) return true;
    if (subjectFilter.value === 'unassigned') return !subjectName(bank.subjectId);
    return bank.subjectId === subjectFilter.value;
  });
  fillOptions(
    bankSelect,
    filtered.length ? 'Choose a question bank' : 'No question banks found',
    filtered.map(bank => ({
      id: bank.id,
      name: bank.title + ' · ' + (subjectName(bank.subjectId) || 'Unassigned')
    })),
    value
  );
  if (bankSelect.value) preferredBank = '';
  syncBankSubject();
}

function syncBankSubject() {
  const bank = selectedBank();
  bankSubject.value = subjectName(bank?.subjectId) ? bank.subjectId : '';
  updateControls();
}

function updateControls() {
  const bank = selectedBank();
  start.disabled = busy || !pro || !bank;
  move.disabled =
    busy || !pro || !bank || !bankSubject.value || bankSubject.value === bank.subjectId;
  bankSelect.disabled = busy;
  subjectFilter.disabled = busy;
  bankSubject.disabled = busy;
  mode.disabled = busy;
  retry.disabled = busy;
  field('leave-quiz').disabled = busy;
  field('another-quiz').disabled = busy;
}

function showQuestion() {
  const item = session.questions[session.index];
  session.checked = false;
  field('quiz-progress').textContent =
    'Question ' + (session.index + 1) + ' of ' + session.questions.length;
  field('quiz-prompt').textContent = item.prompt;
  options.replaceChildren();
  options.hidden = session.written;
  field('written-field').hidden = !session.written;
  response.disabled = !session.written;
  response.value = '';
  for (const option of item.options) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'quiz-choice';
    radio.value = option.key;
    radio.required = true;
    const text =
      item.kind === 'MCQ' ? ' ' + option.key + '. ' + option.label : ' ' + option.label;
    label.append(radio, document.createTextNode(text));
    options.append(label);
  }
  submit.textContent = session.written ? 'Reveal reference answer' : 'Check answer';
  submit.hidden = false;
  next.hidden = true;
  feedback.textContent = '';
  feedback.hidden = true;
  field('quiz-prompt').focus();
}

function startSession(bank, rows, written) {
  const questions = rows
    .map(quizQuestion)
    .filter(row => row && (written ? !row.options.length : row.options.length));
  if (!questions.length)
    throw new Error(
      written
        ? 'This bank has no written questions. Try scored quiz mode.'
        : 'This bank has no valid multiple-choice or True/False questions.'
    );
  session = {
    bank,
    written,
    questions,
    index: 0,
    responses: [],
    id: crypto.randomUUID(),
    saved: false
  };
  setup.hidden = true;
  result.hidden = true;
  form.hidden = false;
  showQuestion();
}

function clearSession() {
  session = null;
  setup.hidden = !pro;
  form.hidden = true;
  result.hidden = true;
  field('quiz-prompt').textContent = '';
  field('quiz-progress').textContent = '';
  options.replaceChildren();
  response.value = '';
  feedback.textContent = '';
  field('score-summary').textContent = '';
  field('save-status').textContent = '';
  field('result-review').replaceChildren();
  retry.hidden = true;
}

function abandon() {
  if (
    session &&
    !session.saved &&
    !session.written &&
    !window.confirm('Leave this quiz without saving the result?')
  )
    return;
  clearSession();
  if (pro) bankSelect.focus();
}

function renderHistory(items) {
  history.replaceChildren();
  field('quiz-history-empty').hidden = items.length > 0;
  for (const attempt of recentAttempts(items)) {
    const item = document.createElement('li');
    item.id = 'attempt-' + attempt.id;
    const date = attempt.attemptedAt?.toDate()?.toLocaleString() || 'Just now';
    item.textContent =
      attempt.bankTitle +
      ' · ' +
      attempt.correct +
      '/' +
      attempt.total +
      ' (' +
      percentage(attempt.correct, attempt.total) +
      '%) · ' +
      date;
    history.append(item);
  }
  const hash = location.hash.slice(1);
  if (hash.startsWith('attempt-')) field(hash)?.scrollIntoView?.({ block: 'center' });
}

async function saveResult() {
  if (!session?.result || session.saved || busy || !user) return;
  const finished = session;
  const output = field('save-status');
  busy = true;
  retry.hidden = true;
  updateControls();
  output.textContent = 'Saving result…';
  try {
    await quizzes.save(user.uid, finished.id, finished.bank, finished.result);
    if (session !== finished) return;
    finished.saved = true;
    output.textContent = 'Result saved to your history.';
  } catch (error) {
    if (session !== finished) return;
    output.textContent = 'Result could not be saved. ' + friendlyError(error);
    retry.hidden = false;
  } finally {
    if (session === finished) {
      busy = false;
      updateControls();
    }
  }
}

function finish() {
  form.hidden = true;
  result.hidden = false;
  const summary = field('score-summary');
  const review = field('result-review');
  review.replaceChildren();
  if (session.written) {
    summary.textContent = 'Practiced ' + session.questions.length + ' written questions.';
    session.saved = true;
  } else {
    session.result = scoreAnswers(session.responses);
    const { correct, total } = session.result;
    summary.textContent =
      correct +
      '/' +
      total +
      ' correct (' +
      percentage(correct, total) +
      '%). ' +
      (total - correct) +
      ' incorrect.';
    for (const item of session.responses) {
      const row = document.createElement('li');
      row.textContent =
        (item.correct ? 'Correct: ' : 'Incorrect: ') +
        item.prompt +
        ' Your answer: ' +
        item.selected +
        '. Reference: ' +
        item.reference;
      review.append(row);
    }
    saveResult();
  }
  field('result-heading').focus();
}

async function runSetup(operation) {
  const bank = selectedBank();
  if (!bank || !pro || busy) return;
  const page = version;
  const access = accessVersion;
  const current = () => page === version && access === accessVersion && pro;
  busy = true;
  updateControls();
  showMessage(message, '');
  try {
    await operation(bank, current);
  } catch (error) {
    if (current()) showMessage(message, friendlyError(error));
  } finally {
    if (current()) {
      busy = false;
      updateControls();
    }
  }
}

start.addEventListener('click', () =>
  runSetup(async (bank, current) => {
    const rows = await questionBanks.read(bank.id);
    if (current()) startSession(bank, rows, mode.value === 'written');
  })
);
move.addEventListener('click', () =>
  runSetup(async (bank, current) => {
    const subjectId = bankSubject.value;
    await questionBanks.move(bank.id, subjectId);
    if (!current()) return;
    subjectFilter.value = '';
    preferredBank = bank.id;
    renderBanks();
    showMessage(
      message,
      'Question bank moved to ' + subjectName(subjectId) + '.',
      'success'
    );
  })
);
bankSelect.addEventListener('change', syncBankSubject);
bankSubject.addEventListener('change', updateControls);
subjectFilter.addEventListener('change', renderBanks);
retry.addEventListener('click', saveResult);
field('leave-quiz').addEventListener('click', abandon);
field('another-quiz').addEventListener('click', abandon);

form.addEventListener('submit', event => {
  event.preventDefault();
  if (!session || session.checked) return;
  const item = session.questions[session.index];
  if (!session.written) {
    const answer = options.querySelector('input:checked');
    if (!answer) return;
    const correct = answer.value === item.correct;
    const selected = item.options.find(option => option.key === answer.value).label;
    session.responses.push({
      prompt: item.prompt,
      selected,
      reference: item.answer,
      correct
    });
    feedback.textContent =
      (correct ? 'Correct.' : 'Incorrect.') + '\nReference answer: ' + item.answer;
  } else {
    feedback.textContent = 'Reference answer: ' + item.answer;
  }
  session.checked = true;
  for (const input of options.querySelectorAll('input')) input.disabled = true;
  response.disabled = true;
  feedback.hidden = false;
  submit.hidden = true;
  next.textContent =
    session.index + 1 === session.questions.length ? 'Finish' : 'Next question';
  next.hidden = false;
  next.focus();
});

next.addEventListener('click', () => {
  if (!session?.checked) return;
  session.index++;
  if (session.index === session.questions.length) finish();
  else showQuestion();
});

function setAccess(allowed, accessText, current = () => false) {
  if (!allowed) {
    accessVersion++;
    pro = false;
    busy = false;
    stopBanks();
    availableBanks = [];
    renderBanks();
    clearSession();
  } else if (!pro) {
    pro = true;
    setup.hidden = false;
    const access = ++accessVersion;
    const uid = user.uid;
    stopBanks = library.watch(
      uid,
      'questionBanks',
      banks => {
        if (!current() || !pro || access !== accessVersion) return;
        availableBanks = banks.sort((a, b) => a.title.localeCompare(b.title));
        renderBanks();
      },
      () => {
        if (current() && pro && access === accessVersion)
          showMessage(message, 'Could not load question banks.');
      }
    );
  }
  status.textContent = accessText;
  field('quiz-plans').hidden = allowed || !user;
  updateControls();
}

openPrivatePage(
  currentUser => {
    user = currentUser;
    const page = ++version;
    const current = () => page === version;
    stops = [
      library.watch(
        user.uid,
        'subjects',
        data => {
          if (!current()) return;
          subjects = data;
          const choices = subjects.map(subject => ({
            id: subject.id,
            name: subject.subjectName
          }));
          fillOptions(subjectFilter, 'All subjects', [
            ...choices,
            { id: 'unassigned', name: 'Unassigned' }
          ]);
          fillOptions(bankSubject, 'Choose a subject', choices);
          renderBanks();
        },
        () => {
          if (current()) showMessage(message, 'Could not load subjects.');
        }
      ),
      library.watch(
        user.uid,
        'quizAttempts',
        items => {
          if (!current()) return;
          field('history-state').textContent = '';
          renderHistory(items);
        },
        () => {
          if (current())
            field('history-state').textContent = 'Could not load quiz history.';
        }
      ),
      billing.watchSubscription(
        user.uid,
        (_record, allowed) => {
          if (current())
            setAccess(
              allowed,
              allowed
                ? 'Choose a bank and how you want to practice.'
                : 'Pro or Max is required to open a question bank and start a quiz.',
              current
            );
        },
        () => {
          if (current())
            setAccess(false, 'Could not check your plan. Reload to try again.');
        }
      )
    ];
  },
  () => {
    version++;
    stops.forEach(stop => stop());
    stops = [];
    user = null;
    subjects = [];
    setAccess(false, 'Checking your plan…');
    clearSession();
    bankSubject.replaceChildren();
    subjectFilter.replaceChildren();
    renderHistory([]);
    field('history-state').textContent = '';
    showMessage(message, '');
  }
);
