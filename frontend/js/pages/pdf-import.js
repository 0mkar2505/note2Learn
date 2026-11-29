import { billing } from '../../../api/billing.js';
import { planLimits } from '../../../api/plan-limits.js';
import {
  cleanedNoteOps,
  cleanupModeDescriptions,
  maxCleanupLength
} from '../../../api/pdf-cleanup-format.js';
import { noteFormats, noteFromEditor } from '../../../api/note-format.js';
import { library } from '../../../api/library.js';
import { flashcards } from '../../../api/flashcards.js';
import { questionBanks } from '../../../api/question-banks.js';
import {
  duplicateNumbers,
  maxPairs,
  pairIssue,
  questionTypes,
  readQuestionPairs
} from '../../../api/question-pairs.js';
import { extractPdf } from '../import/pdf-text.js';
import { openPrivatePage } from '../shared/private-page.js';
import { fillOptions, friendlyError, showMessage } from '../shared/ui.js';

const params = new URLSearchParams(location.search);
const notesMode = params.get('mode') === 'notes';
const pasteMode = !notesMode && params.get('source') === 'notes';
const fromRevision = params.get('from') === 'revision';
const field = id => document.getElementById(id);
const format = field('import-format');
const primary = field('primary-pdf');
const secondary = field('answer-pdf');
const pdfFiles = new Map();
const source = field('extracted-text');
const cleanup = field('clean-pdf');
const cleanupMode = field('cleanup-mode');
const studyNotes = field('flashcard-notes');
const generate = field('generate-flashcards');
const original = field('original-pdf-text');
const restore = field('restore-pdf-text');
const answers = field('extracted-answers');
const separate = field('answer-source');
const subject = field('import-subject');
const title = field('import-title');
const message = field('page-message');
const status = field('import-status');
const libraryStatus = field('library-status');
const preview = field('import-preview');
const entries = field('pair-list');
const bankSelect = field('saved-bank');
const openBank = field('open-bank');
const extract = field('extract-pdfs');
const add = field('add-pair');
const reparse = field('match-pairs');
const saveBank = field('save-bank');
const save = field('save-import');
const result = field('import-result');
const back = field('back-link');

let user;
let generation = 0;
let busy = false;
let rows = [];
let pairControls = [];
let bankSaved = false;
let savedBanks = [];
let pending = null;
let stopSubjects = () => {};
let stopPlan = () => {};
let pro = false;
let tier = 'free';
let planReady = false;
let cleaned = false;
let cleanupEditor;

field('note-inputs').hidden = !notesMode;
field('note-cleanup').hidden = !notesMode;
for (const id of ['saved-banks-panel', 'match-pairs', 'save-bank'])
  field(id).hidden = notesMode || pasteMode;
field('bank-inputs').hidden = notesMode;
field('import-guide').hidden = notesMode || pasteMode;
field('pair-preview').hidden = notesMode;
field('pair-summary').hidden = notesMode;
field('import-actions').classList.toggle('import-actions-sticky', !notesMode);
field('note-size').hidden = !notesMode;
field('pdf-source-panel').hidden = pasteMode;
field('flashcard-source').hidden = !pasteMode;
field('import-title-field').hidden = pasteMode;
field('raw-preview').hidden = pasteMode;
if (pasteMode) {
  field('import-intro').textContent =
    'Paste study notes to generate short-answer flashcards.';
  field('pair-help').textContent =
    'Check each question and answer against your notes. Edit or remove any pair before saving.';
}
field('import-heading').textContent = notesMode
  ? 'Import a note from PDF'
  : pasteMode
    ? 'Generate flashcards from notes'
    : 'Import a question bank';
field('title-label').textContent = notesMode ? 'Note title' : 'Question bank name';
back.href = notesMode
  ? './notes.html'
  : fromRevision
    ? './revision.html'
    : './flashcards.html';

function showLibraryStatus(text, connected = false) {
  libraryStatus.textContent = text;
  libraryStatus.dataset.connected = String(connected);
}

function showPlan(allowed, text, showLink = true) {
  pro = allowed;
  field('bank-access').textContent = text;
  if (notesMode) field('cleanup-access').textContent = text;
  if (pasteMode) field('flashcard-access').textContent = text;
  field('bank-plans').hidden = allowed || !showLink;
  field('saved-bank-field').hidden = !allowed;
  openBank.hidden = !allowed;
  if (!allowed) {
    savedBanks = [];
    fillOptions(bankSelect, 'Choose a saved bank', []);
    showMessage(field('bank-message'), '');
  }
  updateControls();
}

