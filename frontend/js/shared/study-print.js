import { openPrintFrame } from './print-frame.js';
import { showMessage } from './ui.js';

export const studyPrintSource = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Note2Learn</title>
  <style>
    :root { color-scheme: light; background: white; color: #171717; }
    @page { size: A4; margin: 18mm; }
    body { margin: 0; font: 11pt/1.55 system-ui, sans-serif; overflow-wrap: anywhere; }
    header { border-bottom: 1px solid #c9c9c9; margin-bottom: 18pt; padding-bottom: 12pt; }
    header p { margin: 0 0 5pt; font-size: 9pt; color: #4f4f4f; }
    h1, h2, h3 { line-height: 1.25; break-after: avoid; }
    h1 { font-size: 20pt; }
    h2 { font-size: 15pt; }
    h3 { font-size: 12pt; }
    header h1 { margin: 0; }
    p, li, blockquote { orphans: 2; widows: 2; }
    main p, main li { white-space: pre-wrap; }
    section { margin-bottom: 14pt; }
    section h2 { margin: 0 0 5pt; }
    section p { margin: 0; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 10pt/1.45 monospace; padding: 8pt; border: 1px solid #d2d2d2; }
    blockquote { border-left: 2px solid #999; padding-left: 9pt; margin-inline: 0; }
    main span { color: inherit !important; }
    .ql-size-small { font-size: 0.8em; }
    .ql-size-large { font-size: 1.4em; }
    .ql-size-huge { font-size: 2em; }
  </style>
</head>
<body><header><p></p><h1></h1></header><main></main></body>
</html>`;

function fillHeader(page, title, subject) {
  page.title = title;
  page.querySelector('header h1').textContent = title;
  const label = page.querySelector('header p');
  label.textContent = subject;
  label.hidden = !subject;
  return page.querySelector('main');
}

export function fillNotePrint(page, { title, subject, html }) {
  const main = fillHeader(page, title, subject);
  main.innerHTML = html.replaceAll('&nbsp;', ' ');
}

export function fillFlashcardPrint(page, { subject, question, answer }) {
  const main = fillHeader(page, 'Flashcard', subject);
  page.title = 'Flashcard - ' + question.replace(/\s+/g, ' ').slice(0, 72);
  for (const [label, content] of [
    ['Question', question],
    ['Answer', answer]
  ]) {
    const section = page.createElement('section');
    const heading = page.createElement('h2');
    heading.textContent = label;
    const text = page.createElement('p');
    text.textContent = content;
    section.append(heading, text);
    main.append(section);
  }
}

export function printStudyPdf(button, message, fill) {
  openPrintFrame(button, studyPrintSource, fill, () =>
    showMessage(message, 'The print preview could not open. Try again in Chrome or Edge.')
  );
}
