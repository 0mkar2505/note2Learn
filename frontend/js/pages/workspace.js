import { billing } from '../../../api/billing.js';
import { percentage, recentAttempts } from '../../../api/quizzes.js';
import { library } from '../../../api/library.js';
import { ensureProfile } from '../../../api/profile.js';
import { orderByRecent } from '../../../api/library-model.js';
import { revisionLabels, revisionSummary } from '../../../api/flashcards.js';
import { openPrivatePage } from '../shared/private-page.js';
import { element, friendlyError, showMessage } from '../shared/ui.js';

let user;
let subscriptions = [];
let generation = 0;
let subjects = null;
let notes = null;
let cards = null;
let banks = null;
let attempts = null;
let pro = null;
let stopBanks = () => {};
let failures = new Set();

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
        document,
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
        document,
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
      const link = element(document, 'a', 'recent-card');
      link.href =
        type === 'notes'
          ? `./note.html?id=${encodeURIComponent(item.id)}`
          : `./revision.html?subject=${encodeURIComponent(item.subjectId)}&card=${encodeURIComponent(item.id)}`;
      const subject = subjects?.find(subject => subject.id === item.subjectId);
      link.append(
        element(document, 'span', 'subject-tag', subject?.subjectName || 'Your library')
      );
      link.append(
        element(document, 'h3', '', type === 'notes' ? item.title : item.question)
      );
      if (type === 'notes') {
        link.append(element(document, 'p', 'recent-excerpt', item.content.slice(0, 180)));
      } else {
        link.append(
          element(
            document,
            'p',
            'recent-excerpt',
            revisionLabels[item.revisionStatus] || revisionLabels.new
          )
        );
      }
      link.append(
        element(document, 'span', 'recent-time', `Updated ${dateLabel(item.updatedAt)}`)
      );
      container.append(link);
    });
}

function renderActivity() {
  const recentBanks = document.querySelector('#recent-banks');
  const recentScores = document.querySelector('#recent-attempts');
  recentBanks.replaceChildren();
  recentScores.replaceChildren();
  document.querySelector('#bank-total').textContent =
    pro === false ? 'Pro or Max' : (banks?.length ?? '—');
  document.querySelector('#attempt-total').textContent = attempts?.length ?? '—';
  if (banks?.length) {
    const recent = [...banks].sort(
      (a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)
    );
    for (const bank of recent.slice(0, 4)) {
      const card = element(document, 'a', 'recent-card');
      card.href = './quiz.html?bank=' + encodeURIComponent(bank.id);
      const label =
        subjects?.find(subject => subject.id === bank.subjectId)?.subjectName ||
        'Unassigned';
      card.append(
        element(document, 'span', 'subject-tag', label),
        element(document, 'h3', '', bank.title)
      );
      recentBanks.append(card);
    }
  } else {
    const text =
      pro === false
        ? 'Saved question banks are available with Pro or Max.'
        : failures.has('banks')
          ? 'Question banks could not be loaded.'
          : banks
            ? 'No saved question banks yet.'
            : 'Loading question banks…';
    recentBanks.append(element(document, 'p', 'home-empty muted', text));
  }
  if (attempts?.length) {
    for (const attempt of recentAttempts(attempts).slice(0, 4)) {
      const card = element(document, 'a', 'recent-card');
      card.href = './quiz.html#attempt-' + encodeURIComponent(attempt.id);
      const score =
        attempt.correct +
        '/' +
        attempt.total +
        ' · ' +
        percentage(attempt.correct, attempt.total) +
        '%';
      card.append(
        element(document, 'h3', '', attempt.bankTitle),
        element(document, 'p', 'recent-excerpt', score),
        element(document, 'span', 'recent-time', dateLabel(attempt.attemptedAt))
      );
      recentScores.append(card);
    }
  } else {
    const text = failures.has('attempts')
      ? 'Quiz results could not be loaded.'
      : attempts
        ? 'No quiz attempts yet.'
        : 'Loading quiz results…';
    recentScores.append(element(document, 'p', 'home-empty muted', text));
  }
}

function render() {
  renderActivity();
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
  stopBanks();
  const currentGeneration = ++generation;
  subjects = null;
  notes = null;
  cards = null;
  banks = null;
  attempts = null;
  pro = null;
  failures = new Set();
  showMessage(document.querySelector('#page-message'), '');
  render();

  for (const [collection, key] of [
    ['subjects', 'subjects'],
    ['notes', 'notes'],
    ['flashcards', 'cards'],
    ['quizAttempts', 'attempts']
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
          if (key === 'attempts') attempts = items;
          failures.delete(key);
          render();
        },
        error => {
          if (generation !== currentGeneration) return;
          failures.add(key);
          if (key === 'subjects') subjects = null;
          if (key === 'notes') notes = null;
          if (key === 'cards') cards = null;
          if (key === 'attempts') attempts = null;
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

  subscriptions.push(
    billing.watchSubscription(
      user.uid,
      (_subscription, allowed) => {
        if (generation !== currentGeneration || pro === allowed) return;
        stopBanks();
        pro = allowed;
        banks = null;
        failures.delete('banks');
        if (allowed) {
          stopBanks = library.watch(
            user.uid,
            'questionBanks',
            items => {
              if (generation !== currentGeneration || !pro) return;
              banks = items;
              failures.delete('banks');
              render();
            },
            () => {
              if (generation !== currentGeneration || !pro) return;
              banks = null;
              failures.add('banks');
              render();
            }
          );
        }
        render();
      },
      () => {
        if (generation !== currentGeneration) return;
        stopBanks();
        pro = null;
        banks = null;
        failures.add('banks');
        render();
      }
    )
  );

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
    stopBanks();
    subscriptions.forEach(stop => stop());
    subscriptions = [];
    user = null;
    subjects = null;
    notes = null;
    cards = null;
    banks = null;
    attempts = null;
    pro = null;
    document.querySelector('#recent-banks').replaceChildren();
    document.querySelector('#recent-attempts').replaceChildren();
    document.querySelector('#recent-notes').replaceChildren();
    document.querySelector('#recent-cards').replaceChildren();
    document.querySelector('#home-greeting').textContent = 'Your study space.';
    for (const id of [
      'subject-total',
      'note-total',
      'card-total',
      'review-total',
      'bank-total',
      'attempt-total'
    ]) {
      document.querySelector(`#${id}`).textContent = '—';
    }
  }
);
