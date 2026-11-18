import { library } from '../../../api/library.js';
import { ensureProfile } from '../../../api/profile.js';
import { orderByRecent } from '../../../api/library-model.js';
import { revisionLabels, revisionSummary } from '../../../api/flashcards.js';
import { openPrivatePage } from '../shared/private-page.js';
import { friendlyError, showMessage } from '../shared/ui.js';

let user;
let subscriptions = [];
let generation = 0;
let subjects = null;
let notes = null;
let cards = null;
let failures = new Set();

function element(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function dateLabel(timestamp) {
  const date = timestamp?.toDate?.();
  return date
    ? new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric'
      }).format(date)
    : 'Just updated';
}

function recentList(items, type) {
  const container = document.querySelector(
    type === 'notes' ? '#recent-notes' : '#recent-cards'
  );
  container.replaceChildren();
  if (items === null) {
    container.append(
      element(
        'p',
        'home-empty muted',
        failures.has(type)
          ? 'This material could not be loaded. Select Refresh to try again.'
          : 'Loading your material…'
      )
    );
    return;
  }
  if (!items.length) {
    container.append(
      element(
        'p',
        'home-empty muted',
        type === 'notes'
          ? 'Your first note starts here. Add one to keep a useful idea close.'
          : 'Create your first question-and-answer card, then come back to revise.'
      )
    );
    return;
  }
  orderByRecent(items)
    .slice(0, 4)
    .forEach(item => {
      const link = element('a', 'recent-card');
      link.href =
        type === 'notes'
          ? `./notes.html?note=${encodeURIComponent(item.id)}`
          : `./revision.html?subject=${encodeURIComponent(item.subjectId)}&card=${encodeURIComponent(item.id)}`;
      const subject = subjects?.find(subject => subject.id === item.subjectId);
      link.append(element('span', 'subject-tag', subject?.subjectName || 'Your library'));
      link.append(element('h3', '', type === 'notes' ? item.title : item.question));
      if (type === 'notes') {
        link.append(element('p', 'recent-excerpt', item.content.slice(0, 180)));
      } else {
        link.append(
          element(
            'p',
            'recent-excerpt',
            revisionLabels[item.revisionStatus] || revisionLabels.new
          )
        );
      }
      link.append(element('span', 'recent-time', `Updated ${dateLabel(item.updatedAt)}`));
      container.append(link);
    });
}

function render() {
  document.querySelector('#subject-total').textContent =
    subjects === null ? '—' : subjects.length;
  document.querySelector('#note-total').textContent = notes === null ? '—' : notes.length;
  document.querySelector('#card-total').textContent = cards === null ? '—' : cards.length;
  document.querySelector('#review-total').textContent =
    cards === null ? '—' : revisionSummary(cards).reviewed;
  recentList(notes, 'notes');
  recentList(cards, 'cards');
  const status = document.querySelector('#home-status');
  status.textContent = failures.size
    ? 'Some material unavailable'
    : subjects && notes && cards
      ? 'Library connected'
      : 'Loading your library…';
  status.dataset.connected = String(
    !failures.size && subjects !== null && notes !== null && cards !== null
  );
}

function connect() {
  subscriptions.forEach(stop => stop());
  subscriptions = [];
  const currentGeneration = ++generation;
  subjects = null;
  notes = null;
  cards = null;
  failures = new Set();
  showMessage(document.querySelector('#page-message'), '');
  render();

  for (const [collection, key] of [
    ['subjects', 'subjects'],
    ['notes', 'notes'],
    ['flashcards', 'cards']
  ]) {
    subscriptions.push(
      library.watch(
        user.uid,
        collection,
        items => {
          if (generation !== currentGeneration) return;
          if (key === 'subjects') subjects = items;
          if (key === 'notes') notes = items;
          if (key === 'cards') cards = items;
          failures.delete(key);
          render();
        },
        error => {
          if (generation !== currentGeneration) return;
          failures.add(key);
          if (key === 'subjects') subjects = null;
          if (key === 'notes') notes = null;
          if (key === 'cards') cards = null;
          const text =
            error.code === 'permission-denied'
              ? 'Some study material is unavailable. Check that the latest Firestore rules have been published, then select Refresh.'
              : friendlyError(error);
          showMessage(document.querySelector('#page-message'), text);
          render();
        }
      )
    );
  }

  ensureProfile(user)
    .then(profile => {
      if (generation !== currentGeneration) return;
      document.querySelector('#home-greeting').textContent =
        `Welcome back, ${profile.name.split(/\s+/)[0]}.`;
      document.querySelector('#avatar').textContent = profile.name
        .charAt(0)
        .toUpperCase();
    })
    .catch(error => {
      if (generation === currentGeneration)
        showMessage(document.querySelector('#page-message'), friendlyError(error));
    });
}

document.querySelector('#refresh-home').addEventListener('click', () => {
  if (user) connect();
});

openPrivatePage(
  current => {
    user = current;
    document.querySelector('#home-greeting').textContent =
      `Welcome back, ${(user.displayName || 'Student').split(/\s+/)[0]}.`;
    connect();
  },
  () => {
    generation++;
    subscriptions.forEach(stop => stop());
    subscriptions = [];
    user = null;
    subjects = null;
    notes = null;
    cards = null;
    document.querySelector('#recent-notes').replaceChildren();
    document.querySelector('#recent-cards').replaceChildren();
    document.querySelector('#home-greeting').textContent = 'Your study space.';
    for (const id of ['subject-total', 'note-total', 'card-total', 'review-total']) {
      document.querySelector(`#${id}`).textContent = '—';
    }
  }
);