function clearPdf(input) {
  input.value = '';
  pdfFiles.delete(input);
}

function bindPdfPicker(input) {
  const zone = input.closest('.pdf-dropzone');
  function select(files) {
    if (input.disabled || !files?.length) return;
    if (files.length !== 1 || !/\.pdf$/i.test(files[0].name)) {
      showMessage(message, 'Choose or drop one PDF in each file box.');
      input.value = '';
      return;
    }
    pdfFiles.set(input, files[0]);
    showMessage(message, '');
    updateControls();
  }
  input.addEventListener('input', () => select(input.files));
  zone.addEventListener('dragover', event => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = input.disabled ? 'none' : 'copy';
    zone.toggleAttribute('data-dragging', !input.disabled);
  });
  zone.addEventListener('dragleave', event => {
    if (!zone.contains(event.relatedTarget)) zone.removeAttribute('data-dragging');
  });
  zone.addEventListener('drop', event => {
    event.preventDefault();
    zone.removeAttribute('data-dragging');
    if (!input.disabled && event.dataTransfer?.files.length) {
      input.value = '';
      select(event.dataTransfer.files);
    }
  });
}

function updatePairPreview(locked) {
  const duplicates = duplicateNumbers(rows);
  let unresolved = 0;
  for (const [index, row] of rows.entries()) {
    const issue = pairIssue(row, duplicates);
    if (issue) unresolved++;
    const view = pairControls[index];
    if (!view) continue;
    view.issue.textContent =
      issue || (pending?.saved.has(index) ? 'Flashcard saved' : 'Ready');
    for (const control of view.controls) control.disabled = locked;
  }
  const limit = planLimits[tier].flashcardsPerImport;
  const summary = rows.length
    ? rows.length + ' pairs, ' + unresolved + ' to fix.'
    : pasteMode
      ? 'No pairs yet. Generate flashcards or add a pair.'
      : 'No pairs yet. Fix the extracted text or add a pair.';
  field('pair-summary').textContent =
    summary +
    ' ' +
    planLimits[tier].label +
    ' allows ' +
    limit +
    ' flashcards per import.' +
    (rows.length > limit
      ? ' Remove ' + (rows.length - limit) + ' pairs to create flashcards.'
      : '') +
    (!pasteMode && rows.length > maxPairs
      ? ' Saved banks hold up to ' + maxPairs + ' pairs.'
      : '');
  add.disabled = locked || rows.length >= limit;
  reparse.disabled = locked || !source.value.trim();
  return rows.length > 0 && unresolved === 0;
}

function updateNotePreview(locked) {
  const text = cleaned ? cleanupEditor.getText().slice(0, -1) : source.value;
  const limits = planLimits[tier];
  field(cleaned ? 'cleaned-note-size' : 'note-size').textContent =
    text.length.toLocaleString() +
    ' / ' +
    limits.noteCharacters.toLocaleString() +
    ' characters';
  cleanupEditor?.enable(!locked && cleaned);
  const input = cleaned ? original.value : source.value;
  cleanupMode.disabled = locked || !planReady;
  for (const option of cleanupMode.options) {
    option.disabled = !limits.cleanupModes.includes(option.value);
  }
  if (!limits.cleanupModes.includes(cleanupMode.value)) cleanupMode.value = 'format';
  field('cleanup-mode-help').textContent = cleanupModeDescriptions[cleanupMode.value];
  cleanup.textContent = cleaned ? 'Run cleanup again' : 'Clean up with Groq';
  cleanup.disabled =
    cleanupMode.disabled || !input.trim() || input.length > maxCleanupLength;
  restore.disabled = locked;
  return Boolean(text.trim()) && text.length <= limits.noteCharacters;
}

function updatePdfInputs(locked) {
  format.disabled = locked;
  for (const input of [primary, secondary]) {
    input.disabled = locked;
    const name = pdfFiles.get(input)?.name || 'Drop a PDF here';
    const label = field(input.id + '-name');
    if (label.textContent !== name) label.textContent = name;
  }
  extract.disabled =
    locked ||
    !pdfFiles.has(primary) ||
    (!notesMode && format.value === 'separate' && !pdfFiles.has(secondary));
}

