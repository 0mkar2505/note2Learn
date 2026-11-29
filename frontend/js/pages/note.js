import { library } from '../../../api/library.js';
import { billing } from '../../../api/billing.js';
import { planLimits } from '../../../api/plan-limits.js';
import { noteFormats, noteFromEditor, readNoteOps } from '../../../api/note-format.js';
import { fillNotePrint, printStudyPdf } from '../shared/study-print.js';
import { openPrivatePage } from '../shared/private-page.js';
import { fillSubjectOptions, friendlyError, showMessage } from '../shared/ui.js';

const params = new URLSearchParams(location.search);
const id = params.get('id');
const isNew = !id && params.get('new') === '1';
const draftKey = 'note2learn-new-note';
const workspace = document.querySelector('#workspace');
const form = document.querySelector('#note-form');
const loading = document.querySelector('#note-loading');
const message = document.querySelector('#note-message');
const heading = document.querySelector('#note-heading');
const subjectLabel = document.querySelector('#note-subject-label');
const settings = document.querySelector('#note-settings');
const title = document.querySelector('#document-title');
const subject = document.querySelector('#document-subject');
const toolbar = document.querySelector('#note-toolbar');
const readerActions = document.querySelector('#note-reader-actions');
const edit = document.querySelector('#edit-note');
const print = document.querySelector('#print-note');
const cancel = document.querySelector('#cancel-note');
const save = document.querySelector('#save-note');
const characterCount = document.querySelector('#note-character-count');

let uid;
let note;
let editor;
let subjects = [];
let subjectsReady = false;
let stopSubjects = () => {};
let stopPlan = () => {};
let noteLimit = planLimits.free.noteCharacters;
let pageVersion = 0;
let editing = false;
let dirty = false;
let saving = false;

function updateSubjectLabel() {
  subjectLabel.textContent =
    subjects.find(item => item.id === note.subjectId)?.subjectName || '';
}

function showNote() {
  heading.textContent = note.title;
  updateSubjectLabel();
  title.value = note.title;
  fillSubjectOptions(subject, 'Choose a subject', subjects, note.subjectId);
  editor.setContents(readNoteOps(note), 'silent');
  editor.history.clear();
}

function updateCharacterCount() {
  characterCount.hidden = !editing;
  if (!editing) return;
  const length = editor.getText().slice(0, -1).length;
  characterCount.textContent =
    length.toLocaleString() + ' / ' + noteLimit.toLocaleString() + ' characters';
}

function setMode(nextEditing) {
  editing = nextEditing;
  workspace.classList.toggle('note-editing', editing);
  settings.hidden = !editing;
  toolbar.hidden = !editing;
  cancel.hidden = !editing;
  save.hidden = !editing;
  readerActions.hidden = editing || isNew;
  subjectLabel.hidden = editing;
  save.disabled = !subjectsReady || saving;
  editor.enable(editing && !saving);
  updateCharacterCount();
}

function openEditor() {
  showMessage(message, '');
  setMode(true);
  editor.focus();
}

function loadDraft(uid) {
  const draft = JSON.parse(window.sessionStorage.getItem(draftKey) || 'null');
  if (draft?.uid !== uid || typeof draft.title !== 'string' || !draft.subjectId)
    throw new Error('Start a new note from your Notes page.');
  return { title: draft.title, subjectId: draft.subjectId, content: '' };
}

