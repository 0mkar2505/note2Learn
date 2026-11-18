import {
  flashcards,
  filterFlashcards,
  revisionLabels,
  revisionSummary
} from '../../../api/flashcards.js';
import { library } from '../../../api/library.js';
import { openPrivatePage } from '../shared/private-page.js';
import { friendlyError, showMessage } from '../shared/ui.js';

const subjectFilter = document.querySelector('#revision-subject');
const panel = document.querySelector('#revision-panel');
const empty = document.querySelector('#revision-empty');
const statistics = document.querySelector('#revision-statistics');
const message = document.querySelector('#page-message');
const flipButton = document.querySelector('#flip-card');
const ratingButtons = [...document.querySelectorAll('[data-rating]')];
let user;
let cards = [];
let subjects = [];
let deck = [];
let currentId = null;
let requestedCard = new URLSearchParams(location.search).get('card') || '';
let index = 0;
let answerVisible = false;
let saving = false;
let subscriptions = [];
let generation = 0;
let loaded = {};
let failed = false;
let requestedSubject = new URLSearchParams(location.search).get('subject') || '';

function render() {
  if (failed || !loaded.subjects || !loaded.cards) return;
  const previous = deck.find(card => card.id === currentId);
  const selected = requestedSubject || subjectFilter.value;
  subjectFilter.replaceChildren();
  const all = document.createElement('option');
  all.value = '';
  all.textContent = 'All subjects';
  subjectFilter.append(all);
  [...subjects]
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName))
    .forEach(subject => {
      const option = document.createElement('option');
      option.value = subject.id;
      option.textContent = subject.subjectName;
      subjectFilter.append(option);
    });
  if (subjects.some(subject => subject.id === selected)) subjectFilter.value = selected;
  requestedSubject = '';

  deck = filterFlashcards(cards, '', subjectFilter.value).sort(
    (a, b) =>
      (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0) ||
      a.id.localeCompare(b.id)
  );
  if (requestedCard) {
    currentId = requestedCard;
    requestedCard = '';
  }
  const found = deck.findIndex(card => card.id === currentId);
  index = found >= 0 ? found : Math.min(index, Math.max(0, deck.length - 1));
  const current = deck[index];
  if (
    !previous ||
    previous.id !== current?.id ||
    previous.question !== current?.question ||
    previous.answer !== current?.answer
  ) {
    answerVisible = false;
  }
  currentId = current?.id || null;
  panel.hidden = !current;
  empty.hidden = Boolean(current);
  statistics.hidden = false;
  const summary = revisionSummary(deck);
  for (const key of ['known', 'revise', 'unknown', 'new']) {
    document.querySelector(`#${key}-count`).textContent = summary[key];
  }
  document.querySelector('#revision-progress').max = Math.max(1, summary.total);
  document.querySelector('#revision-progress').value = summary.reviewed;
  document.querySelector('#progress-label').textContent =
    `${summary.reviewed} of ${summary.total} cards reviewed`;
  const status = document.querySelector('#revision-status');
  status.textContent = 'Revision connected';
  status.dataset.connected = 'true';
  subjectFilter.disabled = saving;
  document.querySelector('#refresh-revision').disabled = saving;
  if (!current) {
    document.querySelector('#revision-text').textContent = '';
    return;
  }

  document.querySelector('#card-position').textContent =
    `Card ${index + 1} of ${deck.length}`;
  document.querySelector('#revision-subject-name').textContent =
    subjects.find(subject => subject.id === current.subjectId)?.subjectName ||
    'Unavailable subject';
  document.querySelector('#card-side').textContent = answerVisible
    ? 'REFERENCE ANSWER'
    : 'QUESTION';
  document.querySelector('#revision-text').textContent = answerVisible
    ? current.answer
    : current.question;
  document.querySelector('#flip-hint').textContent = answerVisible
    ? 'Select the card to see the question again.'
    : 'Think of your answer, then select the card to reveal it.';
  flipButton.setAttribute('aria-pressed', String(answerVisible));
  flipButton.disabled = saving;
  document.querySelector('#previous-card').disabled = saving || index === 0;
  document.querySelector('#next-card').disabled = saving || index === deck.length - 1;
  document.querySelector('#restart-revision').disabled = saving;
  const reviewCount = current.reviewCount || 0;
  document.querySelector('#saved-rating').textContent =
    `${revisionLabels[current.revisionStatus] || revisionLabels.new} · ${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'}`;
  document.querySelector('#rating-help').textContent = saving
    ? 'Saving your response…'
    : 'Reveal the answer, then choose how well you remembered it.';
  ratingButtons.forEach(button => {
    button.disabled = saving || !answerVisible;
  });
}