function updateControls() {
  const locked = busy || pending !== null;
  const materialReady = notesMode ? updateNotePreview(locked) : updatePairPreview(locked);
  for (const control of [subject, title, source, answers]) control.disabled = locked;

  if (pasteMode) {
    studyNotes.disabled = locked || !pro;
    generate.disabled =
      studyNotes.disabled ||
      !studyNotes.value.trim() ||
      studyNotes.value.length > maxCleanupLength;
  } else {
    updatePdfInputs(locked);
  }

  const titleReady = pasteMode || Boolean(title.value.trim());
  const readyToSave = materialReady && titleReady && Boolean(subject.value);
  if (!notesMode && !pasteMode) {
    bankSelect.disabled = locked || !pro;
    openBank.disabled = bankSelect.disabled || !bankSelect.value;
    saveBank.disabled =
      locked || !pro || !readyToSave || bankSaved || rows.length > maxPairs;
  }
  const withinCardLimit =
    notesMode || rows.length <= planLimits[tier].flashcardsPerImport;
  save.disabled = busy || !user || (!pending && (!readyToSave || !withinCardLimit));
  save.textContent = notesMode
    ? 'Save note'
    : pending
      ? 'Retry remaining flashcards'
      : 'Create flashcards';
}

function showCleanup(before = '') {
  cleaned = Boolean(before);
  original.value = before;
  field('cleanup-original').hidden = !cleaned;
  field('cleanup-original').open = false;
  field('raw-preview').hidden = pasteMode || cleaned;
  field('cleaned-note-preview').hidden = !cleaned;
  if (!cleaned && cleanupEditor) {
    cleanupEditor.setText('', 'silent');
    cleanupEditor.history.clear();
  }
}

async function askGroq(path, payload, current) {
  const token = await user.getIdToken();
  if (!current()) return;
  const response = await fetch(path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(60000),
    body: JSON.stringify(payload)
  });
  if (!current()) return;
  if (!response.headers.get('Content-Type')?.includes('application/json'))
    throw new Error('Groq is unavailable on this server.');
  const data = await response.json();
  if (!current()) return;
  if (!response.ok) throw new Error(data.error || 'Groq could not finish.');
  return data;
}

generate.addEventListener('click', () => {
  if (generate.disabled) return;
  if (rows.length && !window.confirm('Replace the current flashcard preview?')) return;
  runImportAction(async current => {
    status.textContent = 'Groq is generating flashcards...';
    const data = await askGroq(
      '/api/generate-flashcards',
      { text: studyNotes.value },
      current
    );
    if (!current()) return;
    rows = data.rows;
    result.hidden = true;
    preview.hidden = false;
    renderPairs();
    subject.focus();
    showMessage(
      message,
      'Review the generated pairs before creating flashcards.',
      'success'
    );
  });
});
studyNotes.addEventListener('input', updateControls);

cleanupMode.addEventListener('change', updateControls);
cleanup.addEventListener('click', () => {
  if (cleanup.disabled) return;
  if (
    cleaned &&
    !window.confirm(
      'Run cleanup again from the original text and replace the current preview?'
    )
  )
    return;
  runImportAction(async current => {
    const before = cleaned ? original.value : source.value;
    status.textContent = 'Groq is cleaning up the extracted text...';
    const data = await askGroq(
      '/api/pdf-cleanup',
      { text: before, mode: cleanupMode.value },
      current
    );
    if (!current()) return;
    const ops = cleanedNoteOps(data.text);
    const formatted = noteFromEditor(ops);
    if (!formatted.content.trim())
      throw new Error('Groq did not return any usable note text.');
    if (!cleanupEditor) {
      cleanupEditor = new window.Quill('#cleaned-note-document', {
        theme: 'snow',
        formats: noteFormats,
        modules: { toolbar: false, uploader: { handler() {} } }
      });
      cleanupEditor.root.setAttribute('aria-label', 'Cleaned note');
      cleanupEditor.on('text-change', updateControls);
    }
    cleanupEditor.setContents(ops, 'silent');
    cleanupEditor.history.clear();
    showCleanup(before);
    showMessage(
      message,
      'Cleanup complete. Review and edit the result before saving.',
      'success'
    );
  });
});

