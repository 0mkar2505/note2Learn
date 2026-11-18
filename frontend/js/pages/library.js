import { library } from '../../../api/library.js';
import { filterNotes, orderByRecent } from '../../../api/library-model.js';
import { openPrivatePage } from '../shared/private-page.js';
import { friendlyError, showMessage } from '../shared/ui.js';

const isNotes = document.body.dataset.page === 'notes';
const list = document.querySelector('#library-list');
const pageMessage = document.querySelector('#page-message');
const editor = document.querySelector('#editor-dialog');
const form = document.querySelector('#editor-form');
const editorMessage = document.querySelector('#editor-message');
const deleteDialog = document.querySelector('#delete-dialog');
const deleteMessage = document.querySelector('#delete-message');
const viewDialog = document.querySelector('#note-dialog');
const newButton = document.querySelector('#new-item');
let user;
let subjects = [];
let notes = [];
let subscriptions = [];
let subjectsLoaded = false;
let notesLoaded = !isNotes;
let editingId = null;
let editingVersion = null;
let viewingId = null;
let deletingId = null;
let deletingVersion;
let subscriptionFailed = false;
let saving = false;
let dirty = false;
let accountGeneration = 0;
let subscriptionGeneration = 0;
let initialSubjectFilter = new URLSearchParams(location.search).get('subject') || '';
let requestedNote = new URLSearchParams(location.search).get('note') || '';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function action(label, handler, className = 'button outline') {
  const button = element('button', className, label);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}
function status(text, connected = false) {
  const node = document.querySelector('#library-status');
  node.textContent = text;
  node.dataset.connected = String(connected);
}
function subjectName(id) {
  return (
    subjects.find(subject => subject.id === id)?.subjectName || 'Unavailable subject'
  );
}
function dateLabel(value) {
  const date = value?.toDate?.();
  return date
    ? new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      }).format(date)
    : 'Just updated';
}
function ready() {
  return subjectsLoaded && notesLoaded;
}

function setOptions(select, selected, includeAll = false) {
  select.replaceChildren();
  const placeholder = element(
    'option',
    '',
    includeAll ? 'All subjects' : 'Choose a subject'
  );
  placeholder.value = '';
  select.append(placeholder);
  [...subjects]
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName))
    .forEach(subject => {
      const option = element('option', '', subject.subjectName);
      option.value = subject.id;
      select.append(option);
    });
  if (subjects.some(subject => subject.id === selected)) select.value = selected;
}