flipButton.addEventListener('click', () => {
  if (saving || !deck.length) return;
  answerVisible = !answerVisible;
  render();
});

function move(amount) {
  if (saving) return;
  index = Math.max(0, Math.min(deck.length - 1, index + amount));
  currentId = deck[index]?.id || null;
  answerVisible = false;
  showMessage(message, '');
  render();
}
document.querySelector('#previous-card').addEventListener('click', () => move(-1));
document.querySelector('#next-card').addEventListener('click', () => move(1));
document.querySelector('#restart-revision').addEventListener('click', () => move(-index));
subjectFilter.addEventListener('change', () => {
  index = 0;
  currentId = null;
  answerVisible = false;
  showMessage(message, '');
  render();
});

ratingButtons.forEach(button =>
  button.addEventListener('click', async () => {
    if (!user || saving || !answerVisible || !deck[index]) return;
    const currentGeneration = generation;
    const cardId = deck[index].id;
    const nextId = deck[index + 1]?.id;
    saving = true;
    render();
    showMessage(message, '');
    try {
      await flashcards.review(user.uid, cardId, button.dataset.rating);
      if (generation !== currentGeneration) return;
      if (nextId && deck.some(card => card.id === nextId)) currentId = nextId;
      answerVisible = false;
      showMessage(
        message,
        nextId
          ? 'Response saved. On to the next card.'
          : 'Response saved. You reached the last card in this deck.',
        'success'
      );
    } catch (error) {
      if (generation === currentGeneration) showMessage(message, revisionError(error));
    } finally {
      saving = false;
      if (generation === currentGeneration) render();
    }
  })
);

function revisionError(error) {
  if (error.code === 'permission-denied') {
    return 'Revision access is blocked. Publish the updated backend/firestore.rules in Firebase, then select Refresh.';
  }
  return friendlyError(error);
}

function connect() {
  subscriptions.forEach(stop => stop());
  const currentGeneration = ++generation;
  loaded = { subjects: false, cards: false };
  failed = false;
  panel.hidden = true;
  empty.hidden = true;
  statistics.hidden = true;
  const status = document.querySelector('#revision-status');
  status.textContent = 'Connecting revision…';
  status.dataset.connected = 'false';
  showMessage(message, '');
  function fail(error) {
    if (generation !== currentGeneration) return;
    failed = true;
    status.textContent = 'Revision needs attention';
    status.dataset.connected = 'false';
    panel.hidden = true;
    empty.hidden = true;
    statistics.hidden = true;
    showMessage(message, revisionError(error));
  }
  subscriptions = [
    library.watch(
      user.uid,
      'subjects',
      items => {
        if (generation !== currentGeneration) return;
        subjects = items;
        loaded.subjects = true;
        render();
      },
      fail
    ),
    library.watch(
      user.uid,
      'flashcards',
      items => {
        if (generation !== currentGeneration) return;
        cards = items;
        loaded.cards = true;
        render();
      },
      fail
    )
  ];
}

document.querySelector('#refresh-revision').addEventListener('click', () => {
  if (user && !saving) connect();
});
openPrivatePage(
  current => {
    user = current;
    connect();
  },
  () => {
    generation++;
    subscriptions.forEach(stop => stop());
    subscriptions = [];
    user = null;
    cards = [];
    subjects = [];
    deck = [];
    currentId = null;
    answerVisible = false;
    document.querySelector('#revision-text').textContent = '';
    panel.hidden = true;
    statistics.hidden = true;
  }
);