restore.addEventListener('click', () => {
  if (
    !cleaned ||
    !window.confirm('Replace the cleaned text with the text from before cleanup?')
  )
    return;
  source.value = original.value;
  showCleanup();
  showMessage(message, '');
  updateControls();
  field('raw-preview').open = true;
  source.focus();
});

function renderPairs() {
  entries.replaceChildren();
  pairControls = rows.map((row, index) => {
    const card = document.createElement('fieldset');
    card.className = 'import-pair';
    const legend = document.createElement('legend');
    legend.textContent = 'Pair ' + (index + 1);
    card.append(legend);
    const controls = [];
    for (const [key, label, tag] of [
      ['number', 'Question number', 'input'],
      ['kind', 'Type', 'select'],
      ['question', 'Question and any answer options', 'textarea'],
      ['answer', 'Answer', 'textarea']
    ]) {
      const wrapper = document.createElement('label');
      wrapper.textContent = label;
      wrapper.className = 'field';
      const input = document.createElement(tag);
      if (tag === 'input') input.inputMode = 'numeric';
      if (tag === 'select') for (const type of questionTypes) input.add(new Option(type));
      if (tag === 'textarea') input.rows = 3;
      input.value = row[key];
      input.addEventListener('input', () => {
        row[key] = input.value;
        bankSaved = false;
        updateControls();
      });
      controls.push(input);
      wrapper.append(input);
      card.append(wrapper);
    }
    const issue = document.createElement('p');
    issue.className = 'muted';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button outline';
    remove.textContent = 'Remove pair';
    remove.addEventListener('click', () => {
      rows.splice(index, 1);
      bankSaved = false;
      renderPairs();
    });
    controls.push(remove);
    card.append(issue, remove);
    entries.append(card);
    return { issue, controls };
  });
  updateControls();
}

function matchPairs() {
  if (
    rows.length &&
    !window.confirm(
      'Replace the current pair edits with matches from the extracted text?'
    )
  )
    return;
  parseSources();
}

function parseSources() {
  showMessage(message, '');
  field('unmatched-text').textContent = '';
  const found = readQuestionPairs(source.value, separate.hidden ? null : answers.value);
  const previewLimit = planLimits.max.flashcardsPerImport;
  rows = found.rows.length <= previewLimit ? found.rows : [];
  bankSaved = false;
  renderPairs();
  field('raw-preview').open = !rows.length;
  if (found.rows.length > previewLimit) {
    showMessage(
      message,
      'There are more than ' +
        previewLimit +
        ' pairs. Reduce the extracted text here or split the PDF, then match again.'
    );
    return;
  }
  field('unmatched-text').textContent = found.unmatchedText.length
    ? 'Text before the first numbered entry is kept in Extracted text. Check it for any missing material.'
    : '';
}

async function runImportAction(callback) {
  if (busy || !user) return;
  const version = generation;
  const current = () => generation === version;
  busy = true;
  showMessage(message, '');
  updateControls();
  try {
    return await callback(current, user.uid);
  } catch (error) {
    if (current()) showMessage(message, friendlyError(error));
  } finally {
    if (current()) {
      busy = false;
      status.textContent = '';
      updateControls();
    }
  }
}

function extractFileText(file, label, current) {
  return extractPdf(file, (page, total) => {
    if (current()) status.textContent = label + ': reading page ' + page + ' of ' + total;
  });
}

extract.addEventListener('click', () => {
  if (
    !preview.hidden &&
    !window.confirm('Replace the current preview with the selected files?')
  )
    return;
  runImportAction(async current => {
    const selected = pdfFiles.get(primary);
    const answerFile =
      !notesMode && format.value === 'separate' ? pdfFiles.get(secondary) : null;
    const extracted = await extractFileText(selected, 'PDF', current);
    if (!current()) return;
    const answerData = answerFile
      ? await extractFileText(answerFile, 'Answers PDF', current)
      : null;
    if (!current()) return;
    source.value = extracted.text;
    cleanupMode.value = 'format';
    showCleanup();
    answers.value = answerData?.text || '';
    separate.hidden = !answerFile;
    title.value = selected.name.replace(/\.pdf$/i, '').slice(0, 200);
    preview.hidden = false;
    result.hidden = true;
    field('raw-preview').open = true;
    field('import-warning').textContent = [
      extracted.emptyPages.length
        ? 'Pages with no selectable text: ' + extracted.emptyPages.join(', ') + '.'
        : '',
      answerData?.emptyPages.length
        ? 'Answer pages with no selectable text: ' +
          answerData.emptyPages.join(', ') +
          '.'
        : '',
      notesMode ? 'Review the text before saving.' : ''
    ]
      .filter(Boolean)
      .join(' ');
    if (!notesMode) parseSources();
    title.focus();
  });
});