function render() {
  newButton.disabled = !subjectsLoaded || (isNotes && subjects.length === 0);
  if (subscriptionFailed) {
    newButton.disabled = true;
    return;
  }
  if (!ready()) return;
  if (isNotes && requestedNote) {
    const id = requestedNote;
    requestedNote = '';
    if (notes.some(note => note.id === id)) openNote(id);
    else showMessage(pageMessage, 'This note is no longer available in your library.');
  }
  status('Library connected', true);
  const search = document
    .querySelector('#library-search')
    .value.trim()
    .toLocaleLowerCase();
  let records;
  if (isNotes) {
    const filter = document.querySelector('#subject-filter');
    const selected = initialSubjectFilter || filter.value;
    setOptions(filter, selected, true);
    initialSubjectFilter = '';
    records = filterNotes(orderByRecent(notes), search, filter.value);
  } else {
    records = [...subjects]
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName))
      .filter(subject =>
        `${subject.subjectName}\n${subject.description}`
          .toLocaleLowerCase()
          .includes(search)
      );
  }
  document.querySelector('#library-count').textContent =
    `${records.length} ${isNotes ? (records.length === 1 ? 'note' : 'notes') : records.length === 1 ? 'subject' : 'subjects'}`;
  list.replaceChildren();
  if (!records.length) {
    const empty = element('section', 'empty-library');
    empty.append(element('span', 'empty-symbol', isNotes ? '▤' : '▦'));
    const filtered =
      search || (isNotes && document.querySelector('#subject-filter').value);
    empty.append(
      element(
        'h2',
        '',
        filtered
          ? 'No matching material'
          : isNotes
            ? 'Give your ideas a home.'
            : 'Start with a subject.'
      )
    );
    empty.append(
      element(
        'p',
        'muted',
        filtered
          ? 'Try a different search or subject.'
          : isNotes
            ? subjects.length
              ? 'Create your first note and keep your learning together.'
              : 'Create a subject first, then add notes to it.'
            : 'A little organization makes room for a lot of learning.'
      )
    );
    if (isNotes && subjects.length === 0) {
      const link = element('a', 'button primary', 'Create a subject ↗');
      link.href = './subjects.html';
      empty.append(link);
    } else if (!filtered)
      empty.append(
        action(
          isNotes ? 'Create your first note' : 'Create your first subject',
          () => openEditor(),
          'button primary'
        )
      );
    list.append(empty);
    return;
  }
  records.forEach(record => {
    const card = element('article', 'library-card');
    if (isNotes) {
      card.append(element('span', 'subject-tag', subjectName(record.subjectId)));
      const title = action(record.title, () => openNote(record.id), 'note-title');
      const heading = element('h2');
      heading.append(title);
      card.append(heading, element('p', 'note-excerpt', record.content));
    } else {
      card.append(
        element('span', 'subject-card-icon', '▦'),
        element('h2', '', record.subjectName),
        element(
          'p',
          'note-excerpt',
          record.description || 'A fresh space for this subject’s notes.'
        )
      );
    }
    const footer = element('div', 'library-card-footer');
    footer.append(
      element(
        'span',
        'muted',
        isNotes
          ? `Updated ${dateLabel(record.updatedAt)}`
          : `${record.noteCount} ${record.noteCount === 1 ? 'note' : 'notes'} · ${record.flashcardCount || 0} cards`
      )
    );
    const actions = element('div', 'card-actions');
    if (!isNotes) {
      const link = element('a', 'small-action', 'View notes');
      link.href = `./notes.html?subject=${encodeURIComponent(record.id)}`;
      actions.append(link);
      const cardsLink = element('a', 'small-action', 'Flashcards');
      cardsLink.href = `./flashcards.html?subject=${encodeURIComponent(record.id)}`;
      actions.append(cardsLink);
    }
    const edit = action('Edit', () => openEditor(record.id), 'small-action');
    edit.setAttribute(
      'aria-label',
      `Edit ${isNotes ? record.title : record.subjectName}`
    );
    const remove = action(
      'Delete',
      () => requestDelete(record.id),
      'small-action danger-text'
    );
    remove.setAttribute(
      'aria-label',
      `Delete ${isNotes ? record.title : record.subjectName}`
    );
    actions.append(edit, remove);
    footer.append(actions);
    card.append(footer);
    list.append(card);
  });
}

function openEditor(id = null) {
  const record = id ? (isNotes ? notes : subjects).find(item => item.id === id) : null;
  if (id && !record) return;
  if (isNotes && !subjects.length) return;
  editingId = id;
  editingVersion = record?.updatedAt?.toMillis?.() ?? null;
  form.reset();
  showMessage(editorMessage, '');
  document.querySelector('#editor-title').textContent =
    `${id ? 'Edit' : 'New'} ${isNotes ? 'note' : 'subject'}`;
  if (isNotes) {
    form.elements.title.value = record?.title || '';
    form.elements.content.value = record?.content || '';
    setOptions(
      form.elements.subjectId,
      record?.subjectId || document.querySelector('#subject-filter').value
    );
  } else {
    form.elements.subjectName.value = record?.subjectName || '';
    form.elements.description.value = record?.description || '';
  }
  dirty = false;
  editor.showModal();
  form.querySelector('input').focus();
}

function closeEditor() {
  if (saving) return;
  if (dirty && !window.confirm('Discard your unsaved changes?')) return;
  editor.close();
}
document.querySelector('#cancel-editor').addEventListener('click', closeEditor);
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
  const generation = accountGeneration;
  saving = true;
  form.querySelector('fieldset').disabled = true;
  showMessage(editorMessage, 'Saving…', 'success');
  try {
    if (isNotes) {
      await library.saveNote(
        user.uid,
        {
          title: form.elements.title.value,
          content: form.elements.content.value,
          subjectId: form.elements.subjectId.value,
          expectedVersion: editingVersion
        },
        editingId
      );
    } else {
      await library.saveSubject(
        user.uid,
        {
          subjectName: form.elements.subjectName.value,
          description: form.elements.description.value,
          expectedVersion: editingVersion
        },
        editingId
      );
    }
    if (generation !== accountGeneration) return;
    dirty = false;
    editor.close();
    showMessage(pageMessage, `${isNotes ? 'Note' : 'Subject'} saved.`, 'success');
  } catch (error) {
    if (generation === accountGeneration) showMessage(editorMessage, libraryError(error));
  } finally {
    saving = false;
    form.querySelector('fieldset').disabled = false;
  }
});