async function loadNote(user) {
  uid = user.uid;
  const version = pageVersion;
  try {
    if (!id && !isNew) throw new Error('Choose a note from your Notes page.');
    const loaded = isNew ? loadDraft(uid) : await library.readNote(uid, id);
    if (version !== pageVersion) return;
    if (!editor) {
      class NoteEditor extends window.Quill {
        focus(options = {}) {
          super.focus({ preventScroll: true, ...options });
        }
      }

      editor = new NoteEditor('#note-document', {
        theme: 'snow',
        formats: noteFormats,
        readOnly: true,
        modules: { toolbar: '#note-toolbar', uploader: { handler() {} } }
      });
      editor.root.setAttribute('aria-label', 'Note content');
      for (const select of toolbar.querySelectorAll('select')) {
        const label = select.previousElementSibling?.querySelector('.ql-picker-label');
        label?.setAttribute('aria-label', select.getAttribute('aria-label'));
      }
      editor.on('text-change', (_change, _previous, source) => {
        if (editing && source === 'user') dirty = true;
        updateCharacterCount();
      });
    }
    note = loaded;
    showNote();
    setMode(false);
    loading.hidden = true;
    form.hidden = false;
    if (isNew || params.get('edit') === '1') openEditor();
    stopPlan = billing.watchSubscription(
      uid,
      (_subscription, _paid, tier) => {
        if (version !== pageVersion) return;
        noteLimit = planLimits[tier].noteCharacters;
        updateCharacterCount();
      },
      () => {
        if (version !== pageVersion) return;
        noteLimit = planLimits.free.noteCharacters;
        updateCharacterCount();
      }
    );
    stopSubjects = library.watch(
      uid,
      'subjects',
      nextSubjects => {
        if (version !== pageVersion) return;
        const selected = subjectsReady && editing ? subject.value : note.subjectId;
        subjects = nextSubjects;
        subjectsReady = true;
        fillSubjectOptions(subject, 'Choose a subject', subjects, selected);
        updateSubjectLabel();
        save.disabled = saving;
      },
      error => {
        if (version !== pageVersion) return;
        subjectsReady = false;
        save.disabled = true;
        showMessage(
          message,
          error.code === 'permission-denied'
            ? 'Unable to load your subjects.'
            : friendlyError(error)
        );
      }
    );
  } catch (error) {
    if (version !== pageVersion) return;
    loading.hidden = true;
    showMessage(
      message,
      error.code === 'permission-denied'
        ? 'This note is unavailable to your account.'
        : friendlyError(error)
    );
  }
}

edit.addEventListener('click', openEditor);
print.addEventListener('click', () => {
  if (!note || editing || isNew) return;
  const printable = {
    title: note.title,
    subject: subjectLabel.textContent,
    html: editor.getSemanticHTML()
  };
  printStudyPdf(print, message, page => fillNotePrint(page, printable));
});
form.addEventListener('input', () => {
  if (editing) dirty = true;
});
cancel.addEventListener('click', () => {
  if (saving || (dirty && !window.confirm('Discard unsaved changes to this note?')))
    return;
  dirty = false;
  if (isNew) {
    window.sessionStorage.removeItem(draftKey);
    window.location.replace('./notes.html');
    return;
  }
  showMessage(message, '');
  showNote();
  setMode(false);
  edit.focus();
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!editing || saving || !subjectsReady || !form.reportValidity()) return;
  const version = pageVersion;
  try {
    if (editor.getText().slice(0, -1).length > noteLimit)
      throw new Error(
        'Your plan allows up to ' + noteLimit.toLocaleString() + ' characters per note.'
      );
    const content = noteFromEditor(editor.getContents().ops);
    const values = {
      title: title.value,
      subjectId: subject.value,
      ...content,
      expectedVersion: note.updatedAt?.toMillis?.() ?? null
    };
    saving = true;
    settings.disabled = true;
    cancel.disabled = true;
    setMode(true);
    showMessage(message, 'Saving note...', 'info');
    const savedId = await library.saveNote(uid, values, id);
    if (version !== pageVersion) return;
    dirty = false;
    saving = false;
    if (isNew) window.sessionStorage.removeItem(draftKey);
    window.location.replace('./note.html?id=' + encodeURIComponent(savedId));
  } catch (error) {
    if (version !== pageVersion) return;
    saving = false;
    settings.disabled = false;
    cancel.disabled = false;
    setMode(true);
    showMessage(
      message,
      error.code === 'permission-denied'
        ? 'Firestore rejected this save. Check that your subject is available and the latest rules are published.'
        : friendlyError(error)
    );
  }
});

window.addEventListener('beforeunload', event => {
  if (dirty || saving) {
    event.preventDefault();
    event.returnValue = true;
  }
});

openPrivatePage(loadNote, () => {
  pageVersion++;
  stopSubjects();
  stopPlan();
  noteLimit = planLimits.free.noteCharacters;
  uid = null;
  note = null;
  subjects = [];
  subjectsReady = false;
  editing = false;
  workspace.classList.remove('note-editing');
  dirty = false;
  saving = false;
  settings.disabled = false;
  cancel.disabled = false;
  heading.textContent = 'Note';
  subjectLabel.textContent = '';
  title.value = '';
  subject.replaceChildren();
  form.hidden = true;
  loading.hidden = false;
  showMessage(message, '');
  if (editor) {
    editor.setText('', 'silent');
    editor.history.clear();
    editor.disable();
  }
});