async function refreshBanks(current, uid, selected) {
  try {
    const banks = await questionBanks.list(uid);
    if (!current()) return;
    savedBanks = banks;
    showMessage(field('bank-message'), '');
    fillOptions(
      bankSelect,
      'Choose a saved bank',
      banks.map(bank => ({
        id: bank.id,
        name: bank.title
      })),
      selected
    );
  } catch (error) {
    if (current()) showMessage(field('bank-message'), friendlyError(error));
  }
  if (current()) updateControls();
}

openBank.addEventListener('click', () => {
  if (!pro) return;
  if (
    !preview.hidden &&
    !window.confirm('Replace the current preview with the saved bank?')
  )
    return;
  runImportAction(async current => {
    const savedRows = await questionBanks.read(bankSelect.value);
    if (!current() || !pro) return;
    if (!savedRows.length) throw new Error('This bank has no saved questions.');
    rows = savedRows;
    const bank = savedBanks.find(item => item.id === bankSelect.value);
    title.value = bank?.title || bankSelect.selectedOptions[0].textContent;
    if ([...subject.options].some(option => option.value === bank?.subjectId))
      subject.value = bank.subjectId;
    source.value = '';
    answers.value = '';
    separate.hidden = true;
    bankSaved = true;
    result.hidden = true;
    field('raw-preview').open = false;
    field('import-warning').textContent = '';
    field('unmatched-text').textContent = '';
    preview.hidden = false;
    renderPairs();
  });
});

function showResult(href, label) {
  result.href = href;
  result.textContent = label;
  result.hidden = false;
  result.focus();
}

saveBank.addEventListener('click', () =>
  runImportAction(async (current, uid) => {
    if (!pro || rows.length > maxPairs) return;
    const id = await questionBanks.save(uid, title.value, rows, subject.value);
    if (!current()) return;
    bankSaved = true;
    showMessage(
      message,
      'Question bank saved. You can reopen it or create flashcards from it.',
      'success'
    );
    if (pro) {
      showResult('./quiz.html?bank=' + encodeURIComponent(id), 'Practice this bank');
      await refreshBanks(() => current() && pro, uid, id);
    }
  })
);

async function saveImportedNote(current, uid) {
  const id = await library.saveNote(uid, {
    title: title.value,
    ...(cleaned
      ? noteFromEditor(cleanupEditor.getContents().ops)
      : { content: source.value }),
    subjectId: subject.value
  });
  if (!current()) return;
  preview.hidden = true;
  clearPdf(primary);
  source.value = '';
  showCleanup();
  showMessage(message, 'Note saved.', 'success');
  return './note.html?id=' + encodeURIComponent(id);
}

async function saveImportedFlashcards(current, uid) {
  if (!pending) {
    pending = {
      subjectId: subject.value,
      saved: new Map(),
      ids: rows.map(() => crypto.randomUUID())
    };
  }
  try {
    for (const [index, row] of rows.entries()) {
      if (!current()) return;
      if (pending.saved.has(index)) continue;
      status.textContent =
        'Saving flashcards: ' + pending.saved.size + ' of ' + rows.length;
      const id = await flashcards.saveImported(
        uid,
        {
          question: row.question,
          answer: row.answer,
          subjectId: pending.subjectId
        },
        pending.ids[index]
      );
      if (!current()) return;
      pending.saved.set(index, id);
      updateControls();
    }
  } catch (error) {
    if (current()) {
      const count = pending.saved.size;

      throw new Error(
        count +
          ' of ' +
          rows.length +
          ' flashcards saved. ' +
          friendlyError(error) +
          ' Retry to save the remaining cards. To start over, leave the importer.'
      );
    }
    return;
  }

  const destination =
    './flashcards.html?subject=' + encodeURIComponent(pending.subjectId);
  showMessage(message, rows.length + ' flashcards saved.', 'success');
  pending = null;
  rows = [];
  renderPairs();
  preview.hidden = true;
  clearPdf(primary);
  clearPdf(secondary);
  source.value = '';
  answers.value = '';
  studyNotes.value = '';
  return destination;
}

