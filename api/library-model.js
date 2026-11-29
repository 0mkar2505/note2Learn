import { planLimits } from './plan-limits.js';

export function subjectInput(name, description = '') {
  const subjectName = name.trim().replace(/\s+/g, ' ');
  if (!subjectName || subjectName.length > 80)
    throw new Error('Use a subject name between 1 and 80 characters.');
  if (description.trim().length > 500)
    throw new Error('Keep the description within 500 characters.');
  return {
    subjectName,
    normalizedName: subjectName.toLowerCase(),
    description: description.trim()
  };
}

export function noteInput(title, content, subjectId) {
  if (!title.trim() || title.trim().length > 200)
    throw new Error('Use a title between 1 and 200 characters.');
  if (!content.trim() || content.length > planLimits.max.noteCharacters)
    throw new Error('Write some note content, up to 100,000 characters.');
  if (typeof subjectId !== 'string' || !subjectId || subjectId.includes('/'))
    throw new Error('Choose a subject for this note.');
  return { title: title.trim(), content, subjectId };
}

export function filterNotes(notes, search = '', subjectId = '') {
  const query = search.trim().toLocaleLowerCase();
  return notes.filter(
    note =>
      (!subjectId || note.subjectId === subjectId) &&
      (!query || `${note.title}\n${note.content}`.toLocaleLowerCase().includes(query))
  );
}

export function orderByRecent(items) {
  const time = value => value?.toMillis?.() || 0;
  return [...items].sort(
    (a, b) => time(b.updatedAt) - time(a.updatedAt) || a.id.localeCompare(b.id)
  );
}
