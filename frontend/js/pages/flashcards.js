import {
  flashcards,
  filterFlashcards,
  revisionLabels,
  revisionSummary
} from '../../../api/flashcards.js';
import { library } from '../../../api/library.js';
import { downloadStudyPdf } from '../shared/study-pdf.js';
import { openPrivatePage } from '../shared/private-page.js';
import {
  bindSubjectLink,
  element,
  fillSubjectOptions,
  friendlyError,
  showMessage
} from '../shared/ui.js';

const list = document.querySelector('#card-list');
const message = document.querySelector('#page-message');
const form = document.querySelector('#card-form');
const editor = document.querySelector('#card-editor');
const editorMessage = document.querySelector('#card-message');
const deleteDialog = document.querySelector('#delete-dialog');
const subjectFilter = document.querySelector('#card-subject');
const newButton = document.querySelector('#new-card');
let user;
let subjects = [];
let cards = [];
let subscriptions = [];
let loaded = {};
let failed = false;
let generation = 0;
let editingId = null;
let editingVersion;
let deletingCard;
let saving = false;
let dirty = false;
let requestedSubject = new URLSearchParams(location.search).get('subject') || '';

function errorMessage(error) {
  if (error.code === 'permission-denied') {
    return 'Flashcard access is blocked. Publish the updated backend/firestore.rules in Firebase, then select Refresh.';
  }
  return friendlyError(error);
}

