import { planLimits } from './plan-limits.js';

export const noteFormats = [
  'bold',
  'italic',
  'underline',
  'color',
  'size',
  'header',
  'list',
  'blockquote',
  'code-block'
];

export const maxRichNoteLength = 220000;
const textLimit = planLimits.max.noteCharacters;

function formatValue(name, value) {
  if (['bold', 'italic', 'underline', 'blockquote'].includes(name)) return value === true;
  if (name === 'color') return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  if (name === 'size') return ['small', 'large', 'huge'].includes(value);
  if (name === 'header') return [1, 2, 3].includes(value);
  if (name === 'list') return ['ordered', 'bullet'].includes(value);
  if (name === 'code-block') return value === true || value === 'plain';
  return false;
}

export function noteOps(ops) {
  if (!Array.isArray(ops) || !ops.length || ops.length > textLimit + 1)
    throw new Error('Could not read the note formatting.');
  let size = 0;
  return ops.map(op => {
    if (!op || typeof op.insert !== 'string' || !op.insert.length)
      throw new Error('Only text can be saved in Note2Learn notes.');
    size += op.insert.length;
    if (size > textLimit + 1) throw new Error('Keep the note within 100,000 characters.');
    const attributes = {};
    for (const name of noteFormats) {
      const value = op.attributes?.[name];
      if (formatValue(name, value)) attributes[name] = value;
    }
    const item = { insert: op.insert };
    if (Object.keys(attributes).length) item.attributes = attributes;
    return item;
  });
}

function plainText(ops) {
  return ops
    .map(op => op.insert)
    .join('')
    .replace(/\n$/, '');
}

export function noteFromEditor(ops) {
  const clean = noteOps(ops);
  const content = plainText(clean);
  const richContent = clean.some(op => op.attributes) ? JSON.stringify(clean) : '';
  if (richContent.length > maxRichNoteLength)
    throw new Error(
      'This note has too much formatting. Simplify some formatting and try again.'
    );
  return { content, richContent };
}

export function readNoteOps(note) {
  if (
    typeof note.richContent === 'string' &&
    note.richContent.length <= maxRichNoteLength
  ) {
    try {
      const clean = noteOps(JSON.parse(note.richContent));
      if (plainText(clean) === note.content) return clean;
    } catch {}
  }
  return [{ insert: (note.content || '') + '\n' }];
}

export function validatedNoteContent(content, richContent) {
  if (!richContent) return '';
  if (typeof richContent !== 'string' || richContent.length > maxRichNoteLength)
    throw new Error('The note has too much formatting.');
  const formatted = noteFromEditor(JSON.parse(richContent));
  if (formatted.content !== content)
    throw new Error('Note text and formatting do not match.');
  return formatted.richContent;
}