function requestDelete(id) {
  const record = (isNotes ? notes : subjects).find(item => item.id === id);
  if (!record) return;
  if (!isNotes && (record.noteCount > 0 || (record.flashcardCount || 0) > 0)) {
    showMessage(
      pageMessage,
      'Move or delete this subject’s notes and flashcards before deleting it.'
    );
    pageMessage.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  deletingId = id;
  deletingVersion = record.updatedAt?.toMillis?.() ?? null;
  document.querySelector('#delete-description').textContent =
    `Delete “${isNotes ? record.title : record.subjectName}”? This permanently removes the ${isNotes ? 'note' : 'subject'}.`;
  showMessage(deleteMessage, '');
  deleteDialog.showModal();
  document.querySelector('#cancel-delete').focus();
}
document
  .querySelector('#cancel-delete')
  .addEventListener('click', () => deleteDialog.close());
deleteDialog.addEventListener('cancel', event => {
  if (document.querySelector('#confirm-delete').disabled) event.preventDefault();
});
document.querySelector('#confirm-delete').addEventListener('click', async () => {
  if (!user || !deletingId) return;
  const generation = accountGeneration;
  const button = document.querySelector('#confirm-delete');
  button.disabled = true;
  document.querySelector('#cancel-delete').disabled = true;
  try {
    await (isNotes
      ? library.deleteNote(user.uid, deletingId, deletingVersion)
      : library.deleteSubject(user.uid, deletingId, deletingVersion));
    if (generation !== accountGeneration) return;
    deleteDialog.close();
    if (viewDialog?.open) viewDialog.close();
    showMessage(pageMessage, `${isNotes ? 'Note' : 'Subject'} deleted.`, 'success');
  } catch (error) {
    if (generation === accountGeneration) showMessage(deleteMessage, libraryError(error));
  } finally {
    button.disabled = false;
    document.querySelector('#cancel-delete').disabled = false;
  }
});

function openNote(id) {
  const note = notes.find(item => item.id === id);
  if (!note) return;
  viewingId = id;
  document.querySelector('#view-title').textContent = note.title;
  document.querySelector('#view-subject').textContent = subjectName(note.subjectId);
  document.querySelector('#view-content').textContent = note.content;
  viewDialog.showModal();
}
document
  .querySelector('#close-note')
  ?.addEventListener('click', () => viewDialog.close());
document.querySelector('#edit-viewed-note')?.addEventListener('click', () => {
  viewDialog.close();
  openEditor(viewingId);
});

function libraryError(error) {
  if (error.code === 'permission-denied')
    return 'Library access is blocked. Publish the updated firestore.rules for Subjects and Notes in Firebase, then retry.';
  return friendlyError(error);
}
function startSubscriptions() {
  subscriptions.forEach(unsubscribe => unsubscribe());
  subscriptions = [];
  subjectsLoaded = false;
  subscriptionFailed = false;
  notesLoaded = !isNotes;
  newButton.disabled = true;
  status('Connecting library…');
  list.replaceChildren(element('p', 'muted', 'Loading your material…'));
  showMessage(pageMessage, '');
  const generation = accountGeneration;
  const stream = ++subscriptionGeneration;
  const fail = error => {
    if (generation !== accountGeneration || stream !== subscriptionGeneration) return;
    subscriptionFailed = true;
    status('Library needs attention');
    showMessage(pageMessage, libraryError(error));
    newButton.disabled = true;
    list.replaceChildren(
      element(
        'p',
        'muted',
        'Your library could not be loaded. Check the message above, then select Refresh.'
      )
    );
  };
  subscriptions.push(
    library.watch(
      user.uid,
      'subjects',
      items => {
        if (generation !== accountGeneration || stream !== subscriptionGeneration) return;
        subjects = items;
        subjectsLoaded = true;
        render();
      },
      fail
    )
  );
  if (isNotes)
    subscriptions.push(
      library.watch(
        user.uid,
        'notes',
        items => {
          if (generation !== accountGeneration || stream !== subscriptionGeneration)
            return;
          notes = items;
          notesLoaded = true;
          render();
        },
        fail
      )
    );
}

newButton.addEventListener('click', () => openEditor());
document.querySelector('#refresh-library').addEventListener('click', () => {
  if (user) startSubscriptions();
});
document.querySelector('#library-search').addEventListener('input', render);
document.querySelector('#subject-filter')?.addEventListener('change', render);

openPrivatePage(
  current => {
    user = current;
    startSubscriptions();
  },
  () => {
    accountGeneration++;
    subscriptions.forEach(unsubscribe => unsubscribe());
    subscriptions = [];
    user = null;
    subjects = [];
    notes = [];
    list.replaceChildren();
    dirty = false;
    editor.close();
    deleteDialog.close();
    viewDialog?.close();
  }
);