save.addEventListener('click', async () => {
  if (save.disabled) return;
  const version = generation;
  const destination = await runImportAction(
    notesMode ? saveImportedNote : saveImportedFlashcards
  );
  if (destination && version === generation) window.location.assign(destination);
});

add.addEventListener('click', () => {
  const used = new Set(rows.map(row => row.number.trim()));
  let next = 1;
  while (used.has(String(next))) next++;
  rows.push({ number: String(next), kind: 'Short answer', question: '', answer: '' });
  bankSaved = false;
  renderPairs();
  pairControls.at(-1).controls[2].focus();
});
reparse.addEventListener('click', matchPairs);
for (const input of [primary, secondary]) bindPdfPicker(input);
for (const control of [source, answers, subject, bankSelect])
  control.addEventListener('input', updateControls);
title.addEventListener('input', () => {
  bankSaved = false;
  updateControls();
});
format.addEventListener('change', () => {
  field('second-file').hidden = format.value !== 'separate';
  updateControls();
});

window.addEventListener('beforeunload', event => {
  if (busy || pending?.saved.size) {
    event.preventDefault();
    event.returnValue = '';
  }
});

openPrivatePage(
  currentUser => {
    user = currentUser;
    const version = generation;
    const current = () => generation === version;
    let preferred = params.get('subject') || '';
    stopSubjects = library.watch(
      user.uid,
      'subjects',
      subjects => {
        if (!current()) return;
        fillOptions(
          subject,
          subjects.length ? 'Choose a subject' : 'Create a subject first',
          subjects
            .sort((a, b) => a.subjectName.localeCompare(b.subjectName))
            .map(item => ({
              id: item.id,
              name: item.subjectName
            })),
          subject.value || preferred
        );
        preferred = '';
        field('create-subject').hidden = subjects.length > 0;
        showLibraryStatus('Library connected', true);
        updateControls();
      },
      error => {
        if (!current()) return;
        fillOptions(subject, 'Subjects unavailable', []);
        showLibraryStatus('Library unavailable');
        showMessage(message, friendlyError(error));
        updateControls();
      }
    );
    const uid = user.uid;
    stopPlan = billing.watchSubscription(
      uid,
      (_subscription, allowed, nextTier) => {
        if (!current()) return;
        tier = nextTier;
        planReady = true;
        const gainedAccess = allowed && !pro;
        if (notesMode) {
          showPlan(
            allowed,
            planLimits[tier].label + ' plan. Clean up to 12,000 characters with Groq.',
            false
          );
        } else if (pasteMode) {
          showPlan(
            allowed,
            allowed
              ? 'Generate up to ' +
                  planLimits[tier].flashcardsPerImport +
                  ' short-answer cards from up to 12,000 characters of notes.'
              : 'Generating flashcards with Groq requires Pro or Max.'
          );
        } else {
          showPlan(
            allowed,
            allowed
              ? 'Your saved question banks'
              : 'Pro or Max is required to save or reopen question banks.'
          );
          if (gainedAccess) refreshBanks(() => current() && pro, uid);
        }
      },
      () => {
        if (!current()) return;
        tier = 'free';
        planReady = false;
        showPlan(false, 'Could not check your plan. Reload to try again.');
      }
    );
    updateControls();
  },
  () => {
    generation++;
    stopSubjects();
    stopPlan();
    tier = 'free';
    planReady = false;
    showPlan(false, 'Checking plan…', false);
    user = null;
    busy = false;
    pending = null;
    bankSaved = false;
    preview.hidden = true;
    result.hidden = true;
    clearPdf(primary);
    clearPdf(secondary);
    source.value = '';
    showCleanup();
    cleanupMode.value = 'format';
    studyNotes.value = '';
    answers.value = '';
    title.value = '';
    status.textContent = '';
    showLibraryStatus('Connecting library…');
    fillOptions(subject, 'Loading subjects…', []);
    fillOptions(bankSelect, 'Choose a saved bank', []);
    showMessage(message, '');
    showMessage(field('bank-message'), '');
    rows = [];
    renderPairs();
  }
);
