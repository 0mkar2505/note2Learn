export const maxCleanupLength = 12000;
export const cleanupModeDescriptions = {
  format: 'Fix line breaks, remove repeated headers, and format the existing material.',
  clarify: 'Explain dense passages in simpler language using the material in the PDF.',
  context:
    'Keep the formatted notes and add a labeled section with extra examples, definitions, or common mistakes.'
};

function addInlineText(ops, text) {
  let start = 0;
  for (const bold of text.matchAll(/(?<![\\*])\*\*(\S(?:.*?\S)?)\*\*(?!\*)/g)) {
    if (bold.index > start) ops.push({ insert: text.slice(start, bold.index) });
    ops.push({ insert: bold[1], attributes: { bold: true } });
    start = bold.index + bold[0].length;
  }
  if (start < text.length) ops.push({ insert: text.slice(start) });
}

export function cleanedNoteOps(markdown) {
  const ops = [];
  let code = false;
  for (const line of markdown.replace(/\r\n?/g, '\n').trim().split('\n')) {
    if (/^\s*```[\w+-]*\s*$/.test(line)) {
      code = !code;
      continue;
    }
    if (!code && /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(line)) continue;
    const heading = code ? null : /^(#{1,3})\s+(.+)$/.exec(line);
    const list = code ? null : /^\s*(-|\d+\.)\s+(.+)$/.exec(line);
    const text = heading?.[2] ?? list?.[2] ?? line;
    const attributes = code
      ? { 'code-block': 'plain' }
      : heading
        ? { header: heading[1].length }
        : list
          ? { list: list[1] === '-' ? 'bullet' : 'ordered' }
          : null;
    if (code && text) ops.push({ insert: text });
    if (!code) addInlineText(ops, text);
    ops.push(attributes ? { insert: '\n', attributes } : { insert: '\n' });
  }
  if (code) throw new Error('Close the code block with three backticks before saving.');
  return ops.length ? ops : [{ insert: '\n' }];
}