function render() {
  newButton.disabled =
    !loaded.subjects || !loaded.cards || failed || subjects.length === 0;
  if (failed || !loaded.subjects || !loaded.cards) return;
  const status = document.querySelector('#card-status');
  status.textContent = 'Flashcards connected';
  status.dataset.connected = 'true';
  fillSubjectOptions(
    subjectFilter,
    'All subjects',
    subjects,
    requestedSubject || subjectFilter.value
  );
  requestedSubject = '';
  const selected = subjectFilter.value;
  const search = document.querySelector('#card-search').value;
  const filtered = filterFlashcards(cards, search, selected).sort(
    (a, b) => a.question.localeCompare(b.question) || a.id.localeCompare(b.id)
  );
  const summary = revisionSummary(filtered);
  document.querySelector('#card-count').textContent =
    `${summary.total} cards · ${summary.reviewed} reviewed`;
  document.querySelector('#start-revision').href =
    './revision.html' + (selected ? `?subject=${encodeURIComponent(selected)}` : '');
  list.replaceChildren();

  if (!filtered.length) {
    const empty = element(document, 'section', 'empty-library');
    empty.append(element(document, 'span', 'empty-symbol', '▱'));
    empty.append(
      element(
        document,
        'h2',
        '',
        search || selected ? 'No matching flashcards' : 'One question at a time.'
      )
    );
    empty.append(
      element(
        document,
        'p',
        'muted',
        subjects.length
          ? 'Create a question and answer, then come back to test what you remember.'
          : 'Create a subject before adding your first flashcard.'
      )
    );
    if (!subjects.length) {
      const link = element(document, 'a', 'button primary', 'Create a subject ↗');
      link.href = './subjects.html';
      empty.append(link);
    }
    list.append(empty);
    return;
  }

  filtered.forEach(card => {
    const item = element(document, 'article', 'library-card');
    const name =
      subjects.find(subject => subject.id === card.subjectId)?.subjectName ||
      'Unavailable subject';
    item.append(element(document, 'span', 'subject-tag', name));
    item.append(element(document, 'h2', 'card-question', card.question));
    const details = element(document, 'details', 'card-answer');
    details.append(element(document, 'summary', '', 'Show answer'));
    details.append(element(document, 'p', '', card.answer));
    item.append(details);
    const footer = element(document, 'div', 'library-card-footer');
    footer.append(
      element(
        document,
        'span',
        'revision-badge',
        revisionLabels[card.revisionStatus] || revisionLabels.new
      )
    );
    const actions = element(document, 'div', 'card-actions');
    const edit = element(document, 'button', 'small-action', 'Edit');
    edit.type = 'button';
    edit.setAttribute('aria-label', `Edit ${card.question}`);
    edit.addEventListener('click', () => openEditor(card));
    const download = element(document, 'button', 'small-action', 'Download PDF');
    download.type = 'button';
    download.setAttribute('aria-label', 'Download PDF: ' + card.question);
    download.addEventListener('click', () => {
      downloadStudyPdf(download, message, {
        title: 'Flashcard',
        subject: name,
        filename: 'Flashcard - ' + card.question,
        content: [
          { text: 'Question', style: 'heading2' },
          { text: card.question },
          { text: 'Answer', style: 'heading2' },
          { text: card.answer }
        ]
      });
    });
    const remove = element(document, 'button', 'small-action danger-text', 'Delete');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Delete ${card.question}`);
    remove.addEventListener('click', () => {
      deletingCard = card;
      document.querySelector('#delete-description').textContent =
        `Delete “${card.question}” and its revision progress? This cannot be undone.`;
      showMessage(document.querySelector('#delete-message'), '');
      deleteDialog.showModal();
      document.querySelector('#cancel-delete').focus();
    });
    actions.append(edit, download, remove);
    footer.append(actions);
    item.append(footer);
    list.append(item);
  });
}

function openEditor(card = null) {
  if (!subjects.length) return;
  editingId = card?.id || null;
  editingVersion = card?.updatedAt?.toMillis?.() ?? null;
  form.reset();
  form.elements.question.value = card?.question || '';
  form.elements.answer.value = card?.answer || '';
  fillSubjectOptions(
    form.elements.subjectId,
    'Choose a subject',
    subjects,
    card?.subjectId || subjectFilter.value
  );
  document.querySelector('#editor-title').textContent = card
    ? 'Edit flashcard'
    : 'New flashcard';
  showMessage(editorMessage, '');
  dirty = false;
  editor.showModal();
  form.elements.question.focus();
}

function closeEditor() {
  if (saving) return;
  if (dirty && !window.confirm('Discard your unsaved changes?')) return;
  editor.close();
  dirty = false;
}

newButton.addEventListener('click', () => openEditor());
document.querySelector('#cancel-card').addEventListener('click', closeEditor);
editor.addEventListener('cancel', event => {
  event.preventDefault();
  closeEditor();
});
form.addEventListener('input', () => {
  dirty = true;
});
form.addEventListener('change', () => {
  dirty = true;
});
window.addEventListener('beforeunload', event => {
  if (dirty && editor.open) {
    event.preventDefault();
    event.returnValue = '';
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!user || saving) return;
  const currentGeneration = generation;
  saving = true;
  form.querySelector('fieldset').disabled = true;
  showMessage(editorMessage, 'Saving…', 'success');
  try {
    await flashcards.save(
      user.uid,
      {
        question: form.elements.question.value,
        answer: form.elements.answer.value,
        subjectId: form.elements.subjectId.value,
        expectedVersion: editingVersion
      },
      editingId
    );
    if (generation !== currentGeneration) return;
    dirty = false;
    editor.close();
    showMessage(message, 'Flashcard saved.', 'success');
  } catch (error) {
    if (generation === currentGeneration) showMessage(editorMessage, errorMessage(error));
  } finally {
    saving = false;
    form.querySelector('fieldset').disabled = false;
  }
});

document
  .querySelector('#cancel-delete')
  .addEventListener('click', () => deleteDialog.close());
deleteDialog.addEventListener('cancel', event => {
  if (document.querySelector('#confirm-delete').disabled) event.preventDefault();
});
document.querySelector('#confirm-delete').addEventListener('click', async () => {
  if (!user || !deletingCard) return;
  const currentGeneration = generation;
  const button = document.querySelector('#confirm-delete');
  button.disabled = true;
  document.querySelector('#cancel-delete').disabled = true;
  try {
    await flashcards.remove(
      user.uid,
      deletingCard.id,
      deletingCard.updatedAt?.toMillis?.() ?? null
    );
    if (generation !== currentGeneration) return;
    deleteDialog.close();
    showMessage(message, 'Flashcard deleted.', 'success');
  } catch (error) {
    if (generation === currentGeneration)
      showMessage(document.querySelector('#delete-message'), errorMessage(error));
  } finally {
    button.disabled = false;
    document.querySelector('#cancel-delete').disabled = false;
  }
});

function connect() {
  subscriptions.forEach(stop => stop());
  const currentGeneration = ++generation;
  loaded = { subjects: false, cards: false };
  failed = false;
  newButton.disabled = true;
  const status = document.querySelector('#card-status');
  status.textContent = 'Connecting flashcards…';
  status.dataset.connected = 'false';
  list.replaceChildren(element(document, 'p', 'muted', 'Loading your flashcards…'));
  showMessage(message, '');
  function fail(error) {
    if (generation !== currentGeneration) return;
    failed = true;
    newButton.disabled = true;
    status.textContent = 'Flashcards need attention';
    status.dataset.connected = 'false';
    showMessage(message, errorMessage(error));
    list.replaceChildren();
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

document.querySelector('#card-search').addEventListener('input', render);
subjectFilter.addEventListener('change', render);
document.querySelector('#refresh-cards').addEventListener('click', () => {
  if (user) connect();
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
    dirty = false;
    list.replaceChildren();
    editor.close();
    deleteDialog.close();
    form.reset();
  }
);

bindSubjectLink(
  document.querySelector('#pdf-import-link'),
  document.querySelector('#card-subject')
);

bindSubjectLink(
  document.querySelector('#generate-flashcards-link'),
  document.querySelector('#card-subject')
);
